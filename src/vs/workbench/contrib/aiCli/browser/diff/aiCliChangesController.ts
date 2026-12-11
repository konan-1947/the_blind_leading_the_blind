/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/aiCliChanges.css';
import { $, addDisposableListener, EventType } from '../../../../../base/browser/dom.js';
import { RunOnceScheduler } from '../../../../../base/common/async.js';
import { IMarkdownString, MarkdownString } from '../../../../../base/common/htmlContent.js';
import { Disposable, DisposableStore, toDisposable } from '../../../../../base/common/lifecycle.js';
import { isEqual } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { toAction } from '../../../../../base/common/actions.js';
import { applyFontInfo } from '../../../../../editor/browser/config/domFontInfo.js';
import { ICodeEditor, IOverlayWidget, IViewZone, IViewZoneChangeAccessor } from '../../../../../editor/browser/editorBrowser.js';
import { EditorContributionInstantiation, registerEditorContribution } from '../../../../../editor/browser/editorExtensions.js';
import { EditorOption } from '../../../../../editor/common/config/editorOptions.js';
import { Range } from '../../../../../editor/common/core/range.js';
import { DetailedLineRangeMapping } from '../../../../../editor/common/diff/rangeMapping.js';
import { IEditorContribution } from '../../../../../editor/common/editorCommon.js';
import { IModelDeltaDecoration, ITextModel, MinimapPosition, OverviewRulerLane, TrackedRangeStickiness } from '../../../../../editor/common/model.js';
import { ModelDecorationOptions } from '../../../../../editor/common/model/textModel.js';
import { localize } from '../../../../../nls.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IContextKey, IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '../../../../../platform/contextview/browser/contextView.js';
import { IHoverService } from '../../../../../platform/hover/browser/hover.js';
import { IKeybindingService } from '../../../../../platform/keybinding/common/keybinding.js';
import { AiCliEditorPending } from '../../common/aiCli.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { UNKNOWN_SESSION } from '../../common/attributionLedger.js';
import { toLf } from '../../common/eol.js';
import { AiChangeKind, aiChangeViews, computeHunks, hunkAtLine, IAiChangeView, IHunkMapping, IHunkResolution, nextHunk, previousHunk, resolveHunk } from '../../common/hunks.js';
import { IAiCliDiffEditorService } from './aiCliDiffEditorService.js';
import { IAiCliDiffService } from './aiCliDiffService.js';

/** Content edits are shown after this quiet time (a baseline change at once). */
const UPDATE_DELAY_MS = 150;
/** The extension's file tab header (`.ft-head`, min-height 32px) and its bars (`.ft-bar`, min-height 28px). */
const HEADER_HEIGHT = 32;
const BAR_HEIGHT = 28;

/** The extension's one green (`.aggregate-diff-added-line` / `-gutter`) and red (`.aggregate-diff-removed-zone`). */
const ADDED_RULER = 'rgba(46, 160, 67, 0.55)';
const REMOVED_RULER = 'rgba(248, 81, 73, 0.95)';

function decoration(description: string): ModelDecorationOptions {
	return ModelDecorationOptions.register({
		description,
		className: 'aicli-diff-added-line',
		linesDecorationsClassName: 'aicli-diff-added-gutter',
		isWholeLine: true,
		stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
		overviewRuler: { color: ADDED_RULER, position: OverviewRulerLane.Left },
		minimap: { color: ADDED_RULER, position: MinimapPosition.Gutter },
	});
}

// Added and changed lines look the same (the extension has one green); the descriptions tell them apart.
const addedLines = decoration('aicli-change-added');
const modifiedLines = decoration('aicli-change-modified');
const removedMarker = ModelDecorationOptions.register({
	description: 'aicli-change-removed',
	overviewRuler: { color: REMOVED_RULER, position: OverviewRulerLane.Left },
	minimap: { color: REMOVED_RULER, position: MinimapPosition.Gutter },
});

/** A change block as the extension's buttons and ↑ / ↓ see it: the lines of the current content it covers. */
interface IChangeBlock {
	readonly startLine: number;
	readonly endLine: number;
}

function changeBlocks(hunks: readonly IHunkMapping[], lineCount: number): IChangeBlock[] {
	return hunks.map(hunk => {
		const startLine = Math.min(lineCount, Math.max(1, hunk.modified.startLineNumber));
		const added = hunk.modified.endLineNumberExclusive - hunk.modified.startLineNumber;
		const endLine = added > 0 ? Math.min(lineCount, hunk.modified.endLineNumberExclusive - 1) : startLine;
		return { startLine, endLine };
	});
}

