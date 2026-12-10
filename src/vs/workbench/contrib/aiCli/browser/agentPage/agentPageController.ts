/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { isAbsolute, join } from '../../../../../base/common/path.js';
import { joinPath } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize } from '../../../../../nls.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IContextKey, IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IOpenerService } from '../../../../../platform/opener/common/opener.js';
import { IQuickInputService } from '../../../../../platform/quickinput/common/quickInput.js';
import { IStorageService } from '../../../../../platform/storage/common/storage.js';
import { ColorScheme } from '../../../../../platform/theme/common/theme.js';
import { IThemeService } from '../../../../../platform/theme/common/themeService.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { AGENT_CLIS } from '../../../../../platform/aiCli/common/agentClis.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { IHostService } from '../../../../services/host/browser/host.js';
import { IWorkbenchLayoutService, Parts } from '../../../../services/layout/browser/layoutService.js';
import { IWebview } from '../../../webview/browser/webview.js';
import { AiCliOmpFocused } from '../../common/aiCli.js';
import { IAiCliHostService } from '../../common/aiCliHostService.js';
import { IAiCliAgentModeService } from '../agentMode/agentModeService.js';
import { IAiCliClaudeChats } from '../claudeUi/claudeChats.js';
import { IAiCliOmpTabs } from '../omp/ompTabs.js';
import { AgentPageFeatures } from './agentPageFeatures.js';
import { AgentPageSettings } from './agentPageSettings.js';
import { AgentLayoutNode, IAiCliAgentTabs } from './agentTabs.js';
import { agentMediaRoot, agentUiWebview, IAgentUiModule } from './agentUi.js';

/** Where a page is shown: the "AI CLI" side view, or the Agent panel (an editor) in Agent mode */
export interface IAgentPageTarget {
	readonly kind: 'view' | 'panel';
	readonly webview: IWebview;
	/** The panel's title follows the active tab (the side view keeps its name) */
	setTitle?(title: string): void;
}

/** The theme Monaco runs with in the page (diff preview, file tabs) */
export function monacoTheme(themeService: IThemeService): string {
	switch (themeService.getColorTheme().type) {
		case ColorScheme.LIGHT: return 'vs';
		case ColorScheme.HIGH_CONTRAST_DARK: return 'hc-black';
		case ColorScheme.HIGH_CONTRAST_LIGHT: return 'hc-light';
		default: return 'vs-dark';
	}
}

type Msg = Record<string, unknown> & { type?: unknown };

const str = (v: unknown): string => typeof v === 'string' ? v : '';
const num = (v: unknown): number => typeof v === 'number' && Number.isFinite(v) ? v : 0;

/**
 * Drives one Agent page (the extension's TerminalPanelProvider): builds its HTML from the
 * extension's code (agentUi.js), forwards the tabs' output to it and answers its messages.
 */
export class AgentPageController extends Disposable {

	/** Tab messages held back while a rebuilt page waits for its `restoreSessions` snapshot */
	private restoreQueue: unknown[] | undefined;
	private readonly settings: AgentPageSettings;
	/** Sessions menu, Pending Files, file tabs, diff and file previews */
	private readonly features: AgentPageFeatures;
	private lastTerminalFocused = false;
	private windowBlurredAt = 0;
	private blurTimer: ReturnType<typeof setTimeout> | undefined;
	private focusWhenReady = false;
	private readonly ompFocused: IContextKey<boolean>;

