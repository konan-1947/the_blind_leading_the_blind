/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { RunOnceScheduler } from '../../../../../base/common/async.js';
import { Disposable, DisposableStore, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { joinPath } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize, localize2 } from '../../../../../nls.js';
import { CommandsRegistry, ICommandService } from '../../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { SyncDescriptor } from '../../../../../platform/instantiation/common/descriptors.js';
import { ILabelService } from '../../../../../platform/label/common/label.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IQuickInputService } from '../../../../../platform/quickinput/common/quickInput.js';
import { Registry } from '../../../../../platform/registry/common/platform.js';
import { IWorkspaceContextService, WorkbenchState } from '../../../../../platform/workspace/common/workspace.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { Extensions as ViewExtensions, IViewsRegistry } from '../../../../common/views.js';
import { WebviewViewPane } from '../../../webviewView/browser/webviewViewPane.js';
import { IWebviewViewService, WebviewView } from '../../../webviewView/browser/webviewViewService.js';
import { AiCliAgentModeActive } from '../../common/aiCli.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { UNKNOWN_SESSION } from '../../common/attributionLedger.js';
import { ACCEPT_ALL_CHANGES_COMMAND_ID } from '../agentMode/agentModeActions.js';
import { IAiCliAgentModeService } from '../agentMode/agentModeService.js';
import { IAiCliDiffEditorService } from '../diff/aiCliDiffEditorService.js';
import { IAiCliDiffService } from '../diff/aiCliDiffService.js';
import { IAiCliSessionsService } from '../sessions/aiCliCoreSessions.js';
import { ISessionRow } from '../sessions/sessionMonitor.js';
import { AgentLayoutNode, IAiCliAgentTabs } from './agentTabs.js';
import { agentMediaRoot, agentUiWebview, IAgentUiModule, IAgentUiPendingFile, loadAgentUi } from './agentUi.js';
import { aiCliViewContainer } from './agentViewContainer.js';

/** The PENDING FILES view (the extension's `ai-cli-diff-view.agentChanges`), shown in Agent mode */
export const AI_CLI_AGENT_CHANGES_VIEW_ID = 'aiCli.agentChanges';

/** Internal: shows a page ('changes' or 'sessions') of the PENDING FILES view */
export const AGENT_CHANGES_SHOW_PAGE_COMMAND = '_aiCli.agentChanges.showPage';

export function registerAgentChangesView(): void {
	Registry.as<IViewsRegistry>(ViewExtensions.ViewsRegistry).registerViews([{
		id: AI_CLI_AGENT_CHANGES_VIEW_ID,
		name: localize2('aiCli.agentChangesView', "PENDING FILES"),
		ctorDescriptor: new SyncDescriptor(WebviewViewPane),
		when: AiCliAgentModeActive,
		canToggleVisibility: false,
		canMoveView: true,
		order: 0,
	}], aiCliViewContainer());
}

// Custom AI CLI Diff View icon set: 24 grid, 20 live area, round caps/joins.
// 18px with stroke-width 2.4 renders a ~1.8px stroke at this size.
const ICON_ATTRS = 'viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
// Terminal screen with a prompt chevron and a solid block cursor.
const ICON_TERMINAL = `<svg class="btn-icon" ${ICON_ATTRS}><rect x="3" y="4" width="18" height="16" rx="4"/><path d="M7 9l3 3-3 3"/><rect x="12.5" y="12.5" width="4" height="3.5" rx="1" fill="currentColor" stroke="none"/></svg>`;
const ICON_INFO = `<svg ${ICON_ATTRS}><circle cx="12" cy="12" r="8.75"/><path d="M12 11v5.5"/><path d="M12 7.5h.01"/></svg>`;
// Three dots and lines: the agent sessions list.
const ICON_SESSIONS = `<svg ${ICON_ATTRS}><circle cx="5.5" cy="6.5" r="1.6"/><circle cx="5.5" cy="12" r="1.6"/><circle cx="5.5" cy="17.5" r="1.6"/><path d="M10 6.5h10M10 12h10M10 17.5h6"/></svg>`;
// Two sliders instead of a generic gear.
const ICON_SETTINGS = `<svg ${ICON_ATTRS}><path d="M4 8h16M4 16h16"/><circle cx="9" cy="8" r="2.5"/><circle cx="15" cy="16" r="2.5"/></svg>`;

