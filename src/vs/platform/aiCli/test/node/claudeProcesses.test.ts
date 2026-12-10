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
import { ClaudeProcessWatcher } from '../../node/claudeProcesses.js';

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
});