	constructor(
		private readonly target: IAgentPageTarget,
		private readonly ui: IAgentUiModule,
		@IAiCliAgentTabs private readonly tabs: IAiCliAgentTabs,
		@IAiCliHostService private readonly hostService: IAiCliHostService,
		@IAiCliAgentModeService private readonly agentModeService: IAiCliAgentModeService,
		@IStorageService storageService: IStorageService,
		@IConfigurationService configurationService: IConfigurationService,
		@IHostService private readonly hostWindowService: IHostService,
		@IWorkbenchLayoutService private readonly layoutService: IWorkbenchLayoutService,
		@IQuickInputService private readonly quickInputService: IQuickInputService,
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@IThemeService private readonly themeService: IThemeService,
		@ILogService private readonly logService: ILogService,
		@IOpenerService private readonly openerService: IOpenerService,
		@IEditorService private readonly editorService: IEditorService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IInstantiationService instantiationService: IInstantiationService,
		@IAiCliClaudeChats private readonly claudeChats: IAiCliClaudeChats,
		@IAiCliOmpTabs private readonly ompTabs: IAiCliOmpTabs,
	) {
		super();
		this.settings = new AgentPageSettings(ui, storageService, configurationService);
		this.features = this._register(instantiationService.createInstance(AgentPageFeatures, target.kind, ui, (msg: unknown) => this.post(msg), () => this.monacoTheme));
		this.ompFocused = AiCliOmpFocused.bindTo(contextKeyService);
		this._register({ dispose: () => this.ompFocused.reset() });

		this._register(tabs.onCreated(e => this.postSession({ type: 'sessionCreated', ...e })));
		this._register(tabs.onClosed(id => this.postSession({ type: 'sessionClosed', id })));
		this._register(tabs.onData(({ id, data }) => this.postSession({ type: 'data', id, data })));
		this._register(tabs.onExit(({ id, code }) => this.postSession({ type: 'exit', id, code })));
		this._register(tabs.onError(({ id, message }) => this.postSession({ type: 'error', id, message })));
		this._register(tabs.onTitle(({ id, title, user }) => this.postSession({ type: 'sessionTitleChanged', id, title, user: user ?? '' })));
		this._register(tabs.onActivate(id => this.postSession({ type: 'activateSession', id })));
		this._register(tabs.onClaudeUi(({ id, payload }) => this.postSession({ type: 'claudeUi', id, payload })));
		this._register(tabs.onTsp(({ id, msg }) => this.postSession({ type: 'tsp', id, msg })));
		this._register(agentModeService.onDidChange(() => this.postAgentModeState()));
		this._register(configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration('aiCli.agentMode.style')) {
				this.postAgentModeState();
			}
		}));
		this._register(hostWindowService.onDidChangeFocus(focused => {
			if (!focused) {
				this.windowBlurredAt = Date.now();
			}
		}));
		this._register({ dispose: () => clearTimeout(this.blurTimer) });

		const workspaceRoots = this.workspaceService.getWorkspace().folders.map(folder => folder.uri);
		target.webview.contentOptions = {
			allowScripts: true,
			// The page's assets, core's Claude chat bundle (its chat tabs), and the workspace (file previews)
			localResourceRoots: [agentMediaRoot(), joinPath(agentMediaRoot(), '..', 'claude-ui'), ...workspaceRoots],
		};
		this._register(target.webview.onMessage(e => this.onMessage(e.message)));
		target.webview.setHtml(ui.buildTerminalHtml({ webview: agentUiWebview, extensionUri: agentMediaRoot() }));
	}

	/** Whether the terminal had focus before the window lost it (to give it back on return) */
	wasTerminalFocused(): boolean {
		return this.lastTerminalFocused;
	}

	focusTerminal(): void {
		this.focusWhenReady = true;
		this.post({ type: 'focusTerminal' });
	}

	/** Puts the cursor back in xterm unless the page is busy (open overlay, input) */
	restoreTerminalFocus(): void {
		this.post({ type: 'focusTerminal', onlyIfIdle: true });
	}

	showIntroduce(): void {
		this.post({ type: 'openIntroduce' });
	}

	showSettings(): void {
		this.post({ type: 'openSettings' });
	}

	toggleDiffPreview(): void {
		this.features.toggleDiffPreview();
	}

	protected post(msg: unknown): void {
		void this.target.webview.postMessage(msg).catch(() => { /* the page went away */ });
	}

	/** Tab messages keep their order behind a pending `restoreSessions` snapshot */
	private postSession(msg: unknown): void {
		if (this.restoreQueue) {
			this.restoreQueue.push(msg);
			return;
		}
		this.post(msg);
	}

	private postAgentModeState(): void {
		this.post({ type: 'agentModeState', active: this.agentModeService.active, style: this.settings.agentModeStyle() });
	}

	private async restoreSessions(): Promise<void> {
		if (this.tabs.size === 0) {
			this.tabs.createTerminal(80, 24);
			return;
		}
		this.restoreQueue = [];
		try {
			const sessions = await this.tabs.snapshot();
			this.post({ type: 'restoreSessions', sessions, activeId: this.tabs.activeId, layout: this.tabs.layout });
		} finally {
			const queued = this.restoreQueue ?? [];
			this.restoreQueue = undefined;
			for (const msg of queued) {
				this.post(msg);
			}
		}
	}

	private onTerminalFocusState(focused: boolean): void {
		clearTimeout(this.blurTimer);
		if (focused) {
			this.lastTerminalFocused = true;
			return;
		}
		// A blur from alt-tab comes with the window losing focus; one from clicking elsewhere does not
		const blurredAt = Date.now();
		this.blurTimer = setTimeout(() => {
			this.lastTerminalFocused = Math.abs(this.windowBlurredAt - blurredAt) < 300;
		}, 300);
	}

	private async renameTab(id: string): Promise<void> {
		const current = this.tabs.titleOf(id);
		if (current === undefined) {
			return;
		}
		const title = await this.quickInputService.input({
			value: this.tabs.userTitleOf(id) ?? current,
			prompt: localize('aiCli.renameTab', "Tab name (empty to go back to the automatic name)"),
		});
		if (title !== undefined) {
			this.tabs.rename(id, title);
		}
	}

	private installFont(primary: string): void {
		const font = this.ui.findInstallableForPrimary(primary);
		if (!font) {
			this.post({ type: 'installError', primary, error: 'No installer registered for this font.' });
			return;
		}
		this.post({ type: 'installProgress', primary: font.primary, message: 'Starting…' });
		void (async () => {
			const host = await this.hostService.host();
			const progress = host.onFontInstallProgress(message => this.post({ type: 'installProgress', primary: font.primary, message }));
			try {
				const result = await host.installFont({ displayName: font.displayName, files: font.files });
				this.post({ type: 'installDone', primary: font.primary, targetDir: result.targetDir, restartRecommended: result.restartRecommended });
			} finally {
				progress.dispose();
			}
		})().catch(err => this.post({ type: 'installError', primary: font.primary, error: err instanceof Error ? err.message : String(err) }));
	}

	/** A link in an OMP tab: a web page, or a file (`path#L12`, relative to the workspace) */
	private async openOmpLink(href: string): Promise<void> {
		if (!href) {
			return;
		}
		if (/^https?:/i.test(href)) {
			await this.openerService.open(URI.parse(href), { openExternal: true });
			return;
		}
		const match = /^(.*?)(?:#L(\d+))?$/.exec(href);
		const target = match?.[1] ?? href;
		const folder = this.workspaceService.getWorkspace().folders[0];
		const uri = target.startsWith('file:') ? URI.parse(target) : isAbsolute(target) || !folder ? URI.file(target) : URI.file(join(folder.uri.fsPath, target));
		const line = match?.[2] ? Number(match[2]) : undefined;
		await this.editorService.openEditor({ resource: uri, options: { pinned: false, selection: line ? { startLineNumber: line, startColumn: 1 } : undefined } });
	}

	/** The page's features (agentPageFeatures.ts) */
	protected onOtherMessage(msg: Msg): void {
		if (this.features.handle(msg)) {
			return;
		}
		this.logService.trace(`[aiCli] Agent page: unhandled message ${String(msg.type)}`);
	}

	private onMessage(raw: unknown): void {
		if (!raw || typeof raw !== 'object') {
			return;
		}
		const msg = raw as Msg;
		switch (msg.type) {
			case 'ready':
				this.tabs.pageReset();
				void this.restoreSessions();
				this.postAgentModeState();
				this.features.onReady();
				if (this.focusWhenReady) {
					this.focusWhenReady = false;
					this.post({ type: 'focusTerminal' });
				}
				if (!this.settings.introduceSeen()) {
					this.post({ type: 'showIntroduce' });
				}
				return;
			case 'toggleAgentMode':
				void this.agentModeService.toggle();
				return;
			case 'createSession': {
				// Claude UI and OMP tabs are editors (CP14)
				if (msg.kind === 'claude') {
					this.claudeChats.open();
					return;
				}
				if (msg.kind === 'ompv') {
					this.ompTabs.open();
					return;
				}
				const agent = AGENT_CLIS.find(cli => cli.id === msg.agent);
				this.tabs.createTerminal(num(msg.cols), num(msg.rows), agent?.command);
				return;
			}
			case 'requestAgents':
				void this.hostService.host().then(host => host.findAgentClis()).then(found => {
					const installed = new Set(found.map(cli => cli.id));
					this.post({ type: 'agentAvailability', agents: AGENT_CLIS.map(cli => ({ id: cli.id, label: cli.label, installed: installed.has(cli.id) })) });
				}, err => this.logService.error('[aiCli] Agent page: could not look for agent CLIs', err));
				return;
			case 'input':
				this.tabs.write(str(msg.id), str(msg.data));
				return;
			case 'resize':
				this.tabs.resize(str(msg.id), num(msg.cols), num(msg.rows));
				return;
			case 'activeSession':
				this.tabs.activeId = str(msg.id) || undefined;
				return;
			case 'layout':
				this.tabs.layout = msg.layout as AgentLayoutNode | undefined;
				return;
			case 'restart':
				this.tabs.restart(str(msg.id));
				return;
			case 'closeSession':
			case 'closeTab':
				this.tabs.close(str(msg.id));
				return;
			case 'focusTab':
			case 'activateSessionTab':
				this.tabs.activate(str(msg.id));
				return;
			case 'renameTab':
				void this.renameTab(str(msg.id));
				return;
			case 'getSettings':
				this.post({ type: 'settings', settings: this.settings.payload() });
				return;
			case 'updateSettings':
				void this.settings.save(msg.settings).then(
					() => this.post({ type: 'settings', settings: this.settings.payload() }),
					err => this.logService.error('[aiCli] Agent page: settings not saved', err));
				return;
			case 'installFont':
				this.installFont(str(msg.primary));
				return;
			case 'reloadWindow':
				void this.hostWindowService.reload();
				return;
			case 'introduceSeen':
				this.settings.setIntroduceSeen();
				return;
			case 'terminalFocusState':
				this.onTerminalFocusState(!!msg.focused);
				return;
			case 'viewTooNarrow':
				// The page is under ~1/4 of the screen wide: close the side bar it sits in
				if (this.target.kind === 'view') {
					this.layoutService.setPartHidden(true, Parts.AUXILIARYBAR_PART);
				}
				return;
			case 'claudeUi':
				this.tabs.sendClaudeUi(str(msg.id), msg.message);
				return;
			case 'tspEvent':
				if (msg.event && typeof msg.event === 'object') {
					this.tabs.sendOmp(str(msg.id), { type: 'tspEvent', event: msg.event as Record<string, unknown> });
				}
				return;
			case 'omp2Image':
				this.tabs.sendOmp(str(msg.id), { type: 'image', mime: str(msg.mime), data: str(msg.data) });
				return;
			case 'ompFile':
				this.tabs.sendOmp(str(msg.id), { type: 'file', name: str(msg.name), data: str(msg.data) });
				return;
			case 'ompPasteClipboard':
				this.tabs.sendOmp(str(msg.id), { type: 'pasteClipboard' });
				return;
			case 'ompDropFiles':
				if (Array.isArray(msg.paths)) {
					this.tabs.sendOmp(str(msg.id), { type: 'dropFiles', paths: msg.paths.map(String) });
				}
				return;
			case 'ompFocus':
				this.ompFocused.set(!!msg.focused);
				return;
			case 'ompOpen':
				void this.openOmpLink(str(msg.href));
				return;
			case 'sessionTitle':
				this.target.setTitle?.(str(msg.title).trim() || 'Agent Terminal');
				return;
			default:
				this.onOtherMessage(msg);
		}
	}

	protected get monacoTheme(): string {
		return monacoTheme(this.themeService);
	}
}
