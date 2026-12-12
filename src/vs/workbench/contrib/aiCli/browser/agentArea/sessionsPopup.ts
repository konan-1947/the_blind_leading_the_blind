/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../base/browser/dom.js';
import { IAction, Separator, SubmenuAction, toAction } from '../../../../../base/common/actions.js';
import { RunOnceScheduler } from '../../../../../base/common/async.js';
import { Emitter } from '../../../../../base/common/event.js';
import { Disposable, DisposableStore, toDisposable } from '../../../../../base/common/lifecycle.js';
import { FileAccess } from '../../../../../base/common/network.js';
import { URI } from '../../../../../base/common/uri.js';
import { ILanguageService } from '../../../../../editor/common/languages/language.js';
import { IModelService } from '../../../../../editor/common/services/model.js';
import { localize } from '../../../../../nls.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IContextMenuService } from '../../../../../platform/contextview/browser/contextView.js';
import { IDialogService } from '../../../../../platform/dialogs/common/dialogs.js';
import { ILabelService } from '../../../../../platform/label/common/label.js';
import { IQuickInputService } from '../../../../../platform/quickinput/common/quickInput.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { buildSessionRows, IPageSessionRow, IPendingFileStats } from '../../common/sessionRows.js';
import { ago, pendingFileTree, PendingTreeNode, toolSteps } from '../../common/pendingFileTree.js';
import { IAiCliDiffEditorService } from '../diff/aiCliDiffEditorService.js';
import { IAiCliDiffService } from '../diff/aiCliDiffService.js';
import { IAiCliSessionsService } from '../sessions/aiCliCoreSessions.js';
import { IAgentPopupContent } from './agentPopups.js';
import { chevron, codicon, fileIcon, isWatch, openPendingFile, svg } from './popupParts.js';

const STATE_LABEL: Record<string, string> = {
	needs: localize('aiCli.sessions.needs', "Needs you"),
	working: localize('aiCli.sessions.working', "Working"),
	doneUnseen: localize('aiCli.sessions.doneUnseen', "Done, not seen yet"),
	idle: localize('aiCli.sessions.idle', "Ready for your next message"),
	error: localize('aiCli.sessions.error', "Stopped with an error"),
	ended: localize('aiCli.sessions.ended', "Session ended"),
};

const KIND_LABEL: Record<string, string> = {
	claude: localize('aiCli.sessions.kindClaude', "Claude UI"),
	omp: localize('aiCli.sessions.kindOmp', "OMP"),
	terminal: localize('aiCli.sessions.kindTerminal', "Claude Code in a terminal tab"),
	external: localize('aiCli.sessions.kindExternal', "Claude Code outside this window"),
};

const OMP_ICON = 'vs/workbench/contrib/aiCli/browser/claudeUi/media/omp.svg';

/** A row's name: its label, else what kind of session it is (sub sessions lose their "\u21b3 ") */
export function sessionRowName(row: Pick<IPageSessionRow, 'label' | 'kind'>): string {
	return (row.label || KIND_LABEL[row.kind] || row.kind).replace(/^\u21b3\s*/, '');
}

/**
 * The Claude mascot built from parts so it can act out its state (agentPopups.css `.cw-*`): the
 * body with its eyes cut out by a mask, two arms, four legs. `uid` keeps the mask id unique.
 */
function clawdSprite(uid: string): SVGElement {
	const mask = `aicli-ss-cw-${uid}`;
	return svg('svg', { class: 'cw', viewBox: '0 0 44 36', 'aria-hidden': 'true' },
		svg('defs', {},
			svg('mask', { id: mask, maskUnits: 'userSpaceOnUse', x: -10, y: -20, width: 64, height: 70 },
				svg('rect', { x: 4, y: 0, width: 36, height: 27, fill: '#fff' }),
				svg('g', { class: 'cw-eyes' },
					svg('rect', { x: 8, y: 9, width: 4, height: 5, fill: '#000' }),
					svg('rect', { x: 32, y: 9, width: 4, height: 5, fill: '#000' })))),
		svg('g', { class: 'cw-jump' },
			svg('g', { class: 'cw-legs' }, ...[4, 12, 28, 36].map(x => svg('rect', { x, y: 26, width: 4, height: 10 }))),
			svg('g', { class: 'cw-top' },
				svg('rect', { class: 'cw-arm cw-arm-l', x: 0, y: 9, width: 4, height: 9 }),
				svg('rect', { class: 'cw-arm cw-arm-r', x: 40, y: 9, width: 4, height: 9 }),
				svg('rect', { x: 4, y: 0, width: 36, height: 27, mask: `url(#${mask})` }))));
}

/** `Edit(diffManager.ts)`: the tool name, then its argument dimmer */
function toolLine(parent: HTMLElement, text: string): void {
	const m = /^([A-Za-z_][\w.-]*)\((.*)\)$/.exec(text);
	if (m) {
		parent.append(`${m[1]} `, dom.$('span.ss-arg', undefined, m[2]));
	} else {
		parent.append(text);
	}
}

/**
 * The Sessions menu (the extension's `sessionsMenu.js` + `sessionRowsHtml.ts`): a card per session
 * in tab order, sub sessions under their parent; click brings its tab to front, its files open
 * from the "n files" block (Mark seen in Watch), right click: Open tab, Rename…, send its result,
 * Close tab; a card dragged onto a Claude UI card sends it its result (now or when it finishes).
 * Lines in the gutter join a waiting card to the cards it waits for; hovering a card dims the cards
 * outside its family. Live while open (a redraw waits while the mouse button is held).
 */
