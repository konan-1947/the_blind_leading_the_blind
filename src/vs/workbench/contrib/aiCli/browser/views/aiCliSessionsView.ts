/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/aiCliSessions.css';
import { $, append, clearNode } from '../../../../../base/browser/dom.js';
import { ActionBar } from '../../../../../base/browser/ui/actionbar/actionbar.js';
import { IMouseEvent } from '../../../../../base/browser/mouseEvent.js';
import { IListVirtualDelegate } from '../../../../../base/browser/ui/list/list.js';
import { ITreeElement, ITreeNode, ITreeRenderer } from '../../../../../base/browser/ui/tree/tree.js';
import { Action, Separator } from '../../../../../base/common/actions.js';
import { RunOnceScheduler } from '../../../../../base/common/async.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { fromNow } from '../../../../../base/common/date.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { localize } from '../../../../../nls.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '../../../../../platform/contextview/browser/contextView.js';
import { FileKind } from '../../../../../platform/files/common/files.js';
import { IHoverService } from '../../../../../platform/hover/browser/hover.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '../../../../../platform/keybinding/common/keybinding.js';
import { ILabelService } from '../../../../../platform/label/common/label.js';
import { WorkbenchObjectTree } from '../../../../../platform/list/browser/listService.js';
import { IOpenerService } from '../../../../../platform/opener/common/opener.js';
import { IQuickInputService } from '../../../../../platform/quickinput/common/quickInput.js';
import { IThemeService } from '../../../../../platform/theme/common/themeService.js';
import { DEFAULT_LABELS_CONTAINER, IResourceLabel, ResourceLabels } from '../../../../browser/labels.js';
import { IViewPaneOptions, ViewPane } from '../../../../browser/parts/views/viewPane.js';
import { IViewDescriptorService } from '../../../../common/views.js';
import { createFileIconThemableTreeContainerScope } from '../../../files/browser/views/explorerView.js';
import { AiCliAgentModeActive } from '../../common/aiCli.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { ISessionTreeNode, sessionTree } from '../../common/sessionTree.js';
import { IAiCliDiffEditorService } from '../diff/aiCliDiffEditorService.js';
import { IAiCliDiffService, IAiCliDiffStats } from '../diff/aiCliDiffService.js';
import { IAiCliSessionsService } from '../sessions/aiCliCoreSessions.js';
import { ISessionRow, SessionRowState } from '../sessions/sessionMonitor.js';

export const AI_CLI_SESSIONS_VIEW_ID = 'workbench.aiCli.sessions';

/** Watch style: a pending file opens as a file tab (agentMode/watchFileTabs.ts). */
const OPEN_WATCH_FILE = '_aiCli.openWatchFile';
/** How often the "since" times are redrawn */
const CLOCK_MS = 30_000;

interface ISessionElement {
	readonly kind: 'session';
	readonly node: ISessionTreeNode<ISessionRow, IAiCliDiffStats>;
}

interface IFileElement {
	readonly kind: 'file';
	readonly key: string;
	readonly stats: IAiCliDiffStats;
}

type SessionsElement = ISessionElement | IFileElement;

const STATE_ICONS: Record<SessionRowState, ThemeIcon> = {
	needs: Codicon.bellDot,
	working: ThemeIcon.modify(Codicon.loading, 'spin'),
	doneUnseen: Codicon.circleFilled,
	idle: Codicon.circleOutline,
	error: Codicon.error,
	ended: Codicon.circleSlash,
};

function stateLabel(state: SessionRowState): string {
	switch (state) {
		case 'needs': return localize('aiCli.state.needs', "Needs you");
		case 'working': return localize('aiCli.state.working', "Working");
		case 'doneUnseen': return localize('aiCli.state.doneUnseen', "Done, not seen yet");
		case 'idle': return localize('aiCli.state.idle', "Ready");
		case 'error': return localize('aiCli.state.error', "Failed");
		case 'ended': return localize('aiCli.state.ended', "Ended");
	}
}

/** What the row's second line says: the activity, else the state */
function activityOf(row: ISessionRow): string {
	const subagents = row.subagents.length ? ` · ${localize('aiCli.subagents', "{0} subagents", row.subagents.length)}` : '';
	return (row.activity || stateLabel(row.state)) + subagents;
}

interface ISessionsActions {
	seen(key: string): void;
	close(key: string): void;
	isWatch(): boolean;
	isActive(key: string): boolean;
}

