/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { conversationPlace } from '../../../node/claude/claudeRecap.js';

suite('AiCli Claude recap', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('the folder and the model of the last answer come from the last lines', () => {
		const tail = [
			'{"cut line',
			JSON.stringify({ type: 'assistant', cwd: '/old', message: { model: 'claude-old' } }),
			JSON.stringify({ type: 'assistant', cwd: '/ws', message: { model: 'claude-opus-5-5' } }),
			JSON.stringify({ type: 'assistant', message: { model: '<synthetic>' } }),
			JSON.stringify({ type: 'user', cwd: '/ws2', message: { content: 'x' } }),
		].join('\n');
		assert.deepStrictEqual(conversationPlace(tail), { cwd: '/ws2', model: 'claude-opus-5-5' });
		assert.deepStrictEqual(conversationPlace(''), { cwd: undefined, model: undefined });
	});
});
