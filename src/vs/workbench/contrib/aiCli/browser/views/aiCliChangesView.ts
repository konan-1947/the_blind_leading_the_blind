/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/aiCliChanges.css';
import { $, append, clearNode } from '../../../../../base/browser/dom.js';
import { ActionBar } from '../../../../../base/browser/ui/actionbar/actionbar.js';
import { IListVirtualDelegate } from '../../../../../base/browser/ui/list/list.js';
import { ICompressedTreeElement, ICompressedTreeNode } from '../../../../../base/browser/ui/tree/compressedObjectTreeModel.js';
import { ICompressibleTreeRenderer } from '../../../../../base/browser/ui/tree/objectTree.js';
import { ITreeNode } from '../../../../../base/browser/ui/tree/tree.js';
import { Action } from '../../../../../base/common/actions.js';
import { RunOnceScheduler } from '../../../../../base/common/async.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { FileAccess } from '../../../../../base/common/network.js';
import { basename } from '../../../../../base/common/resources.js';
import { IResourceNode, ResourceTree } from '../../../../../base/common/resourceTree.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize } from '../../../../../nls.js';
import { CommandsRegistry, ICommandService } from '../../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '../../../../../platform/contextview/browser/contextView.js';
import { FileKind } from '../../../../../platform/files/common/files.js';
import { IHoverService } from '../../../../../platform/hover/browser/hover.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '../../../../../platform/keybinding/common/keybinding.js';
import { ILabelService } from '../../../../../platform/label/common/label.js';
import { WorkbenchCompressibleObjectTree } from '../../../../../platform/list/browser/listService.js';
import { IOpenerService } from '../../../../../platform/opener/common/opener.js';
import { IThemeService } from '../../../../../platform/theme/common/themeService.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { DEFAULT_LABELS_CONTAINER, IResourceLabel, ResourceLabels } from '../../../../browser/labels.js';
import { IViewPaneOptions, ViewPane } from '../../../../browser/parts/views/viewPane.js';
import { IViewDescriptorService } from '../../../../common/views.js';
import { createFileIconThemableTreeContainerScope } from '../../../files/browser/views/explorerView.js';
import { SessionKey } from '../../common/attributionLedger.js';
import { AiCliAgentModeActive } from '../../common/aiCli.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { groupBySession } from '../../common/sessionGroups.js';
import { IAiCliDiffEditorService } from '../diff/aiCliDiffEditorService.js';
import { IAiCliDiffService, IAiCliDiffStats } from '../diff/aiCliDiffService.js';

export const AI_CLI_VIEW_CONTAINER_ID = 'workbench.view.aiCli';
export const AI_CLI_CHANGES_VIEW_ID = 'workbench.aiCli.changes';

/** Watch style: the extension opens a pending file as a file tab of its panel (until Task 6.5). */
const EXTENSION_OPEN_PENDING_FILE = 'ai-cli-diff-view.openPendingFile';

/** Opens a pending file for review: a file tab of the extension's panel in Watch style, else the AI CLI diff editor (beside the agent in Agent mode). */
export function openPendingFile(file: URI, preserveFocus: boolean, watchStyle: boolean, commandService: ICommandService, diffEditorService: IAiCliDiffEditorService): void {
	if (watchStyle && CommandsRegistry.getCommand(EXTENSION_OPEN_PENDING_FILE)) {
		commandService.executeCommand(EXTENSION_OPEN_PENDING_FILE, file.fsPath);
		return;
	}
	diffEditorService.openDiff(file, { preserveFocus });
}

interface ISessionElement {
	readonly kind: 'session';
	readonly key: SessionKey;
	readonly label: string;
	readonly count: number;
}

interface IFolderElement {
	readonly kind: 'folder';
	readonly group: string;
	readonly node: IResourceNode<IAiCliDiffStats, null>;
}

interface IFileElement {
	readonly kind: 'file';
	readonly group: string;
	readonly stats: IAiCliDiffStats;
}

type ChangesElement = ISessionElement | IFolderElement | IFileElement;

function elementId(element: ChangesElement): string {
	switch (element.kind) {
		case 'session': return `session:${element.key}`;
		case 'folder': return `folder:${element.group}:${element.node.uri.toString()}`;
		case 'file': return `file:${element.group}:${element.stats.file.toString()}`;
	}
}

/**
 * Pending AI changes as a tree of folders (in Watch style: one tree per
 * session), with the counters of each file. Opening a file opens its diff.
 */
