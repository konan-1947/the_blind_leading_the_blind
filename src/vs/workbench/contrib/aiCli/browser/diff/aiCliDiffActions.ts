/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { timeout } from '../../../../../base/common/async.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { KeyCode, KeyMod } from '../../../../../base/common/keyCodes.js';
import { basename } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { ICodeEditorService } from '../../../../../editor/browser/services/codeEditorService.js';
import { localize, localize2 } from '../../../../../nls.js';
import { Action2, registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { ContextKeyExpr } from '../../../../../platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '../../../../../platform/keybinding/common/keybindingsRegistry.js';
import { IProgressService, ProgressLocation } from '../../../../../platform/progress/common/progress.js';
import { AiCliAgentModeReview, AiCliEditorPending, AiCliEditorReview, AiCliHasPending, AiCliOmpFocused, AiCliReviewStyle } from '../../common/aiCli.js';
import { AiCliChangesController } from './aiCliChangesController.js';
import { IAiCliDiffEditorService } from './aiCliDiffEditorService.js';

/**
 * The extension's diff commands and their keys (docs/ai-cli/keybindings.md), on the AI changes shown
 * in a file's text editor (`AiCliChangesController`):
 * - Review style, a pending file's editor focused: Ctrl+Y / Ctrl+N accept / reject the hunk at the
 *   cursor (else the next one), Ctrl+Shift+Y / Ctrl+Shift+Z accept / revert the whole file;
 * - a pending file's editor focused: F7 / Shift+F7 next / previous hunk;
 * - files pending: Alt+L / Alt+H next / previous pending file.
 */

const category = localize2('aiCli', "AI CLI");

/** Above the workbench defaults these keys shadow (Ctrl+N new file, Ctrl+Y / Ctrl+Shift+Z redo, Ctrl+Shift+Y debug console, Alt+H accessible view). */
const weight = KeybindingWeight.WorkbenchContrib + 1;

/** The extension's `notify`: an info toast that closes itself after two seconds. */
function notify(progressService: IProgressService, message: string): void {
	void progressService.withProgress({ location: ProgressLocation.Notification, title: message }, () => timeout(2000));
}

/** The AI changes of the focused (else active) code editor, when its file is pending. */
function activeChanges(accessor: ServicesAccessor): AiCliChangesController | undefined {
	const codeEditorService = accessor.get(ICodeEditorService);
	const editor = codeEditorService.getFocusedCodeEditor() ?? codeEditorService.getActiveCodeEditor();
	const controller = editor ? AiCliChangesController.get(editor) : undefined;
	return controller?.pendingFile ? controller : undefined;
}

// --- Hunks

class HunkAction extends Action2 {
	constructor(private readonly accept: boolean) {
		super({
			id: accept ? 'aiCli.acceptHunk' : 'aiCli.rejectHunk',
			title: accept ? localize2('aiCli.acceptHunk', "Accept Change") : localize2('aiCli.rejectHunk', "Reject Change"),
			category,
			icon: accept ? Codicon.check : Codicon.discard,
			f1: true,
			precondition: ContextKeyExpr.and(AiCliEditorPending, AiCliReviewStyle),
			keybinding: {
				when: AiCliEditorReview,
				primary: KeyMod.CtrlCmd | (accept ? KeyCode.KeyY : KeyCode.KeyN),
				weight,
			},
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const changes = activeChanges(accessor);
		await (this.accept ? changes?.acceptHunk() : changes?.rejectHunk());
	}
}

class GoToHunkAction extends Action2 {
	constructor(private readonly next: boolean) {
		super({
			id: next ? 'aiCli.nextHunk' : 'aiCli.previousHunk',
			title: next ? localize2('aiCli.nextHunk', "Next Change") : localize2('aiCli.previousHunk', "Previous Change"),
			category,
			icon: next ? Codicon.arrowDown : Codicon.arrowUp,
			f1: true,
			precondition: AiCliEditorPending,
			keybinding: {
				when: ContextKeyExpr.and(AiCliEditorPending, ContextKeyExpr.has('editorTextFocus')),
				primary: next ? KeyCode.F7 : KeyMod.Shift | KeyCode.F7,
				weight,
			},
		});
	}

	run(accessor: ServicesAccessor): void {
		activeChanges(accessor)?.revealHunk(this.next ? 1 : -1);
	}
}

// --- Files

/** Runs on the active pending file (else an open one, else the first pending file), or the file passed as argument. */
abstract class FileAction extends Action2 {

	protected abstract resolve(service: IAiCliDiffEditorService, file: URI, inPlace: boolean): Promise<void>;
	protected abstract doneMessage(file: URI): string;

	async run(accessor: ServicesAccessor, arg?: unknown): Promise<void> {
		// With a file argument (a view's row): only that file, no next file
		const given = URI.isUri(arg);
		const service = accessor.get(IAiCliDiffEditorService);
		const progressService = accessor.get(IProgressService);
		const file = given ? arg : service.reviewTarget();
		if (!file) {
			notify(progressService, localize('aiCli.noActiveDiff', "No file with pending changes."));
			return;
		}
		await this.resolve(service, file, given);
		if (!given) {
			notify(progressService, this.doneMessage(file));
		}
	}
}

/** Ctrl+Shift+Y / Z: in Review style in a pending file's editor, or in Agent mode outside text editors. */
const fileKeysWhen = ContextKeyExpr.or(AiCliEditorReview, AiCliAgentModeReview);

class AcceptFileAction extends FileAction {
	constructor() {
		super({
			id: 'aiCli.acceptFile',
			title: localize2('aiCli.acceptFile', "Accept All Changes in File"),
			category,
			icon: Codicon.checkAll,
			f1: true,
			precondition: AiCliHasPending,
			keybinding: {
				when: fileKeysWhen,
				primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyY,
				weight,
			},
		});
	}

	protected resolve(service: IAiCliDiffEditorService, file: URI, inPlace: boolean) {
		return service.acceptFile(file, inPlace);
	}

	protected doneMessage(file: URI) {
		return localize('aiCli.acceptedFile', "Accepted all changes: {0}", basename(file));
	}
}

class RevertFileAction extends FileAction {
	constructor() {
		super({
			id: 'aiCli.revertFile',
			title: localize2('aiCli.revertFile', "Reject All Changes in File"),
			category,
			icon: Codicon.discard,
			f1: true,
			precondition: AiCliHasPending,
			keybinding: {
				// Ctrl+Shift+Z stays redo in other text editors and inputs
				when: fileKeysWhen,
				primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyZ,
				weight,
			},
		});
	}

	protected resolve(service: IAiCliDiffEditorService, file: URI, inPlace: boolean) {
		return service.revertFile(file, inPlace);
	}

	protected doneMessage(file: URI) {
		return localize('aiCli.revertedFile', "Reverted all changes: {0}", basename(file));
	}
}

/** The extension's NavigationManager: previous / next pending file from the active editor, without wrapping. */
class GoToFileAction extends Action2 {
	constructor(private readonly next: boolean) {
		super({
			id: next ? 'aiCli.nextFile' : 'aiCli.previousFile',
			title: next ? localize2('aiCli.nextFile', "Next Edited File") : localize2('aiCli.previousFile', "Previous Edited File"),
			category,
			icon: next ? Codicon.arrowRight : Codicon.arrowLeft,
			precondition: AiCliHasPending,
			f1: true,
			keybinding: {
				// Alt+H / Alt+L: shadows the accessible view (Alt+H) and the find toggles (Alt+L) while files are pending
				when: ContextKeyExpr.and(AiCliHasPending, AiCliOmpFocused.negate()),
				primary: KeyMod.Alt | (next ? KeyCode.KeyL : KeyCode.KeyH),
				weight,
			},
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		await accessor.get(IAiCliDiffEditorService).navigate(this.next ? 1 : -1);
	}
}

export function registerAiCliDiffActions(): void {
	registerAction2(class extends HunkAction { constructor() { super(true); } });
	registerAction2(class extends HunkAction { constructor() { super(false); } });
	registerAction2(class extends GoToHunkAction { constructor() { super(true); } });
	registerAction2(class extends GoToHunkAction { constructor() { super(false); } });
	registerAction2(AcceptFileAction);
	registerAction2(RevertFileAction);
	registerAction2(class extends GoToFileAction { constructor() { super(true); } });
	registerAction2(class extends GoToFileAction { constructor() { super(false); } });
}
