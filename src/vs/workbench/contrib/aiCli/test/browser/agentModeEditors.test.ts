/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { EditorInput } from '../../../../common/editor/editorInput.js';
import { AGENT_PANEL_VIEW_TYPE, isAgentEditor, isAgentPanel } from '../../browser/agentMode/agentModeService.js';

suite('AiCli Agent mode editors', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const editor = (typeId: string, viewType?: string) => ({ typeId, viewType }) as unknown as EditorInput;

	test('terminals, Claude chats and the extension panel are agent editors', () => {
		const panel = editor('workbench.editors.webviewInput', AGENT_PANEL_VIEW_TYPE);
		assert.ok(isAgentPanel(panel) && isAgentEditor(panel));
		assert.ok(isAgentEditor(editor('workbench.editors.terminal')));
		assert.ok(isAgentEditor(editor('workbench.editors.webviewInput', 'aiCli.claudeChat')));
		assert.ok(!isAgentPanel(editor('workbench.editors.webviewInput', 'aiCli.claudeChat')));
		assert.ok(!isAgentEditor(editor('workbench.editors.webviewInput', 'markdown.preview')));
		assert.ok(!isAgentEditor(editor('workbench.editors.files.fileEditorInput')));
	});
});