export class AiCliChangesView extends ViewPane {

	private tree: WorkbenchCompressibleObjectTree<ChangesElement> | undefined;
	private emptyElement: HTMLElement | undefined;
	private treeContainer: HTMLElement | undefined;
	private generation = 0;
	private readonly refreshSoon = this._register(new RunOnceScheduler(() => this.refresh(), 50));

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
		@IAiCliDiffService private readonly diffService: IAiCliDiffService,
		@IAiCliDiffEditorService private readonly diffEditorService: IAiCliDiffEditorService,
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@ILabelService private readonly labelService: ILabelService,
		@ICommandService private readonly commandService: ICommandService,
	) {
		super(options, keybindingService, contextMenuService, configurationService, contextKeyService, viewDescriptorService, instantiationService, openerService, themeService, hoverService);

		this._register(diffService.onDidChangeDiffs(() => this.refreshSoon.schedule()));
		this._register(diffService.onDidChangeAttribution(() => this.refreshSoon.schedule()));
		this._register(contextKeyService.onDidChangeContext(e => {
			if (e.affectsSome(new Set([AiCliAgentModeActive.key]))) {
				this.refreshSoon.schedule();
			}
		}));
		this._register(configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(AiCliSetting.AgentModeStyle)) {
				this.refreshSoon.schedule();
			}
		}));
	}

	private watchStyle(): boolean {
		return !!this.contextKeyService.getContextKeyValue<boolean>(AiCliAgentModeActive.key)
			&& this.configurationService.getValue<string>(AiCliSetting.AgentModeStyle) === 'watch';
	}

	protected override renderBody(container: HTMLElement): void {
		super.renderBody(container);
		container.classList.add('ai-cli-changes');

		this.emptyElement = append(container, $('.ai-cli-changes-empty'));
		const cat = append(this.emptyElement, $('.ai-cli-changes-cat'));
		cat.style.backgroundImage = `url('${FileAccess.asBrowserUri('vs/workbench/contrib/aiCli/browser/views/media/cat-sleeping.png').toString(true)}')`;
		append(this.emptyElement, $('.ai-cli-changes-empty-text')).textContent = localize('aiCli.noChanges', "No pending AI changes. Files an AI CLI writes show up here.");

		this.treeContainer = append(container, $('.ai-cli-changes-tree'));
		this._register(createFileIconThemableTreeContainerScope(this.treeContainer, this.themeService));
		const labels = this._register(this.instantiationService.createInstance(ResourceLabels, DEFAULT_LABELS_CONTAINER));
		const actions = {
			accept: (file: URI) => this.diffEditorService.acceptFile(file, true),
			revert: (file: URI) => this.diffEditorService.revertFile(file, true),
			seen: (key: SessionKey) => { this.diffService.markSeen(this.diffService.pendingFilesOf(key)); },
		};
		this.tree = this._register(this.instantiationService.createInstance(
			WorkbenchCompressibleObjectTree<ChangesElement>,
			'AiCliChanges',
			this.treeContainer,
			new ChangesDelegate(),
			[
				new SessionRenderer(actions),
				new FolderRenderer(labels, this.labelService),
				new FileRenderer(labels, actions, () => this.watchStyle()),
			],
			{
				identityProvider: { getId: elementId },
				keyboardNavigationLabelProvider: {
					getKeyboardNavigationLabel: e => e.kind === 'session' ? e.label : e.kind === 'folder' ? e.node.name : basename(e.stats.file),
					getCompressedNodeKeyboardNavigationLabel: elements => elements.map(e => e.kind === 'folder' ? e.node.name : '').join('/'),
				},
				accessibilityProvider: {
					getWidgetAriaLabel: () => localize('aiCli.changes', "Pending AI Changes"),
					getAriaLabel: e => {
						switch (e.kind) {
							case 'session': return localize('aiCli.sessionAria', "{0}, {1} files", e.label, e.count);
							case 'folder': return e.node.relativePath.substring(1);
							case 'file': return localize('aiCli.fileAria', "{0}, {1} added, {2} removed", this.labelService.getUriLabel(e.stats.file, { relative: true }), e.stats.additions, e.stats.deletions);
						}
					},
				},
				multipleSelectionSupport: false,
				horizontalScrolling: false,
				hideTwistiesOfChildlessElements: true,
			},
		));
		this._register(this.tree.onDidOpen(e => {
			if (e.element?.kind === 'file') {
				this.open(e.element.stats.file, !!e.editorOptions.preserveFocus);
			}
		}));
		this.refresh();
	}

	private open(file: URI, preserveFocus: boolean): void {
		openPendingFile(file, preserveFocus, this.watchStyle(), this.commandService, this.diffEditorService);
	}

	private async refresh(): Promise<void> {
		if (!this.tree) {
			return;
		}
		const generation = ++this.generation;
		const stats = await this.diffService.getStats();
		if (generation !== this.generation || !this.tree) {
			return;
		}
		this.emptyElement?.classList.toggle('hidden', stats.length > 0);
		this.treeContainer?.classList.toggle('hidden', stats.length === 0);

		if (this.watchStyle()) {
			const groups = groupBySession(stats, s => this.diffService.sessionsOf(s.file), this.diffService.sessions(), localize('aiCli.unknownSession', "Unknown session"));
			this.tree.setChildren(null, groups.map(group => ({
				element: { kind: 'session', key: group.key, label: group.label, count: group.items.length } satisfies ISessionElement,
				incompressible: true,
				children: this.fileTree(group.items, group.key),
			})));
		} else {
			this.tree.setChildren(null, this.fileTree(stats, ''));
		}
	}

	/** Files under their folders, from the workspace folder down (like Source Control). */
	private fileTree(stats: readonly IAiCliDiffStats[], group: string): ICompressedTreeElement<ChangesElement>[] {
		const elements: ICompressedTreeElement<ChangesElement>[] = [];
		const byRoot = new Map<string, ResourceTree<IAiCliDiffStats, null>>();
		for (const s of stats) {
			const folder = this.workspaceService.getWorkspaceFolder(s.file);
			if (!folder) {
				elements.push({ element: { kind: 'file', group, stats: s }, incompressible: true });
				continue;
			}
			const key = folder.uri.toString();
			let tree = byRoot.get(key);
			if (!tree) {
				tree = new ResourceTree<IAiCliDiffStats, null>(null, folder.uri);
				byRoot.set(key, tree);
			}
			tree.add(s.file, s);
		}
		const toElements = (node: IResourceNode<IAiCliDiffStats, null>): ICompressedTreeElement<ChangesElement>[] => {
			const folders: ICompressedTreeElement<ChangesElement>[] = [];
			const files: ICompressedTreeElement<ChangesElement>[] = [];
			for (const child of node.children) {
				if (child.element) {
					files.push({ element: { kind: 'file', group, stats: child.element }, incompressible: true });
				} else {
					folders.push({ element: { kind: 'folder', group, node: child }, children: toElements(child) });
				}
			}
			// Folders before files, as in the Explorer (the service order is the same tree order).
			return [...folders, ...files];
		};
		const multiRoot = byRoot.size > 1;
		for (const tree of byRoot.values()) {
			if (multiRoot) {
				elements.push({ element: { kind: 'folder', group, node: tree.root }, incompressible: true, children: toElements(tree.root) });
			} else {
				elements.push(...toElements(tree.root));
			}
		}
		return elements;
	}

	protected override layoutBody(height: number, width: number): void {
		super.layoutBody(height, width);
		this.tree?.layout(height, width);
	}

	override focus(): void {
		super.focus();
		if (this.tree) {
			if (this.tree.getFocus().length === 0) {
				this.tree.focusFirst();
			}
			this.tree.domFocus();
		}
	}
}

