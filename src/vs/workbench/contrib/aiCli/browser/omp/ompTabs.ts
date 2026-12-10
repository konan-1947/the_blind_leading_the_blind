/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable, DisposableStore, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { FileAccess } from '../../../../../base/common/network.js';
import { isAbsolute, join } from '../../../../../base/common/path.js';
import { URI } from '../../../../../base/common/uri.js';
import { generateUuid } from '../../../../../base/common/uuid.js';
import { localize } from '../../../../../nls.js';
import { IAiCliOmpEvent, IAiCliOmpUp } from '../../../../../platform/aiCli/common/omp.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IContextKey, IContextKeyService, RawContextKey } from '../../../../../platform/contextkey/common/contextkey.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { IOpenerService } from '../../../../../platform/opener/common/opener.js';
import { ColorScheme, isDark } from '../../../../../platform/theme/common/theme.js';
import { IThemeService } from '../../../../../platform/theme/common/themeService.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { IPathService } from '../../../../services/path/common/pathService.js';
import { ACTIVE_GROUP, IEditorService } from '../../../../services/editor/common/editorService.js';
import { WebviewInput } from '../../../webviewPanel/browser/webviewEditorInput.js';
import { IWebviewWorkbenchService } from '../../../webviewPanel/browser/webviewWorkbenchService.js';
import { AiCliSetting, CLAUDE_CHAT_APPEARANCE_SECTION } from '../../common/aiCliConfiguration.js';
import { IAiCliHostService } from '../../common/aiCliHostService.js';
import { claudeChatAppearanceCss, readClaudeChatAppearance } from '../../common/claudeChatAppearance.js';
import { IAiCliAgentModeService } from '../agentMode/agentModeService.js';
import { APPEARANCE_MESSAGE, claudeUiHtml } from '../claudeUi/claudeUiHtml.js';

export const OMP_VIEW_TYPE = 'aiCli.omp';
const OMP_TITLE = 'OMP';

/** An OMP tab's page has the keyboard focus (keys meant for omp, not the window's shortcuts) */
export const AiCliOmpFocused = new RawContextKey<boolean>('aiCli.ompFocused', false, localize('aiCli.ompFocused', "Whether an OMP tab has the keyboard focus"));

/** What an OMP editor keeps across reloads (the webview's state) */
interface IOmpState {
	readonly id: string;
	/** omp session it is in: reopened when the editor is restored */
	readonly resume?: string;
	/** The title omp gave (shown after "OMP: ") */
	readonly ompTitle?: string;
	/** A title the user gave: omp's no longer replaces it */
	readonly userTitle?: string;
}

export interface IOmpTabInfo {
	readonly id: string;
	readonly title: string;
	readonly userTitle?: boolean;
}

export const IAiCliOmpTabs = createDecorator<IAiCliOmpTabs>('aiCliOmpTabs');

export interface IAiCliOmpTabs {
	readonly _serviceBrand: undefined;
	/** Tabs opened, closed or renamed, or another editor came to front */
	readonly onDidChange: Event<void>;
	/** What the tabs' omp did (activity, state, exit) */
	readonly onDidOmpEvent: Event<IAiCliOmpEvent>;
	tabs(): readonly IOmpTabInfo[];
	readonly activeId: string | undefined;
	/** `resume`: an omp session to open again; `title`: omp's or, with `userTitle`, the user's */
	open(options?: { readonly resume?: string; readonly title?: string; readonly userTitle?: boolean }): void;
	reveal(id: string): void;
	close(id: string): void;
	/** An empty title goes back to omp's */
	rename(id: string, title: string): void;
}

interface ITab {
	readonly input: WebviewInput;
	state: IOmpState;
	/** omp was started for this page */
	started: boolean;
}

/**
 * OMP tabs: each is a webview editor running the chat app on its `omp` page, which draws the
 * document omp (run by the AI CLI host, node/omp/) describes over the Tern Surface Protocol.
 */
export class AiCliOmpTabs extends Disposable implements IAiCliOmpTabs {

	declare readonly _serviceBrand: undefined;

	private readonly open_ = new Map<string, ITab>();
	private readonly _onDidChange = this._register(new Emitter<void>());
	readonly onDidChange: Event<void> = this._onDidChange.event;
	private readonly _onDidOmpEvent = this._register(new Emitter<IAiCliOmpEvent>());
	readonly onDidOmpEvent: Event<IAiCliOmpEvent> = this._onDidOmpEvent.event;
	private readonly hostListener = this._register(new MutableDisposable<DisposableStore>());
	private readonly media = FileAccess.asFileUri('vs/workbench/contrib/aiCli/browser/media/claude-ui');
	private readonly focused: IContextKey<boolean>;