/**
 * The agent sessions of the window (Claude chats, `claude` in terminals): what each one is
 * doing and since when, with the pending files it wrote. Opening a row brings its tab to front.
 */
export class AiCliSessionsView extends ViewPane {

	private tree: WorkbenchObjectTree<SessionsElement> | undefined;
	private emptyElement: HTMLElement | undefined;
	private treeContainer: HTMLElement | undefined;
	private generation = 0;
	private readonly refreshSoon = this._register(new RunOnceScheduler(() => this.refresh(), 50));
	private readonly clock = this._register(new RunOnceScheduler(() => this.refreshSoon.schedule(), CLOCK_MS));

	constructor(
		options: IViewPaneOptions,
		@IKeybindingService keybindingService: IKeybindingService,
		@IContextMenuService contextMenuService: IContextMenuService,
		@IConfigurationService configurationService: IConfigurationService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IViewDescriptorService viewDescriptorService: IViewDescriptorService,
		@IInstantiationService instantiationService: IInstantiationService,
		@IOpenerService openerService: IOpenerService,
		@IThemeService themeService: IThemeService,
		@IHoverService hoverService: IHoverService,
		@IAiCliSessionsService private readonly sessions: IAiCliSessionsService,
		@IAiCliDiffService private readonly diffService: IAiCliDiffService,
		@IAiCliDiffEditorService private readonly diffEditorService: IAiCliDiffEditorService,
		@ILabelService private readonly labelService: ILabelService,
		@ICommandService private readonly commandService: ICommandService,
		@IQuickInputService private readonly quickInputService: IQuickInputService,
	) {
		super(options, keybindingService, contextMenuService, configurationService, contextKeyService, viewDescriptorService, instantiationService, openerService, themeService, hoverService);

		this._register(sessions.onDidChange(() => this.refreshSoon.schedule()));
		this._register(diffService.onDidChangeDiffs(() => this.refreshSoon.schedule()));
		this._register(diffService.onDidChangeAttribution(() => this.refreshSoon.schedule()));
		this._register(this.onDidChangeBodyVisibility(visible => visible && this.refreshSoon.schedule()));
	}

	private watchStyle(): boolean {
		return !!this.contextKeyService.getContextKeyValue<boolean>(AiCliAgentModeActive.key)
			&& this.configurationService.getValue<string>(AiCliSetting.AgentModeStyle) === 'watch';
	}

	protected override renderBody(container: HTMLElement): void {
		super.renderBody(container);
		container.classList.add('ai-cli-sessions');

		this.emptyElement = append(container, $('.ai-cli-sessions-empty'));
		this.emptyElement.textContent = localize('aiCli.noSessions', "No agent sessions. Claude chats and agent CLIs running in terminals show up here.");

		this.treeContainer = append(container, $('.ai-cli-sessions-tree'));
		this._register(createFileIconThemableTreeContainerScope(this.treeContainer, this.themeService));
		const labels = this._register(this.instantiationService.createInstance(ResourceLabels, DEFAULT_LABELS_CONTAINER));
		const actions: ISessionsActions = {
			seen: key => { this.diffService.markSeen(this.diffService.pendingFilesOf(key)); },
			close: key => this.sessions.close(key),
			isWatch: () => this.watchStyle(),
			isActive: key => this.sessions.activeKey === key,
		};
		this.tree = this._register(this.instantiationService.createInstance(
			WorkbenchObjectTree<SessionsElement>,
			'AiCliSessions',
			this.treeContainer,
			new SessionsDelegate(),
			[new SessionRenderer(actions, this.hoverService), new FileRenderer(labels)],
			{
				identityProvider: { getId: e => e.kind === 'session' ? `session:${e.node.row.key}` : `file:${e.key}:${e.stats.file.toString()}` },
				keyboardNavigationLabelProvider: { getKeyboardNavigationLabel: e => e.kind === 'session' ? e.node.row.label : this.labelService.getUriBasenameLabel(e.stats.file) },
				accessibilityProvider: {
					getWidgetAriaLabel: () => localize('aiCli.sessions', "Agent Sessions"),
					getAriaLabel: e => e.kind === 'session'
						? localize('aiCli.sessionRowAria', "{0}, {1}, {2}, {3} files", e.node.row.label, stateLabel(e.node.row.state), e.node.row.activity, e.node.files.length)
						: localize('aiCli.fileAria', "{0}, {1} added, {2} removed", this.labelService.getUriLabel(e.stats.file, { relative: true }), e.stats.additions, e.stats.deletions),
				},
				multipleSelectionSupport: false,
				horizontalScrolling: false,
				hideTwistiesOfChildlessElements: true,
			},
		));
		this._register(this.tree.onDidOpen(e => {
			if (e.element?.kind === 'session') {
				this.sessions.reveal(e.element.node.row.key);
			} else if (e.element?.kind === 'file') {
				this.openFile(e.element.stats, !!e.editorOptions.preserveFocus);
			}
		}));
		this._register(this.tree.onContextMenu(e => {
			if (e.element?.kind === 'session') {
				this.showContextMenu(e.element.node, e.anchor);
			}
		}));
		this.refresh();
	}

