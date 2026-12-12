/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable, DisposableStore, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { isAbsolute, join } from '../../../../../base/common/path.js';
import { URI } from '../../../../../base/common/uri.js';
import { generateUuid } from '../../../../../base/common/uuid.js';
import { localize } from '../../../../../nls.js';
import { IAiCliHost } from '../../../../../platform/aiCli/common/aiCliHost.js';
import { IAiCliOmpEvent, IAiCliOmpUp } from '../../../../../platform/aiCli/common/omp.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IContextKey, IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { createDecorator, IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { IOpenerService } from '../../../../../platform/opener/common/opener.js';
import { isDark } from '../../../../../platform/theme/common/theme.js';
import { IThemeService } from '../../../../../platform/theme/common/themeService.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { ACTIVE_GROUP, IEditorService } from '../../../../services/editor/common/editorService.js';
import { IPathService } from '../../../../services/path/common/pathService.js';
import { IWebviewService } from '../../../webview/browser/webview.js';
import { WebviewInput } from '../../../webviewPanel/browser/webviewEditorInput.js';
import { IWebviewWorkbenchService } from '../../../webviewPanel/browser/webviewWorkbenchService.js';
import { AiCliOmpFocused } from '../../common/aiCli.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { IAiCliHostService } from '../../common/aiCliHostService.js';
import { AiCliChatAppearance, chatEditorHtml, chatEditorIcon, chatEditorMediaRoots, chatEditorUp, readWebviewState } from '../claudeUi/chatWebview.js';

/** View type of the OMP editors */
export const OMP_VIEW_TYPE = 'aiCli.omp';
/** Opens an OMP tab; argument `{ groupId?: number }` */
export const AI_CLI_NEW_OMP_COMMAND = 'aiCli.omp.new';
const OMP_TITLE = 'OMP';
/** A page that never reports its size: omp starts with this one */
const DEFAULT_SIZE = { cols: 100, rows: 30 };

export interface IOmpTabInfo {
	readonly id: string;
	readonly title: string;
	readonly userTitle?: boolean;
}

export interface IOmpTabStart {
	/** omp session to open again */
	readonly resume?: string;
	/** omp's title, or with `userTitle` the user's */
	readonly title?: string;
	readonly userTitle?: boolean;
	/** Editor group to open in (default: the active one) */
	readonly groupId?: number;
	/** Opened without being shown (omp starts once shown) */
	readonly inactive?: boolean;
}

export const IAiCliOmpTabs = createDecorator<IAiCliOmpTabs>('aiCliOmpTabs');

/** The OMP tabs: webview editors in the editor area */
export interface IAiCliOmpTabs {
	readonly _serviceBrand: undefined;
	/** Tabs opened, closed or renamed, or another tab came to front */
	readonly onDidChange: Event<void>;
	/** What the tabs' omp did (activity, state, exit) */
	readonly onDidOmpEvent: Event<IAiCliOmpEvent>;
	tabs(): readonly IOmpTabInfo[];
	readonly activeId: string | undefined;
	open(options?: IOmpTabStart): void;
	reveal(id: string): void;
	close(id: string): void;
	/** An empty title goes back to omp's */
	rename(id: string, title: string): void;
}

/** What an OMP editor keeps across reloads (its webview's state) */
export interface IOmpTabState {
	readonly id: string;
	/** omp session it is in: reopened when the editor is restored */
	readonly resume?: string;
	/** The title omp gave (shown after "OMP: ") */
	readonly ompTitle?: string;
	/** A title the user gave: omp's no longer replaces it */
	readonly userTitle?: string;
}

const optional = (value: unknown): string | undefined => typeof value === 'string' && value ? value : undefined;

/** An OMP editor's saved state (undefined when it has none or it is damaged) */
export function ompTabState(input: WebviewInput): IOmpTabState | undefined {
	const raw = readWebviewState(input);
	return raw && { id: raw.id as string, resume: optional(raw.resume), ompTitle: optional(raw.ompTitle), userTitle: optional(raw.userTitle) };
}

export function ompTabTitle(state: IOmpTabState): string {
	return state.userTitle || (state.ompTitle && state.ompTitle !== OMP_TITLE ? `${OMP_TITLE}: ${state.ompTitle}` : OMP_TITLE);
}

