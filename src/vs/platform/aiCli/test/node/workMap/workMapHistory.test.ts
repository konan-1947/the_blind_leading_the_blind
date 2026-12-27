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
import { WorkMapHistory } from '../../../node/workMap/workMapHistory.js';
import { WorkMapStore } from '../../../node/workMap/workMapStore.js';

suite('AiCli WorkMapHistory', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	let root: string;
	let history: WorkMapHistory;

	setup(async () => {
		root = getRandomTestPath(tmpdir(), 'vsctests', 'aicli-workmap-history');
		await fs.mkdir(join(root, 'projects', '-work-proj'), { recursive: true });
		await fs.mkdir(join(root, 'projects', '-other'), { recursive: true });
		history = new WorkMapHistory('/work/proj', () => root);
	});

	teardown(() => fs.rm(root, { recursive: true, force: true }));

	const entry = (type: string, content: unknown, day: number) => JSON.stringify({ type, timestamp: `2026-12-0${day}T10:00:00.000Z`, message: { content } }) + '\n';
	const write = (id: string, lines: string[], folder = '-work-proj') => fs.writeFile(join(root, 'projects', folder, `${id}.jsonl`), lines.join(''));

	test('lists the folder\'s conversations, oldest first, and refuses others', async () => {
		await write('b', [entry('user', 'second', 5)]);
		await write('a', [entry('user', 'first', 2)]);
		await write('c', [entry('user', 'known', 3)]);
		await write('x', [entry('user', 'elsewhere', 1)], '-other');
		assert.deepStrictEqual((await history.list(new Set(['c']))).split('\n').slice(1), ['a  2026-12-02  first', 'b  2026-12-05  second']);
		assert.strictEqual(await history.list(new Set(['a', 'b', 'c'])), '');
		await assert.rejects(history.read('x', 1, false), /no earlier conversation "x"/);
		await assert.rejects(history.find('../-other/x'), /no earlier conversation/);
	});

	test('reads what the user said and the last answer of each turn', async () => {
		await write('a', [
			entry('user', 'Please Fix it', 1),
			entry('assistant', [{ type: 'text', text: 'looking' }, { type: 'tool_use', id: 't', name: 'Bash', input: {} }], 1),
			entry('user', [{ type: 'tool_result', tool_use_id: 't', content: 'output' }], 1),
			entry('assistant', [{ type: 'text', text: 'fixed' }], 1),
			entry('user', 'thanks', 2),
		]);
		const text = async (byAgent: boolean) => (await history.read('a', 1, byAgent)).split('\n\n').slice(1);
		assert.deepStrictEqual(await text(false), ['[2026-12-01] USER: Please Fix it', '[2026-12-01] AGENT: fixed', '[2026-12-02] USER: thanks']);
		assert.match((await text(true))[0], /PARENT AGENT \(not the user\): Please/);
	});

	test('long conversations come in parts, long messages are cut in the middle', async () => {
		await write('a', Array.from({ length: 30 }, (_, i) => entry('user', `start${i} ${'x'.repeat(5000)} end${i}`, 1)));
		const first = await history.read('a', 1, false);
		const count = Number(/^Part 1 of (\d+)\./.exec(first)![1]);
		const all = (await Promise.all(Array.from({ length: count }, (_, i) => history.read('a', i + 1, false)))).join('\n');
		assert.ok(count > 1 && first.length < 25_000);
		assert.ok(Array.from({ length: 30 }, (_, i) => i).every(i => all.includes(`start${i} `) && all.includes(` end${i}`)));
		await assert.rejects(history.read('a', count + 1, false), /only \d+ part/);
	});

	test('work recorded afterwards has the conversation\'s date, and its quotes are checked in it', async () => {
		await write('a', [entry('user', 'the logo is right now', 1)]);
		const { file } = await history.find('a');
		const store = new WorkMapStore(join(root, 'map'), root, 'p');
		const record = (quote: string) => store.update({
			work: { goal: 'Logo', result: 'New logo', outcome: 'done', evidence: [{ kind: 'user', quote }], remaining: '' },
			ops: [{ op: 'add', id: 'logo', parent: 'root', title: 'A logo of its own', status: 'confirmed' }],
		}, { sessionId: 'a', transcriptPath: file, startedByAgent: false, at: '2026-12-01T10:00:00.000Z' });
		await assert.rejects(record('never said this'), /did not write/);
		await record('the logo is right');
		assert.deepStrictEqual((await store.snapshot()).journal.map(({ sessionId, at }) => [sessionId, at]), [['a', '2026-12-01T10:00:00.000Z']]);
	});
});
