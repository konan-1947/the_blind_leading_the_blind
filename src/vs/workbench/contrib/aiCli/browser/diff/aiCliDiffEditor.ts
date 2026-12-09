/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IDiffEditorOptions, IEditorOptions as ICodeEditorOptions } from '../../../../../editor/common/config/editorOptions.js';
import { IEditorConfiguration } from '../../../../browser/parts/editor/textEditor.js';
import { TextDiffEditor } from '../../../../browser/parts/editor/textDiffEditor.js';
import { AI_CLI_DIFF_EDITOR_ID } from '../../common/aiCli.js';

/**
 * The text diff editor with the AI CLI look: inline (deleted lines above the
 * added ones), every region expanded, accept/reject buttons from the hunk
 * toolbar instead of the core revert arrows, read-only baseline.
 */
export class AiCliDiffEditor extends TextDiffEditor {

	override getId(): string {
		return AI_CLI_DIFF_EDITOR_ID;
	}

	protected override computeConfiguration(configuration: IEditorConfiguration): ICodeEditorOptions {
		return {
			...super.computeConfiguration(configuration),
			renderSideBySide: false,
			useInlineViewWhenSpaceIsLimited: true,
			renderMarginRevertIcon: false,
			renderGutterMenu: true,
			hideUnchangedRegions: { enabled: false },
		} satisfies IDiffEditorOptions as ICodeEditorOptions;
	}

	protected override getConfigurationOverrides(configuration: IEditorConfiguration): IDiffEditorOptions {
		return {
			...super.getConfigurationOverrides(configuration),
			originalEditable: false,
		};
	}
}
