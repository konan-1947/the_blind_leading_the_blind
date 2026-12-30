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
import { conversationPlace, recapClaudeSession } from '../../../node/claude/claudeRecap.js';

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

	test('a recap runs without the hooks of the user, and a new prompt stops it', async () => {
		const root = getRandomTestPath(await fs.realpath(tmpdir()), 'vsctests', 'aicli-recap');
		await fs.mkdir(join(root, 'projects', '-p'), { recursive: true });
		await fs.writeFile(join(root, 'projects', '-p', 's.jsonl'), JSON.stringify({ type: 'assistant', cwd: root, message: { model: 'm' } }));
		const cli = join(root, 'cli.js');
		try {
			await fs.writeFile(cli, `console.log(JSON.stringify({ result: process.argv[process.argv.indexOf('--settings') + 1] }));`);
			assert.strictEqual(await recapClaudeSession(cli, root, 's', process.env, () => { }), '{"disableAllHooks":true}');

			await fs.writeFile(cli, `setTimeout(() => { }, 60000);`);
			const outdated = new AbortController();
			const recap = recapClaudeSession(cli, root, 's', process.env, () => { }, outdated.signal);
			setTimeout(() => outdated.abort(), 100);
			assert.strictEqual(await recap, undefined);
			assert.strictEqual(await recapClaudeSession(cli, root, 's', process.env, () => { }, outdated.signal), undefined);
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});
});
