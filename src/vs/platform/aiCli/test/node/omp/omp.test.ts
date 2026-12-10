/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { promises as fs } from 'fs';
import * as os from 'os';
import { join } from '../../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { commandLine, findOmpCli } from '../../../node/omp/ompCli.js';
import { findOmpSessionId, ompSessionDirName } from '../../../node/omp/ompSessionFile.js';
import { TspEngine } from '../../../node/omp/tspEngine.js';
import { TspMessage } from '../../../common/omp.js';

suite('AiCli omp', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	let dir: string;
	setup(async () => {
		dir = await fs.mkdtemp(join(os.tmpdir(), 'aicli-omp-'));
	});
	teardown(async () => {
		await fs.rm(dir, { recursive: true, force: true });
	});

	test('finds the CLI: the setting, then PATH', async () => {
		assert.strictEqual(await findOmpCli(' /opt/omp ', ''), '/opt/omp');
		if (process.platform !== 'win32') {
			await fs.writeFile(join(dir, 'omp'), '');
			assert.strictEqual(await findOmpCli('', dir), join(dir, 'omp'));
			assert.deepStrictEqual(commandLine('/opt/omp', ['--resume', 's1']), { file: '/opt/omp', args: ['--resume', 's1'], verbatim: false });
		}
	});

	test('finds the session a message was sent in', async () => {
		const home = os.homedir();
		assert.strictEqual(ompSessionDirName(join(home, 'repo')), '-repo');
		const cwd = join(home, 'aicli-omp-test-repo');
		const sessions = join(dir, 'sessions', ompSessionDirName(cwd));
		await fs.mkdir(sessions, { recursive: true });
		await fs.writeFile(join(sessions, 'a.jsonl'), [
			JSON.stringify({ type: 'title' }),
			JSON.stringify({ type: 'session', id: 'omp-1', cwd }),
			JSON.stringify({ type: 'message', text: 'fix "the" tests' }),
		].join('\n'));
		const saved = process.env.PI_CODING_AGENT_DIR;
		process.env.PI_CODING_AGENT_DIR = dir;
		try {
			assert.strictEqual(await findOmpSessionId(cwd, 'fix "the" tests'), 'omp-1');
			assert.strictEqual(await findOmpSessionId(cwd, 'something else'), undefined);
		} finally {
			if (saved === undefined) {
				delete process.env.PI_CODING_AGENT_DIR;
			} else {
				process.env.PI_CODING_AGENT_DIR = saved;
			}
		}
	});

	test('the document omp describes: surface, frame, write detection', () => {
		const writes: string[] = [];
		const engine = new TspEngine(dir, 100, 30, { cliPath: () => 'omp', env: () => ({}) }, (path, written) => writes.push(`${path}:${written}`));
		const messages: TspMessage[] = [];
		const listener = engine.onMessage(message => messages.push(message));
		try {
			const apc = (verb: string, body: object) => `\x1b_tsp;${verb};${JSON.stringify(body)}\x1b\\`;
			const output = (data: string) => (engine as unknown as { onOutput(data: string): void }).onOutput(data);
			output('plain text ' + apc('o', { id: 's1' }));
			assert.strictEqual(engine.snapshot().sf, 's1');
			output(apc('f', {
				sf: 's1', s: 1, ops: [
					['add', '', 'root', null, { id: 't', k: 'text', p: { text: 'hello' } }],
					['add', '', 'root', null, { id: 'w', k: 'tool', p: { name: 'edit', status: 'running', targetKind: 'path', target: 'src/a.ts:3' } }],
				]
			}));
			const snap = engine.snapshot();
			assert.deepStrictEqual(snap.nodes.t, { k: 'text', p: { text: 'hello' }, c: [], parent: 'root' });
			assert.deepStrictEqual(snap.nodes.root.c, ['t', 'w']);
			// the edit tool names its file while it runs: taken before it is written, once
			assert.deepStrictEqual(writes, [`${join(dir, 'src/a.ts')}:false`]);
			output(apc('f', { sf: 's1', s: 2, ops: [['set', 'w', { status: 'done' }]] }));
			assert.deepStrictEqual(writes.length, 1);
			assert.deepStrictEqual(messages.map(message => message.t), ['reset', 'ops', 'ops']);
		} finally {
			listener.dispose();
			engine.dispose();
		}
	});
});
