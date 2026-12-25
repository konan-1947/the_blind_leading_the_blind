/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { EditorInput } from '../../../../common/editor/editorInput.js';
import { GroupDirection, IEditorGroup, IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { splitTab } from '../../browser/agentArea/splitChat.js';

suite('AiCli split chat', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const editor = (name: string) => ({ name }) as unknown as EditorInput;

	function split(count: number, active: EditorInput | undefined, chat?: EditorInput) {
		const calls: string[] = [];
		const target = { id: 2, focus: () => calls.push('focus') } as unknown as IEditorGroup;
		const group = { id: 1, count, activeEditor: active, moveEditor: (moved: { name: string }) => { calls.push(`move ${moved.name}`); return true; } } as unknown as IEditorGroup;
		const groups = {
			addGroup: (_: unknown, direction: GroupDirection) => { calls.push(`add ${direction === GroupDirection.DOWN ? 'down' : 'right'}`); return target; },
			activateGroup: () => { calls.push('activate'); return target; },
		} as unknown as IEditorGroupsService;
		splitTab(groups, group, chat, chat ? GroupDirection.DOWN : GroupDirection.RIGHT, id => calls.push(`new chat in ${id}`));
		return calls;
	}

	test('moves the tab in front, or the given chat, to a new group', () => {
		assert.deepStrictEqual(split(2, editor('a')), ['add right', 'move a', 'activate', 'focus']);
		assert.deepStrictEqual(split(2, editor('a'), editor('b')), ['add down', 'move b', 'activate', 'focus']);
	});

	test('the only tab stays: a new chat opens beside it', () => {
		assert.deepStrictEqual(split(1, editor('a')), ['add right', 'new chat in 2']);
		assert.deepStrictEqual(split(0, undefined), []);
	});
});
