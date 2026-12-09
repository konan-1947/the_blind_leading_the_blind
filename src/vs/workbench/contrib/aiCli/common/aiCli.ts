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

/**
 * Commands of the AI CLI Diff View extension the core calls while the
 * extension still owns the pending state (removed in Checkpoint 5).
 */
export const enum AiCliExtensionCommand {
	AcceptHunk = 'ai-cli-diff-view._acceptHunk',
	RejectHunk = 'ai-cli-diff-view._rejectHunk',
	AcceptFile = 'ai-cli-diff-view._acceptFile',
	RevertFile = 'ai-cli-diff-view._revertFile',
	NextFile = 'ai-cli-diff-view.nextFile',
	PrevFile = 'ai-cli-diff-view.prevFile',
}

/** Context key the extension sets while its Agent mode is on (it routes editors itself then). */
export const EXTENSION_AGENT_MODE_CONTEXT = 'ai-cli-diff-view.agentModeActive';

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