/** A row of the Sessions page as the extension's `renderSessionList` reads it (its `SessionRow`) */
export interface IAgentSessionListRow {
	key: string;
	tabId?: string;
	kind: string;
	label: string;
	state: string;
	since: number;
	activity: string;
	subagents: string[];
	history: string[];
	parentKey?: string;
	waitsFor?: string[];
	subSessions?: string[];
	files?: number;
	fileList?: IAgentUiPendingFile[];
	additions?: number;
	deletions?: number;
}

function tabOrder(node: AgentLayoutNode | undefined, out: string[] = []): string[] {
	if (!node) {
		return out;
	}
	if (node.type === 'group') {
		out.push(...node.tabs);
	} else {
		node.children.forEach(child => tabOrder(child, out));
	}
	return out;
}

/**
 * The extension's `buildSessionRows`: the Sessions rows with the pending files each session
 * wrote, in tab strip order (the split layout's groups, left to right), sessions outside the
 * page last, and sub sessions right under their parent.
 */
export function buildSessionListRows(
	sessions: readonly ISessionRow[],
	metadata: readonly IAgentUiPendingFile[],
	sessionsOf: (filePath: string) => readonly string[],
	layout: AgentLayoutNode | undefined,
	waitsFor?: (key: string) => readonly string[],
): IAgentSessionListRow[] {
	const rows: IAgentSessionListRow[] = sessions.map(row => ({ ...row, subagents: [...row.subagents], history: [...row.history] }));
	const byKey = new Map<string, { files: number; additions: number; deletions: number; fileList: IAgentUiPendingFile[] }>();
	for (const file of metadata) {
		for (const key of new Set(sessionsOf(file.filePath))) {
			const sum = byKey.get(key) ?? { files: 0, additions: 0, deletions: 0, fileList: [] };
			sum.files++;
			sum.additions += file.additions;
			sum.deletions += file.deletions;
			sum.fileList.push(file);
			byKey.set(key, sum);
		}
	}
	for (const row of rows) {
		Object.assign(row, byKey.get(row.key) ?? { files: 0, additions: 0, deletions: 0, fileList: [] });
		const waits = row.tabId && waitsFor ? waitsFor(row.key) : [];
		if (waits.length) {
			row.waitsFor = [...waits];
		}
	}
	const order = new Map(tabOrder(layout).map((id, i) => [id, i]));
	const pos = (row: IAgentSessionListRow): number => row.tabId !== undefined && order.has(row.tabId) ? order.get(row.tabId)! : Infinity;
	const sorted = rows
		.map((row, i) => ({ row, i }))
		.sort((a, b) => (pos(a.row) - pos(b.row)) || (a.i - b.i))
		.map(({ row }) => row);
	return nestSubSessions(sorted);
}

function nestSubSessions(rows: IAgentSessionListRow[]): IAgentSessionListRow[] {
	const keys = new Set(rows.map(row => row.key));
	const children = new Map<string, IAgentSessionListRow[]>();
	for (const row of rows) {
		if (row.parentKey && keys.has(row.parentKey)) {
			const list = children.get(row.parentKey) ?? [];
			list.push(row);
			children.set(row.parentKey, list);
		} else {
			row.parentKey = undefined;
		}
	}
	const out: IAgentSessionListRow[] = [];
	for (const row of rows) {
		if (row.parentKey) {
			continue;
		}
		out.push(row);
		const kids = children.get(row.key) ?? [];
		row.subSessions = kids.filter(k => k.state === 'working' || k.state === 'needs').map(k => k.label.replace(/^\u21b3\s*/, ''));
		out.push(...kids);
	}
	return out;
}