class ChangesDelegate implements IListVirtualDelegate<ChangesElement> {
	getHeight(): number {
		return 22;
	}

	getTemplateId(element: ChangesElement): string {
		return element.kind;
	}
}

interface IChangesActions {
	accept(file: URI): Promise<void>;
	revert(file: URI): Promise<void>;
	seen(key: SessionKey): void;
}

interface ISessionTemplate {
	readonly name: HTMLElement;
	readonly count: HTMLElement;
	readonly actionBar: ActionBar;
	readonly disposables: DisposableStore;
}

class SessionRenderer implements ICompressibleTreeRenderer<ChangesElement, void, ISessionTemplate> {
	readonly templateId = 'session';

	constructor(private readonly actions: IChangesActions) { }

	renderTemplate(container: HTMLElement): ISessionTemplate {
		container.classList.add('ai-cli-changes-session');
		append(container, $(ThemeIcon.asCSSSelector(Codicon.terminal)));
		const name = append(container, $('.name'));
		const count = append(container, $('.count'));
		const actionBar = new ActionBar(append(container, $('.actions')));
		return { name, count, actionBar, disposables: new DisposableStore() };
	}

	renderElement(node: ITreeNode<ChangesElement, void>, _index: number, template: ISessionTemplate): void {
		const session = node.element as ISessionElement;
		template.name.textContent = session.label;
		template.count.textContent = session.count === 1 ? localize('aiCli.oneFile', "1 file") : localize('aiCli.files', "{0} files", session.count);
		template.disposables.clear();
		template.actionBar.clear();
		const seen = template.disposables.add(new Action('aiCli.markSessionSeen', localize('aiCli.markSeen', "Mark Seen"), ThemeIcon.asClassName(Codicon.eye), true, async () => this.actions.seen(session.key)));
		template.actionBar.push(seen, { icon: true, label: false });
	}

