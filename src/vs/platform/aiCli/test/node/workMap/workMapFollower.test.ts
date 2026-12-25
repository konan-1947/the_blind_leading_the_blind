/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { raceTimeout, timeout } from '../../../../../base/common/async.js';
import { Event } from '../../../../../base/common/event.js';
import { join } from '../../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { getRandomTestPath } from '../../../../../base/test/node/testUtils.js';
import { WorkMapFollower } from '../../../node/workMap/workMapFollower.js';
import { resolveWorkMapLocation } from '../../../node/workMap/workMapLocation.js';
import { WorkMapStore } from '../../../node/workMap/workMapStore.js';

suite('AiCli WorkMapFollower', () => {
	const disposables = ensureNoDisposablesAreLeakedInTestSuite();

	let tmp: string;
	let folder: string;
	let root: string;
	let config: string;
	let follower: WorkMapFollower;
	const warnings: string[] = [];

	/** What another window's process does */
	const write = async (sessionId: string) => {
		const { dir, repo, projectName } = await resolveWorkMapLocation(folder, process.env, root);
		await new WorkMapStore(dir, repo, projectName).update({
			work: { goal: 'g', result: 'r', outcome: 'unfinished', remaining: '' },
			ops: [{ op: 'attach', id: 'unsorted' }],
		}, { sessionId, transcriptPath: '', startedByAgent: false });
		return dir;
	};
	/** Whether a change is told after `run` */
	const changes = async (run: () => Promise<unknown>) => {
		let changed = false;
		const listener = Event.once(follower.onDidChange)(() => changed = true);
		await run();
		for (let i = 0; i < 100 && !changed; i++) {
			await timeout(20);
		}
		listener.dispose();
		return changed;
	};
	const transcript = async (project: string, id: string, ...lines: object[]) => {
		const dir = join(config, 'projects', project);
		await fs.mkdir(dir, { recursive: true });
		await fs.writeFile(join(dir, `${id}.jsonl`), lines.map(l => JSON.stringify(l) + '\n').join(''));
	};
	const own = () => folder.replace(/[^a-zA-Z0-9]/g, '-');

	setup(async () => {
		tmp = getRandomTestPath(await fs.realpath(tmpdir()), 'vsctests', 'aicli-workmap-follow');
		folder = join(tmp, 'my-app');
		root = join(tmp, 'data', 'maps');
		config = join(tmp, 'claude');
		await fs.mkdir(folder, { recursive: true });
		warnings.length = 0;
		follower = disposables.add(new WorkMapFollower(() => process.env, () => config, message => warnings.push(message), root));
	});
	teardown(async () => {
		follower.dispose();
		await fs.rm(tmp, { recursive: true, force: true });
	});

	test('tells changes other processes make, also of a map that does not exist yet or was deleted', async () => {
		await assert.rejects(fs.access(root), 'nothing is made before the map is asked for');
		const first = await follower.read(folder, []);
		assert.deepStrictEqual([first.projectName, first.map.journal, first.conversations], ['my-app', [], []]);

		let dir = '';
		assert.ok(await changes(async () => { dir = await write('one'); }), 'created');
		assert.deepStrictEqual((await follower.read(folder, [])).map.journal.map(l => l.sessionId), ['one']);
		await raceTimeout(Event.toPromise(follower.onDidChange), 300);
		assert.ok(await changes(() => write('two')), 'appended');
		await raceTimeout(Event.toPromise(follower.onDidChange), 300);
		assert.ok(await changes(() => fs.rm(dir, { recursive: true })), 'deleted');
		assert.ok(await changes(() => write('three')), 'created again');
		assert.deepStrictEqual((await follower.read(folder, [])).map.journal.map(l => l.sessionId), ['three']);
		assert.deepStrictEqual(warnings, []);
	});

	test('conversations: from any project folder, by the ends of their transcripts', async () => {
		const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();
		const big = { type: 'assistant', message: { content: 'x'.repeat(400 * 1024) } };
		await write('mine');
		await transcript(own(), 'mine',
			{ type: 'mode' },
			{ type: 'user', timestamp: at(1), message: { content: `quoted "timestamp":"${at(0)}"` } },
			{ type: 'ai-title', aiTitle: 'Early' },
			big,
			{ type: 'ai-title', aiTitle: 'Late' },
			{ type: 'assistant', timestamp: at(9) },
			{ type: 'last-prompt' });
		await transcript('-elsewhere', 'other', { type: 'user', timestamp: at(3), message: { content: 'hi' } });
		await transcript('-elsewhere', 'mine', { type: 'user', timestamp: at(4) });

		const read = async () => (await follower.read(folder, ['other', 'gone', 'mine'])).conversations;
		assert.deepStrictEqual(await read(), [
			{ sessionId: 'mine', title: 'Late', startedAt: Date.parse(at(1)), lastActivityAt: Date.parse(at(9)), canResume: true },
			{ sessionId: 'other', title: undefined, prompt: 'hi', startedAt: Date.parse(at(3)), lastActivityAt: Date.parse(at(3)), canResume: false },
			{ sessionId: 'gone', canResume: false },
		]);

		await fs.appendFile(join(config, 'projects', '-elsewhere', 'other.jsonl'), JSON.stringify({ type: 'ai-title', aiTitle: 'Named' }) + '\n');
		await fs.rm(join(config, 'projects', own(), 'mine.jsonl'));
		assert.deepStrictEqual((await read()).map(c => [c.sessionId, c.title, c.startedAt, c.canResume]), [
			['mine', undefined, Date.parse(at(4)), false],
			['other', 'Named', Date.parse(at(3)), false],
			['gone', undefined, undefined, false],
		]);
	});

	test('the other chats of the folder in which something was said come after those asked for', async () => {
		await transcript(own(), 'asked', { type: 'mode' });
		await transcript(own(), 'empty', { type: 'mode' });
		await transcript(own(), 'named', { type: 'ai-title', aiTitle: 'Named' });
		await transcript(own(), 'said', { type: 'user', message: { content: 'Fix the build.\nThen more' } });
		await transcript('-elsewhere', 'foreign', { type: 'ai-title', aiTitle: 'Not here' });
		const { conversations } = await follower.read(folder, ['asked']);
		assert.deepStrictEqual(conversations.map(c => [c.sessionId, c.title ?? c.prompt, c.canResume]), [['asked', undefined, true], ['named', 'Named', true], ['said', 'Fix the build', true]]);
	});
});