	protected override layoutBody(height: number, width: number): void {
		super.layoutBody(height, width);
		this.tree?.layout(height, width);
	}

	private openFile(stats: IAiCliDiffStats, preserveFocus: boolean): void {
		if (this.watchStyle()) {
			this.commandService.executeCommand(OPEN_WATCH_FILE, stats.file, preserveFocus);
		} else {
			this.diffEditorService.openDiff(stats.file, { preserveFocus });
		}
	}

	private showContextMenu(node: ISessionTreeNode<ISessionRow, IAiCliDiffStats>, anchor: HTMLElement | IMouseEvent): void {
		const { row } = node;
		const hasTab = !!row.tabId;
		this.contextMenuService.showContextMenu({
			getAnchor: () => anchor,
			getActions: () => [
				new Action('aiCli.session.open', localize('aiCli.session.open', "Open"), undefined, hasTab, () => this.sessions.reveal(row.key)),
				new Action('aiCli.session.rename', localize('aiCli.session.rename', "Rename..."), undefined, hasTab, () => this.rename(row)),
				new Action('aiCli.session.seen', localize('aiCli.session.seen', "Mark Changes as Seen"), undefined, this.watchStyle() && node.files.length > 0, () => { this.diffService.markSeen(this.diffService.pendingFilesOf(row.key)); }),
				new Separator(),
				new Action('aiCli.session.close', localize('aiCli.session.close', "Close"), undefined, hasTab, () => this.sessions.close(row.key)),
			],
		});
	}

	private async rename(row: ISessionRow): Promise<void> {
		const title = await this.quickInputService.input({ value: row.label, prompt: localize('aiCli.session.renamePrompt', "Name of the session") });
		if (title?.trim()) {
			this.sessions.rename(row.key, title.trim());
		}
	}

	private async refresh(): Promise<void> {
		if (!this.tree || !this.isBodyVisible()) {
			return;
		}
		const generation = ++this.generation;
		const stats = await this.diffService.getStats();
		if (generation !== this.generation || !this.tree) {
			return;
		}
		const byFile = new Map(stats.map(s => [s.file.toString(), s]));
		const filesOf = (key: string) => this.diffService.pendingFilesOf(key).map(file => byFile.get(file.toString())).filter((s): s is IAiCliDiffStats => !!s);
		const roots = sessionTree(this.sessions.rows(), filesOf);
		this.emptyElement?.classList.toggle('hidden', roots.length > 0);
		this.treeContainer?.classList.toggle('hidden', roots.length === 0);

		const toElement = (node: ISessionTreeNode<ISessionRow, IAiCliDiffStats>): ITreeElement<SessionsElement> => ({
			element: { kind: 'session', node },
			collapsible: node.children.length + node.files.length > 0,
			// Sub sessions show; the files open on demand
			collapsed: node.children.length === 0,
			children: [
				...node.children.map(toElement),
				...node.files.map(file => ({ element: { kind: 'file', key: node.row.key, stats: file } satisfies IFileElement })),
			],
		});
		this.tree.setChildren(null, roots.map(toElement));
		this.clock.schedule();
	}
}

class SessionsDelegate implements IListVirtualDelegate<SessionsElement> {
	getHeight(element: SessionsElement): number {
		return element.kind === 'session' ? 44 : 22;
	}

	getTemplateId(element: SessionsElement): string {
		return element.kind;
	}
}

interface ISessionTemplate {
	readonly row: HTMLElement;
	readonly icon: HTMLElement;
	readonly name: HTMLElement;
	readonly time: HTMLElement;
	readonly activity: HTMLElement;
	readonly stats: HTMLElement;
	readonly actionBar: ActionBar;
	readonly disposables: DisposableStore;
}