/** Diff: the AI's changes on the text (default). Source: the plain text (the extension's Source mode, and "Open in editor"). */
export type AiCliChangesMode = 'diff' | 'source';

/**
 * Shows the AI's changes to a pending file (`IAiCliDiffService` has a baseline) in the file's
 * normal text editor, the extension's way (res/webview/fileTab.js, diff.monaco.js): added and
 * changed lines one green, removed lines plain red text in view zones above them. A header above
 * line 1 has the path, the sessions that wrote the file, ↑ n / N ↓, Preview / Source / Diff for
 * rendered files, Mark seen (Watch) or Accept file / Reject file (Review) and "⋯"; under it the
 * lock bar while a writer is working (the editor is read only) and the conflict bar when the file
 * changed under unsaved edits. In Review style the block under the mouse (else at the cursor) gets
 * an Accept / Reject bar at its right edge.
 */
export class AiCliChangesController extends Disposable implements IEditorContribution {

	static readonly ID = 'editor.contrib.aiCliChanges';

	static get(editor: ICodeEditor): AiCliChangesController | null {
		return editor.getContribution<AiCliChangesController>(AiCliChangesController.ID);
	}

	private readonly pendingKey: IContextKey<boolean>;
	private readonly rendering = this._register(new DisposableStore());
	private readonly updateSoon = this._register(new RunOnceScheduler(() => this.update(), UPDATE_DELAY_MS));
	private readonly enabled: boolean;

	private file: URI | undefined;
	private original: string[] = [];
	private _hunks: readonly DetailedLineRangeMapping[] = [];
	/**
	 * What `_hunks` were computed from: an update for anything else (a mode, layout, conflict or
	 * attribution change) reuses them instead of diffing the file again on the main thread.
	 */
	private computedFor: { readonly model: ITextModel; readonly versionId: number; readonly baseline: string } | undefined;
	private blocks: IChangeBlock[] = [];
	private header: AiCliChangesHeader | undefined;
	private hunkBar: AiCliHunkBar | undefined;
	private _mode: AiCliChangesMode = 'diff';
	/** The block the last ↑ / ↓ or the cursor was in (the extension's `groupIdx`): -1 until then. */
	private navIndex = -1;
	/** The block whose Accept / Reject bar shows: under the mouse, else at the cursor. */
	private hovered = -1;
	/** An Accept / Reject is being written: the buttons are disabled meanwhile. */
	private _inFlight = false;
	/** The editor's read only options before a working writer locked it. */
	private lockedFrom: { readOnly: boolean; message: IMarkdownString | undefined } | undefined;