interface ITab {
	readonly input: WebviewInput;
	state: IOmpTabState;
	readonly store: DisposableStore;
	/** omp was asked to start for this page */
	started: boolean;
	/** Settles once what was sent to omp was sent: later messages wait for it */
	chain: Promise<unknown>;
	cols: number;
	rows: number;
	startTimer?: ReturnType<typeof setTimeout>;
}

/**
 * OMP tabs: each is a webview editor running the chat app on its `omp` page (see
 * claudeUi/chatWebview.ts), which draws the document omp (run by the AI CLI host, node/omp/)
 * describes over the Tern Surface Protocol.
 */
export class AiCliOmpTabs extends Disposable implements IAiCliOmpTabs {

	declare readonly _serviceBrand: undefined;

	private readonly attached = new Map<string, ITab>();
	private readonly _onDidChange = this._register(new Emitter<void>());
	readonly onDidChange: Event<void> = this._onDidChange.event;
	private readonly _onDidOmpEvent = this._register(new Emitter<IAiCliOmpEvent>());
	readonly onDidOmpEvent: Event<IAiCliOmpEvent> = this._onDidOmpEvent.event;
	private readonly hostListener = this._register(new MutableDisposable<DisposableStore>());
	private readonly focused: IContextKey<boolean>;
	private readonly appearance: AiCliChatAppearance;

	constructor(
		@IWebviewWorkbenchService private readonly webviewWorkbench: IWebviewWorkbenchService,
		@IWebviewService private readonly webviewService: IWebviewService,
		@IAiCliHostService private readonly hostService: IAiCliHostService,
		@ILogService private readonly logService: ILogService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IEditorService private readonly editorService: IEditorService,
		@IEditorGroupsService private readonly editorGroupsService: IEditorGroupsService,
		@IThemeService private readonly themeService: IThemeService,
		@IOpenerService private readonly openerService: IOpenerService,
		@INotificationService private readonly notificationService: INotificationService,
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@IPathService private readonly pathService: IPathService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
	) {
		super();
		this.focused = AiCliOmpFocused.bindTo(contextKeyService);
		this.appearance = this._register(instantiationService.createInstance(AiCliChatAppearance));
		this._register(this.appearance.onDidChange(() => void this.appearance.current().then(appearance => {
			for (const tab of this.attached.values()) {
				void tab.input.webview.postMessage({ type: 'appearance', appearance: appearance ?? null });
			}
		})));
		this._register(this.editorService.onDidActiveEditorChange(() => this._onDidChange.fire()));
		this._register(this.editorService.onDidCloseEditor(() => this._onDidChange.fire()));
		this._register(this.webviewWorkbench.registerResolver({
			canResolve: input => input.viewType === OMP_VIEW_TYPE,
			resolveWebview: async input => this.attach(input, ompTabState(input) ?? { id: generateUuid() }),
		}));
		this._register(this.themeService.onDidColorThemeChange(() => {
			if ([...this.attached.values()].some(tab => tab.started)) {
				void this.host(host => host.setOmpDark(this.dark()));
			}
		}));
		// A restarted host lost its omp processes: they start again
		this._register(this.hostService.onDidRestart(() => {
			this.hostListener.clear();
			for (const tab of this.attached.values()) {
				tab.started = false;
				tab.chain = Promise.resolve();
				this.start(tab);
			}
		}));
		this._register({
			dispose: () => {
				for (const tab of this.attached.values()) {
					clearTimeout(tab.startTimer);
					tab.store.dispose();
				}
				this.attached.clear();
				this.focused.reset();
			}
		});
	}

	tabs(): readonly IOmpTabInfo[] {
		return this.allTabs().map(({ state }) => ({ id: state.id, title: ompTabTitle(state), userTitle: !!state.userTitle }));
	}

	get activeId(): string | undefined {
		const active = this.editorService.activeEditor;
		return active instanceof WebviewInput ? this.allTabs().find(tab => tab.input === active)?.state.id : undefined;
	}

