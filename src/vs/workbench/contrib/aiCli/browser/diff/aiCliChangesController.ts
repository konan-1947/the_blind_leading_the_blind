/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/aiCliChanges.css';
import { $, addDisposableListener, EventType, reset } from '../../../../../base/browser/dom.js';
import { renderLabelWithIcons } from '../../../../../base/browser/ui/iconLabel/iconLabels.js';
import { RunOnceScheduler } from '../../../../../base/common/async.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { IMarkdownString, MarkdownString } from '../../../../../base/common/htmlContent.js';
import { Disposable, DisposableStore, toDisposable } from '../../../../../base/common/lifecycle.js';
import { themeColorFromId } from '../../../../../base/common/themables.js';
import { URI } from '../../../../../base/common/uri.js';
import { toAction } from '../../../../../base/common/actions.js';
import { ICodeEditor, IOverlayWidget, IViewZoneChangeAccessor } from '../../../../../editor/browser/editorBrowser.js';
import { EditorContributionInstantiation, registerEditorContribution } from '../../../../../editor/browser/editorExtensions.js';
import { LineSource, renderLines, RenderOptions } from '../../../../../editor/browser/widget/diffEditor/components/diffEditorViewZones/renderLines.js';
import { diffAddDecoration, diffDeleteDecoration } from '../../../../../editor/browser/widget/diffEditor/registrations.contribution.js';
import { EditorOption } from '../../../../../editor/common/config/editorOptions.js';
import { Range } from '../../../../../editor/common/core/range.js';
import { DetailedLineRangeMapping } from '../../../../../editor/common/diff/rangeMapping.js';
import { IEditorContribution } from '../../../../../editor/common/editorCommon.js';
import { ILanguageService } from '../../../../../editor/common/languages/language.js';
import { IModelDeltaDecoration, ITextModel, MinimapPosition, OverviewRulerLane, TrackedRangeStickiness } from '../../../../../editor/common/model.js';
import { ModelDecorationOptions } from '../../../../../editor/common/model/textModel.js';
import { IModelService } from '../../../../../editor/common/services/model.js';
import { InlineDecoration, InlineDecorationType } from '../../../../../editor/common/viewModel/inlineDecorations.js';
import { localize } from '../../../../../nls.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IContextKey, IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '../../../../../platform/contextview/browser/contextView.js';
import { IHoverService } from '../../../../../platform/hover/browser/hover.js';
import { IKeybindingService } from '../../../../../platform/keybinding/common/keybinding.js';
import { minimapGutterAddedBackground, minimapGutterDeletedBackground, minimapGutterModifiedBackground, overviewRulerAddedForeground, overviewRulerDeletedForeground, overviewRulerModifiedForeground } from '../../../scm/common/quickDiff.js';
import { AiCliEditorPending } from '../../common/aiCli.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { UNKNOWN_SESSION } from '../../common/attributionLedger.js';
import { toLf } from '../../common/eol.js';
import { AiChangeKind, aiChangeViews, computeHunks, hunkAtLine, IHunkMapping, IHunkResolution, nextHunk, previousHunk, resolveHunk } from '../../common/hunks.js';
import { IAiCliDiffEditorService } from './aiCliDiffEditorService.js';
import { IAiCliDiffService } from './aiCliDiffService.js';

/** Content edits are shown after this quiet time (a baseline change at once). */
const UPDATE_DELAY_MS = 150;
const HEADER_ROW_HEIGHT = 26;

function decoration(description: string, kind: 'added' | 'modified', overview: string, minimap: string): ModelDecorationOptions {
	return ModelDecorationOptions.register({
		description,
		className: 'line-insert',
		marginClassName: 'gutter-insert',
		linesDecorationsClassName: `aicli-change-gutter ${kind}`,
		isWholeLine: true,
		stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
		overviewRuler: { color: themeColorFromId(overview), position: OverviewRulerLane.Left },
		minimap: { color: themeColorFromId(minimap), position: MinimapPosition.Gutter },
	});
}