	constructor(
		@IWebviewWorkbenchService private readonly webviewWorkbenchService: IWebviewWorkbenchService,
		@IAiCliHostService private readonly hostService: IAiCliHostService,
		@ILogService private readonly logService: ILogService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IAiCliAgentModeService private readonly agentModeService: IAiCliAgentModeService,
		@IEditorService private readonly editorService: IEditorService,
		@IThemeService private readonly themeService: IThemeService,
		@IOpenerService private readonly openerService: IOpenerService,
		@INotificationService private readonly notificationService: INotificationService,
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@IPathService private readonly pathService: IPathService,
		@IContextKeyService contextKeyService: IContextKeyService,
	) {
		super();
		this.focused = AiCliOmpFocused.bindTo(contextKeyService);
		this._register(this.editorService.onDidActiveEditorChange(() => this._onDidChange.fire()));
		this._register(this.editorService.onDidCloseEditor(() => this._onDidChange.fire()));
		this._register(this.webviewWorkbenchService.registerResolver({
			canResolve: input => input.viewType === OMP_VIEW_TYPE,
			resolveWebview: async input => this.attach(input, savedState(input) ?? { id: generateUuid() }),
		}));
		this._register(this.themeService.onDidColorThemeChange(() => {
			if (this.open_.size) {
				void this.hostService.host().then(host => host.setOmpDark(this.dark())).catch(() => { /* host gone */ });
			}
		}));
		// The Claude chats' look (font, size, spacing) applies to the open pages as it changes
		this._register(this.configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(CLAUDE_CHAT_APPEARANCE_SECTION)) {
				const css = this.appearanceCss();
				for (const tab of this.open_.values()) {
					void tab.input.webview.postMessage({ [APPEARANCE_MESSAGE]: css });
				}
			}
		}));
		// A restarted host lost its omp processes: the open pages start them again
		this._register(this.hostService.onDidRestart(() => {
			for (const tab of this.open_.values()) {
				tab.started = false;
			}
			if (this.open_.size) {
				void this.listenToHost();
			}
		}));
	}

	tabs(): readonly IOmpTabInfo[] {
		return this.allTabs().map(({ state }) => ({ id: state.id, title: titleOf(state), userTitle: !!state.userTitle }));
	}

	get activeId(): string | undefined {
		const active = this.editorService.activeEditor;
		return this.allTabs().find(tab => tab.input === active)?.state.id;
	}

	/** The open tabs, and the restored ones whose editor has not been shown yet */
	private allTabs(): { input: WebviewInput; state: IOmpState }[] {
		const tabs: { input: WebviewInput; state: IOmpState }[] = [...this.open_.values()];
		const known = new Set(tabs.map(tab => tab.input));
		for (const editor of this.editorService.editors) {
			if (editor instanceof WebviewInput && editor.viewType === OMP_VIEW_TYPE && !known.has(editor)) {
				const state = savedState(editor);
				if (state && !this.open_.has(state.id)) {
					known.add(editor);
					tabs.push({ input: editor, state });
				}
			}
		}
		return tabs;
	}

	open(options: { readonly resume?: string; readonly title?: string; readonly userTitle?: boolean } = {}): void {
		const input = this.webviewWorkbenchService.openWebview({
			title: OMP_TITLE,
			options: { retainContextWhenHidden: true },
			contentOptions: { allowScripts: true, localResourceRoots: [this.media] },
			extension: undefined,
		}, OMP_VIEW_TYPE, OMP_TITLE, undefined, {
			// In Agent mode, beside the other agents
			group: (this.agentModeService.active ? this.agentModeService.agentGroup : undefined) ?? ACTIVE_GROUP,
		});
		this.attach(input, {
			id: generateUuid(),
			resume: options.resume,
			ompTitle: options.userTitle ? undefined : options.title,
			userTitle: options.userTitle ? options.title : undefined,
		});
	}

	reveal(id: string): void {
		const tab = this.allTabs().find(tab => tab.state.id === id);
		if (tab) {
			this.webviewWorkbenchService.revealWebview(tab.input, tab.input.group ?? ACTIVE_GROUP, false);
		}
	}

	close(id: string): void {
		const tab = this.allTabs().find(tab => tab.state.id === id);
		if (tab) {
			void this.editorService.closeEditors(this.editorService.findEditors(tab.input));
		}
	}

	rename(id: string, title: string): void {
		const tab = this.open_.get(id);
		if (tab) {
			this.update(tab, { ...tab.state, userTitle: title.trim() || undefined });
		}
	}

	private attach(input: WebviewInput, state: IOmpState): void {
		const tab: ITab = { input, state, started: false };
		this.open_.set(state.id, tab);
		this.update(tab, state);
		const store = new DisposableStore();
		let startTimer: ReturnType<typeof setTimeout> | undefined;
		const start = (cols: number, rows: number) => {
			clearTimeout(startTimer);
			if (tab.started) {
				return;
			}
			tab.started = true;
			void this.hostService.host().then(host => host.startOmp({
				id: tab.state.id,
				cwd: this.cwd(),
				cols,
				rows,
				resume: tab.state.resume,
				dark: this.dark(),
				cliPath: this.configurationService.getValue<string>(AiCliSetting.OmpCliPath) || undefined,
			})).catch(error => {
				tab.started = false;
				this.logService.error('[aiCli] omp not started', error);
			});
		};
		store.add(input.webview.onMessage(({ message }) => {
			const up = (message as { omp?: { type?: unknown } } | undefined)?.omp;
			if (!up || typeof up.type !== 'string') {
				return;
			}
			switch (up.type) {
				case 'hello':
					// A page loaded (again): omp starts, or sends its document again, once it is sized
					tab.started = false;
					startTimer = setTimeout(() => start(100, 30), 1000);
					return;
				case 'resize': {
					const { cols, rows } = up as { cols: number; rows: number };
					if (!tab.started) {
						start(cols, rows);
						return;
					}
					break;
				}
				case 'focus':
					this.focused.set(!!(up as { focused?: boolean }).focused);
					return;
				case 'open':
					void this.openLink(String((up as { href?: unknown }).href ?? ''));
					return;
			}
			void this.hostService.host().then(host => host.sendOmpMessage(tab.state.id, up as IAiCliOmpUp)).catch(() => { /* host gone */ });
		}));
		store.add(input.onWillDispose(() => {
			clearTimeout(startTimer);
			store.dispose();
			this.focused.set(false);
			this.open_.delete(tab.state.id);
			this._onDidChange.fire();
			void this.hostService.host().then(host => host.closeOmp(tab.state.id)).catch(() => { /* host gone */ });
		}));
		input.webview.setHtml(claudeUiHtml(this.media, { host: 'editor', id: state.id, page: 'omp' }, this.appearanceCss()));
		if (!this.hostListener.value) {
			void this.listenToHost();
		}
	}

	private async listenToHost(): Promise<void> {
		try {
			const host = await this.hostService.host();
			const store = new DisposableStore();
			store.add(host.onOmpEvent(event => this.onOmpEvent(event)));
			this.hostListener.value = store;
		} catch (error) {
			this.logService.error('[aiCli] OMP tabs: no AI CLI host', error);
		}
	}

	private onOmpEvent(event: IAiCliOmpEvent): void {
		const tab = this.open_.get(event.id);
		if (!tab) {
			return;
		}
		switch (event.kind) {
			case 'tsp':
				void tab.input.webview.postMessage({ type: 'omp', msg: event.msg });
				break;
			case 'title': {
				// omp starts as plain "omp": a resumed tab keeps the title its conversation had
				const title = event.title.trim();
				if (!(title === 'omp' && tab.state.ompTitle)) {
					this.update(tab, { ...tab.state, ompTitle: title || undefined });
				}
				break;
			}
			case 'session':
				this.update(tab, { ...tab.state, resume: event.sessionId });
				break;
			case 'error':
				this.notificationService.warn(localize('aiCli.ompError', "OMP: {0}", event.message));
				break;
		}
		this._onDidOmpEvent.fire(event);
	}

	private update(tab: ITab, state: IOmpState): void {
		const title = titleOf(state);
		const renamed = title !== titleOf(tab.state) || tab.input.getName() !== title;
		tab.state = state;
		tab.input.webview.state = JSON.stringify(state);
		if (renamed) {
			tab.input.setWebviewTitle(title);
		}
		this._onDidChange.fire();
	}

	private async openLink(href: string): Promise<void> {
		if (!href) {
			return;
		}
		if (/^https?:/i.test(href)) {
			await this.openerService.open(URI.parse(href), { openExternal: true });
			return;
		}
		const match = /^(.*?)(?:#L(\d+))?$/.exec(href);
		const target = match?.[1] ?? href;
		const uri = target.startsWith('file:') ? URI.parse(target) : URI.file(isAbsolute(target) ? target : join(this.cwd(), target));
		const line = match?.[2] ? Number(match[2]) : undefined;
		await this.editorService.openEditor({ resource: uri, options: { pinned: false, selection: line ? { startLineNumber: line, startColumn: 1 } : undefined } });
	}

	private cwd(): string {
		const folder = this.workspaceService.getWorkspace().folders[0];
		return folder?.uri.scheme === 'file' ? folder.uri.fsPath : this.pathService.resolvedUserHome?.fsPath ?? '/';
	}

	private dark(): boolean {
		const type: ColorScheme = this.themeService.getColorTheme().type;
		return isDark(type);
	}

	private appearanceCss(): string {
		return claudeChatAppearanceCss(readClaudeChatAppearance(key => this.configurationService.getValue(`${CLAUDE_CHAT_APPEARANCE_SECTION}.${key}`)));
	}
}

function titleOf(state: IOmpState): string {
	return state.userTitle || (state.ompTitle ? `${OMP_TITLE}: ${state.ompTitle}` : OMP_TITLE);
}

/** The state an OMP editor saved (undefined when it has none or it is damaged) */
function savedState(input: WebviewInput): IOmpState | undefined {
	try {
		const raw = input.webview.state ? JSON.parse(input.webview.state) : undefined;
		return raw && typeof raw.id === 'string' ? raw : undefined;
	} catch {
		return undefined;
	}
}