	/** The attached tabs, and the restored ones whose editor has not been shown yet */
	private allTabs(): { readonly input: WebviewInput; readonly state: IOmpTabState }[] {
		const tabs: { input: WebviewInput; state: IOmpTabState }[] = [...this.attached.values()];
		const known = new Set(tabs.map(tab => tab.input));
		for (const editor of this.editorService.editors) {
			if (editor instanceof WebviewInput && editor.viewType === OMP_VIEW_TYPE && !known.has(editor)) {
				const state = ompTabState(editor);
				if (state && !tabs.some(tab => tab.state.id === state.id)) {
					known.add(editor);
					tabs.push({ input: editor, state });
				}
			}
		}
		return tabs;
	}

	private find(id: string) {
		return this.allTabs().find(tab => tab.state.id === id);
	}

	open(options: IOmpTabStart = {}): void {
		const state: IOmpTabState = {
			id: generateUuid(),
			resume: options.resume || undefined,
			ompTitle: options.userTitle ? undefined : options.title || undefined,
			userTitle: options.userTitle ? options.title || undefined : undefined,
		};
		const title = ompTabTitle(state);
		const webview = this.webviewService.createWebviewOverlay({
			title,
			options: { retainContextWhenHidden: true },
			// claudeFrame.js re-dispatches the inner iframe's shortcuts (Ctrl+-, Ctrl+P…) as synthetic, untrusted keydowns
			contentOptions: { allowScripts: true, localResourceRoots: chatEditorMediaRoots(), forwardUntrustedKeypressEvents: true },
			extension: undefined,
		});
		const input = this.instantiationService.createInstance(WebviewInput, { viewType: OMP_VIEW_TYPE, name: title, providedId: undefined, iconPath: chatEditorIcon('omp') }, webview);
		this.attach(input, state);
		const group = options.groupId !== undefined && this.editorGroupsService.getGroup(options.groupId) ? options.groupId : ACTIVE_GROUP;
		void this.editorService.openEditor(input, { pinned: true, preserveFocus: !!options.inactive, inactive: !!options.inactive }, group);
	}

	reveal(id: string): void {
		const tab = this.find(id);
		if (tab) {
			this.webviewWorkbench.revealWebview(tab.input, tab.input.group ?? ACTIVE_GROUP, false);
		}
	}

	close(id: string): void {
		const tab = this.find(id);
		if (tab) {
			void this.editorService.closeEditors(this.editorService.findEditors(tab.input));
		}
	}

	rename(id: string, title: string): void {
		const tab = this.find(id);
		if (!tab) {
			return;
		}
		const state = { ...tab.state, userTitle: title.trim() || undefined };
		const attached = this.attached.get(id);
		if (attached) {
			this.update(attached, state);
		} else {
			tab.input.webview.state = JSON.stringify(state);
			tab.input.setWebviewTitle(ompTabTitle(state));
			this._onDidChange.fire();
		}
	}

	private attach(input: WebviewInput, state: IOmpTabState): void {
		const previous = this.attached.get(state.id);
		if (previous) {
			clearTimeout(previous.startTimer);
			previous.store.dispose();
		}
		const store = new DisposableStore();
		const tab: ITab = { input, state, store, started: false, chain: Promise.resolve(), ...DEFAULT_SIZE };
		this.attached.set(state.id, tab);
		input.iconPath = chatEditorIcon('omp');
		this.update(tab, state);
		store.add(input.webview.onMessage(({ message }) => {
			const up = chatEditorUp(message);
			switch (up?.type) {
				case 'resize':
					this.resize(tab, up.cols, up.rows);
					return;
				case 'focus':
					this.focused.set(up.focused);
					return;
				case 'frame':
					this.onPageMessage(tab, up.message);
					return;
			}
		}));
		store.add(input.onWillDispose(() => this.detach(tab)));
		input.webview.setHtml(chatEditorHtml({ id: state.id, page: 'omp' }, undefined));
		void this.appearance.current().then(appearance => {
			if (appearance && this.attached.get(state.id) === tab) {
				void input.webview.postMessage({ type: 'appearance', appearance });
			}
		});
		this.listenToHost().catch(error => this.logService.error('[aiCli] OMP tabs: no AI CLI host', error));
	}

	private detach(tab: ITab): void {
		const id = tab.state.id;
		if (this.attached.get(id) !== tab) {
			return;
		}
		clearTimeout(tab.startTimer);
		tab.store.dispose();
		this.attached.delete(id);
		this.focused.set(false);
		this._onDidChange.fire();
		// After what was sent before (a restart must not outlive the tab)
		void tab.chain.then(() => this.host(host => host.closeOmp(id)));
	}