export class SessionsPopup extends Disposable implements IAgentPopupContent {
	readonly placement = 'anchor';
	readonly element: HTMLElement;
	private readonly list: HTMLElement;

	private readonly _onDidRequestClose = this._register(new Emitter<void>());
	readonly onDidRequestClose = this._onDidRequestClose.event;

	/** The one row whose file list is open */
	private filesOpen: string | undefined;
	private readonly toolsOpen = new Set<string>();
	/** Folded folders of the file lists, by row key + folder path */
	private readonly foldedDirs = new Set<string>();
	private rows: IPageSessionRow[] = [];
	private generation = 0;
	private readonly renderSoon = this._register(new RunOnceScheduler(() => void this.render(), 50));
	/** What the list was last drawn from: an unchanged redraw is skipped */
	private drawn: string | undefined;
	/**
	 * The mouse button is held over the list: replacing a card between a press and its release loses
	 * the click, so a redraw that comes meanwhile waits for the release (`held`) and runs after the click.
	 */
	private pressed = false;
	private held: IPageSessionRow[] | undefined;
	private readonly pressStore = this._register(new DisposableStore());
	private readonly releaseSoon = this._register(new RunOnceScheduler(() => {
		if (!this.pressed && this.held) {
			this.renderRows(this.held);
		}
	}, 0));
	/** The hovered card and its family (the tab it belongs to), kept across redraws */
	private hoverKey: string | undefined;
	private hoverFamily: string | undefined;
	/** A card held by the pointer: past a few pixels it is dragged (`ghost` follows the pointer) */
	private drag: { readonly row: HTMLElement; readonly key: string; readonly x: number; readonly y: number; readonly pointerId: number; ghost?: HTMLElement } | undefined;
	/** The click that follows a drop is part of the drag */
	private swallowClick = false;
	/** The dashed arrow from the dragged card to the card under the pointer (or where it was dropped) */
	private preview: { readonly from: string; readonly to: string | undefined } | undefined;
	/** The menu shown where a card was dropped */
	private ctx: HTMLElement | undefined;
	private readonly ctxStore = this._register(new DisposableStore());
	/** The card's context menu is shown (a native one can take the window's focus) */
	private contextMenuShown = false;