const addedLines = decoration('aicli-change-added', 'added', overviewRulerAddedForeground, minimapGutterAddedBackground);
const modifiedLines = decoration('aicli-change-modified', 'modified', overviewRulerModifiedForeground, minimapGutterModifiedBackground);
const removedMarker = ModelDecorationOptions.register({
	description: 'aicli-change-removed',
	overviewRuler: { color: themeColorFromId(overviewRulerDeletedForeground), position: OverviewRulerLane.Left },
	minimap: { color: themeColorFromId(minimapGutterDeletedBackground), position: MinimapPosition.Gutter },
});
const insertedText = ModelDecorationOptions.createDynamic({ ...diffAddDecoration, stickiness: TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges });

/**
 * Shows the AI's changes to a pending file (`IAiCliDiffService` has a baseline) in the file's
 * normal text editor, the inline diff editor's way: added and changed lines green, removed lines as
 * red view zones above them. A header above line 1 names the sessions that wrote the file, counts
 * the hunks and has Mark seen (Watch) or Accept / Reject file (Review); while a writer is working
 * the editor is read only. In Review style every hunk gets Accept / Reject.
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
	private originalModel: ITextModel | undefined;
	private header: AiCliChangesHeader | undefined;
	/** The editor's read only options before a working writer locked it. */
	private lockedFrom: { readOnly: boolean; message: IMarkdownString | undefined } | undefined;

	constructor(
		private readonly editor: ICodeEditor,
		@IAiCliDiffService private readonly diffService: IAiCliDiffService,
		@IAiCliDiffEditorService private readonly diffEditorService: IAiCliDiffEditorService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IModelService private readonly modelService: IModelService,
		@ILanguageService private readonly languageService: ILanguageService,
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
		this._register(editor.onDidChangeCursorPosition(() => this.header?.updateCounter()));
		this._register(diffService.onDidChange(files => {
			const uri = this.editor.getModel()?.uri;
			if (uri && files.some(file => file.toString() === uri.toString())) {
				this.updateNow();
			}
		}));
		this._register(diffService.onDidChangeAttribution(() => this.updateChrome()));
		this._register(diffService.onDidChangeSessions(() => this.updateChrome()));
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

	isReview(): boolean {
		return this.configurationService.getValue<string>(AiCliSetting.AgentModeStyle) === 'review';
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
		this.original = toLf(baseline.content).split('\n');
		this._hunks = computeHunks(this.original, model.getLinesContent());
		this.pendingKey.set(true);
		this.render(model);
	}

	private clear(): void {
		this.updateSoon.cancel();
		this.rendering.clear();
		this.header = undefined;
		this.unlock();
		this.file = undefined;
		this._hunks = [];
		this.original = [];
		this.originalModel?.dispose();
		this.originalModel = undefined;
		this.pendingKey.set(false);
	}

	/** The baseline as a model, for the tokens of the red lines. */
	private originalModelFor(model: ITextModel): ITextModel {
		const value = this.original.join('\n');
		if (!this.originalModel || this.originalModel.isDisposed()) {
			this.originalModel = this.modelService.createModel(value, this.languageService.createById(model.getLanguageId()));
		} else {
			if (this.originalModel.getValue() !== value) {
				this.originalModel.setValue(value);
			}
			if (this.originalModel.getLanguageId() !== model.getLanguageId()) {
				this.originalModel.setLanguage(model.getLanguageId());
			}
		}
		return this.originalModel;
	}

	private render(model: ITextModel): void {
		this.rendering.clear();
		const store = this.rendering;
		const original = this.originalModelFor(model);
		const views = aiChangeViews(this._hunks, this.original);
		const review = this.isReview();
		const decorations: IModelDeltaDecoration[] = [];
		const zoneIds: string[] = [];
		const lineCount = model.getLineCount();

		// Green lines and the red lines' character changes
		const inners: InlineDecoration[][] = [];
		for (let i = 0; i < views.length; i++) {
			const view = views[i];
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
			const inner: InlineDecoration[] = [];
			for (const change of view.showRemoved ? this._hunks[i].innerChanges ?? [] : []) {
				if (!change.originalRange.isEmpty()) {
					inner.push(new InlineDecoration(change.originalRange.delta(-(view.removed.startLineNumber - 1)), diffDeleteDecoration.className!, InlineDecorationType.Regular));
				}
				if (view.kind === AiChangeKind.Modified && !change.modifiedRange.isEmpty()) {
					decorations.push({ range: change.modifiedRange, options: insertedText });
				}
			}
			inners.push(inner);
		}

		// Header, Review's buttons and the red lines (only with a view)
		this.editor.changeViewZones(accessor => {
			this.header = store.add(new AiCliChangesHeader(this.editor, accessor, zoneIds, this, this.hoverService, this.keybindingService));
			const renderOptions = RenderOptions.fromEditor(this.editor);
			for (let i = 0; i < views.length; i++) {
				const view = views[i];
				if (review) {
					store.add(new AiCliHunkActions(this.editor, accessor, zoneIds, view.afterLineNumber, this._hunks[i], this, this.keybindingService));
				}
				if (view.showRemoved) {
					zoneIds.push(accessor.addZone(this.removedZone(original, view.removed.startLineNumber, view.removed.endLineNumberExclusive, view.afterLineNumber, inners[i], renderOptions)));
				}
			}
		});

		const collection = this.editor.createDecorationsCollection(decorations);
		store.add(toDisposable(() => {
			collection.clear();
			this.editor.changeViewZones(accessor => zoneIds.forEach(id => accessor.removeZone(id)));
		}));
		this.updateLock();
	}

	private removedZone(original: ITextModel, start: number, endExclusive: number, afterLineNumber: number, inner: InlineDecoration[], renderOptions: RenderOptions) {
		original.tokenization.forceTokenization(Math.max(1, endExclusive - 1));
		const tokens = [];
		for (let line = start; line < endExclusive; line++) {
			tokens.push(original.tokenization.getLineTokens(line));
		}
		const source = new LineSource(tokens, undefined, original.mightContainNonBasicASCII(), original.mightContainRTL());
		const domNode = $('div.view-lines.line-delete.monaco-mouse-cursor-text');
		const result = renderLines(source, renderOptions, inner, domNode);
		return {
			afterLineNumber,
			heightInLines: result.heightInLines,
			domNode,
			marginDomNode: $('div.gutter-delete.aicli-removed-zone-margin'),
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
				this.updateNow(); // the header grows / shrinks by the lock row
			}
		}
	}

	// --- Writers and the lock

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

	private updateLock(): void {
		const writer = this.file ? this.busyWriter() : undefined;
		if (writer) {
			if (!this.lockedFrom) {
				this.lockedFrom = { readOnly: this.editor.getOption(EditorOption.readOnly), message: this.editor.getOption(EditorOption.readOnlyMessage) };
			}
			this.editor.updateOptions({ readOnly: true, readOnlyMessage: new MarkdownString(localize('aiCli.lockedMessage', "{0} is changing this file.", writer)) });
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

	// --- Hunks

	/** Index of the hunk at the cursor (else the next one), -1 without hunks. */
	currentHunkIndex(): number {
		const line = this.editor.getPosition()?.lineNumber ?? 1;
		const hunk = hunkAtLine(this._hunks, line);
		return hunk ? this._hunks.indexOf(hunk) : -1;
	}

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

	async acceptHunk(hunk?: IHunkMapping): Promise<void> {
		const file = this.file;
		const result = this.resolution(true, hunk);
		if (file && result) {
			await this.diffEditorService.acceptHunk(file, result.newOriginal, result.newCurrent);
		}
	}

	async rejectHunk(hunk?: IHunkMapping): Promise<void> {
		const file = this.file;
		const result = this.resolution(false, hunk);
		if (file && result) {
			await this.diffEditorService.rejectHunk(file, result.newOriginal, result.newCurrent);
		}
	}

	// --- Header actions

	markSeen(): void {
		if (this.file) {
			this.diffService.markSeen([this.file]);
		}
	}

	async acceptFile(): Promise<void> {
		if (this.file) {
			await this.diffEditorService.acceptFile(this.file, true);
		}
	}

	async revertFile(): Promise<void> {
		if (this.file) {
			await this.diffEditorService.revertFile(this.file, true);
		}
	}

	showMoreMenu(anchor: HTMLElement): void {
		const review = this.isReview();
		this.contextMenuService.showContextMenu({
			getAnchor: () => anchor,
			getActions: () => [
				review
					? toAction({ id: 'aiCli.header.acceptFile', label: localize('aiCli.header.acceptFile', "Accept All Changes in File"), run: () => this.acceptFile() })
					: toAction({ id: 'aiCli.header.markSeen', label: localize('aiCli.header.markSeen', "Mark Seen"), run: () => this.markSeen() }),
				toAction({ id: 'aiCli.header.revertFile', label: localize('aiCli.header.revertFile', "Revert File"), run: () => this.revertFile() }),
			],
		});
	}
}

/** An overlay widget that sits in a view zone (it moves with the text), as the merge editor's conflict actions. */
abstract class ZoneWidget extends Disposable {
	private static counter = 0;
	private readonly id = `aicli.zoneWidget.${ZoneWidget.counter++}`;

	constructor(
		protected readonly editor: ICodeEditor,
		protected readonly domNode: HTMLElement,
		accessor: IViewZoneChangeAccessor,
		zoneIds: string[],
		afterLineNumber: number,
		heightInPx: number,
		ordinal: number,
		fullWidth: boolean,
	) {
		super();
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
			if (fullWidth) {
				this.domNode.style.left = '0px';
				this.domNode.style.width = `${Math.max(0, info.width - info.verticalScrollbarWidth)}px`;
			} else {
				this.domNode.style.left = `${info.contentLeft}px`;
			}
		};
		layout();
		this._register(this.editor.onDidLayoutChange(layout));
		const widget: IOverlayWidget = { getId: () => this.id, getDomNode: () => this.domNode, getPosition: () => null };
		this.editor.addOverlayWidget(widget);
		this._register(toDisposable(() => this.editor.removeOverlayWidget(widget)));
	}

	protected button(parent: HTMLElement, className: string, label: string, ariaLabel: string, run: (element: HTMLElement) => void): HTMLElement {
		const element = $(`a.${className}`, { role: 'button', tabIndex: 0, 'aria-label': ariaLabel });
		reset(element, ...renderLabelWithIcons(label));
		const onRun = (e: Event) => {
			e.preventDefault();
			e.stopPropagation();
			run(element);
		};
		this._register(addDisposableListener(element, EventType.CLICK, onRun));
		this._register(addDisposableListener(element, EventType.MOUSE_DOWN, e => e.stopPropagation()));
		this._register(addDisposableListener(element, EventType.KEY_DOWN, e => {
			if (e.key === 'Enter' || e.key === ' ') {
				onRun(e);
			}
		}));
		parent.appendChild(element);
		return element;
	}
}