	constructor(
		private readonly editor: ICodeEditor,
		@IAiCliDiffService private readonly diffService: IAiCliDiffService,
		@IAiCliDiffEditorService private readonly diffEditorService: IAiCliDiffEditorService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IContextMenuService private readonly contextMenuService: IContextMenuService,
		@IHoverService private readonly hoverService: IHoverService,
		@IKeybindingService private readonly keybindingService: IKeybindingService,
	) {
		super();
		this.pendingKey = AiCliEditorPending.bindTo(contextKeyService);
		this.enabled = !editor.isSimpleWidget && !editor.getOption(EditorOption.inDiffEditor);
		if (!this.enabled) {
			return;
		}

		this._register(editor.onDidChangeModel(() => {
			this._mode = 'diff';
			this.clear();
			this.updateNow();
		}));
		this._register(editor.onDidChangeModelContent(() => {
			if (this.file) {
				this.updateSoon.schedule();
			}
		}));
		this._register(editor.onDidChangeModelLanguage(() => this.updateSoon.schedule()));
		this._register(editor.onDidChangeConfiguration(e => {
			if (this.file && (e.hasChanged(EditorOption.fontInfo) || e.hasChanged(EditorOption.lineHeight) || e.hasChanged(EditorOption.layoutInfo))) {
				this.updateSoon.schedule();
			}
		}));
		this._register(editor.onDidChangeCursorPosition(e => {
			const at = this.blockAt(e.position.lineNumber);
			if (at >= 0 && at !== this.navIndex) {
				this.navIndex = at;
				this.header?.updateCounter();
			}
			this.hoverFromCursor();
		}));
		// The extension's hunk bar: the block under the mouse keeps it until the mouse is over another block
		this._register(editor.onMouseMove(e => {
			const line = e.target.position?.lineNumber;
			const at = line ? this.blockAt(line) : -1;
			if (at !== -1) {
				this.setHovered(at);
			}
		}));
		this._register(editor.onMouseLeave(() => this.hoverFromCursor()));
		this._register(editor.onDidScrollChange(() => this.hunkBar?.layout()));
		this._register(editor.onDidLayoutChange(() => this.hunkBar?.layout()));
		this._register(diffService.onDidChange(files => {
			const uri = this.editor.getModel()?.uri;
			if (uri && files.some(file => file.toString() === uri.toString())) {
				this.updateNow();
			}
		}));
		this._register(diffService.onDidChangeAttribution(() => this.updateChrome()));
		this._register(diffService.onDidChangeSessions(() => this.updateChrome()));
		this._register(diffEditorService.onDidChangeConflict(file => {
			if (this.file && isEqual(file, this.file)) {
				this.updateNow(); // the header grows / shrinks by the conflict bar
			}
		}));
		this._register(configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(AiCliSetting.AgentModeStyle)) {
				this.updateNow();
			}
		}));
		this._register(toDisposable(() => this.clear()));
		this.updateNow();
	}

	/** The hunks shown now (current content against the baseline). */
	get hunks(): readonly DetailedLineRangeMapping[] {
		return this._hunks;
	}

	get pendingFile(): URI | undefined {
		return this.file;
	}

	get mode(): AiCliChangesMode {
		return this._mode;
	}

	get inFlight(): boolean {
		return this._inFlight;
	}

	isReview(): boolean {
		return this.configurationService.getValue<string>(AiCliSetting.AgentModeStyle) === 'review';
	}

	/** Diff shows the AI's changes, Source only the text (the header stays). */
	setMode(mode: AiCliChangesMode): void {
		if (this._mode !== mode) {
			this._mode = mode;
			this.updateNow();
		}
	}

	/** The changes show in Diff mode, but not over unsaved edits the file changed under (fileTab.js renderDiff). */
	private showsDiff(): boolean {
		return this._mode === 'diff' && !this.hasConflict();
	}

	private updateNow(): void {
		this.updateSoon.cancel();
		this.update();
	}

	private update(): void {
		const model = this.editor.getModel();
		const baseline = this.enabled && model ? this.diffService.get(model.uri) : undefined;
		if (!model || !baseline) {
			this.clear();
			return;
		}
		this.file = model.uri;
		const versionId = model.getVersionId();
		const computed = this.computedFor;
		if (!computed || computed.model !== model || computed.versionId !== versionId || computed.baseline !== baseline.content) {
			this.original = toLf(baseline.content).split('\n');
			this._hunks = computeHunks(this.original, model.getLinesContent());
			this.computedFor = { model, versionId, baseline: baseline.content };
		}
		this.blocks = this.showsDiff() ? changeBlocks(this._hunks, model.getLineCount()) : [];
		if (this.navIndex >= this.blocks.length) {
			this.navIndex = -1;
		}
		this.pendingKey.set(true);
		this.render(model);
	}

	private clear(): void {
		this.updateSoon.cancel();
		this.rendering.clear();
		this.header = undefined;
		this.hunkBar = undefined;
		this.hovered = -1;
		this.navIndex = -1;
		this.unlock();
		this.file = undefined;
		this._hunks = [];
		this.computedFor = undefined;
		this.blocks = [];
		this.original = [];
		this.pendingKey.set(false);
	}

	private render(model: ITextModel): void {
		this.rendering.clear();
		this.hunkBar = undefined;
		this.hovered = -1;
		const store = this.rendering;
		const diff = this.showsDiff();
		const views = diff ? aiChangeViews(this._hunks, this.original) : [];
		const decorations: IModelDeltaDecoration[] = [];
		const zoneIds: string[] = [];
		const lineCount = model.getLineCount();

		// Green lines (added and changed alike); removed lines only mark the rulers
		for (const view of views) {
			if (view.added.endLineNumberExclusive > view.added.startLineNumber) {
				decorations.push({
					range: new Range(view.added.startLineNumber, 1, view.added.endLineNumberExclusive - 1, 1),
					options: view.kind === AiChangeKind.Modified ? modifiedLines : addedLines,
				});
			}
			if (view.kind === AiChangeKind.Removed) {
				const markerLine = Math.min(lineCount, Math.max(1, view.afterLineNumber));
				decorations.push({ range: new Range(markerLine, 1, markerLine, 1), options: removedMarker });
			}
		}

		// Header and the red lines
		this.editor.changeViewZones(accessor => {
			this.header = store.add(new AiCliChangesHeader(this.editor, accessor, zoneIds, this, this.diffEditorService, this.hoverService));
			for (const view of views) {
				if (view.showRemoved) {
					zoneIds.push(accessor.addZone(this.removedZone(model, view)));
				}
			}
		});

		// Review: the Accept / Reject bar of the block under the mouse / at the cursor
		if (diff && this.isReview() && this.blocks.length) {
			this.hunkBar = store.add(new AiCliHunkBar(this.editor, this, this.hoverService, this.keybindingService));
		}

		const collection = this.editor.createDecorationsCollection(decorations);
		store.add(toDisposable(() => {
			collection.clear();
			this.editor.changeViewZones(accessor => zoneIds.forEach(id => accessor.removeZone(id)));
		}));
		this.updateLock();
		this.hoverFromCursor();
	}

	/** The extension's removed lines: plain red text on a red tint, no syntax colours (fileTab.js renderDiff). */
	private removedZone(model: ITextModel, view: IAiChangeView): IViewZone {
		const fontInfo = this.editor.getOption(EditorOption.fontInfo);
		const lineHeight = this.editor.getOption(EditorOption.lineHeight);
		const domNode = $('div.aicli-diff-removed-zone');
		applyFontInfo(domNode, fontInfo);
		domNode.style.lineHeight = `${lineHeight}px`;
		domNode.style.tabSize = String(model.getOptions().tabSize);
		for (let line = view.removed.startLineNumber; line < view.removed.endLineNumberExclusive; line++) {
			const row = $('div.aicli-diff-removed-line', undefined, this.original[line - 1] ?? '');
			row.style.height = `${lineHeight}px`;
			domNode.appendChild(row);
		}
		return {
			afterLineNumber: view.afterLineNumber,
			heightInLines: view.removed.endLineNumberExclusive - view.removed.startLineNumber,
			domNode,
			ordinal: 50002,
			showInHiddenAreas: true,
		};
	}

	/** Header texts and the lock: who wrote the file changed, or a writer started / ended a turn. */
	private updateChrome(): void {
		if (this.file) {
			this.header?.updateWriters();
			const wasLocked = !!this.lockedFrom;
			this.updateLock();
			if (wasLocked !== !!this.lockedFrom) {
				this.updateNow(); // the header grows / shrinks by the lock bar
			}
		}
	}

	// --- Writers, the lock and the conflict

	/** Names of the sessions that wrote the file. */
	writerLabels(): string[] {
		if (!this.file) {
			return [];
		}
		const sessions = this.diffService.sessions();
		return this.diffService.sessionsOf(this.file)
			.map(key => sessions.find(session => session.key === key)?.label ?? (key === UNKNOWN_SESSION ? localize('aiCli.unknownSession', "Unknown session") : undefined))
			.filter((label): label is string => !!label);
	}

	/** A session that wrote the file and is working now: it owns the file until its turn ends. */
	busyWriter(): string | undefined {
		if (!this.file) {
			return undefined;
		}
		const writers = this.diffService.sessionsOf(this.file);
		const busy = this.diffService.sessions().find(session => session.busy && writers.includes(session.key));
		return busy ? (busy.label ?? busy.key) : undefined;
	}

	hasConflict(): boolean {
		return !!this.file && this.diffEditorService.conflictOf(this.file) !== undefined;
	}

	private updateLock(): void {
		const writer = this.file ? this.busyWriter() : undefined;
		if (writer) {
			if (!this.lockedFrom) {
				this.lockedFrom = { readOnly: this.editor.getOption(EditorOption.readOnly), message: this.editor.getOption(EditorOption.readOnlyMessage) };
			}
			this.editor.updateOptions({ readOnly: true, readOnlyMessage: new MarkdownString(localize('aiCli.lockedMessage', "{0} is changing this file. Read only until it finishes.", writer)) });
		} else {
			this.unlock();
		}
	}

	private unlock(): void {
		const from = this.lockedFrom;
		if (from) {
			this.lockedFrom = undefined;
			this.editor.updateOptions({ readOnly: from.readOnly, readOnlyMessage: from.message });
		}
	}

	isLocked(): boolean {
		return !!this.lockedFrom;
	}

	// --- Blocks: ↑ n / N ↓ and the hunk bar

	/** The change blocks shown (none in Source mode). */
	shownBlocks(): readonly IChangeBlock[] {
		return this.blocks;
	}

	/** The block of the last ↑ / ↓ or cursor, -1 before any (the counter shows "–"). */
	get navigationIndex(): number {
		return this.navIndex;
	}

	private blockAt(line: number): number {
		return this.blocks.findIndex(block => line >= block.startLine && line <= block.endLine);
	}

	private hoverFromCursor(): void {
		const line = this.editor.getPosition()?.lineNumber;
		this.setHovered(line ? this.blockAt(line) : -1);
	}

	private setHovered(index: number): void {
		if (index === this.hovered) {
			return;
		}
		this.hovered = index;
		this.hunkBar?.show(index >= 0 ? this.blocks[index] : undefined, index >= 0 ? this._hunks[index] : undefined);
	}

	/** The header's ↑ / ↓ (fileTab.js gotoGroup): previous / next block, wrapping, then the editor gets the focus. */
	gotoBlock(direction: 1 | -1): void {
		this.updateIfScheduled();
		const total = this.blocks.length;
		if (!total) {
			return;
		}
		let at = this.navIndex;
		if (at < 0) {
			// Not in a block yet: the next one below the cursor, or the last one above it
			const line = this.editor.getPosition()?.lineNumber ?? 1;
			const below = this.blocks.findIndex(block => block.startLine > line);
			at = direction > 0 ? (below >= 0 ? below : 0) : (below > 0 ? below - 1 : total - 1);
		} else {
			at = (at + direction + total) % total;
		}
		this.navIndex = at;
		this.header?.updateCounter();
		const target = this.blocks[at].startLine;
		this.editor.setPosition({ lineNumber: target, column: 1 });
		this.editor.revealLineInCenter(target);
		this.editor.focus();
	}

	// --- Hunks (keyboard)

	revealHunk(direction: 1 | -1): void {
		this.updateIfScheduled();
		const line = this.editor.getPosition()?.lineNumber ?? 0;
		const hunk = direction > 0 ? nextHunk(this._hunks, line) : previousHunk(this._hunks, line);
		if (hunk) {
			this.reveal(hunk);
		}
	}

	revealFirstHunk(): void {
		this.updateIfScheduled();
		if (this._hunks.length) {
			this.reveal(this._hunks[0]);
		}
	}

	private reveal(hunk: IHunkMapping): void {
		const line = Math.min(this.editor.getModel()?.getLineCount() ?? 1, Math.max(1, hunk.modified.startLineNumber));
		this.editor.setPosition({ lineNumber: line, column: 1 });
		this.editor.revealLineInCenterIfOutsideViewport(line);
	}

	private updateIfScheduled(): void {
		if (this.updateSoon.isScheduled()) {
			this.updateNow();
		}
	}

	/** Both sides after accepting / rejecting `hunk` (the hunk at the cursor when undefined). */
	resolution(accept: boolean, hunk?: IHunkMapping): IHunkResolution | undefined {
		this.updateIfScheduled();
		const model = this.editor.getModel();
		const target = hunk ?? hunkAtLine(this._hunks, this.editor.getPosition()?.lineNumber ?? 1);
		if (!model || !this.file || !target) {
			return undefined;
		}
		return resolveHunk(this.original, model.getLinesContent(), target, accept);
	}

	/** Runs one write at a time (diff.monaco.js `setInFlight`): the hunk and file buttons are disabled meanwhile. */
	private async whileInFlight(write: () => Promise<void>): Promise<void> {
		if (this._inFlight) {
			return;
		}
		this.setInFlight(true);
		try {
			await write();
		} finally {
			this.setInFlight(false);
		}
	}

	private setInFlight(value: boolean): void {
		this._inFlight = value;
		this.header?.updateInFlight();
		this.hunkBar?.updateInFlight();
	}

	async acceptHunk(hunk?: IHunkMapping): Promise<void> {
		const file = this.file;
		const result = this._inFlight ? undefined : this.resolution(true, hunk);
		if (file && result) {
			await this.whileInFlight(() => this.diffEditorService.acceptHunk(file, result.newOriginal, result.newCurrent));
		}
	}

	async rejectHunk(hunk?: IHunkMapping): Promise<void> {
		const file = this.file;
		const result = this._inFlight ? undefined : this.resolution(false, hunk);
		if (file && result) {
			await this.whileInFlight(() => this.diffEditorService.rejectHunk(file, result.newOriginal, result.newCurrent));
		}
	}

	// --- Header actions

	markSeen(): void {
		if (this.file) {
			this.diffService.markSeen([this.file]);
		}
	}

	async acceptFile(): Promise<void> {
		const file = this.file;
		if (file) {
			await this.whileInFlight(() => this.diffEditorService.acceptFile(file, true));
		}
	}

	async revertFile(): Promise<void> {
		const file = this.file;
		if (file) {
			await this.whileInFlight(() => this.diffEditorService.revertFile(file, true));
		}
	}

	async openPreview(): Promise<void> {
		if (this.file) {
			await this.diffEditorService.openPreview(this.file);
		}
	}

	/** "Open in editor": the file beside, as plain text (Source mode). */
	async openInEditor(): Promise<void> {
		if (!this.file) {
			return;
		}
		const editor = await this.diffEditorService.openBeside(this.file);
		if (editor && editor !== this.editor) {
			AiCliChangesController.get(editor)?.setMode('source');
		}
	}

	async compareConflict(): Promise<void> {
		if (this.file) {
			await this.diffEditorService.compareConflict(this.file);
		}
	}

	async resolveConflict(keepMine: boolean): Promise<void> {
		if (this.file) {
			await this.diffEditorService.resolveConflict(this.file, keepMine);
		}
	}

	/** The extension's "⋯" menu (fileTab.js): Revert file, Open in editor. */
	showMoreMenu(anchor: HTMLElement): void {
		this.contextMenuService.showContextMenu({
			getAnchor: () => anchor,
			getActions: () => [
				toAction({ id: 'aiCli.header.revertFile', label: localize('aiCli.header.revertFile', "Revert file"), tooltip: localize('aiCli.header.revertFileTitle', "Put back the file as it was before the AI changed it"), enabled: !this._inFlight, run: () => this.revertFile() }),
				toAction({ id: 'aiCli.header.openInEditor', label: localize('aiCli.header.openInEditor', "Open in editor"), tooltip: localize('aiCli.header.openInEditorTitle', "Open the file in another editor beside this one, without the AI's changes"), run: () => this.openInEditor() }),
			],
		});
	}
}

