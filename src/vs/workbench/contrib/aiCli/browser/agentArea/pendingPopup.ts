/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../base/browser/dom.js';
import { RunOnceScheduler } from '../../../../../base/common/async.js';
import { Emitter } from '../../../../../base/common/event.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { FileAccess } from '../../../../../base/common/network.js';
import { basename, relativePath } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { ILanguageService } from '../../../../../editor/common/languages/language.js';
import { IModelService } from '../../../../../editor/common/services/model.js';
import { localize } from '../../../../../nls.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { pendingFileTree, PendingTreeNode } from '../../common/pendingFileTree.js';
import { groupBySession } from '../../common/sessionGroups.js';
import { IAiCliDiffEditorService } from '../diff/aiCliDiffEditorService.js';
import { IAiCliDiffService } from '../diff/aiCliDiffService.js';
import { IAiCliSessionsService } from '../sessions/aiCliCoreSessions.js';
import { IAgentPopupContent } from './agentPopups.js';
import { closeButton, fileIcon, isWatch, openPendingFile } from './popupParts.js';

const CAT_DIFF = 'vs/workbench/contrib/aiCli/browser/agentArea/media/meo_diff_wide.png';
const CAT_IDLE = 'vs/workbench/contrib/aiCli/browser/agentArea/media/meo_ngu_wide.png';

/** A pending file and its counters */
export interface IPendingEntry {
	readonly file: URI;
	readonly additions: number;
	readonly deletions: number;
	readonly hunks: number;
}

/** What the Pending files tree shows: one tree (Review), or one per session that wrote the files (Watch) */
export interface IPendingView {
	readonly count: number;
	readonly groups: readonly { readonly key: string; readonly label: string; readonly count: number; readonly tree: readonly PendingTreeNode<IPendingEntry>[] }[] | undefined;
	readonly tree: readonly PendingTreeNode<IPendingEntry>[];
}

/**
 * The pending files as the popup shows them: a file under its workspace folder (`proj/src/a.ts`,
 * single-child folders compacted); in Watch grouped by the session that wrote it (a file several
 * sessions wrote is under each), sessions in tab order, unknown writers last.
 */
export function pendingView(
	entries: readonly IPendingEntry[],
	watch: boolean,
	segmentsOf: (file: URI) => readonly string[],
	sessionsOf: (file: URI) => readonly string[],
	sessions: readonly { readonly key: string; readonly label?: string }[],
): IPendingView {
	const tree = (items: readonly IPendingEntry[]) => pendingFileTree(items, entry => segmentsOf(entry.file), true);
	if (!watch) {
		return { count: entries.length, groups: undefined, tree: tree(entries) };
	}
	const groups = groupBySession(entries, entry => sessionsOf(entry.file), sessions, localize('aiCli.pending.unknownSession', "Unknown session"));
	return {
		count: entries.length,
		groups: groups.map(group => ({ key: group.key, label: group.label, count: group.items.length, tree: tree(group.items) })),
		tree: [],
	};
}

/**
 * Pending files (the extension's overlay): over the editor area below the tab strip, the tree of
 * the files the AI changed (by session in Watch, with Mark seen), a click opens one; the cat, and
 * Accept All Changes in Review.
 */
export class PendingPopup extends Disposable implements IAgentPopupContent {
	readonly placement = 'area';
	readonly element: HTMLElement;
	private readonly tree: HTMLElement;
	private readonly acceptAll: HTMLButtonElement;
	private readonly cat: HTMLElement;

	private readonly _onDidRequestClose = this._register(new Emitter<void>());
	readonly onDidRequestClose = this._onDidRequestClose.event;

	/** Folded folders and sessions (kept across updates) */
	private readonly folded = new Set<string>();
	private generation = 0;
	private readonly renderSoon = this._register(new RunOnceScheduler(() => void this.render(), 50));