function withKey(keybindingService: IKeybindingService, label: string, commandId: string): string {
	const key = keybindingService.lookupKeybinding(commandId)?.getLabel();
	return key ? `${label} (${key})` : label;
}

/** Above line 1: writers, hunk counter with previous / next, Mark seen or Accept / Reject file, "...", the lock row. */
class AiCliChangesHeader extends ZoneWidget {

	private readonly writers: HTMLElement;
	private readonly counter: HTMLElement;

	constructor(
		editor: ICodeEditor,
		accessor: IViewZoneChangeAccessor,
		zoneIds: string[],
		private readonly controller: AiCliChangesController,
		private readonly hoverService: IHoverService,
		keybindingService: IKeybindingService,
	) {
		const locked = controller.busyWriter();
		super(editor, $('div.aicli-changes-header'), accessor, zoneIds, 0, HEADER_ROW_HEIGHT * (locked ? 2 : 1), 1, true);

		const row = $('div.aicli-header-row');
		this.domNode.appendChild(row);
		this.writers = $('span.aicli-header-writers');
		row.appendChild(this.writers);

		this.counter = $('span.aicli-header-counter');
		this.button(row, 'aicli-header-button.icon-only', `$(${Codicon.arrowUp.id})`, withKey(keybindingService, localize('aiCli.header.previous', "Previous Change"), 'aiCli.previousHunk'), () => controller.revealHunk(-1));
		row.appendChild(this.counter);
		this.button(row, 'aicli-header-button.icon-only', `$(${Codicon.arrowDown.id})`, withKey(keybindingService, localize('aiCli.header.next', "Next Change"), 'aiCli.nextHunk'), () => controller.revealHunk(1));

		if (controller.isReview()) {
			const accept = localize('aiCli.header.accept', "Accept File");
			const reject = localize('aiCli.header.reject', "Reject File");
			this.button(row, 'aicli-header-button.primary', `$(${Codicon.checkAll.id}) ${accept}`, withKey(keybindingService, accept, 'aiCli.acceptFile'), () => controller.acceptFile());
			this.button(row, 'aicli-header-button', `$(${Codicon.discard.id}) ${reject}`, withKey(keybindingService, reject, 'aiCli.revertFile'), () => controller.revertFile());
		} else {
			const markSeen = localize('aiCli.header.markSeen', "Mark Seen");
			this.button(row, 'aicli-header-button.primary', `$(${Codicon.eye.id}) ${markSeen}`, markSeen, () => controller.markSeen());
		}
		this.button(row, 'aicli-header-button.icon-only', `$(${Codicon.ellipsis.id})`, localize('aiCli.header.more', "More Actions..."), element => controller.showMoreMenu(element));

		if (locked) {
			const lock = $('div.aicli-header-row.aicli-header-lock');
			reset(lock, ...renderLabelWithIcons(`$(${Codicon.lock.id}) ${localize('aiCli.header.locked', "{0} is changing this file", locked)}`));
			this.domNode.appendChild(lock);
		}

		this.updateWriters();
		this.updateCounter();
	}