/** Pending files grouped by the session that wrote them (Watch), in Sessions order, "Unknown session" last */
export function groupPendingBySession(
	metadata: readonly IAgentUiPendingFile[],
	sessionsOf: (filePath: string) => readonly string[],
	sessions: readonly { readonly key: string; readonly label: string }[],
): { key: string; label: string; files: IAgentUiPendingFile[] }[] {
	const groups = new Map(sessions.map(row => [row.key, { key: row.key, label: row.label, files: [] as IAgentUiPendingFile[] }]));
	const unknown = { key: UNKNOWN_SESSION, label: 'Unknown session', files: [] as IAgentUiPendingFile[] };
	for (const file of metadata) {
		let placed = false;
		for (const key of new Set(sessionsOf(file.filePath))) {
			const group = groups.get(key);
			if (group) {
				group.files.push(file);
				placed = true;
			}
		}
		if (!placed) {
			unknown.files.push(file);
		}
	}
	return [...groups.values(), unknown].filter(g => g.files.length > 0);
}

type Msg = Record<string, unknown> & { type?: unknown };

const str = (v: unknown): string => typeof v === 'string' ? v : '';

/**
 * Agent mode's PENDING FILES view (the extension's `AgentChangesPanel`): the pending files with
 * their diff stats, or the Sessions list, with the Agent panel's buttons in its header and the
 * cat and "Accept All Changes" in its footer. Its HTML is the extension's.
 */