class SessionRenderer implements ITreeRenderer<SessionsElement, void, ISessionTemplate> {
	readonly templateId = 'session';

	constructor(
		private readonly actions: ISessionsActions,
		private readonly hoverService: IHoverService,
	) { }

	renderTemplate(container: HTMLElement): ISessionTemplate {
		const row = append(container, $('.ai-cli-session'));
		const icon = append(row, $('.state'));
		const main = append(row, $('.main'));
		const top = append(main, $('.top'));
		const name = append(top, $('.name'));
		const stats = append(top, $('.stats'));
		const time = append(top, $('.time'));
		const activity = append(main, $('.activity'));
		const actionBar = new ActionBar(append(row, $('.actions')));
		return { row, icon, name, time, activity, stats, actionBar, disposables: new DisposableStore() };
	}

	renderElement(node: ITreeNode<SessionsElement, void>, _index: number, template: ISessionTemplate): void {
		const { node: session } = node.element as ISessionElement;
		const { row } = session;
		template.disposables.clear();
		template.row.className = `ai-cli-session state-${row.state}`;
		template.row.classList.toggle('current', this.actions.isActive(row.key));
		template.icon.className = `state ${ThemeIcon.asClassName(STATE_ICONS[row.state])}`;
		template.disposables.add(this.hoverService.setupDelayedHover(template.icon, { content: stateLabel(row.state) }));
		template.name.textContent = row.label;
		template.time.textContent = fromNow(row.since, false);
		const activity = activityOf(row);
		template.activity.textContent = activity;
		const history = [...row.history, ...row.subagents.map(s => `\u21B3 ${s}`)];
		template.disposables.add(this.hoverService.setupDelayedHover(template.activity, { content: [activity, ...history.filter(line => line !== activity)].join('\n') }));

		clearNode(template.stats);
		if (session.files.length) {
			append(template.stats, $('span.count')).textContent = session.files.length === 1 ? localize('aiCli.oneFile', "1 file") : localize('aiCli.files', "{0} files", session.files.length);
			append(template.stats, $('span.added')).textContent = `+${session.additions}`;
			append(template.stats, $('span.removed')).textContent = `-${session.deletions}`;
		}

		template.actionBar.clear();
		const actions: Action[] = [];
		if (this.actions.isWatch() && session.files.length) {
			actions.push(template.disposables.add(new Action('aiCli.sessionSeenInView', localize('aiCli.markSeen', "Mark Changes as Seen"), ThemeIcon.asClassName(Codicon.eye), true, () => this.actions.seen(row.key))));
		}
		if (row.tabId) {
			actions.push(template.disposables.add(new Action('aiCli.sessionCloseInView', localize('aiCli.session.close', "Close"), ThemeIcon.asClassName(Codicon.close), true, () => this.actions.close(row.key))));
		}
		template.actionBar.push(actions, { icon: true, label: false });
	}

	disposeTemplate(template: ISessionTemplate): void {
		template.disposables.dispose();
		template.actionBar.dispose();
	}
}

interface IFileTemplate {
	readonly label: IResourceLabel;
	readonly stats: HTMLElement;
}

class FileRenderer implements ITreeRenderer<SessionsElement, void, IFileTemplate> {
	readonly templateId = 'file';

	constructor(private readonly labels: ResourceLabels) { }

	renderTemplate(container: HTMLElement): IFileTemplate {
		container.classList.add('ai-cli-session-file');
		const label = this.labels.create(container, { supportHighlights: true });
		const stats = append(container, $('.stats'));
		return { label, stats };
	}

	renderElement(node: ITreeNode<SessionsElement, void>, _index: number, template: IFileTemplate): void {
		const { stats } = node.element as IFileElement;
		template.label.setFile(stats.file, { fileKind: FileKind.FILE });
		clearNode(template.stats);
		if (stats.hunks === 0) {
			append(template.stats, $('span.count')).textContent = localize('aiCli.emptyFile', "empty");
		} else {
			append(template.stats, $('span.added')).textContent = `+${stats.additions}`;
			append(template.stats, $('span.removed')).textContent = `-${stats.deletions}`;
		}
	}

	disposeTemplate(template: IFileTemplate): void {
		template.label.dispose();
	}
}