	constructor(
		@IAiCliSessionsService private readonly sessionsService: IAiCliSessionsService,
		@IAiCliDiffService private readonly diffService: IAiCliDiffService,
		@IAiCliDiffEditorService private readonly diffEditorService: IAiCliDiffEditorService,
		@IEditorService private readonly editorService: IEditorService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@ICommandService private readonly commandService: ICommandService,
		@IContextMenuService private readonly contextMenuService: IContextMenuService,
		@IQuickInputService private readonly quickInputService: IQuickInputService,
		@ILabelService private readonly labelService: ILabelService,
		@IModelService private readonly modelService: IModelService,
		@ILanguageService private readonly languageService: ILanguageService,
		@IDialogService private readonly dialogService: IDialogService,
	) {
		super();
		this.element = dom.$('.aicli-sessions-menu.show-file-icons', { role: 'menu', 'aria-label': localize('aiCli.sessions.menu', "Sessions") });
		this.list = dom.append(this.element, dom.$('.ss-list'));
		this._register(sessionsService.onDidChange(() => this.renderSoon.schedule()));
		this._register(diffService.onDidChangeDiffs(() => this.renderSoon.schedule()));
		this._register(diffService.onDidChangeAttribution(() => this.renderSoon.schedule()));
		this._register(configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(AiCliSetting.AgentModeStyle)) {
				this.renderSoon.schedule();
			}
		}));
		this._register(dom.addDisposableListener(this.list, dom.EventType.CLICK, e => this.onClick(e)));
		this._register(dom.addDisposableListener(this.list, dom.EventType.CONTEXT_MENU, e => this.onContextMenu(e)));
		this._register(dom.addDisposableListener(this.list, dom.EventType.KEY_DOWN, e => this.onKeyDown(e)));
		this._register(dom.addDisposableListener(this.list, dom.EventType.POINTER_DOWN, e => this.onPointerDown(e), true));
		// The click that ends a drag is not a click on a card
		this._register(dom.addDisposableListener(this.list, dom.EventType.CLICK, e => {
			if (this.swallowClick) {
				e.stopImmediatePropagation();
				e.preventDefault();
				this.swallowClick = false;
			}
		}, true));
		this._register(dom.addDisposableListener(this.list, dom.EventType.MOUSE_OVER, e => this.relate(this.rowOf(e.target))));
		this._register(dom.addDisposableListener(this.list, dom.EventType.MOUSE_LEAVE, () => this.relate(undefined)));
		// The lines follow the cards (a list opened, the popup or the view laid out)
		if (typeof ResizeObserver !== 'undefined') {
			const observer = new ResizeObserver(() => this.drawLinks());
			observer.observe(this.list);
			this._register(toDisposable(() => observer.disconnect()));
		}
		this._register(toDisposable(() => {
			this.closeCtx();
			this.endDrag();
		}));
		// The time in each state
		this._register(dom.disposableWindowInterval(dom.getWindow(this.element), () => this.refreshTimes(), 5000));
		this.renderRows(this.sessionsService.rows().map(row => ({ ...row, subagents: [...row.subagents], history: [...row.history] })));
		void this.render();
	}

	focus(): void {
		// eslint-disable-next-line no-restricted-syntax
		(this.list.querySelector<HTMLElement>('.ss-row[data-focus-tab]') ?? this.element).focus();
		this.drawLinks();
	}

	/** The anchored menu stays open when the window loses focus to the card's (native) context menu */
	keepOpenOnBlur(): boolean {
		return this.contextMenuShown;
	}

	/** The rows with the pending files each session wrote */
	private async render(): Promise<void> {
		const generation = ++this.generation;
		const stats = await this.diffService.getStats();
		if (generation !== this.generation || this._store.isDisposed) {
			return;
		}
		const metadata: IPendingFileStats[] = stats.map(s => ({ filePath: s.file.fsPath, additions: s.additions, deletions: s.deletions, hunks: s.hunks }));
		this.renderRows(buildSessionRows(this.sessionsService.rows(), path => this.diffService.sessionsOf(URI.file(path)), metadata, undefined, id => this.sessionsService.waitsFor(id)));
	}

	private renderRows(rows: IPageSessionRow[]): void {
		if (this.pressed) {
			this.held = rows;
			return;
		}
		this.held = undefined;
		const watch = isWatch(this.configurationService);
		const active = this.sessionsService.activeKey;
		const drawn = JSON.stringify([rows, watch, active]);
		if (drawn === this.drawn) {
			return;
		}
		this.drawn = drawn;
		this.rows = rows;
		const focused = dom.getActiveElement()?.closest?.('.ss-row')?.getAttribute('data-key');
		const scrollTop = this.element.scrollTop;
		const needs = rows.filter(row => row.state === 'needs').length;
		const head = dom.$('.ss-head', undefined,
			dom.$('span', undefined, localize('aiCli.sessions.title', "Sessions")),
			dom.$('span.ss-head-count', undefined, String(rows.length)));
		if (needs) {
			head.append(dom.$('span.ss-head-note', undefined, needs === 1 ? localize('aiCli.sessions.oneNeeds', "1 needs you") : localize('aiCli.sessions.manyNeed', "{0} need you", needs)));
		}
		if (rows.length === 0) {
			dom.reset(this.list, head, dom.$('.ss-note', undefined, localize('aiCli.sessions.none', "No agent sessions yet. Open Claude UI, OMP or run claude in a terminal tab.")));
			this.relateNow();
			return;
		}
		const labels = new Map(rows.map(row => [row.key, sessionRowName(row)]));
		dom.reset(this.list, head, ...rows.map((row, i) => this.renderRow(row, i, !!row.parentKey && rows[i + 1]?.parentKey !== row.parentKey, labels, watch, active)));
		this.element.scrollTop = scrollTop;
		if (focused) {
			// eslint-disable-next-line no-restricted-syntax
			this.list.querySelector<HTMLElement>(`.ss-row[data-key="${CSS.escape(focused)}"]`)?.focus();
		}
		this.drawLinks();
		this.relateNow();
	}

	private renderRow(row: IPageSessionRow, index: number, lastChild: boolean, labels: Map<string, string>, watch: boolean, active: string | undefined): HTMLElement {
		const name = sessionRowName(row);
		const el = dom.$('.ss-row', {
			'data-key': row.key,
			'data-kind': row.kind,
			tabindex: 0,
			role: 'menuitem',
			title: `${name}\n${row.parentKey ? localize('aiCli.sessions.sub', "Sub session") : KIND_LABEL[row.kind] ?? row.kind}\n${STATE_LABEL[row.state] ?? row.state}`,
		});
		el.classList.add(`state-${row.state}`);
		el.classList.toggle('child', !!row.parentKey);
		el.classList.toggle('last', lastChild);
		el.classList.toggle('outside', !row.tabId);
		el.classList.toggle('current', !!row.tabId && (row.key === active || row.tabId === active));
		el.classList.toggle('files-open', this.filesOpen === row.key);
		el.classList.toggle('tools-open', this.toolsOpen.has(row.key));
		if (row.tabId) {
			el.setAttribute('data-focus-tab', row.tabId);
		}
		if (row.parentKey) {
			el.setAttribute('data-parent', row.parentKey);
		}
		if (row.waitsFor?.length) {
			el.setAttribute('data-waits', row.waitsFor.join(' '));
		}
		el.setAttribute('data-label', name);

		// Mascot, name and what it is doing, time in this state, tools toggle
		const icon = dom.$('.ss-icon');
		if (row.kind === 'omp') {
			icon.append(dom.$('img', { src: FileAccess.asBrowserUri(OMP_ICON).toString(true), alt: '' }));
		} else if (row.kind === 'claude' || row.kind === 'terminal' || row.kind === 'external') {
			icon.append(clawdSprite(String(index)));
		} else {
			icon.append(codicon());
		}
		const n = row.subagents.length;
		if (n) {
			icon.append(dom.$('span.ss-badge', { title: `${n === 1 ? localize('aiCli.sessions.oneSubagent', "1 subagent running") : localize('aiCli.sessions.subagents', "{0} subagents running", n)}\n${row.subagents.join('\n')}` }, n > 99 ? '99+' : String(n)));
		}
		icon.append(dom.$('span.ss-dot'));
		const doing = dom.$('.ss-doing');
		this.renderDoing(doing, row, labels);
		if (row.activity) {
			doing.title = row.activity;
		}
		const top = dom.$('.ss-top', undefined, icon, dom.$('.ss-main', undefined, dom.$('.ss-name', undefined, name), doing));
		if (row.subSessions?.length) {
			const count = row.subSessions.length;
			top.append(dom.$('span.ss-subs', { title: `${count === 1 ? localize('aiCli.sessions.oneSub', "1 running sub session") : localize('aiCli.sessions.subs', "{0} running sub sessions", count)}\n${row.subSessions.join('\n')}` }, `\u21b3 ${count}`));
		}
		top.append(dom.$('span.ss-time', { 'data-since': row.since, title: localize('aiCli.sessions.time', "Time in this state") }, ago(row.since, Date.now())));
		// Tools only while the turn runs (or waits on the user mid-turn)
		const tools = row.state === 'working' || row.state === 'needs' ? toolSteps(row.history) : [];
		if (tools.length) {
			const label = localize('aiCli.sessions.tools', "Tools this session ran");
			const toggle = dom.$('button.ss-tools-btn', { type: 'button', 'data-open-tools': row.key, title: label, 'aria-label': label });
			toggle.append(chevron());
			top.append(toggle);
		}
		el.append(top);

		if (tools.length) {
			el.append(dom.$('.ss-tools', undefined, ...tools.map((tool, i) => {
				const line = dom.$('.ss-tool');
				line.classList.toggle('now', i === 0 && row.state === 'working');
				const text = dom.append(line, dom.$('span.ss-ttext'));
				toolLine(text, tool.text);
				if (tool.n > 1) {
					line.append(dom.$('span.ss-tn', undefined, `×${tool.n}`));
				}
				return line;
			})));
		}

		// The tabs it waits for: × stops waiting
		if (row.waitsFor?.length && row.tabId) {
			el.append(dom.$('.ss-waits', undefined, ...row.waitsFor.map(key => {
				const other = labels.get(key) ?? key;
				const stop = localize('aiCli.sessions.stopWaiting', "Stop waiting");
				return dom.$('span.ss-wait', { title: localize('aiCli.sessions.waitTitle', "When \"{0}\" finishes, its result is sent here", other) },
					'→ ', dom.$('span.ss-wait-name', undefined, other),
					dom.$('button', { type: 'button', 'data-unwait': key, 'data-target': row.tabId!, title: stop, 'aria-label': stop }, '×'));
			})));
		}

		// The files it changed
		if (row.files) {
			const files = dom.$('button.ss-files', { type: 'button', 'data-open-files': row.key, title: localize('aiCli.sessions.showFiles', "Show the files this session changed") });
			files.append(chevron(), row.files === 1 ? localize('aiCli.sessions.oneFile', "1 file") : localize('aiCli.sessions.files', "{0} files", row.files),
				dom.$('span.ss-add', undefined, `+${row.additions ?? 0}`), dom.$('span.ss-del', undefined, `\u2212${row.deletions ?? 0}`));
			const changes = dom.$('.ss-changes', undefined, files);
			if (watch) {
				changes.append(dom.$('button.ss-seen', { type: 'button', 'data-seen-session': row.key, title: localize('aiCli.sessions.markSeenTitle', "Count this session's changes as seen") }, localize('aiCli.sessions.markSeen', "Mark seen")));
			}
			el.append(changes);
		} else {
			el.append(dom.$('.ss-changes.empty', undefined, row.kind === 'external' ? localize('aiCli.sessions.outside', "Outside this window") : localize('aiCli.sessions.noChanges', "No changes yet")));
		}
		if (row.fileList?.length) {
			const tree = pendingFileTree(row.fileList, file => this.labelService.getUriLabel(URI.file(file.filePath), { relative: true }).split(/[\\/]/).filter(Boolean), false);
			el.append(dom.$('.ss-flist', undefined, ...this.renderTree(row.key, tree, 0)));
		}
		return el;
	}

	/** What the session is doing, in its own words (the state itself is the mascot's job) */
	private renderDoing(parent: HTMLElement, row: IPageSessionRow, labels: Map<string, string>): void {
		if (row.waitsFor?.length && (row.state === 'idle' || row.state === 'doneUnseen')) {
			const names = row.waitsFor.map(key => labels.get(key) ?? key);
			parent.append(dom.$('span.ss-muted', undefined, localize('aiCli.sessions.waitingFor', "Waiting for {0}", names.join(', '))));
			return;
		}
		if (!row.activity) {
			return;
		}
		const subs = row.subSessions?.length ?? 0;
		if (row.state === 'working' && subs && row.activity.startsWith('Sub session(')) {
			parent.append(subs === 1 ? localize('aiCli.sessions.waitingOneSub', "Waiting for 1 sub session") : localize('aiCli.sessions.waitingSubs', "Waiting for {0} sub sessions", subs));
			return;
		}
		if (row.state === 'working') {
			toolLine(parent, row.activity);
		} else {
			parent.append(row.activity);
		}
	}

	private renderTree(key: string, nodes: readonly PendingTreeNode<IPendingFileStats>[], depth: number): HTMLElement[] {
		return nodes.map(node => {
			if (node.type === 'folder') {
				const dir = dom.$('.ss-dir', { 'data-dir': node.path });
				dir.classList.toggle('collapsed', this.foldedDirs.has(`${key}\n${node.path}`));
				const toggle = dom.$('button.ss-trow', { type: 'button', 'data-toggle-dir': '1', style: `--d:${depth}`, title: node.path });
				toggle.append(dom.$('span.ss-twist', undefined, chevron()), dom.$('span.ss-fname', undefined, node.label));
				dir.append(toggle, dom.$('.ss-kids', { style: `--d:${depth}` }, ...this.renderTree(key, node.children, depth + 1)));
				return dir;
			}
			const file = node.file;
			const button = dom.$('button.ss-trow', { type: 'button', 'data-path': file.filePath, style: `--d:${depth}`, title: file.filePath });
			button.append(dom.$('span.ss-twist'), fileIcon(this.modelService, this.languageService, URI.file(file.filePath)), dom.$('span.ss-fname', undefined, node.name),
				dom.$('span.ss-fstat', undefined, dom.$('span.ss-add', undefined, `+${file.additions}`), dom.$('span.ss-del', undefined, `\u2212${file.deletions}`)));
			return button;
		});
	}

	private refreshTimes(): void {
		const now = Date.now();
		// eslint-disable-next-line no-restricted-syntax
		this.list.querySelectorAll<HTMLElement>('.ss-time[data-since]').forEach(el => {
			el.textContent = ago(Number(el.getAttribute('data-since')), now);
		});
	}

	private rowOf(target: EventTarget | null): HTMLElement | undefined {
		const el = target as Element | null;
		return el?.closest?.<HTMLElement>('.ss-row') ?? undefined;
	}

	private onClick(e: MouseEvent): void {
		const target = e.target as Element | null;
		const row = this.rowOf(target);
		if (!target?.closest || !row) {
			return;
		}
		const key = row.getAttribute('data-key')!;
		const button = target.closest<HTMLElement>('button');
		if (button && row.contains(button)) {
			e.stopPropagation();
			if (button.hasAttribute('data-unwait')) {
				this.sessionsService.unwait(button.getAttribute('data-unwait')!, button.getAttribute('data-target')!);
			} else if (button.hasAttribute('data-seen-session')) {
				this.markSeen(key);
			} else if (button.hasAttribute('data-open-files')) {
				this.filesOpen = this.filesOpen === key ? undefined : key;
				// eslint-disable-next-line no-restricted-syntax
				this.list.querySelectorAll('.ss-row').forEach(other => other.classList.toggle('files-open', other.getAttribute('data-key') === this.filesOpen));
				this.drawLinks();
			} else if (button.hasAttribute('data-open-tools')) {
				if (!this.toolsOpen.delete(key)) {
					this.toolsOpen.add(key);
				}
				row.classList.toggle('tools-open', this.toolsOpen.has(key));
				this.drawLinks();
			} else if (button.hasAttribute('data-toggle-dir')) {
				const dir = button.closest('.ss-dir')!;
				const id = `${key}\n${dir.getAttribute('data-dir')}`;
				if (!this.foldedDirs.delete(id)) {
					this.foldedDirs.add(id);
				}
				dir.classList.toggle('collapsed', this.foldedDirs.has(id));
				this.drawLinks();
			} else if (button.hasAttribute('data-path')) {
				this.openFile(URI.file(button.getAttribute('data-path')!));
			}
			return;
		}
		// The tools and files lists are not the card's click
		if (target.closest('.ss-tools, .ss-flist, .ss-wait')) {
			return;
		}
		this.focusTab(key);
	}

	private onKeyDown(e: KeyboardEvent): void {
		const row = this.rowOf(e.target);
		if (!row || e.target !== row) {
			return;
		}
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			this.focusTab(row.getAttribute('data-key')!);
		} else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			// eslint-disable-next-line no-restricted-syntax
			const rows = [...this.list.querySelectorAll<HTMLElement>('.ss-row')];
			const next = rows[rows.indexOf(row) + (e.key === 'ArrowDown' ? 1 : -1)];
			next?.focus();
		} else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
			e.preventDefault();
			const rect = row.getBoundingClientRect();
			this.showRowMenu(row.getAttribute('data-key')!, { x: rect.left + 16, y: rect.top + 16 });
		}
	}

	private onContextMenu(e: MouseEvent): void {
		const row = this.rowOf(e.target);
		if (!row) {
			return;
		}
		e.preventDefault();
		e.stopPropagation();
		// The menu can take the release of the button
		this.release();
		this.showRowMenu(row.getAttribute('data-key')!, { x: e.clientX, y: e.clientY });
	}

	/** Brings the session's tab to front; the menu closes. A session outside this window has no tab: a dialog says where it is. */
	focusTab(key: string): void {
		const row = this.rows.find(r => r.key === key);
		if (row?.kind === 'external') {
			void this.dialogService.info(
				localize('aiCli.sessions.openElsewhere', "\"{0}\" is open somewhere else", sessionRowName(row)),
				localize('aiCli.sessions.openElsewhereDetail', "This Claude Code session runs outside this window (another window, another editor or a terminal). Switch to it there to see it."),
			);
			return;
		}
		if (!row?.tabId) {
			return;
		}
		this._onDidRequestClose.fire();
		this.sessionsService.reveal(key);
	}

	markSeen(key: string): void {
		this.diffService.markSeen(this.diffService.pendingFilesOf(key));
	}

	openFile(file: URI): void {
		this._onDidRequestClose.fire();
		void openPendingFile(file, this.diffEditorService, this.editorService, this.configurationService, this.commandService);
	}

	/** The card's own actions: Open tab, Rename…, its result to a Claude chat (now or when it finishes), Close tab */
	rowActions(key: string): IAction[] {
		const row = this.rows.find(r => r.key === key);
		if (!row?.tabId) {
			return [];
		}
		const chats = this.rows.filter(other => other.key !== key && other.tabId && this.sessionsService.isChat(other.key));
		const waits = new Set(chats.filter(chat => this.sessionsService.waitsFor(chat.tabId!).includes(key)).map(chat => chat.key));
		const actions: IAction[] = [
			toAction({ id: 'aiCli.sessions.open', label: localize('aiCli.sessions.openTab', "Open tab"), run: () => this.focusTab(key) }),
			toAction({ id: 'aiCli.sessions.rename', label: localize('aiCli.sessions.rename', "Rename\u2026"), run: () => this.rename(key) }),
		];
		if (chats.length) {
			actions.push(new Separator(),
				new SubmenuAction('aiCli.sessions.send', localize('aiCli.sessions.sendResult', "Send Result To"), chats.map(chat =>
					toAction({ id: `aiCli.sessions.send.${chat.key}`, label: sessionRowName(chat), run: () => this.sessionsService.sendResult(key, chat.key) }))),
				new SubmenuAction('aiCli.sessions.wait', localize('aiCli.sessions.sendWhenDone', "Send Result When Done To"), chats.map(chat => {
					const waiting = waits.has(chat.key);
					return toAction({
						id: `aiCli.sessions.wait.${chat.key}`, label: sessionRowName(chat), checked: waiting,
						run: () => waiting ? this.sessionsService.unwait(key, chat.key) : this.sessionsService.wait(key, chat.key),
					});
				})));
		}
		actions.push(new Separator(), toAction({ id: 'aiCli.sessions.close', label: localize('aiCli.sessions.closeTab', "Close tab"), run: () => this.sessionsService.close(key) }));
		return actions;
	}

	private showRowMenu(key: string, anchor: { x: number; y: number }): void {
		const actions = this.rowActions(key);
		if (actions.length) {
			this.closeCtx();
			this.contextMenuShown = true;
			this.contextMenuService.showContextMenu({ getAnchor: () => anchor, getActions: () => actions, onHide: () => this.contextMenuShown = false });
		}
	}

	private async rename(key: string): Promise<void> {
		const row = this.rows.find(r => r.key === key);
		if (!row) {
			return;
		}
		this._onDidRequestClose.fire();
		// The tab's title (the user's own name when they gave one)
		const title = await this.quickInputService.input({
			title: localize('aiCli.sessions.renameTitle', "Rename tab"),
			value: row.label || sessionRowName(row),
			prompt: localize('aiCli.sessions.renamePrompt', "Leave empty to go back to the automatic name"),
		});
		if (title !== undefined) {
			this.sessionsService.rename(key, title);
		}
	}

	// ---- Press, drag and drop (the extension's SESSION_LIST_CLIENT)

	/**
	 * A press on the list holds the redraws until its release; a press on a card of this window (not
	 * on its buttons, chips or open lists) may become a drag: pointer events, as the extension's.
	 */
	private onPointerDown(e: PointerEvent): void {
		const targetWindow = dom.getWindow(this.element);
		this.pressed = true;
		this.pressStore.clear();
		this.pressStore.add(dom.addDisposableListener(targetWindow.document, dom.EventType.POINTER_MOVE, (ev: PointerEvent) => this.onDragMove(ev)));
		this.pressStore.add(dom.addDisposableListener(targetWindow.document, dom.EventType.POINTER_UP, (ev: PointerEvent) => {
			this.onDragEnd(ev);
			this.release();
		}, true));
		this.pressStore.add(dom.addDisposableListener(targetWindow.document, 'pointercancel', () => {
			this.endDrag();
			this.clearDrop();
			this.release();
		}, true));
		this.pressStore.add(dom.addDisposableListener(targetWindow.document, dom.EventType.KEY_DOWN, (ev: KeyboardEvent) => {
			if (ev.key === 'Escape' && this.drag) {
				this.endDrag();
				this.clearDrop();
			}
		}));
		this.pressStore.add(dom.addDisposableListener(targetWindow, dom.EventType.BLUR, () => {
			this.endDrag();
			this.release();
		}));
		if (e.button !== 0) {
			return;
		}
		const target = e.target as Element | null;
		const row = target?.closest?.<HTMLElement>('.ss-row[data-focus-tab]');
		if (!row || target!.closest('button, .ss-flist, .ss-tools, .ss-wait')) {
			return;
		}
		this.drag = { row, key: row.getAttribute('data-key')!, x: e.clientX, y: e.clientY, pointerId: e.pointerId };
	}

	/** The button is up: a redraw that waited runs after the click it ends */
	private release(): void {
		if (!this.pressed) {
			return;
		}
		this.pressed = false;
		this.pressStore.clear();
		if (this.held) {
			this.releaseSoon.schedule();
		}
	}

	/** Where the drop menu, the label under the pointer and the drag cursor go: over the workbench */
	private overlayHost(): HTMLElement {
		return this.element.closest<HTMLElement>('.monaco-workbench') ?? dom.getWindow(this.element).document.body;
	}

	/** The Claude UI card under the pointer, other than the dragged one */
	private dropRowAt(x: number, y: number): HTMLElement | undefined {
		const el = dom.getWindow(this.element).document.elementFromPoint(x, y);
		const row = el && this.list.contains(el) ? el.closest<HTMLElement>('.ss-row[data-focus-tab]') : null;
		return row && this.drag && row.getAttribute('data-key') !== this.drag.key && row.getAttribute('data-kind') === 'claude' ? row : undefined;
	}

	private onDragMove(e: PointerEvent): void {
		const drag = this.drag;
		if (!drag || e.pointerId !== drag.pointerId) {
			return;
		}
		if (!drag.ghost) {
			if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) < 6) {
				return;
			}
			this.closeCtx();
			drag.ghost = dom.append(this.overlayHost(), dom.$('.ss-ghost', undefined, drag.row.getAttribute('data-label') || 'tab'));
			drag.row.classList.add('dragging');
			this.overlayHost().classList.add('ss-dragging');
		}
		e.preventDefault();
		drag.ghost.style.left = `${e.clientX + 12}px`;
		drag.ghost.style.top = `${e.clientY + 8}px`;
		const to = this.dropRowAt(e.clientX, e.clientY)?.getAttribute('data-key') ?? undefined;
		if (!this.preview || this.preview.to !== to) {
			this.preview = { from: drag.key, to };
			this.drawLinks();
		}
	}

	/** Released over a Claude UI card: the menu (read the result now, or when it finishes) */
	private onDragEnd(e: PointerEvent): void {
		const drag = this.drag;
		if (!drag || e.pointerId !== drag.pointerId) {
			return;
		}
		const moved = !!drag.ghost;
		const from = drag.key;
		const row = moved ? this.dropRowAt(e.clientX, e.clientY) : undefined;
		this.endDrag();
		if (!moved) {
			return;
		}
		// Where the source sits from the target, for the menu's heading
		// eslint-disable-next-line no-restricted-syntax
		const rows = [...this.list.querySelectorAll<HTMLElement>('.ss-row')];
		const srcAbove = row ? rows.findIndex(r => r.getAttribute('data-key') === from) < rows.indexOf(row) : true;
		// The click that follows the release is part of the drag, not a click on the card
		this.swallowClick = true;
		dom.getWindow(this.element).setTimeout(() => this.swallowClick = false, 0);
		if (!row) {
			this.clearDrop();
			return;
		}
		const to = row.getAttribute('data-key')!;
		const name = drag.row.getAttribute('data-label') || 'tab';
		// The dashed arrow stays while the menu is open: source (dashed outline) → this card
		this.preview = { from, to };
		this.drawLinks();
		this.openDropMenu(localize('aiCli.sessions.dropTitle', "{0} {1}  \u2192  {2} (this card)", srcAbove ? '\u2191' : '\u2193', name, row.getAttribute('data-label') || 'tab'), [
			{ label: localize('aiCli.sessions.readNow', "Read its result now"), run: () => { this.clearDrop(); this.sessionsService.sendResult(from, to); } },
			{ label: localize('aiCli.sessions.readWhenDone', "Read its result when it finishes"), run: () => { this.clearDrop(); this.sessionsService.wait(from, to); } },
		], e.clientX, e.clientY);
	}

	private endDrag(): void {
		const drag = this.drag;
		if (!drag) {
			return;
		}
		this.drag = undefined;
		drag.ghost?.remove();
		drag.row.classList.remove('dragging');
		this.overlayHost().classList.remove('ss-dragging');
	}

	private clearDrop(): void {
		this.preview = undefined;
		this.drawLinks();
	}

	/** The menu where a card was dropped, drawn as the extension's (`.ss-ctx`): a heading and its items */
	private openDropMenu(title: string, items: { label: string; run: () => void }[], x: number, y: number): void {
		this.closeCtx();
		const targetWindow = dom.getWindow(this.element);
		const ctx = this.ctx = dom.append(this.overlayHost(), dom.$('.ss-ctx', { role: 'menu', tabindex: -1 }));
		ctx.append(dom.$('.ss-ctx-title', undefined, title));
		for (const item of items) {
			const button = dom.append(ctx, dom.$<HTMLButtonElement>('button', { type: 'button', role: 'menuitem' }, item.label));
			this.ctxStore.add(dom.addDisposableListener(button, dom.EventType.CLICK, e => {
				e.stopPropagation();
				this.closeCtx();
				item.run();
			}));
		}
		this.ctxStore.add(dom.addDisposableListener(ctx, dom.EventType.KEY_DOWN, (e: KeyboardEvent) => {
			// eslint-disable-next-line no-restricted-syntax
			const buttons = [...ctx.querySelectorAll<HTMLElement>('button:not([disabled])')];
			const at = buttons.indexOf(dom.getActiveElement() as HTMLElement);
			if (e.key === 'Escape') {
				e.preventDefault();
				e.stopPropagation();
				this.closeCtx();
				this.clearDrop();
			} else if (e.key === 'ArrowDown' && buttons.length) {
				e.preventDefault();
				buttons[(at + 1) % buttons.length].focus();
			} else if (e.key === 'ArrowUp' && buttons.length) {
				e.preventDefault();
				buttons[(at - 1 + buttons.length) % buttons.length].focus();
			}
		}));
		this.ctxStore.add(dom.addDisposableListener(targetWindow.document, dom.EventType.MOUSE_DOWN, (e: MouseEvent) => {
			if (!ctx.contains(e.target as Node)) {
				this.closeCtx();
				this.clearDrop();
			}
		}, true));
		this.ctxStore.add(dom.addDisposableListener(targetWindow, dom.EventType.BLUR, () => {
			this.closeCtx();
			this.clearDrop();
		}));
		this.ctxStore.add(dom.addDisposableListener(targetWindow, dom.EventType.RESIZE, () => {
			this.closeCtx();
			this.clearDrop();
		}));
		// eslint-disable-next-line no-restricted-syntax
		ctx.querySelector<HTMLElement>('button:not([disabled])')?.focus();
		const width = ctx.offsetWidth, height = ctx.offsetHeight;
		ctx.style.left = `${Math.max(4, Math.min(x, targetWindow.innerWidth - width - 4))}px`;
		ctx.style.top = `${Math.max(4, Math.min(y, targetWindow.innerHeight - height - 4))}px`;
	}

	private closeCtx(): void {
		this.ctxStore.clear();
		this.ctx?.remove();
		this.ctx = undefined;
	}

	// ---- Relations: hover dims the cards outside the family, lines join the waits

	/** Hovering a card of a family (a tab and its sub sessions) dims the cards outside it */
	private relate(row: HTMLElement | undefined): void {
		this.hoverKey = row?.getAttribute('data-key') ?? undefined;
		this.hoverFamily = row ? (row.getAttribute('data-parent') ?? this.hoverKey) : undefined;
		this.relateNow();
	}

	private relateNow(): void {
		const family = this.hoverFamily;
		const hovered = this.hoverKey;
		// eslint-disable-next-line no-restricted-syntax
		const rows = [...this.list.querySelectorAll<HTMLElement>('.ss-row')];
		const hoveredRow = rows.find(r => r.getAttribute('data-key') === hovered);
		const hoveredWaits = (hoveredRow?.getAttribute('data-waits') ?? '').split(' ');
		// A family: the tab and its sub sessions, plus the tabs linked to the hovered one by a wait
		const members = family ? rows.filter(r => {
			const key = r.getAttribute('data-key')!;
			if (key === family || r.getAttribute('data-parent') === family) {
				return true;
			}
			const waits = (r.getAttribute('data-waits') ?? '').split(' ');
			return (!!hovered && waits.includes(hovered)) || hoveredWaits.includes(key);
		}) : [];
		// eslint-disable-next-line no-restricted-syntax
		this.list.querySelectorAll('.ss-links path').forEach(path => {
			path.classList.toggle('related', !!hovered && (path.getAttribute('data-source') === hovered || path.getAttribute('data-target') === hovered));
		});
		this.list.classList.toggle('relating', members.length > 1);
		rows.forEach(r => r.classList.toggle('related', members.length > 1 && members.includes(r)));
	}

	/**
	 * Lines in the gutter: from a card waited for to the card waiting (its chips), arrowhead at the
	 * waiting card, coloured by the state of the card waited for, two lanes at most; plus, while a
	 * card is dragged onto another or the drop menu is open, a dashed arrow from the dragged card
	 * (the source) to the target, so the direction is clear even when both tabs have the same name.
	 */
	private drawLinks(): void {
		const list = this.list;
		// eslint-disable-next-line no-restricted-syntax
		list.querySelector('.ss-links')?.remove();
		// eslint-disable-next-line no-restricted-syntax
		list.querySelectorAll('.drag-source, .drop-target').forEach(row => row.classList.remove('drag-source', 'drop-target'));
		// eslint-disable-next-line no-restricted-syntax
		const rowByKey = (key: string) => list.querySelector<HTMLElement>(`.ss-row[data-key="${CSS.escape(key)}"]`) ?? undefined;
		const pairs: [HTMLElement, HTMLElement][] = [];
		// eslint-disable-next-line no-restricted-syntax
		list.querySelectorAll<HTMLElement>('.ss-row[data-waits]').forEach(target => {
			for (const key of (target.getAttribute('data-waits') ?? '').split(' ').filter(Boolean)) {
				const source = rowByKey(key);
				if (source) {
					pairs.push([source, target]);
				}
			}
		});
		const ps = this.preview && rowByKey(this.preview.from);
		const pt = this.preview?.to !== undefined ? rowByKey(this.preview.to) : undefined;
		ps?.classList.add('drag-source');
		pt?.classList.add('drop-target');
		const base = list.getBoundingClientRect();
		// Not laid out yet (the popup is not shown, the view is hidden): drawn when it is
		if ((!pairs.length && !(ps && pt)) || base.width === 0) {
			return;
		}
		const links = svg('svg', { class: 'ss-links' });
		const targetWindow = dom.getWindow(list);
		pairs.slice(0, 2).forEach(([source, target], lane) => {
			const glow = targetWindow.getComputedStyle(source).getPropertyValue('--glow').trim();
			this.linkPath(links, base, source, target, lane, glow || 'var(--ss-fg-36)');
		});
		if (ps && pt) {
			this.linkPath(links, base, ps, pt, Math.min(pairs.length, 2), 'var(--vscode-focusBorder, #007fd4)', 'preview');
		}
		list.insertBefore(links, list.firstChild);
		this.relateNow();
	}

	private linkPath(links: SVGElement, base: DOMRect, source: HTMLElement, target: HTMLElement, lane: number, color: string, cls?: string): void {
		const s = source.getBoundingClientRect(), t = target.getBoundingClientRect();
		const x = 2.5 + lane * 3;
		const y1 = s.top - base.top + 16, y2 = t.top - base.top + 16;
		const sx = s.left - base.left, tx = t.left - base.left;
		const dir = y2 > y1 ? 1 : -1;
		const r = Math.min(4, Math.abs(y2 - y1) / 2);
		const line = `M${sx} ${y1} H${x + r} Q${x} ${y1} ${x} ${y1 + dir * r} V${y2 - dir * r} Q${x} ${y2} ${x + r} ${y2} H${tx - 1}`;
		const head = `M${tx - 4} ${y2 - 3} L${tx - 1} ${y2} L${tx - 4} ${y2 + 3}`;
		for (const d of [line, head]) {
			// Inline style, not the stroke attribute: the colour can be a var()
			const attributes: Record<string, string> = { d, style: `stroke: ${color}`, 'data-source': source.getAttribute('data-key')!, 'data-target': target.getAttribute('data-key')! };
			if (cls) {
				attributes.class = cls;
			}
			links.append(svg('path', attributes));
		}
	}
}
