/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Schemas } from '../../../../base/common/network.js';
import { URI } from '../../../../base/common/uri.js';
import { localize } from '../../../../nls.js';
import { ContextKeyExpr, RawContextKey } from '../../../../platform/contextkey/common/contextkey.js';

export const AI_CLI_DIFF_EDITOR_INPUT_ID = 'workbench.editors.aiCliDiffEditorInput';
export const AI_CLI_DIFF_EDITOR_ID = 'workbench.editor.aiCliDiffEditor';

/** The active editor is an AI CLI diff (`activeEditor` holds the editor pane id). */
export const AiCliDiffEditorActive = ContextKeyExpr.equals('activeEditor', AI_CLI_DIFF_EDITOR_ID);

/** Inside a diff (single or embedded in a multi diff) whose original side is an AI CLI baseline. */
export const AiCliInBaselineDiff = ContextKeyExpr.regex('diffEditorOriginalUri', new RegExp(`^${Schemas.aiCliBaseline}:`));

/** Set on the files of the "All AI Changes" multi diff (their header toolbar). */
export const AiCliMultiDiffItem = new RawContextKey<boolean>('aiCli.multiDiffItem', false);

export const AiCliHasPending = new RawContextKey<boolean>('aiCli.hasPending', false, localize('aiCli.hasPending', "Whether there are pending AI CLI changes"));
export const AiCliPendingCount = new RawContextKey<number>('aiCli.pendingCount', 0, localize('aiCli.pendingCount', "Number of files with pending AI CLI changes"));

export const AiCliAgentModeActive = new RawContextKey<boolean>('aiCli.agentModeActive', false, localize('aiCli.agentModeActive', "Whether AI CLI Agent mode is on"));

/** Agent mode in Watch style (`aiCli.agentMode.style`): pending files are watched and marked seen, not accepted. */
export const AiCliWatchStyle = ContextKeyExpr.and(AiCliAgentModeActive, ContextKeyExpr.equals('config.aiCli.agentMode.style', 'watch'));
export const AiCliNotWatchStyle = ContextKeyExpr.or(AiCliAgentModeActive.negate(), ContextKeyExpr.notEquals('config.aiCli.agentMode.style', 'watch'));

/** The active editor shows a file with pending AI CLI changes. */
export const AiCliActiveEditorPending = new RawContextKey<boolean>('aiCli.activeEditorPending', false, localize('aiCli.activeEditorPending', "Whether the active editor shows a file with pending AI CLI changes"));

/** An OMP tab has the keyboard focus (OMP owns the keys then). */
export const AiCliOmpFocused = new RawContextKey<boolean>('aiCli.ompFocused', false, localize('aiCli.ompFocused', "Whether an OMP tab has the keyboard focus"));

/**
 * Agent mode with pending files and no text editor focused: Ctrl+Shift+Y / Z accept / revert the reviewed file
 * (outside it they stay debug console / redo).
 */
export const AiCliAgentModeReview = ContextKeyExpr.and(
	AiCliAgentModeActive,
	AiCliHasPending,
	AiCliOmpFocused.negate(),
	ContextKeyExpr.not('editorTextFocus'),
	ContextKeyExpr.not('inputFocus'),
);

/** `ai-cli-baseline:` URI holding the baseline of `file` (the file URI is kept in the query). */
export function toBaselineUri(file: URI): URI {
	return URI.from({ scheme: Schemas.aiCliBaseline, path: file.path, query: file.toString() });
}

export function fromBaselineUri(baseline: URI): URI | undefined {
	if (baseline.scheme !== Schemas.aiCliBaseline || !baseline.query) {
		return undefined;
	}
	try {
		return URI.parse(baseline.query);
	} catch {
		return undefined;
	}
}