	private writersHover = this._register(new DisposableStore());

	updateWriters(): void {
		const labels = this.controller.writerLabels();
		const text = labels.length
			? localize('aiCli.header.changedBy', "Changed by {0}", labels.join(', '))
			: localize('aiCli.header.aiChanges', "AI changes");
		reset(this.writers, ...renderLabelWithIcons(`$(${Codicon.sparkle.id}) ${text}`));
		this.writersHover.clear();
		this.writersHover.add(this.hoverService.setupDelayedHover(this.writers, { content: text }));
	}

	updateCounter(): void {
		const total = this.controller.hunks.length;
		const index = this.controller.currentHunkIndex();
		this.counter.textContent = total === 0
			? localize('aiCli.header.noChanges', "No changes")
			: localize('aiCli.header.counter', "{0} of {1}", index + 1, total);
	}
}

/** Review: Accept / Reject above a hunk. */
class AiCliHunkActions extends ZoneWidget {
	constructor(
		editor: ICodeEditor,
		accessor: IViewZoneChangeAccessor,
		zoneIds: string[],
		afterLineNumber: number,
		hunk: IHunkMapping,
		controller: AiCliChangesController,
		keybindingService: IKeybindingService,
	) {
		super(editor, $('div.aicli-hunk-actions'), accessor, zoneIds, afterLineNumber, editor.getOption(EditorOption.lineHeight), 50001, false);
		const accept = withKey(keybindingService, localize('aiCli.hunk.accept', "Accept"), 'aiCli.acceptHunk');
		const reject = withKey(keybindingService, localize('aiCli.hunk.reject', "Reject"), 'aiCli.rejectHunk');
		this.button(this.domNode, 'aicli-hunk-button.accept', `$(${Codicon.check.id}) ${accept}`, accept, () => controller.acceptHunk(hunk));
		this.button(this.domNode, 'aicli-hunk-button.reject', `$(${Codicon.discard.id}) ${reject}`, reject, () => controller.rejectHunk(hunk));
	}
}

registerEditorContribution(AiCliChangesController.ID, AiCliChangesController, EditorContributionInstantiation.AfterFirstRender);
