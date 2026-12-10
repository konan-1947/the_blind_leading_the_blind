/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { timeout } from '../../../../../base/common/async.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { KeyCode, KeyMod } from '../../../../../base/common/keyCodes.js';
import { basename } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize, localize2 } from '../../../../../nls.js';
import { Action2, MenuId, registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { ContextKeyExpr } from '../../../../../platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { KeybindingWeight } from '../../../../../platform/keybinding/common/keybindingsRegistry.js';
import { IProgressService, ProgressLocation } from '../../../../../platform/progress/common/progress.js';
import { AiCliAgentModeReview, AiCliDiffEditorActive, AiCliHasPending, AiCliMultiDiffItem, AiCliOmpFocused } from '../../common/aiCli.js';
import { IAiCliDiffEditorService } from './aiCliDiffEditorService.js';

/**
 * The extension's diff commands (acceptAllHunks, revertAllHunks, nextFile, prevFile) and their keys,
 * as approved in docs/ai-cli/keybindings.md. Inside the diff page its own Monaco takes the keys first
 * (Ctrl+Y / Ctrl+N / F7 / Shift+F7 on the change at the cursor, Ctrl+Shift+Y, Ctrl+Shift+Z as redo,
 * Alt+H / Alt+L); these run when the page's buttons or the rest of the window have the focus.
 */

const category = localize2('aiCli', "AI CLI");

/** Above the workbench defaults these keys shadow (Ctrl+Shift+Y debug console, Ctrl+Shift+Z redo, Alt+H accessible view). */
const weight = KeybindingWeight.WorkbenchContrib + 1;

/** The extension's `notify`: an info toast that closes itself after two seconds. */
function notify(progressService: IProgressService, message: string): void {
	void progressService.withProgress({ location: ProgressLocation.Notification, title: message }, () => timeout(2000));
}

/** Runs on the active diff (else an open one, else the first pending file), or the file a multi diff header passes. */
abstract class FileAction extends Action2 {

	protected abstract resolve(service: IAiCliDiffEditorService, file: URI, inPlace: boolean): Promise<void>;
	protected abstract doneMessage(file: URI): string;

	async run(accessor: ServicesAccessor, arg?: unknown): Promise<void> {
		// From a multi diff file header: stay in the multi diff (no text editor, no next file)
		const fromMultiDiff = URI.isUri(arg);
		const service = accessor.get(IAiCliDiffEditorService);
		const progressService = accessor.get(IProgressService);
		const file = fromMultiDiff ? arg : service.reviewTarget();
		if (!file) {
			notify(progressService, localize('aiCli.noActiveDiff', "No active inline diff."));
			return;
		}
		await this.resolve(service, file, fromMultiDiff);
		if (!fromMultiDiff) {
			notify(progressService, this.doneMessage(file));
		}
	}
}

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
				when: ContextKeyExpr.or(AiCliDiffEditorActive, AiCliAgentModeReview),
				primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyY,
				weight,
			},
			menu: { id: MenuId.MultiDiffEditorFileToolbar, when: AiCliMultiDiffItem, group: 'navigation', order: 1 },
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
				// Ctrl+Shift+Z stays redo in text editors and inputs; in the page's Monaco it is redo too
				when: ContextKeyExpr.or(AiCliDiffEditorActive, AiCliAgentModeReview),
				primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyZ,
				weight,
			},
			menu: { id: MenuId.MultiDiffEditorFileToolbar, when: AiCliMultiDiffItem, group: 'navigation', order: 2 },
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
	registerAction2(AcceptFileAction);
	registerAction2(RevertFileAction);
	registerAction2(class extends GoToFileAction { constructor() { super(true); } });
	registerAction2(class extends GoToFileAction { constructor() { super(false); } });
}
