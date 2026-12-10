/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../../base/common/codicons.js';
import { KeyCode, KeyMod } from '../../../../../base/common/keyCodes.js';
import { URI } from '../../../../../base/common/uri.js';
import { IDiffEditor, isDiffEditor } from '../../../../../editor/browser/editorBrowser.js';
import { DiffEditorSelectionHunkToolbarContext } from '../../../../../editor/browser/widget/diffEditor/features/gutterFeature.js';
import { EditorContextKeys } from '../../../../../editor/common/editorContextKeys.js';
import { IModelService } from '../../../../../editor/common/services/model.js';
import { localize2 } from '../../../../../nls.js';
import { Action2, MenuId, registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { ContextKeyExpr } from '../../../../../platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '../../../../../platform/keybinding/common/keybindingsRegistry.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { AiCliAgentModeReview, AiCliDiffEditorActive, AiCliHasPending, AiCliInBaselineDiff, AiCliMultiDiffItem, AiCliNotWatchStyle, AiCliOmpFocused, fromBaselineUri, toBaselineUri } from '../../common/aiCli.js';
import { acceptHunk, hunkAtLine, IHunkMapping, rejectHunk } from '../../common/hunks.js';
import { AiCliDiffEditorInput } from './aiCliDiffEditorInput.js';
import { IAiCliDiffEditorService } from './aiCliDiffEditorService.js';

const category = localize2('aiCli', "AI CLI");

/** Above the workbench defaults the AI CLI keys shadow inside a diff (Ctrl+N new file, Ctrl+Y / Ctrl+Shift+Z redo). */
const weight = KeybindingWeight.WorkbenchContrib + 1;

/** The AI CLI diff a command applies to: from the hunk toolbar, else the active editor at its cursor. */
interface IHunkTarget {
	readonly file: URI;
	readonly hunk: IHunkMapping;
}

function targetFromToolbar(arg: unknown): IHunkTarget | undefined {
	const context = arg as DiffEditorSelectionHunkToolbarContext | undefined;
	if (!context?.mapping || !context.originalUri) {
		return undefined;
	}
	const file = fromBaselineUri(URI.revive(context.originalUri));
	return file ? { file, hunk: context.mapping } : undefined;
}

function activeAiCliDiff(accessor: ServicesAccessor): { file: URI; control: IDiffEditor } | undefined {
	const editorService = accessor.get(IEditorService);
	const input = editorService.activeEditor;
	const control = editorService.activeTextEditorControl;
	if (input instanceof AiCliDiffEditorInput && isDiffEditor(control)) {
		return { file: input.file, control };
	}
	return undefined;
}

function targetFromCursor(accessor: ServicesAccessor): IHunkTarget | undefined {
	const active = activeAiCliDiff(accessor);
	if (!active) {
		return undefined;
	}
	const changes = active.control.getDiffComputationResult()?.changes2 ?? [];
	const line = active.control.getModifiedEditor().getPosition()?.lineNumber ?? 1;
	const hunk = hunkAtLine(changes, line);
	return hunk ? { file: active.file, hunk } : undefined;
}

/** Baseline and current lines (LF, no line endings) of a pending file, from the open models. */
function linesOf(accessor: ServicesAccessor, file: URI): { original: string[]; modified: string[] } | undefined {
	const modelService = accessor.get(IModelService);
	const original = modelService.getModel(toBaselineUri(file));
	const modified = modelService.getModel(file);
	if (!original || !modified) {
		return undefined;
	}
	return { original: original.getLinesContent(), modified: modified.getLinesContent() };
}

abstract class HunkAction extends Action2 {

	protected abstract apply(original: string[], modified: string[], hunk: IHunkMapping): { original: string[]; modified: string[] };
	protected abstract resolve(service: IAiCliDiffEditorService, file: URI, newOriginal: string, newCurrent: string): Promise<void>;

	async run(accessor: ServicesAccessor, arg?: unknown): Promise<void> {
		const target = targetFromToolbar(arg) ?? targetFromCursor(accessor);
		if (!target) {
			return;
		}
		const lines = linesOf(accessor, target.file);
		if (!lines) {
			return;
		}
		const result = this.apply(lines.original, lines.modified, target.hunk);
		// Accept stores the new baseline, reject writes the file; the diff closes once nothing is left.
		await this.resolve(accessor.get(IAiCliDiffEditorService), target.file, result.original.join('\n'), result.modified.join('\n'));
	}
}

class AcceptHunkAction extends HunkAction {
	protected resolve(service: IAiCliDiffEditorService, file: URI, newOriginal: string, newCurrent: string) {
		return service.acceptHunk(file, newOriginal, newCurrent);
	}

	constructor() {
		super({
			id: 'aiCli.acceptHunk',
			title: localize2('aiCli.acceptHunk', "Accept Change"),
			category,
			icon: Codicon.check,
			precondition: AiCliInBaselineDiff,
			keybinding: {
				when: ContextKeyExpr.and(AiCliDiffEditorActive, EditorContextKeys.editorTextFocus),
				primary: KeyMod.CtrlCmd | KeyCode.KeyY,
				weight,
			},
			// Watch style: the changes get seen, not accepted one by one.
			menu: { id: MenuId.DiffEditorHunkToolbar, when: ContextKeyExpr.and(AiCliInBaselineDiff, AiCliNotWatchStyle), group: 'primary', order: 1 },
		});
	}

	protected apply(original: string[], modified: string[], hunk: IHunkMapping) {
		return { original: acceptHunk(original, modified, hunk), modified };
	}
}

class RejectHunkAction extends HunkAction {
	protected resolve(service: IAiCliDiffEditorService, file: URI, newOriginal: string, newCurrent: string) {
		return service.rejectHunk(file, newOriginal, newCurrent);
	}

	constructor() {
		super({
			id: 'aiCli.rejectHunk',
			title: localize2('aiCli.rejectHunk', "Reject Change"),
			category,
			icon: Codicon.discard,
			precondition: AiCliInBaselineDiff,
			keybinding: {
				when: ContextKeyExpr.and(AiCliDiffEditorActive, EditorContextKeys.editorTextFocus),
				primary: KeyMod.CtrlCmd | KeyCode.KeyN,
				weight,
			},
			// Watch style: the changes get seen, not accepted one by one.
			menu: { id: MenuId.DiffEditorHunkToolbar, when: ContextKeyExpr.and(AiCliInBaselineDiff, AiCliNotWatchStyle), group: 'primary', order: 2 },
		});
	}

	protected apply(original: string[], modified: string[], hunk: IHunkMapping) {
		return { original, modified: rejectHunk(original, modified, hunk) };
	}
}

/** Runs on the file of the active AI CLI diff, or the file passed by a multi diff toolbar. */
abstract class FileAction extends Action2 {

	protected abstract resolve(service: IAiCliDiffEditorService, file: URI, inPlace: boolean): Promise<void>;

	async run(accessor: ServicesAccessor, arg?: unknown): Promise<void> {
		// From a multi diff file header: stay in the multi diff (no text editor, no next file).
		const fromMultiDiff = URI.isUri(arg);
		const service = accessor.get(IAiCliDiffEditorService);
		// Elsewhere (Agent mode): the active diff, else the file its preview most likely shows.
		const file = fromMultiDiff ? arg : service.reviewTarget();
		if (file) {
			await this.resolve(service, file, fromMultiDiff);
		}
	}
}

class AcceptFileAction extends FileAction {
	protected resolve(service: IAiCliDiffEditorService, file: URI, inPlace: boolean) {
		return service.acceptFile(file, inPlace);
	}

	constructor() {
		super({
			id: 'aiCli.acceptFile',
			title: localize2('aiCli.acceptFile', "Accept All Changes in File"),
			category,
			icon: Codicon.checkAll,
			precondition: ContextKeyExpr.or(AiCliDiffEditorActive, AiCliMultiDiffItem, AiCliAgentModeReview),
			keybinding: {
				when: ContextKeyExpr.or(AiCliDiffEditorActive, AiCliAgentModeReview),
				primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyY,
				weight,
			},
			menu: [
				{ id: MenuId.EditorTitle, when: AiCliDiffEditorActive, group: 'navigation', order: 1 },
				{ id: MenuId.MultiDiffEditorFileToolbar, when: AiCliMultiDiffItem, group: 'navigation', order: 1 },
			],
		});
	}
}

class RevertFileAction extends FileAction {
	protected resolve(service: IAiCliDiffEditorService, file: URI, inPlace: boolean) {
		return service.revertFile(file, inPlace);
	}

	constructor() {
		super({
			id: 'aiCli.revertFile',
			title: localize2('aiCli.revertFile', "Reject All Changes in File"),
			category,
			icon: Codicon.discard,
			precondition: ContextKeyExpr.or(AiCliDiffEditorActive, AiCliMultiDiffItem, AiCliAgentModeReview),
			keybinding: {
				when: ContextKeyExpr.or(AiCliDiffEditorActive, AiCliAgentModeReview),
				primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyZ,
				weight,
			},
			menu: [
				{ id: MenuId.EditorTitle, when: AiCliDiffEditorActive, group: 'navigation', order: 2 },
				{ id: MenuId.MultiDiffEditorFileToolbar, when: AiCliMultiDiffItem, group: 'navigation', order: 2 },
			],
		});
	}
}

class GoToHunkAction extends Action2 {
	constructor(private readonly next: boolean) {
		super({
			id: next ? 'aiCli.nextHunk' : 'aiCli.previousHunk',
			title: next ? localize2('aiCli.nextHunk', "Next Change") : localize2('aiCli.previousHunk', "Previous Change"),
			category,
			icon: next ? Codicon.arrowDown : Codicon.arrowUp,
			precondition: AiCliDiffEditorActive,
			keybinding: {
				when: AiCliDiffEditorActive,
				primary: next ? KeyCode.F7 : KeyMod.Shift | KeyCode.F7,
				weight,
			},
			menu: { id: MenuId.EditorTitle, when: AiCliDiffEditorActive, group: 'navigation', order: next ? 4 : 3 },
		});
	}

	run(accessor: ServicesAccessor): void {
		const active = activeAiCliDiff(accessor);
		active?.control.goToDiff(this.next ? 'next' : 'previous');
	}
}

class GoToFileAction extends Action2 {
	constructor(private readonly next: boolean) {
		super({
			id: next ? 'aiCli.nextFile' : 'aiCli.previousFile',
			title: next ? localize2('aiCli.nextFile', "Next Changed File") : localize2('aiCli.previousFile', "Previous Changed File"),
			category,
			icon: next ? Codicon.arrowRight : Codicon.arrowLeft,
			precondition: AiCliHasPending,
			f1: true,
			keybinding: {
				// Alt+H / Alt+L: shadows the accessible view (Alt+H) and the find toggles (Alt+L) while files are pending.
				when: ContextKeyExpr.and(AiCliHasPending, AiCliOmpFocused.negate()),
				primary: KeyMod.Alt | (next ? KeyCode.KeyL : KeyCode.KeyH),
				weight,
			},
			menu: { id: MenuId.EditorTitle, when: AiCliDiffEditorActive, group: 'navigation', order: next ? 6 : 5 },
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		await accessor.get(IAiCliDiffEditorService).navigate(this.next ? 1 : -1);
	}
}

export function registerAiCliHunkActions(): void {
	registerAction2(AcceptHunkAction);
	registerAction2(RejectHunkAction);
	registerAction2(AcceptFileAction);
	registerAction2(RevertFileAction);
	registerAction2(class extends GoToHunkAction { constructor() { super(true); } });
	registerAction2(class extends GoToHunkAction { constructor() { super(false); } });
	registerAction2(class extends GoToFileAction { constructor() { super(true); } });
	registerAction2(class extends GoToFileAction { constructor() { super(false); } });
}
