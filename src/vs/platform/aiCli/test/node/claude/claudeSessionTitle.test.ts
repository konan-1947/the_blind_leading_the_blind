/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from '../../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { getRandomTestPath } from '../../../../../base/test/node/testUtils.js';
import { cleanTitle, findTranscript, promptText, titleSource } from '../../../node/claude/claudeSessionTitle.js';

suite('AiCli Claude session titles', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const line = (entry: object) => JSON.stringify(entry);

	test('the first prompt is the first text the user typed', () => {
		assert.strictEqual(promptText({ type: 'user', message: { content: ' fix the build ' } }), 'fix the build');
		assert.strictEqual(promptText({ type: 'user', isMeta: true, message: { content: 'x' } }), '');
		assert.strictEqual(promptText({ type: 'user', message: { content: [{ type: 'tool_result', content: 'x' }] } }), '');
		assert.strictEqual(promptText({ type: 'user', message: { content: '<command-name>/clear</command-name>' } }), '');
		assert.strictEqual(promptText({ type: 'user', message: { content: [{ type: 'text', text: '<system-reminder>x</system-reminder>' }, { type: 'text', text: 'add tests' }] } }), 'add tests');
		assert.strictEqual(promptText({ type: 'assistant', message: { content: 'hi' } }), '');

		const head = [line({ type: 'summary' }), line({ type: 'user', isMeta: true, message: { content: 'caveat' } }), line({ type: 'user', message: { content: 'rename the API' } })].join('\n');
		assert.deepStrictEqual(titleSource(head, ''), { prompt: 'rename the API' });
	});

	test('a conversation with a title keeps it: the last one, the tail before the head', () => {
		const head = [line({ type: 'user', message: { content: 'rename the API' } }), line({ type: 'ai-title', aiTitle: 'API rename' })].join('\n');
		assert.deepStrictEqual(titleSource(head, ''), { title: 'API rename', prompt: '' });
		assert.deepStrictEqual(titleSource(head, `{"type":"ai-title","cut\n${line({ type: 'custom-title', customTitle: 'Mine' })}`), { title: 'Mine', prompt: '' });
	});

	test('titles are one clean line', () => {
		assert.strictEqual(cleanTitle('\n "Fix the login flow."\nmore'), 'Fix the login flow');
		assert.strictEqual(cleanTitle('x'.repeat(80))?.length, 60);
		assert.strictEqual(cleanTitle('  \n'), undefined);
	});

	test('the transcript is found in any project folder', async () => {
		const root = getRandomTestPath(await fs.realpath(tmpdir()), 'vsctests', 'aicli-title');
		try {
			await fs.mkdir(join(root, 'projects', '-a'), { recursive: true });
			await fs.mkdir(join(root, 'projects', '-b'), { recursive: true });
			await fs.writeFile(join(root, 'projects', '-b', 's1.jsonl'), '');
			assert.strictEqual(await findTranscript(root, 's1'), join(root, 'projects', '-b', 's1.jsonl'));
			assert.strictEqual(await findTranscript(root, 's2'), undefined);
			assert.strictEqual(await findTranscript(join(root, 'none'), 's1'), undefined);
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});
});