	renderCompressedElements(): void {
		throw new Error('sessions are incompressible');
	}

	disposeTemplate(template: ISessionTemplate): void {
		template.disposables.dispose();
		template.actionBar.dispose();
	}
}

class FolderRenderer implements ICompressibleTreeRenderer<ChangesElement, void, IResourceLabel> {
	readonly templateId = 'folder';

	constructor(private readonly labels: ResourceLabels, private readonly labelService: ILabelService) { }

	renderTemplate(container: HTMLElement): IResourceLabel {
		return this.labels.create(container, { supportHighlights: true });
	}

	renderElement(node: ITreeNode<ChangesElement, void>, _index: number, label: IResourceLabel): void {
		const folder = (node.element as IFolderElement).node;
		label.setResource({ resource: folder.uri, name: folder.name }, { fileKind: FileKind.FOLDER });
	}

	renderCompressedElements(node: ITreeNode<ICompressedTreeNode<ChangesElement>, void>, _index: number, label: IResourceLabel): void {
		const folders = (node.element.elements as IFolderElement[]).map(e => e.node);
		const folder = folders[folders.length - 1];
		label.setResource({ resource: folder.uri, name: folders.map(f => f.name) }, {
			fileKind: FileKind.FOLDER,
			separator: this.labelService.getSeparator(folder.uri.scheme),
		});
	}

	disposeTemplate(label: IResourceLabel): void {
		label.dispose();
	}
}

interface IFileTemplate {
	readonly label: IResourceLabel;
	readonly stats: HTMLElement;
	readonly actionBar: ActionBar;
	readonly disposables: DisposableStore;
}

class FileRenderer implements ICompressibleTreeRenderer<ChangesElement, void, IFileTemplate> {
	readonly templateId = 'file';

	constructor(
		private readonly labels: ResourceLabels,
		private readonly actions: IChangesActions,
		private readonly watchStyle: () => boolean,
	) { }

	renderTemplate(container: HTMLElement): IFileTemplate {
		container.classList.add('ai-cli-changes-file');
		const label = this.labels.create(container, { supportHighlights: true });
		const actionBar = new ActionBar(append(container, $('.actions')));
		const stats = append(container, $('.stats'));
		return { label, stats, actionBar, disposables: new DisposableStore() };
	}

	renderElement(node: ITreeNode<ChangesElement, void>, _index: number, template: IFileTemplate): void {
		const { stats } = node.element as IFileElement;
		template.label.setFile(stats.file, { fileKind: FileKind.FILE, hidePath: true });

		clearNode(template.stats);
		if (stats.hunks === 0) {
			append(template.stats, $('span.hunks')).textContent = localize('aiCli.emptyFile', "empty");
		} else {
			append(template.stats, $('span.added')).textContent = `+${stats.additions}`;
			append(template.stats, $('span.removed')).textContent = `-${stats.deletions}`;
		}

		template.disposables.clear();
		template.actionBar.clear();
		if (this.watchStyle()) {
			return; // Watch has no accepting, only "seen" (per session).
		}
		const revert = template.disposables.add(new Action('aiCli.revertFileInView', localize('aiCli.revertInView', "Reject All Changes in File"), ThemeIcon.asClassName(Codicon.discard), true, () => this.actions.revert(stats.file)));
		const accept = template.disposables.add(new Action('aiCli.acceptFileInView', localize('aiCli.acceptInView', "Accept All Changes in File"), ThemeIcon.asClassName(Codicon.check), true, () => this.actions.accept(stats.file)));
		template.actionBar.push([revert, accept], { icon: true, label: false });
	}

	renderCompressedElements(): void {
		throw new Error('files are incompressible');
	}

	disposeTemplate(template: IFileTemplate): void {
		template.disposables.dispose();
		template.actionBar.dispose();
		template.label.dispose();
	}
}