export class AiCliAgentChangesView extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.agentChangesView';

	private view: WebviewView | undefined;
	private ui: IAgentUiModule | undefined;
	private readonly viewStore = this._register(new MutableDisposable<DisposableStore>());
	private active = false;
	private previewOpen = false;
	private activeFilePath: string | undefined;
	private metadata: IAgentUiPendingFile[] = [];
	private generation = 0;
	/** 'sessions': the view lists the agent sessions instead of the pending files */
	private page: 'changes' | 'sessions' = 'changes';
	/** The page the HTML was last built for (a sessions refresh then only posts the list) */
	private shownPage: 'changes' | 'sessions' | undefined;
	/** Something outside the list changed (header buttons, footer): rebuild the whole page */
	private headerDirty = true;
	private footerWatch = false;
	private readonly refreshSoon: RunOnceScheduler;
	private firstScheduledAt = 0;

	constructor(
		@IWebviewViewService webviewViewService: IWebviewViewService,
		@IAiCliAgentModeService private readonly agentModeService: IAiCliAgentModeService,
		@IAiCliDiffService private readonly diffService: IAiCliDiffService,
		@IAiCliDiffEditorService private readonly diffEditorService: IAiCliDiffEditorService,
		@IAiCliSessionsService private readonly sessionsService: IAiCliSessionsService,
		@IAiCliAgentTabs private readonly agentTabs: IAiCliAgentTabs,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@ICommandService private readonly commandService: ICommandService,
		@IQuickInputService private readonly quickInputService: IQuickInputService,
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@ILabelService private readonly labelService: ILabelService,
		@ILogService logService: ILogService,
	) {
		super();
		// The Agent area's Sessions and Pending buttons (agentArea/agentAreaActions.ts)
		this._register(CommandsRegistry.registerCommand(AGENT_CHANGES_SHOW_PAGE_COMMAND, (_accessor, page: unknown) => this.showPage(page === 'sessions' ? 'sessions' : 'changes')));
		this.refreshSoon = this._register(new RunOnceScheduler(() => {
			this.firstScheduledAt = 0;
			if (this.active) {
				void this.refresh();
			}
		}, 100));

		this._register(webviewViewService.register(AI_CLI_AGENT_CHANGES_VIEW_ID, {
			resolve: async webviewView => {
				try {
					this.ui ??= await loadAgentUi(workspaceService);
				} catch (error) {
					logService.error('[aiCli] PENDING FILES: could not load its UI (run `npm run compile-ai-cli-ui`)', error);
					return;
				}
				this.attach(webviewView);
			},
		}));

		// A burst of agent writes fires these once or twice per file: refresh once per burst
		this._register(diffService.onDidChangeDiffs(() => this.scheduleRefresh()));
		this._register(diffService.onDidChangeAttribution(() => this.scheduleRefresh()));
		this._register(sessionsService.onDidChange(() => this.scheduleRefresh()));
		this._register(agentTabs.onActiveChanged(() => this.scheduleRefresh()));
		this._register(agentModeService.onDidChange(active => this.setAgentMode(active)));
		this._register(agentModeService.onDidChangePreviewActiveFile(file => this.setActiveFile(file)));
		this._register(agentModeService.onDidChangePreviewVisibility(open => this.setPreviewOpen(open)));
		this._register(configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(AiCliSetting.AgentModeStyle)) {
				this.resetPageForStyle();
				this.scheduleRefresh();
			}
		}));
		this.setAgentMode(agentModeService.active);
	}

	private isWatch(): boolean {
		return this.agentModeService.active && this.agentModeService.style === 'watch';
	}

	private attach(webviewView: WebviewView): void {
		const store = new DisposableStore();
		this.viewStore.value = store;
		this.view = webviewView;
		this.headerDirty = true;
		this.shownPage = undefined;
		// The view's title row shows the project, not a fixed "Pending files"
		webviewView.title = this.workspaceService.getWorkbenchState() === WorkbenchState.EMPTY
			? 'Pending files'
			: this.labelService.getWorkspaceLabel(this.workspaceService.getWorkspace());
		webviewView.webview.contentOptions = {
			allowScripts: true,
			localResourceRoots: [joinPath(agentMediaRoot(), 'media')],
		};
		store.add(webviewView.webview.onMessage(e => this.onMessage(e.message)));
		// Leaving Agent mode hides this view through its `when` clause, which disposes it
		store.add(webviewView.onDispose(() => {
			if (this.view === webviewView) {
				this.view = undefined;
				this.viewStore.clear();
			}
		}));
		void this.refresh();
	}

	private onMessage(raw: unknown): void {
		if (!raw || typeof raw !== 'object') {
			return;
		}
		const msg = raw as Msg;
		switch (msg.type) {
			case 'open':
			case 'openFile':
				if (str(msg.path)) {
					this.openPendingFile(URI.file(str(msg.path)));
				}
				return;
			case 'seenSession':
			case 'markSessionSeen':
				if (str(msg.key)) {
					this.diffService.markSeen(this.diffService.pendingFilesOf(str(msg.key)));
				}
				return;
			case 'focusTab':
				this.focusTab(str(msg.id));
				return;
			case 'renameTab':
				void this.renameTab(str(msg.id));
				return;
			case 'closeTab':
				if (this.agentTabs.has(str(msg.id))) {
					this.agentTabs.close(str(msg.id));
				} else if (str(msg.id)) {
					this.sessionsService.close(str(msg.id));
				}
				return;
			case 'sendTabResult':
				if (str(msg.from) && str(msg.to)) {
					this.sessionsService.sendResult(str(msg.from), str(msg.to));
				}
				return;
			case 'waitTab':
				if (str(msg.source) && str(msg.target)) {
					this.sessionsService.wait(str(msg.source), str(msg.target));
				}
				return;
			case 'unwaitTab':
				if (str(msg.source) && str(msg.target)) {
					this.sessionsService.unwait(str(msg.source), str(msg.target));
				}
				return;
			case 'openSessionFiles':
				void this.openSessionFiles(str(msg.key));
				return;
			case 'acceptAllChanges':
				void this.commandService.executeCommand(ACCEPT_ALL_CHANGES_COMMAND_ID);
				return;
			case 'action':
				switch (msg.action) {
					case 'toggleDiff':
						this.agentModeService.toggleDiffPreview();
						return;
					case 'showIntroduce':
						this.agentModeService.showIntroduce();
						return;
					case 'showSettings':
						this.agentModeService.showSettings();
						return;
					case 'showSessions':
						this.page = this.page === 'sessions' ? 'changes' : 'sessions';
						this.headerDirty = true;
						this.render();
						return;
					case 'toggleAgentMode':
						void this.agentModeService.toggle();
						return;
				}
				return;
		}
	}

	/** A pending file clicked: inside the Agent panel (and selected in Explorer when asked), else its diff */
	private openPendingFile(file: URI): void {
		if (this.agentModeService.active) {
			const opened = this.agentModeService.openPendingFileInAgent(file);
			if (opened && this.configurationService.getValue<boolean>(AiCliSetting.RevealInExplorer)) {
				// Explorer only follows the active text editor, which Agent mode hides: select the file
				// there, then give the focus back to the agent
				void this.commandService.executeCommand('revealInExplorer', file).then(
					() => this.agentModeService.revealPanel(false),
					() => { /* outside the workspace: best effort */ });
			}
			return;
		}
		void this.diffEditorService.openDiff(file);
	}

	/** Line 3 of a Sessions row: what that session changed (file tabs in Watch, diffs otherwise) */
	private async openSessionFiles(key: string): Promise<void> {
		for (const file of this.diffService.pendingFilesOf(key).slice(0, 10)) {
			if (!this.agentModeService.openFileInAgent(file)) {
				await this.diffEditorService.openDiff(file);
			}
		}
	}

	private focusTab(id: string): void {
		if (!id) {
			return;
		}
		if (this.agentTabs.has(id)) {
			this.agentTabs.activate(id);
			this.agentModeService.revealPanel(false);
		} else {
			this.sessionsService.reveal(id);
		}
	}

	private async renameTab(id: string): Promise<void> {
		const current = this.agentTabs.titleOf(id) ?? this.sessionsService.rows().find(row => row.key === id)?.label;
		if (current === undefined) {
			return;
		}
		const title = await this.quickInputService.input({
			value: this.agentTabs.userTitleOf(id) ?? current,
			prompt: localize('aiCli.renameTab', "Tab name (empty to go back to the automatic name)"),
		});
		if (title === undefined) {
			return;
		}
		if (this.agentTabs.has(id)) {
			this.agentTabs.rename(id, title);
		} else {
			this.sessionsService.rename(id, title);
		}
	}

	/** Coalesced, but no later than 500 ms after the first call (an agent writing hundreds of files still refreshes) */
	private scheduleRefresh(): void {
		if (!this.active) {
			return;
		}
		const now = Date.now();
		if (!this.refreshSoon.isScheduled()) {
			this.firstScheduledAt = now;
		}
		this.refreshSoon.schedule(Math.max(0, Math.min(100, this.firstScheduledAt + 500 - now)));
	}

	/** Watch opens on the Sessions page, Review on the pending files (entering Agent mode, changing the style) */
	private resetPageForStyle(): void {
		const page = this.agentModeService.style === 'watch' ? 'sessions' : 'changes';
		if (page === this.page) {
			return;
		}
		this.page = page;
		this.headerDirty = true;
		this.scheduleRefresh();
	}

	private setAgentMode(active: boolean): void {
		this.active = active;
		this.headerDirty = true;
		if (!active) {
			this.previewOpen = false;
			this.activeFilePath = undefined;
			this.metadata = [];
			this.render();
			return;
		}
		this.resetPageForStyle();
		void this.refresh();
	}

	private setActiveFile(filePath: string | undefined): void {
		this.activeFilePath = filePath;
		this.render();
	}

	private setPreviewOpen(open: boolean): void {
		this.previewOpen = open;
		this.headerDirty = true;
		this.render();
	}

	private async refresh(): Promise<void> {
		const generation = ++this.generation;
		const stats = this.active ? await this.diffService.getStats() : [];
		if (generation !== this.generation) {
			return;
		}
		this.metadata = stats.map(s => ({ filePath: s.file.fsPath, additions: s.additions, deletions: s.deletions, hunks: s.hunks }));
		if (this.activeFilePath && this.ui && !this.metadata.some(file => this.ui!.isSameFile(file.filePath, this.activeFilePath))) {
			this.activeFilePath = undefined;
		}
		this.render();
	}

	private sessionsOf = (filePath: string): string[] => this.diffService.sessionsOf(URI.file(filePath));

	private iconBase(): string {
		return agentUiWebview.asWebviewUri(joinPath(agentMediaRoot(), 'media', 'file-icons')).toString() + '/';
	}

	private sessionListHtml(ui: IAgentUiModule): string {
		const rows = buildSessionListRows(this.sessionsService.rows(), this.metadata, this.sessionsOf, this.agentTabs.layout, key => this.sessionsService.waitsFor(key));
		return ui.renderSessionList(rows, { watch: this.isWatch(), currentTabId: this.agentTabs.activeId, iconBase: this.iconBase() });
	}

	private showPage(page: 'changes' | 'sessions'): void {
		if (this.page !== page) {
			this.page = page;
			this.headerDirty = true;
			this.render();
		}
	}

	private render(): void {
		const ui = this.ui;
		// Watch has no accepting, only "seen": the footer says so
		const watchNow = this.isWatch();
		if (watchNow !== this.footerWatch) {
			this.footerWatch = watchNow;
			this.headerDirty = true;
		}
		if (!this.view || !ui) {
			return;
		}
		// Sessions page already up: swap the list in place, so scroll, focus and expanded rows stay
		if (this.page === 'sessions' && this.shownPage === 'sessions' && !this.headerDirty) {
			void this.view.webview.postMessage({ type: 'sessionList', html: this.sessionListHtml(ui) }).catch(() => { /* gone */ });
			return;
		}
		this.headerDirty = false;
		this.shownPage = this.page;
		this.view.webview.setHtml(this.buildHtml(ui));
	}

	private buildHtml(ui: IAgentUiModule): string {
		const media = joinPath(agentMediaRoot(), 'media');
		const asUri = (...segments: string[]) => agentUiWebview.asWebviewUri(joinPath(media, ...segments)).toString();
		const cspSource = agentUiWebview.cspSource;
		const iconBase = this.iconBase();
		const showSessions = this.page === 'sessions';
		const watch = this.footerWatch;
		const groups = showSessions || !this.isWatch() ? undefined : groupPendingBySession(this.metadata, this.sessionsOf, this.sessionsService.rows());
		const rows = groups
			? ui.renderPendingTreeGrouped(groups, this.activeFilePath, iconBase)
			: ui.renderPendingTree(this.metadata, this.activeFilePath, iconBase);
		const body = showSessions
			? `<div class="sessions-list" id="session-list">${this.sessionListHtml(ui)}</div>`
			: `<div class="pending-tree">${rows}</div>`;
		const toggleLabel = this.previewOpen ? 'Back to terminal' : 'View diff';
		const appIconBase = asUri('icons');
		const toggleIcon = this.previewOpen
			? ICON_TERMINAL
			: `<img class="btn-icon" src="${appIconBase}/view-diff.png" alt="" aria-hidden="true">`;
		const hasPending = this.metadata.length > 0;
		const catImg = asUri(hasPending ? 'meo_diff_wide.png' : 'meo_ngu_wide.png');
		const header = this.active ? `<header class="panel-header">
	<button class="view-diff" data-action="toggleDiff" title="${toggleLabel}" aria-label="${toggleLabel}">${toggleIcon}<span class="btn-label">${toggleLabel}</span></button>
	<button data-action="showSessions" class="${showSessions ? 'on' : ''}" title="${showSessions ? 'Back to pending files' : 'Sessions'}" aria-label="Sessions" aria-pressed="${showSessions}">${ICON_SESSIONS}</button>
	<button data-action="showIntroduce" title="Introduce" aria-label="Introduce">${ICON_INFO}</button>
	<button data-action="showSettings" title="Settings" aria-label="Settings">${ICON_SETTINGS}</button>
</header>` : '';
		return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${cspSource}; script-src 'unsafe-inline'; style-src 'unsafe-inline';">
<style>
${ui.SCROLLBAR_CSS}

	* { box-sizing: border-box; }
	html, body { height: 100%; }
	body { margin: 0; padding: 0; display: flex; flex-direction: column; overflow: hidden; color: var(--vscode-foreground); background: var(--vscode-sideBar-background); font: 12px var(--vscode-font-family); }
	.panel-header { flex: 0 0 auto; background: var(--vscode-sideBar-background); min-height: 38px; display: flex; align-items: center; gap: 4px; padding: 6px 8px; border-bottom: 1px solid var(--vscode-panel-border); }
	.panel-header button { min-width: 26px; height: 26px; padding: 0 6px; display: inline-flex; align-items: center; justify-content: center; color: var(--vscode-icon-foreground); background: transparent; border: 1px solid transparent; border-radius: 7px; cursor: pointer; font: inherit; font-size: 12px; line-height: 1; opacity: .75; white-space: nowrap; transition: background .12s, border-color .12s, opacity .12s; }
	.panel-header button:hover { background: var(--vscode-toolbar-hoverBackground); opacity: 1; }
	.panel-header button:active { transform: translateY(1px); }
	.panel-header button:focus-visible { outline: 1px solid var(--vscode-focusBorder, #007fd4); outline-offset: 1px; }
	.panel-header .view-diff { padding: 0 12px; color: var(--vscode-foreground); border-color: var(--vscode-panel-border, rgba(128,128,128,.4)); opacity: 1; }
	.panel-header .agent-mode { margin-left: auto; padding: 0 12px; color: var(--vscode-foreground); background: color-mix(in srgb, var(--vscode-button-background, #0e639c) 16%, transparent); border-color: color-mix(in srgb, var(--vscode-button-background, #0e639c) 50%, transparent); opacity: 1; }
	.panel-header .agent-mode:hover { background: color-mix(in srgb, var(--vscode-button-background, #0e639c) 30%, transparent); border-color: var(--vscode-button-background, #0e639c); }
	.panel-header .view-diff, .panel-header .agent-mode { gap: 6px; }
	.panel-header .btn-icon { display: block; flex: 0 0 auto; height: 16px; width: auto; }
	/* Narrow sidebar: labels no longer fit, so fall back to icon-only buttons. */
	@media (max-width: 380px) {
		.panel-header .view-diff,
		.panel-header .agent-mode { width: 26px; min-width: 26px; padding: 0; }
		.panel-header .btn-label { display: none; }
	}
	body > .pending-tree { flex: 1 1 auto; min-height: 0; overflow-x: hidden; overflow-y: auto; padding-bottom: 5px; }
	/* Thin rounded scrollbar instead of VS Code's 10px square default; the thumb brightens while the list is hovered. */
	body > .pending-tree::-webkit-scrollbar { width: 6px; height: 6px; }
	body > .pending-tree::-webkit-scrollbar-track { background: transparent; }
	body > .pending-tree::-webkit-scrollbar-thumb { background: transparent; border-radius: 3px; }
	body > .pending-tree:hover::-webkit-scrollbar-thumb { background: var(--vscode-scrollbarSlider-background, rgba(121,121,121,0.4)); }
	body > .pending-tree::-webkit-scrollbar-thumb:hover { background: var(--vscode-scrollbarSlider-hoverBackground, rgba(100,100,100,0.7)); }
	body > .pending-tree::-webkit-scrollbar-thumb:active { background: var(--vscode-scrollbarSlider-activeBackground, rgba(191,191,191,0.4)); }
	body > .pending-tree::-webkit-scrollbar-corner { background: transparent; }
	/* Fixed-height footer: the cat and Accept All stay put whether or not files are pending. */
	.pending-foot { flex: 0 0 auto; display: flex; flex-direction: column; gap: 8px; padding: 8px 12px 10px; border-top: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.25)); }
	.pending-cat { height: 84px; background: url('${catImg}') center / contain no-repeat; opacity: ${hasPending ? '0.65' : '1'}; pointer-events: none; }
	.pending-accept-all { height: 30px; padding: 0 12px; border-radius: 7px; cursor: pointer; font: inherit; font-size: 12px; color: var(--vscode-foreground); background: color-mix(in srgb, var(--vscode-button-background, #0e639c) 8%, transparent); border: 1px solid color-mix(in srgb, var(--vscode-foreground) 22%, transparent); transition: background .12s, border-color .12s; }
	.pending-accept-all:hover:not(:disabled) { background: color-mix(in srgb, var(--vscode-button-background, #0e639c) 18%, transparent); border-color: color-mix(in srgb, var(--vscode-button-background, #0e639c) 55%, transparent); }
	.pending-accept-all:active:not(:disabled) { opacity: .7; }
	.pending-accept-all:disabled { opacity: .45; cursor: default; }
	.pending-accept-all:focus-visible { outline: 1px solid var(--vscode-focusBorder, #007fd4); outline-offset: 1px; }
${ui.PENDING_TREE_CSS}
${ui.SESSION_LIST_CSS}
	.sessions-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding-bottom: 6px; --ss-bg: var(--vscode-sideBar-background); }
	.panel-header button.on { background: var(--vscode-toolbar-activeBackground, rgba(128,128,128,.28)); opacity: 1; }
</style>
</head>
<body>
${header}
${body}
<div class="pending-foot">
	<div class="pending-cat" aria-hidden="true"></div>
${watch ? '' : `  <button id="accept-all" class="pending-accept-all" type="button"${hasPending ? '' : ' disabled'}>Accept All Changes</button>`}
</div>
<script>${ui.SESSION_LIST_CLIENT}</script>
<script>
	const vscode = acquireVsCodeApi();
	document.querySelectorAll('[data-action]').forEach((el) => {
		el.addEventListener('click', () => vscode.postMessage({ type: 'action', action: el.dataset.action }));
	});
	document.getElementById('accept-all')?.addEventListener('click', () => vscode.postMessage({ type: 'acceptAllChanges' }));
	document.querySelectorAll('body > .pending-tree [data-folder-toggle]').forEach((el) => {
		el.addEventListener('click', () => el.parentElement.classList.toggle('collapsed'));
	});
	const sessionRoot = document.getElementById('session-list');
	if (sessionRoot) {
		const list = window.aiCliSessionList(sessionRoot, (m) => vscode.postMessage(m));
		window.addEventListener('message', (e) => { if (e.data && e.data.type === 'sessionList') list.set(e.data.html); });
	}
	document.querySelectorAll('body > .pending-tree [data-seen-session]').forEach((el) => {
		el.addEventListener('click', (e) => { e.stopPropagation(); vscode.postMessage({ type: 'seenSession', key: el.dataset.seenSession }); });
	});
	document.querySelectorAll('body > .pending-tree [data-path]').forEach((el) => {
		el.addEventListener('click', () => vscode.postMessage({ type: 'open', path: el.dataset.path }));
	});
</script>
</body>
</html>`;
	}
}
