/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from '../../../../base/common/path.js';
import { isLinux } from '../../../../base/common/platform.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { getRandomTestPath } from '../../../../base/test/node/testUtils.js';
import { IClaudeProcessUpdate } from '../../common/aiCliHost.js';
import { ClaudeProcessWatcher, ParentCache, parseParentPid } from '../../node/claudeProcesses.js';

(isLinux ? suite : suite.skip)('AiCli claude processes', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	let root: string;

	setup(async () => {
		root = getRandomTestPath(await fs.realpath(tmpdir()), 'vsctests', 'aicli-procs');
		await fs.mkdir(join(root, 'sessions'), { recursive: true });
	});

	teardown(() => fs.rm(root, { recursive: true, force: true }));

	test('reports the CLIs under the roots, with the transcript lines written since the last scan', async () => {
		// This test process plays the CLI; its parent is the terminal's shell
		const cwd = '/ws/project';
		await fs.writeFile(join(root, 'sessions', `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: 's1', cwd, status: 'busy', name: 'fix' }));
		const projects = join(root, 'projects', '-ws-project');
		await fs.mkdir(projects, { recursive: true });
		const transcript = join(projects, 's1.jsonl');
		const line = (entry: object) => JSON.stringify(entry) + '\n';
		await fs.writeFile(transcript, line({ type: 'user', message: { content: 'hi' } }) + line({ type: 'assistant', isSidechain: true }) + line({ type: 'summary' }));

		const updates: IClaudeProcessUpdate[] = [];
		const watcher = store.add(new ClaudeProcessWatcher(() => root, update => updates.push(update)));
		watcher.setRoots([12345]);
		await watcher.scan();
		assert.deepStrictEqual(updates.pop(), { sessions: [], entries: [] });

		watcher.setRoots([process.ppid]);
		await watcher.scan();
		let update = updates.pop()!;
		assert.deepStrictEqual(update.sessions, [{ pid: process.pid, sessionId: 's1', cwd, status: 'busy', name: 'fix', rootPid: process.ppid }]);
		assert.deepStrictEqual(update.entries, [{ sessionId: 's1', entries: [{ type: 'user', message: { content: 'hi' } }] }]);

		await fs.appendFile(transcript, line({ type: 'assistant', message: { content: [] } }) + '{"partial');
		await watcher.scan();
		update = updates.pop()!;
		assert.deepStrictEqual(update.entries, [{ sessionId: 's1', entries: [{ type: 'assistant', message: { content: [] } }] }]);

		// Outside the window's terminals: reported when it runs in one of the window's folders, unless under an excluded process
		watcher.setRoots([], ['/elsewhere']);
		await watcher.scan();
		assert.deepStrictEqual(updates.pop()!.sessions, []);
		watcher.setRoots([], ['/ws']);
		await watcher.scan();
		assert.deepStrictEqual(updates.pop()!.sessions, [{ pid: process.pid, sessionId: 's1', cwd, status: 'busy', name: 'fix', rootPid: undefined }]);
		watcher.setRoots([], ['/ws'], [process.ppid]);
		await watcher.scan();
		assert.deepStrictEqual(updates.pop()!.sessions, []);
	});

	test('reads only the parent chains it walks, once per pid', async () => {
		assert.strictEqual(parseParentPid('42 (we ird) name) S 7 42 42 0'), 7);
		assert.strictEqual(parseParentPid('garbage'), undefined);
		const reads: number[] = [];
		const stats: Record<number, string> = { 30: '30 (claude) S 20 0', 20: '20 (bash) S 10 0', 10: '10 (code) S 1 0' };
		const cache = new ParentCache(async pid => {
			reads.push(pid);
			if (!stats[pid]) {
				throw new Error('ENOENT');
			}
			return stats[pid];
		});
		assert.strictEqual(await cache.get(30), 20);
		assert.strictEqual(await cache.get(20), 10);
		assert.strictEqual(await cache.get(30), 20);
		assert.strictEqual(await cache.get(99), undefined);
		assert.deepStrictEqual(reads, [30, 20, 99]);
	});

	test('a transcript written to triggers a scan without polling', async () => {
		const cwd = '/ws/project';
		await fs.writeFile(join(root, 'sessions', `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: 's2', cwd, status: 'busy' }));
		const projects = join(root, 'projects', '-ws-project');
		await fs.mkdir(projects, { recursive: true });
		const transcript = join(projects, 's2.jsonl');
		await fs.writeFile(transcript, '');

		const updates: IClaudeProcessUpdate[] = [];
		const watcher = store.add(new ClaudeProcessWatcher(() => root, update => updates.push(update)));
		watcher.setRoots([process.ppid]);
		await watcher.scan();
		updates.length = 0;

		await fs.appendFile(transcript, JSON.stringify({ type: 'user', message: { content: 'go' } }) + '\n');
		const deadline = Date.now() + 5000;
		while (!updates.some(update => update.entries.length) && Date.now() < deadline) {
			await new Promise(resolve => setTimeout(resolve, 50));
		}
		assert.deepStrictEqual(updates.find(update => update.entries.length)?.entries, [{ sessionId: 's2', entries: [{ type: 'user', message: { content: 'go' } }] }]);
	});
});