	/** A message of the app's OMP page (ai-cli-ui/src/omp/bridge.ts) */
	private onPageMessage(tab: ITab, message: unknown): void {
		const up = message as { type?: unknown; focused?: unknown; href?: unknown } | undefined;
		switch (up?.type) {
			case 'hello':
				// A page loaded (again): omp starts, or sends its document again, once the page is sized
				tab.started = false;
				clearTimeout(tab.startTimer);
				tab.startTimer = setTimeout(() => this.start(tab), 1000);
				return;
			case 'focus':
				this.focused.set(!!up.focused);
				return;
			case 'open':
				void this.openLink(typeof up.href === 'string' ? up.href : '');
				return;
			case 'restart':
				if (tab.started) {
					this.toOmp(tab, { type: 'restart' });
				} else {
					this.start(tab);
				}
				return;
			case 'input':
			case 'tspEvent':
			case 'image':
			case 'file':
			case 'pasteClipboard':
			case 'dropFiles':
				this.toOmp(tab, message as IAiCliOmpUp);
				return;
		}
	}

	private resize(tab: ITab, cols: number, rows: number): void {
		tab.cols = Math.max(1, cols | 0);
		tab.rows = Math.max(1, rows | 0);
		if (tab.started) {
			this.toOmp(tab, { type: 'resize', cols: tab.cols, rows: tab.rows });
		} else {
			this.start(tab);
		}
	}

	/** A message for a tab's omp, after its start */
	private toOmp(tab: ITab, message: IAiCliOmpUp): void {
		tab.chain = tab.chain.then(() => this.host(host => host.sendOmpMessage(tab.state.id, message)));
	}

	private start(tab: ITab): void {
		clearTimeout(tab.startTimer);
		tab.startTimer = undefined;
		if (tab.started || this.attached.get(tab.state.id) !== tab) {
			return;
		}
		tab.started = true;
		// The size it starts with: later ones follow as resizes
		const { cols, rows } = tab;
		const started = tab.chain.then(() => this.host(async host => {
			await this.listenToHost();
			await host.startOmp({
				id: tab.state.id,
				cwd: this.cwd(),
				cols,
				rows,
				resume: tab.state.resume,
				dark: this.dark(),
				cliPath: this.configurationService.getValue<string>(AiCliSetting.OmpCliPath) || undefined,
			});
		}));
		tab.chain = started;
		void started.then(ok => {
			if (!ok) {
				tab.started = false;
			}
		});
	}

	private async listenToHost(): Promise<void> {
		if (this.hostListener.value) {
			return;
		}
		const host = await this.hostService.host();
		if (this.hostListener.value || this._store.isDisposed) {
			return;
		}
		const store = new DisposableStore();
		store.add(host.onOmpEvent(event => this.onOmpEvent(event)));
		this.hostListener.value = store;
	}

	private onOmpEvent(event: IAiCliOmpEvent): void {
		const tab = this.attached.get(event.id);
		if (!tab) {
			return;
		}
		switch (event.kind) {
			case 'tsp':
				void tab.input.webview.postMessage({ type: 'post', payload: { type: 'omp', msg: event.msg } });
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

	private update(tab: ITab, state: IOmpTabState): void {
		tab.state = state;
		tab.input.webview.state = JSON.stringify(state);
		const title = ompTabTitle(state);
		if (tab.input.getName() !== title) {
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

	/** The first workspace folder, else the home folder */
	private cwd(): string {
		const folder = this.workspaceService.getWorkspace().folders[0];
		return folder?.uri.scheme === 'file' ? folder.uri.fsPath : this.pathService.resolvedUserHome?.fsPath ?? '/';
	}

	private dark(): boolean {
		return isDark(this.themeService.getColorTheme().type);
	}

	/** Runs `run` on the host; false when it failed (logged) */
	private async host(run: (host: IAiCliHost) => Promise<unknown>): Promise<boolean> {
		try {
			await run(await this.hostService.host());
			return true;
		} catch (error) {
			this.logService.error('[aiCli] OMP tab', error);
			return false;
		}
	}
}