	constructor(
		@IAiCliDiffService private readonly diffService: IAiCliDiffService,
		@IAiCliDiffEditorService private readonly diffEditorService: IAiCliDiffEditorService,
		@IAiCliSessionsService private readonly sessionsService: IAiCliSessionsService,
		@IEditorService private readonly editorService: IEditorService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@ICommandService private readonly commandService: ICommandService,
		@INotificationService private readonly notificationService: INotificationService,
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@IModelService private readonly modelService: IModelService,
		@ILanguageService private readonly languageService: ILanguageService,
	) {
		super();
		this.element = dom.$('.aicli-pending.show-file-icons.no-pending', { role: 'dialog', 'aria-label': localize('aiCli.pending.title', "Pending files") });
		this.element.append(dom.$('.aicli-popup-head', undefined,
			dom.$('h2', undefined, localize('aiCli.pending.title', "Pending files")),
			closeButton(() => this._onDidRequestClose.fire(), localize('aiCli.pending.back', "Back to the editor"))));
		this.tree = dom.append(this.element, dom.$('.pending-tree', { tabindex: -1 }));
		this.cat = dom.$('.pending-cat', { 'aria-hidden': 'true' });
		this.acceptAll = dom.$<HTMLButtonElement>('button.pending-accept-all', { type: 'button' }, localize('aiCli.pending.acceptAll', "Accept All Changes"));
		this.acceptAll.disabled = true;
		this.element.append(dom.$('.pending-foot', undefined, this.cat, this.acceptAll));
		this.setCat(false);

		this._register(dom.addDisposableListener(this.acceptAll, dom.EventType.CLICK, () => void this.acceptAllChanges()));
		this._register(dom.addDisposableListener(this.tree, dom.EventType.CLICK, e => this.onClick(e)));
		this._register(diffService.onDidChangeDiffs(() => this.renderSoon.schedule()));
		this._register(diffService.onDidChangeAttribution(() => this.renderSoon.schedule()));
		this._register(sessionsService.onDidChange(() => this.renderSoon.schedule()));
		this._register(configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(AiCliSetting.AgentModeStyle)) {
				this.renderSoon.schedule();
			}
		}));
		void this.render();
	}

	focus(): void {
		// eslint-disable-next-line no-restricted-syntax
		(this.tree.querySelector<HTMLElement>('button') ?? this.tree).focus();
	}

	private setCat(pending: boolean): void {
		this.element.classList.toggle('no-pending', !pending);
		this.cat.style.setProperty('--pending-cat', `url('${FileAccess.asBrowserUri(pending ? CAT_DIFF : CAT_IDLE).toString(true)}')`);
	}

	/** A file's place in the tree: its workspace folder, then its path in it */
	private segmentsOf(file: URI): string[] {
		const folder = this.workspaceService.getWorkspaceFolder(file);
		const relative = folder && relativePath(folder.uri, file);
		return folder && relative ? [folder.name, ...relative.split('/').filter(Boolean)] : [basename(file)];
	}

	private async render(): Promise<void> {
		const generation = ++this.generation;
		const stats = await this.diffService.getStats();
		if (generation !== this.generation || this._store.isDisposed) {
			return;
		}
		const watch = isWatch(this.configurationService);
		const view = pendingView(stats, watch, file => this.segmentsOf(file), file => this.diffService.sessionsOf(file), this.sessionsService.rows());
		this.setCat(view.count > 0);
		this.acceptAll.hidden = watch;
		this.acceptAll.disabled = view.count === 0;
		if (view.count === 0) {
			dom.reset(this.tree, dom.$('.empty', undefined, localize('aiCli.pending.none', "No pending changes")));
			return;
		}
		const scrollTop = this.tree.scrollTop;
		const summary = dom.$('.pending-summary', undefined, view.count === 1 ? localize('aiCli.pending.one', "1 pending file") : localize('aiCli.pending.many', "{0} pending files", view.count.toLocaleString()));
		if (view.groups) {
			dom.reset(this.tree, summary, ...view.groups.map(group => {
				const id = `session:${group.key}`;
				const block = dom.$('.folder-block.session-group', { 'data-fold': id });
				block.classList.toggle('collapsed', this.folded.has(id));
				const header = dom.$('button.row.folder', { type: 'button', 'data-folder-toggle': id, style: 'padding-left:8px' },
					dom.$('span.chevron', { 'aria-hidden': 'true' }), dom.$('span', undefined, group.label),
					dom.$('span.session-count', undefined, group.count === 1 ? localize('aiCli.pending.oneFile', "1 file") : localize('aiCli.pending.files', "{0} files", group.count)));
				const seen = dom.$('button.session-seen', { type: 'button', 'data-seen-session': group.key, title: localize('aiCli.pending.markSeenTitle', "Count this session's changes as seen") }, localize('aiCli.pending.markSeen', "Mark seen"));
				block.append(header, seen, dom.$('.folder-children', { style: '--tree-depth:0' }, ...this.renderNodes(group.tree, 1, id)));
				return block;
			}));
		} else {
			dom.reset(this.tree, summary, ...this.renderNodes(view.tree, 0, ''));
		}
		this.tree.scrollTop = scrollTop;
	}

	private renderNodes(nodes: readonly PendingTreeNode<IPendingEntry>[], depth: number, scope: string): HTMLElement[] {
		return nodes.map(node => {
			if (node.type === 'folder') {
				const id = `${scope}\n${node.path}`;
				const block = dom.$('.folder-block', { 'data-fold': id });
				block.classList.toggle('collapsed', this.folded.has(id));
				block.append(
					dom.$('button.row.folder', { type: 'button', 'data-folder-toggle': id, style: `padding-left:${8 + depth * 8}px`, title: node.path },
						dom.$('span.chevron', { 'aria-hidden': 'true' }), dom.$('span', undefined, node.label)),
					dom.$('.folder-children', { style: `--tree-depth:${depth}` }, ...this.renderNodes(node.children, depth + 1, scope)));
				return block;
			}
			const entry = node.file;
			const stats = entry.hunks === 0
				? [dom.$('span.hunks', undefined, localize('aiCli.pending.empty', "empty"))]
				: [dom.$('span.added', undefined, `+${entry.additions}`), dom.$('span.removed', undefined, `-${entry.deletions}`),
				dom.$('span.hunks', undefined, entry.hunks === 1 ? localize('aiCli.pending.oneHunk', "1 hunk") : localize('aiCli.pending.hunks', "{0} hunks", entry.hunks))];
			return dom.$('button.row.file', { type: 'button', style: `padding-left:${22 + depth * 8}px`, 'data-path': entry.file.toString(), title: entry.file.fsPath },
				fileIcon(this.modelService, this.languageService, entry.file), dom.$('span.name', undefined, node.name), dom.$('span.stats', undefined, ...stats));
		});
	}

	private onClick(e: MouseEvent): void {
		const button = (e.target as Element | null)?.closest?.<HTMLElement>('button');
		if (!button) {
			return;
		}
		if (button.hasAttribute('data-seen-session')) {
			this.diffService.markSeen(this.diffService.pendingFilesOf(button.getAttribute('data-seen-session')!));
		} else if (button.hasAttribute('data-folder-toggle')) {
			const id = button.getAttribute('data-folder-toggle')!;
			if (!this.folded.delete(id)) {
				this.folded.add(id);
			}
			button.closest('.folder-block')?.classList.toggle('collapsed', this.folded.has(id));
		} else if (button.hasAttribute('data-path')) {
			this.openFile(URI.parse(button.getAttribute('data-path')!));
		}
	}

	openFile(file: URI): void {
		this._onDidRequestClose.fire();
		void openPendingFile(file, this.diffEditorService, this.editorService, this.configurationService, this.commandService);
	}

	private async acceptAllChanges(): Promise<void> {
		const total = await this.diffEditorService.acceptAll();
		this.notificationService.info(total === 0
			? localize('aiCli.pending.noneToAccept', "No pending changes to accept.")
			: localize('aiCli.pending.acceptedAll', "Accepted all changes in {0} file(s).", total));
	}
}