/** The extension's nav arrows (fileTab.js navButton): an inline chevron. */
function chevron(path: string): SVGElement {
	const ns = 'http://www.w3.org/2000/svg';
	const svg = document.createElementNS(ns, 'svg');
	for (const [name, value] of [['viewBox', '0 0 20 20'], ['width', '14'], ['height', '14'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '2.2'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round'], ['aria-hidden', 'true']]) {
		svg.setAttribute(name, value);
	}
	const line = document.createElementNS(ns, 'path');
	line.setAttribute('d', path);
	svg.appendChild(line);
	return svg;
}

/** Widgets of plain buttons with the extension's tooltips. */
abstract class AiCliWidget extends Disposable {

	constructor(
		protected readonly editor: ICodeEditor,
		protected readonly domNode: HTMLElement,
		protected readonly hoverService: IHoverService,
	) {
		super();
	}

	protected button(parent: HTMLElement, className: string, content: string | Node, tooltip: string | undefined, run: (element: HTMLButtonElement) => void): HTMLButtonElement {
		const element = $<HTMLButtonElement>(`button.${className}`, { type: 'button' }, content);
		if (tooltip) {
			element.setAttribute('aria-label', tooltip);
			this._register(this.hoverService.setupDelayedHover(element, { content: tooltip }));
		}
		this._register(addDisposableListener(element, EventType.CLICK, e => {
			e.preventDefault();
			e.stopPropagation();
			if (!element.disabled) {
				run(element);
			}
		}));
		this._register(addDisposableListener(element, EventType.MOUSE_DOWN, e => e.stopPropagation()));
		parent.appendChild(element);
		return element;
	}
}

/** An overlay widget that sits in a view zone (it moves with the text), as the merge editor's conflict actions. */
abstract class ZoneWidget extends AiCliWidget {
	private static counter = 0;
	private readonly id = `aicli.zoneWidget.${ZoneWidget.counter++}`;

	constructor(
		editor: ICodeEditor,
		domNode: HTMLElement,
		hoverService: IHoverService,
		accessor: IViewZoneChangeAccessor,
		zoneIds: string[],
		afterLineNumber: number,
		heightInPx: number,
		ordinal: number,
	) {
		super(editor, domNode, hoverService);
		zoneIds.push(accessor.addZone({
			domNode: document.createElement('div'),
			afterLineNumber,
			heightInPx,
			ordinal,
			showInHiddenAreas: true,
			onComputedHeight: height => this.domNode.style.height = `${height}px`,
			onDomNodeTop: top => this.domNode.style.top = `${top}px`,
		}));
		const layout = () => {
			const info = this.editor.getLayoutInfo();
			this.domNode.style.left = '0px';
			this.domNode.style.width = `${Math.max(0, info.width - info.verticalScrollbarWidth)}px`;
		};
		layout();
		this._register(this.editor.onDidLayoutChange(layout));
		const widget: IOverlayWidget = { getId: () => this.id, getDomNode: () => this.domNode, getPosition: () => null };
		this.editor.addOverlayWidget(widget);
		this._register(toDisposable(() => this.editor.removeOverlayWidget(widget)));
	}
}

/**
 * Above line 1, the extension's file tab header (fileTab.js): path, sessions, ↑ n / N ↓,
 * Preview / Source / Diff, Mark seen (Watch) or Accept file / Reject file (Review, aggregateDiff.js),
 * "⋯"; then the lock bar and the conflict bar.
 */
class AiCliChangesHeader extends ZoneWidget {

	private readonly sessions: HTMLElement;
	private readonly hunkNav: HTMLElement;
	private readonly counter: HTMLElement;
	private readonly prev: HTMLButtonElement;
	private readonly next: HTMLButtonElement;
	private readonly fileButtons: HTMLButtonElement[] = [];
	private readonly sessionsHover = this._register(new DisposableStore());

	constructor(
		editor: ICodeEditor,
		accessor: IViewZoneChangeAccessor,
		zoneIds: string[],
		private readonly controller: AiCliChangesController,
		diffEditorService: IAiCliDiffEditorService,
		hoverService: IHoverService,
	) {
		const locked = controller.busyWriter();
		const conflict = controller.hasConflict();
		const height = HEADER_HEIGHT + (locked ? BAR_HEIGHT : 0) + (conflict ? BAR_HEIGHT : 0);
		super(editor, $('div.aicli-changes-header'), hoverService, accessor, zoneIds, 0, height, 1);
		const file = controller.pendingFile!;

		const head = $('div.aicli-ft-head');
		this.domNode.appendChild(head);
		const label = diffEditorService.fileLabel(file);
		const path = $('span.aicli-ft-path', undefined, label);
		this._register(hoverService.setupDelayedHover(path, { content: label }));
		head.appendChild(path);
		this.sessions = $('span.aicli-ft-sessions');
		head.appendChild(this.sessions);
		const actions = $('div.aicli-ft-actions');
		head.appendChild(actions);

		// ↑ n / N ↓ through the change blocks (the aggregate diff's control)
		this.hunkNav = $('span.aicli-hunk-nav');
		actions.appendChild(this.hunkNav);
		this.prev = this.button(this.hunkNav, 'aicli-hunk-nav-button', chevron('M5 12l5-5 5 5'), localize('aiCli.header.previous', "Previous change"), () => controller.gotoBlock(-1));
		this.counter = $('span.aicli-hunk-counter');
		this.hunkNav.appendChild(this.counter);
		this.next = this.button(this.hunkNav, 'aicli-hunk-nav-button', chevron('M5 8l5 5 5-5'), localize('aiCli.header.next', "Next change"), () => controller.gotoBlock(1));

		// Preview / Source / Diff for files core renders (markdown, svg); Source / Diff also when a plain editor (Source) was opened
		const canPreview = diffEditorService.canPreview(file);
		const mode = controller.mode;
		if (canPreview) {
			this.button(actions, 'aicli-ft-mode', localize('aiCli.header.preview', "Preview"), localize('aiCli.header.previewTitle', "Show the rendered file"), () => controller.openPreview());
		}
		if (canPreview || mode === 'source') {
			this.button(actions, 'aicli-ft-mode', localize('aiCli.header.source', "Source"), localize('aiCli.header.sourceTitle', "Edit the file"), () => controller.setMode('source')).classList.toggle('active', mode === 'source');
			this.button(actions, 'aicli-ft-mode', localize('aiCli.header.diff', "Diff"), localize('aiCli.header.diffTitle', "Show the pending changes"), () => controller.setMode('diff')).classList.toggle('active', mode === 'diff');
		}

		if (controller.isReview()) {
			this.fileButtons.push(
				this.button(actions, 'aicli-file-button.accept', localize('aiCli.header.acceptFile', "Accept file"), undefined, () => controller.acceptFile()),
				this.button(actions, 'aicli-file-button.reject', localize('aiCli.header.rejectFile', "Reject file"), undefined, () => controller.revertFile()),
			);
		} else {
			this.button(actions, 'aicli-ft-seen', localize('aiCli.header.markSeen', "Mark seen"), localize('aiCli.header.markSeenTitle', "Count the changes in this file as seen"), () => controller.markSeen());
		}
		this.button(actions, 'aicli-ft-more', '⋯', localize('aiCli.header.more', "More actions"), element => controller.showMoreMenu(element));

		if (locked) {
			this.domNode.appendChild($('div.aicli-ft-bar.aicli-ft-lock', undefined, localize('aiCli.header.locked', "{0} is changing this file. Read only until it finishes.", locked)));
		}
		if (conflict) {
			const bar = $('div.aicli-ft-bar.aicli-ft-conflict');
			bar.appendChild($('span.aicli-ft-bar-text', undefined, localize('aiCli.header.conflict', "The file changed while you were editing it.")));
			this.button(bar, 'aicli-ft-bar-btn', localize('aiCli.header.compare', "Compare"), localize('aiCli.header.compareTitle', "Open your version beside the file on disk"), () => controller.compareConflict());
			this.button(bar, 'aicli-ft-bar-btn', localize('aiCli.header.keepMine', "Keep mine"), localize('aiCli.header.keepMineTitle', "Save your version over the change"), () => controller.resolveConflict(true));
			this.button(bar, 'aicli-ft-bar-btn.primary', localize('aiCli.header.takeTheirs', "Take the AI's"), localize('aiCli.header.takeTheirsTitle', "Drop your unsaved edits"), () => controller.resolveConflict(false));
			this.domNode.appendChild(bar);
		}

		this.updateWriters();
		this.updateCounter();
	}

	updateWriters(): void {
		const text = this.controller.writerLabels().join(', ');
		this.sessions.textContent = text;
		this.sessionsHover.clear();
		if (text) {
			this.sessionsHover.add(this.hoverService.setupDelayedHover(this.sessions, { content: localize('aiCli.header.changedBy', "Changed by {0}", text) }));
		}
	}

	/** fileTab.js updateHunkNav: "n / N", "–" before the cursor was in a block, hidden without blocks. */
	updateCounter(): void {
		const total = this.controller.shownBlocks().length;
		const index = this.controller.navigationIndex;
		this.hunkNav.hidden = total === 0;
		this.counter.textContent = total ? localize('aiCli.header.counter', "{0} / {1}", index >= 0 ? String(index + 1) : '–', total) : '';
		this.prev.disabled = total === 0;
		this.next.disabled = total === 0;
		this.updateInFlight();
	}

	/** diff.monaco.js: Accept file / Reject file disabled without blocks and while a write is in flight. */
	updateInFlight(): void {
		const disabled = this.controller.hunks.length === 0 || this.controller.inFlight;
		for (const button of this.fileButtons) {
			button.disabled = disabled;
		}
	}
}

/**
 * Review: the extension's hunk bar (diff.monaco.js makeGroupBar): one overlay with Accept / Reject at the
 * right edge just below the block under the mouse (else at the cursor), adding no line.
 */
class AiCliHunkBar extends AiCliWidget {
	private static counter = 0;
	private readonly id = `aicli.hunkBar.${AiCliHunkBar.counter++}`;
	private readonly buttons: HTMLButtonElement[];
	private block: IChangeBlock | undefined;
	private hunk: IHunkMapping | undefined;

	constructor(
		editor: ICodeEditor,
		private readonly controller: AiCliChangesController,
		hoverService: IHoverService,
		keybindingService: IKeybindingService,
	) {
		super(editor, $('div.aicli-hunk-bar'), hoverService);
		const key = (commandId: string) => keybindingService.lookupKeybinding(commandId)?.getLabel();
		const acceptKey = key('aiCli.acceptHunk');
		const rejectKey = key('aiCli.rejectHunk');
		this.buttons = [
			this.button(this.domNode, 'aicli-hunk-btn.accept', localize('aiCli.hunk.accept', "Accept"),
				acceptKey ? localize('aiCli.hunk.acceptTitleKey', "Accept this change block ({0})", acceptKey) : localize('aiCli.hunk.acceptTitle', "Accept this change block"),
				() => controller.acceptHunk(this.hunk)),
			this.button(this.domNode, 'aicli-hunk-btn.reject', localize('aiCli.hunk.reject', "Reject"),
				rejectKey ? localize('aiCli.hunk.rejectTitleKey', "Reject this change block ({0})", rejectKey) : localize('aiCli.hunk.rejectTitle', "Reject this change block"),
				() => controller.rejectHunk(this.hunk)),
		];
		this.updateInFlight();
		const widget: IOverlayWidget = { getId: () => this.id, getDomNode: () => this.domNode, getPosition: () => null };
		this.editor.addOverlayWidget(widget);
		this._register(toDisposable(() => this.editor.removeOverlayWidget(widget)));
	}

	updateInFlight(): void {
		for (const button of this.buttons) {
			button.disabled = this.controller.inFlight;
		}
	}

	show(block: IChangeBlock | undefined, hunk: IHunkMapping | undefined): void {
		this.block = block;
		this.hunk = hunk;
		this.domNode.classList.toggle('visible', !!block);
		this.layout();
	}

	/** diff.monaco.js repositionVisibleBar: below the block's last line, right of the text. */
	layout(): void {
		if (!this.block) {
			return;
		}
		const info = this.editor.getLayoutInfo();
		this.domNode.style.top = `${this.editor.getBottomForLineNumber(this.block.endLine) - this.editor.getScrollTop()}px`;
		this.domNode.style.right = `${info.minimap.minimapWidth + info.verticalScrollbarWidth + 8}px`;
	}
}

registerEditorContribution(AiCliChangesController.ID, AiCliChangesController, EditorContributionInstantiation.AfterFirstRender);
