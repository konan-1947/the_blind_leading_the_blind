/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { execFileSync } from 'child_process';
import { appendFileSync, promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from '../../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { getRandomTestPath } from '../../../../../base/test/node/testUtils.js';
import { IWorkMapEvidence, IWorkMapOp, IWorkMapSession, IWorkMapUpdate, IWorkMapWork } from '../../../common/workMap.js';
import { WorkMapGit } from '../../../node/workMap/workMapGit.js';
import { WorkMapError, WorkMapStore } from '../../../node/workMap/workMapStore.js';

suite('AiCli WorkMapStore', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	let root: string;
	let repo: string;
	let unmerged: string;
	/** A new folder per test, which the store creates */
	let dir: string;
	let store: WorkMapStore;
	let session: IWorkMapSession;
	let tests = 0;

	function git(...args: string[]): string {
		return execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' }).trim();
	}

	suiteSetup(async () => {
		root = getRandomTestPath(tmpdir(), 'vsctests', 'aicli-workmap');
		repo = join(root, 'repo');
		await fs.mkdir(repo, { recursive: true });
		git('init', '-qb', 'main');
		git('commit', '-q', '--allow-empty', '-m', 'first');
		git('checkout', '-qb', 'n');
		git('commit', '-q', '--allow-empty', '-m', 'work');
		git('checkout', '-q', 'main');
		git('merge', '-q', '--no-ff', 'n', '-m', 'Merge pull request #7 from a/n');
		// PR #12 is only on origin: the local main is behind
		git('checkout', '-q', '--detach');
		git('commit', '-q', '--allow-empty', '-m', 'squashed (#12)');
		git('update-ref', 'refs/remotes/origin/main', 'HEAD');
		git('checkout', '-qb', 'mention', 'main');
		git('commit', '-q', '--allow-empty', '-m', 'other work (#123456)', '-m', 'Follows\nMerge pull request #50 from a/b\nand some fix (#51)');
		git('update-ref', 'refs/remotes/origin/main', git('commit-tree', 'HEAD^{tree}', '-p', 'origin/main', '-p', 'HEAD', '-m', 'join'));
		git('checkout', '-qb', 'open', 'main');
		git('commit', '-q', '--allow-empty', '-m', 'open');
		unmerged = git('rev-parse', '--short', 'HEAD');
		git('checkout', '-q', 'main');
	});

	suiteTeardown(() => fs.rm(root, { recursive: true, force: true }));

	setup(async () => {
		dir = join(root, `map${++tests}`);
		store = new WorkMapStore(dir, repo, 'My project');
		const transcriptPath = join(root, `session${tests}.jsonl`);
		await fs.writeFile(transcriptPath, ['Làm logo cho app đi', 'ok làm đi', 'Dùng logo gốc', 'Logo đẹp rồi, đúng ý tôi']
			.map(content => JSON.stringify({ type: 'user', message: { content } }) + '\n').join(''));
		session = { sessionId: 'aaaa', transcriptPath, startedByAgent: false };
	});

	const user = (quote: string): IWorkMapEvidence => ({ kind: 'user', quote });
	const ref = (ref: string): IWorkMapEvidence => ({ kind: 'git', ref });
	const add = (id: string, rest: Partial<IWorkMapOp> = {}): IWorkMapOp => ({ op: 'add', id, parent: 'root', title: 'Tên', status: 'doing', ...rest });
	const approach = (id: string, approachId: string, approachStatus: IWorkMapOp['approachStatus'], rest: Partial<IWorkMapOp> = {}): IWorkMapOp =>
		({ op: 'approach', id, approach: approachId, title: approachId, approachStatus, reason: 'vì', ...rest });
	const make = (work: Partial<IWorkMapWork>, ops: IWorkMapOp[]): IWorkMapUpdate => ({ work: { goal: 'Có logo', result: 'Làm logo', outcome: 'agent_says_done', remaining: '', ...work }, ops });
	const write = (work: Partial<IWorkMapWork>, ...ops: IWorkMapOp[]) => store.update(make(work, ops), session);
	const refused = (promise: Promise<unknown>, message: RegExp) => assert.rejects(promise, (error: Error) => {
		assert.ok(error instanceof WorkMapError, String(error.stack));
		assert.match(error.message, message);
		return true;
	});
	const exists = (path: string) => fs.stat(path).then(() => true, () => false);
	const goal = async (id: string) => (await store.snapshot()).goals.find(g => g.id === id)!;

	test('a question: asked, answered with a conclusion, asked again; work names it', async () => {
		await write({}, add('area', { status: 'unchecked' }), add('why', { parent: 'area', kind: 'question', title: 'Vì sao chậm?' }));
		await refused(write({}, { op: 'status', id: 'why', status: 'answered' }), /answered needs the conclusion/);
		await refused(write({}, { op: 'status', id: 'why', status: 'unchecked' }), /a question is only doing, answered, dropped/);
		await refused(write({}, { op: 'status', id: 'area', status: 'answered', note: 'x' }), /only for a question/);
		await refused(write({}, { op: 'attach', id: 'area', kind: 'question' }), /only from the start/);
		await refused(write({}, add('kid', { parent: 'why' })), /under a question: add it under "area", with from "why"/);
		await refused(write({}, approach('why', 'x', 'trying')), /a question has no approaches/);
		await refused(write({}, add('work', { from: 'area' })), /from must be the id of another goal that is a question; "area" is not/);
		await refused(write({}, { op: 'note', id: 'area', note: 'x', from: 'why' }), /from goes with add or attach/);

		// Neither the user's words nor git; the conclusion may have come before
		await write({}, { op: 'note', id: 'why', note: 'Vì đọc cả file.' });
		await refused(write({ evidence: [ref('#7')] }, { op: 'status', id: 'area', status: 'merged' }), /not finished: why/);
		await write({ remaining: 'sửa' }, { op: 'status', id: 'why', status: 'answered' }, add('fix', { from: 'why' }));
		const why = await goal('why');
		assert.deepStrictEqual([why.kind, why.status, why.note, (await goal('fix')).from], ['question', 'answered', 'Vì đọc cả file.', 'why']);
		assert.match(await store.view(), /Vì sao chậm\? \(why\) \[question, answered\]/);
		assert.match(await store.view('fix'), /\[doing\] · from question "why"/);
		await write({ evidence: [ref('#7')] }, { op: 'status', id: 'area', status: 'merged' });

		// An app from before there were questions reads something closed, from a status it knows
		const stored = (await fs.readFile(join(dir, 'ops.jsonl'), 'utf8')).split('\n').filter(text => text.includes('"answered"')).map(text => JSON.parse(text).ops[0]);
		assert.deepStrictEqual(stored, [{ op: 'status', id: 'why', status: 'dropped', answered: true }]);

		assert.match(await write({}, { op: 'status', id: 'why', status: 'doing' }), /"area" was reopened/);
		assert.deepStrictEqual([(await goal('why')).status, (await goal('why')).note], ['doing', 'Vì đọc cả file.']);
	});

	test('git: PRs and commits, merged locally or on origin only', async () => {
		const checks = await Promise.all(['#7', 'PR 12', '#8', unmerged, '--help', 'abcdef1234'].map(r => new WorkMapGit(repo).check(r)));
		assert.deepStrictEqual(checks.map(c => [c.found, c.merged]), [[true, true], [true, true], [false, false], [true, false], [false, false], [false, false]]);
	});

	test('git: a PR only mentioned in a commit body is not merged; six digits are a PR, seven a hash', async () => {
		const checks = await Promise.all(['#50', '#51', '#123456', '1234567'].map(r => new WorkMapGit(repo).check(r)));
		assert.deepStrictEqual(checks.map(c => c.merged), [false, false, true, false]);
		assert.match(checks[3].description, /no commit 1234567/);
	});

	test('git: the main branch is what origin/HEAD names, else master', async () => {
		const other = join(root, 'other');
		execFileSync('git', ['clone', '-q', repo, other]);
		execFileSync('git', ['-C', other, 'checkout', '-qb', 'trunk', `origin/open`]);
		execFileSync('git', ['-C', other, 'update-ref', 'refs/remotes/origin/trunk', 'trunk']);
		assert.strictEqual((await new WorkMapGit(other).check(unmerged)).merged, false);
		execFileSync('git', ['-C', other, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk']);
		assert.strictEqual((await new WorkMapGit(other).check(unmerged)).merged, true);

		execFileSync('git', ['-C', other, 'symbolic-ref', '-d', 'refs/remotes/origin/HEAD']);
		execFileSync('git', ['-C', other, 'update-ref', '-d', 'refs/remotes/origin/main']);
		execFileSync('git', ['-C', other, 'branch', '-qD', 'main']);
		assert.match((await new WorkMapGit(other).check(unmerged)).description, /no main branch/);
		execFileSync('git', ['-C', other, 'branch', '-q', 'master', 'origin/open']);
		assert.strictEqual((await new WorkMapGit(other).check(unmerged)).merged, true);
	});

	test('a folder that is not a repository: git evidence refused, the rest works', async () => {
		store = new WorkMapStore(dir, root, 'My project');
		await refused(write({ evidence: [ref('#7')] }, add('a')), /not a git repository/);
		await write({ outcome: 'done', evidence: [user('Logo đẹp rồi')] }, add('a', { status: 'confirmed' }));
		assert.strictEqual((await goal('a')).status, 'confirmed');
	});

	test('reading, and refused updates, write nothing', async () => {
		assert.match(await store.view(), /^- My project \(root\) \[doing\]\n {2}- Unsorted \(unsorted\) \[unknown\]\n/);
		await refused(store.view('nope'), /no goal "nope"/);
		await refused(write({}), /at least one op/);
		await refused(write({}, add('a'), add('b', { parent: 'x' }), add('a')), /op 2 \(add b\): there is no parent[\s\S]*op 3 \(add a\): .*exists already/);
		assert.strictEqual(await exists(dir), false);

		await write({}, add('a'));
		const before = await store.snapshot();
		await refused(write({}, add('b'), { op: 'attach', id: 'c' }), /Nothing was written/);
		assert.deepStrictEqual(await store.snapshot(), before);
		assert.deepStrictEqual((await fs.readdir(dir)).sort(), ['journal.jsonl', 'ops.jsonl']);
	});

	test('work: false evidence is refused', async () => {
		await refused(write({ outcome: 'done' }, add('a')), /"done" needs/);
		await refused(write({ outcome: 'done', evidence: [ref(unmerged)] }, add('a')), /"done" needs/);
		await refused(write({ evidence: [user('tuyệt vời ông mặt trời')] }, add('a')), /did not write/);
		await refused(write({ evidence: [user('ok')] }, add('a')), /whole message/);
		await refused(write({ evidence: [ref('#99')] }, add('a')), /#99 is not merged/);
		await refused(write({}, add('a'), approach('a', 'x', 'chosen', { quote: 'bịa ra câu này' })), /did not write/);
	});

	test('the prompt of a parent agent is not the user\'s word', async () => {
		const update = make({ evidence: [user('Làm logo cho app')] }, [add('a')]);
		await refused(store.update(update, { ...session, startedByAgent: true }), /did not write/);
		await store.update(update, session);
	});

	test('words that reach the transcript a moment late still count', async () => {
		const update = write({ evidence: [user('Tuyệt vời, chốt nhé')] }, add('a', { status: 'confirmed' }));
		setTimeout(() => appendFileSync(session.transcriptPath, JSON.stringify({ type: 'user', message: { content: 'Tuyệt vời, chốt nhé' } }) + '\n'), 100);
		await update;
	});

	test('without a transcript only git evidence is accepted', async () => {
		session = { ...session, transcriptPath: join(root, 'missing.jsonl') };
		await refused(write({ evidence: [user('Logo đẹp rồi')] }, add('a')), /only git evidence/);
		await write({ outcome: 'done', evidence: [ref('#7')] }, add('a', { status: 'merged' }));
		assert.strictEqual((await goal('a')).status, 'merged');
	});

	test('secrets are refused anywhere; ordinary ids are not taken for one', async () => {
		await refused(write({ result: `line\nsk-ant-${'x'.repeat(30)}` }, add('a')), /key, a token/);
		await refused(write({}, add('a', { note: 'ask a@b.com' })), /e-mail/);
		await refused(write({}, add('a', { title: `ghp_${'a'.repeat(36)}` })), /key, a token/);
		await write({}, add('skill-menu-in-the-editor-area'), add('ghost-text-in-the-editor-area'));
	});

	test('e-mail addresses are refused, package versions and git remotes are not', async () => {
		for (const note of ['a@b.com', 'hỏi (first.last+x@mail.example.co.uk).', '<a@163.com>', 'mailto:A@B.ORG', 'digit@b.com']) {
			await refused(write({}, add('a', { note })), /e-mail/);
		}
		await write({ result: 'react@18.2.0, pkg@1.2.3-beta.1, pkg@1.2.3-beta.rc, @scope/name@1.0.0, @types/node, icon@2x.png' },
			add('a', { note: 'git@github.com:owner/repo, ssh://git@github.com/owner/repo.git' }));
	});

	test('a note sent with any op becomes the goal\'s note', async () => {
		await write({}, add('a', { note: 'một' }));
		const notes: string[] = [];
		for (const op of [{ op: 'attach', id: 'a', note: 'hai' }, { op: 'status', id: 'a', status: 'todo', note: 'ba' }, approach('a', 'x', 'trying', { note: 'bốn' }), { op: 'attach', id: 'a' }, { op: 'note', id: 'a', note: 'năm' }] satisfies IWorkMapOp[]) {
			await write({}, op);
			notes.push((await goal('a')).note);
		}
		assert.deepStrictEqual(notes, ['hai', 'ba', 'bốn', 'bốn', 'năm']);
		await refused(write({}, { op: 'attach', id: 'a', note: 'x'.repeat(221) }), /221 characters/);
	});

	test('all problems come at once, without follow-on ones', async () => {
		await assert.rejects(write({ outcome: 'done', result: 'a@b.com', evidence: [user('chưa từng nói câu này'), ref('#99')] },
			add('B', { title: '', status: 'merged' }), add('b1', { parent: 'B', status: 'confirmed' }), approach('B', 'x', 'chosen', { quote: 'cũng không nói câu này', reason: '' })), (error: Error) => {
			assert.deepStrictEqual(error.message.split('\n').map(l => l.slice(0, 60)), [
				'Nothing was written. Fix all of this and send it again:',
				'work.result contains a key, a token or an e-mail address: leave it out',
				'work: the user did not write "chưa từng nói câu này" in this conversation',
				'work: PR #99 is not merged into main as far as this clone knows',
				'op 3 (approach B): the user did not write "cũng không nói câu này" in this',
				'op 1 (add B): the id must be lower-case letters and digits joined by dashes',
				'op 1 (add B): a title is needed',
				'op 3 (approach B): chosen needs a reason',
			].map(l => l.slice(0, 60)));
			return true;
		});
	});

	test('the quote of an approach does not confirm the work', async () => {
		const quote = 'Dùng logo gốc';
		await refused(write({ outcome: 'done' }, add('a'), approach('a', 'x', 'chosen', { quote })), /"done" needs/);
		await refused(write({}, add('a', { status: 'confirmed' }), approach('a', 'x', 'chosen', { quote })), /confirmed needs/);
		await write({ outcome: 'done', evidence: [user(quote)] }, add('a', { status: 'confirmed' }), approach('a', 'x', 'chosen', { quote }));
	});

	test('what the user rejected only comes back with new words of theirs', async () => {
		await write({}, add('a'), approach('a', 'x', 'rejected', { quote: 'Logo đẹp rồi, đúng' }));
		for (const quote of [undefined, 'Logo đẹp rồi, đúng', 'logo đẹp rồi', 'Logo đẹp rồi, đúng ý tôi']) {
			await refused(write({ evidence: [ref('#7')] }, approach('a', 'x', 'chosen', { quote })), /the user rejected "x"/);
		}
		await refused(write({}, approach('a', 'x', 'trying')), /the user rejected "x"/);
		await write({}, approach('a', 'x', 'trying', { quote: 'ok làm đi' }));
	});

	test('a writer that lost its lock writes nothing and leaves the new lock alone', async () => {
		await write({}, add('a'));
		const before = await store.snapshot();
		const lock = join(dir, '.lock');
		const rename = fs.rename;
		fs.rename = async (from, to) => {
			await rename(from, to);
			await fs.rm(lock, { recursive: true });
			await fs.mkdir(lock);
			await fs.writeFile(join(lock, 'other'), '');
		};
		try {
			await refused(write({}, add('b')), /another agent took over/);
		} finally {
			fs.rename = rename;
		}
		assert.deepStrictEqual([await store.snapshot(), await fs.readdir(lock)], [before, ['other']]);
	});

	test('goals: shape, levels, and what done needs', async () => {
		await write({ evidence: [ref('#7')] }, add('a'), add('a1', { parent: 'a' }), add('a2', { parent: 'a1' }), add('d', { status: 'dropped', reason: 'thôi' }));
		await refused(write({}, add('Có Dấu')), /lower-case/);
		await refused(write({}, add('b', { title: 'một hai ba bốn năm sáu bảy tám chín mười mốt hai ba bốn năm' })), /at most 14 words/);
		await refused(write({}, add('b', { parent: 'unsorted' })), /under "unsorted"/);
		await refused(write({}, add('b', { parent: 'a2' })), /at most 3 levels/);
		await refused(write({}, add('b', { note: 'x'.repeat(221) })), /221 characters/);
		await refused(write({}, { op: 'note', id: 'a' }), /a note is needed/);
		await refused(write({}, add('b', { status: 'merged' })), /merged needs/);
		await refused(write({ evidence: [ref('#7')] }, add('b', { status: 'confirmed' })), /confirmed needs/);
		await refused(write({}, { op: 'status', id: 'a', status: 'dropped' }), /needs a reason/);
		await refused(write({ evidence: [ref('#7')] }, { op: 'status', id: 'a', status: 'merged' }), /not finished: a1/);

		const evidence = [user('Logo đẹp rồi')], remaining = 'Chưa có icon file';
		await refused(write({ evidence, remaining }, add('b', { status: 'confirmed' })), /open: "Chưa có icon file"/);
		await refused(write({ evidence, remaining }, add('b', { status: 'confirmed', remainingGoal: 'nope' })), /not another goal/);
		await refused(write({ evidence, remaining }, add('b', { status: 'confirmed', remainingGoal: 'b' })), /not another goal/);
		await write({ evidence, remaining }, add('b', { status: 'confirmed', remainingGoal: 'icon' }), add('icon', { status: 'todo' }));
		await write({ evidence, remaining }, add('c', { status: 'confirmed', remainingGoal: 'skip: không cần' }));
	});

	test('work goes on a small goal: a big one takes none itself, unless the session only splits it', async () => {
		const start = (goal: string, ...ops: IWorkMapOp[]) => write({ goal, result: '', outcome: 'unfinished' }, ...ops);
		const doing = (id: string): IWorkMapOp => ({ op: 'status', id, status: 'doing' });
		await start('Tóc', add('game'));
		await start('Áo', doing('game'));
		await start('Giày', { op: 'attach', id: 'game' });
		await start('Giày', doing('game'));
		await refused(start('Bóng nắng', doing('game')), /"game" is a big goal: it already holds 3 different things the user wanted\. .*parent "game"/);
		await write({ goal: 'Giày' }, { op: 'status', id: 'game', status: 'unchecked' });
		// A goal further down is small, however often the user comes back to it
		await start('Bóng nắng', doing('game'), add('shadow', { parent: 'game' }), approach('shadow', 'own', 'trying'));
		for (const wish of ['a', 'b', 'c', 'd']) {
			await start(wish, doing('shadow'));
		}

		// Now others are under it: also what came out is told there
		for (const op of [{ op: 'attach', id: 'game' } as const, doing('game'), approach('game', 'x', 'trying')]) {
			await refused(write({}, op), /"game" is a big goal: it has goals under it \(shadow\)/);
		}
		await write({}, { op: 'attach', id: 'game' }, { op: 'note', id: 'shadow', note: 'Xong.' });
		await write({}, { op: 'attach', id: 'game', coordinating: true });
		await write({}, { op: 'note', id: 'game', note: 'Còn áo.' });
		await write({}, { op: 'status', id: 'game', status: 'dropped', reason: 'thôi' });

		// A question under it makes it no big one
		await write({}, add('solo'), add('why', { parent: 'solo', kind: 'question' }));
		await write({}, doing('solo'));
	});

	test('a goal is told apart where an agent took it up and where it was only mentioned', async () => {
		const begin = { result: '', outcome: 'unfinished' } as const;
		await write(begin, add('shoes', { status: 'doing' }), add('lag', { status: 'todo' }));
		await write(begin, { op: 'status', id: 'lag', status: 'doing' }, approach('shoes', 'x', 'trying'));
		// A sub session attaches; so does one that only tells what came out
		await write(begin, { op: 'attach', id: 'shoes' }, { op: 'attach', id: 'lag', coordinating: true });
		await write({ outcome: 'agent_says_done' }, { op: 'status', id: 'lag', status: 'unchecked' }, { op: 'attach', id: 'shoes' });
		assert.deepStrictEqual((await store.snapshot()).goals.slice(2).map(g => [g.id, g.lines, g.started]), [['shoes', [1, 2, 3, 4], [1, 3]], ['lag', [1, 2, 3, 4], [2]]]);
	});

	test('unfinished work under a finished goal reopens it', async () => {
		await write({ evidence: [ref('#7')] }, add('a', { status: 'merged' }), add('a1', { parent: 'a', status: 'merged' }));
		assert.match(await write({}, add('a2', { parent: 'a1' })), /"a1" was reopened[\s\S]*"a" was reopened/);
		const { goals } = await store.snapshot();
		assert.deepStrictEqual(goals.map(g => [g.id, g.status, g.lines]), [
			['root', 'doing', []], ['unsorted', 'unknown', []], ['a', 'doing', [1]], ['a1', 'doing', [1]], ['a2', 'doing', [2]]]);
	});

	test('approaches: who decided, one chosen, replaced ones', async () => {
		const quote = 'dùng logo gốc';
		await write({}, add('a'), add('a1', { parent: 'a' }), add('a2', { parent: 'a' }));
		await refused(write({}, approach('a1', 'old', 'chosen')), /use trying/);
		await refused(write({}, approach('a1', 'new', 'rejected', { quote, reason: '' })), /rejected needs a reason/);
		await refused(write({}, approach('a1', 'new', 'rejected')), /use agent_dropped/);
		await refused(write({}, approach('root', 'new', 'trying')), /specific goal/);
		await refused(write({}, approach('a1', 'old', 'chosen', { quote }), approach('a1', 'new', 'chosen', { quote })), /"old" is chosen already/);

		assert.doesNotMatch(await write({}, approach('a1', 'new', 'agent_dropped'), approach('a1', 'draft', 'rejected', { quote, reason: 'xấu' }), approach('a1', 'old', 'chosen', { quote })), /Chosen before/);
		assert.match(await write({}, approach('a2', 'native', 'chosen', { quote })), /Chosen before.*a1\/old "old"/);

		await refused(write({}, approach('a1', 'old', 'replaced')), /replacedBy must be/);
		await refused(write({}, approach('a1', 'old', 'replaced', { replacedBy: 'a2/x' })), /no approach "x"/);
		await refused(write({}, approach('a1', 'old', 'replaced', { replacedBy: 'a1/old' })), /replace itself/);
		await refused(write({}, approach('a1', 'draft', 'replaced', { replacedBy: 'a2' })), /can be replaced/);
		await write({}, approach('a1', 'old', 'replaced', { replacedBy: 'a2/native' }));
		assert.match(await write({ evidence: [ref('#7')] }, add('b', { status: 'merged' }), approach('b', 't', 'trying')), /"b" is done but .*: t\./);

		assert.deepStrictEqual((await goal('a1')).approaches, [
			{ id: 'new', title: 'new', status: 'agent_dropped', reason: 'vì', quote: '', replacedBy: '', lines: [2] },
			{ id: 'draft', title: 'draft', status: 'rejected', reason: 'xấu', quote, replacedBy: '', lines: [2] },
			{ id: 'old', title: 'old', status: 'replaced', reason: 'vì', quote: '', replacedBy: 'a2/native', lines: [2, 4] },
		]);
		assert.match(await store.view(), /- Tên \(a1\) \[doing\] · 3 approaches\n/);
		assert.match(await store.view('a1'), /^- Tên \(a1\) \[doing\] · journal 1, 2, 4\n[\s\S]*"draft" \(draft\) \[rejected\]: xấu · the user said: "dùng logo gốc"/);
	});

	test('reword changes the wording only: not the status, the quote or the sessions', async () => {
		const quote = 'dùng logo gốc';
		const reword = (rest: Partial<IWorkMapOp>): IWorkMapOp => ({ op: 'reword', id: 'a', ...rest });
		await write({ evidence: [ref('#7')] }, add('a', { status: 'merged' }), approach('a', 'x', 'rejected', { quote }));
		await refused(write({}, reword({})), /a title or a note is needed/);
		await refused(write({}, reword({ approach: 'x' })), /a title or a reason is needed/);
		await refused(write({}, reword({ approach: 'y', title: 'mới' })), /no approach "y"/);
		await refused(write({}, reword({ approach: 'x', title: 'mới', approachStatus: 'chosen' })), /changes only title/);
		await refused(write({}, reword({ id: 'root', title: 'mới' })), /cannot be reworded/);
		await refused(write({}, reword({ title: 'từ '.repeat(15) })), /at most 14 words/);

		await write({}, reword({ title: 'Có logo riêng', note: 'Đang dùng logo gốc.' }), reword({ approach: 'x', title: 'Vẽ lại', reason: 'không hợp' }));
		const { title, status, note, lines, approaches } = await goal('a');
		assert.deepStrictEqual({ title, status, note, lines, approaches }, {
			title: 'Có logo riêng', status: 'merged', note: 'Đang dùng logo gốc.', lines: [1],
			approaches: [{ id: 'x', title: 'Vẽ lại', status: 'rejected', reason: 'không hợp', quote, replacedBy: '', lines: [1] }],
		});
	});

	test('the journal keeps the work with its evidence, and a new store reads the same map', async () => {
		await write({ evidence: [ref('#7')], remaining: 'icon' }, add('a'));
		const snapshot = await store.snapshot();
		const [{ line, sessionId, goal, evidence, remaining }] = snapshot.journal;
		assert.deepStrictEqual([line, sessionId, goal, evidence?.[0].ref, remaining], [1, 'aaaa', 'Có logo', '#7', 'icon']);
		assert.deepStrictEqual(await new WorkMapStore(dir, repo, 'My project').snapshot(), snapshot);
	});

	test('two stores writing at the same time lose nothing', async () => {
		const other = new WorkMapStore(dir, repo, 'My project');
		await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? store : other).update(make({}, [add(`k${i}`)]), session)));
		const { goals, journal } = await store.snapshot();
		assert.deepStrictEqual(journal.map(l => l.line), Array.from({ length: 20 }, (_, i) => i + 1));
		assert.strictEqual(new Set(goals.filter(g => g.id.startsWith('k')).flatMap(g => g.lines)).size, 20);
		assert.deepStrictEqual((await fs.readdir(dir)).sort(), ['journal.jsonl', 'ops.jsonl']);
	});

	test('a stale lock is broken, a fresh one is waited for and left alone', async () => {
		const lock = join(dir, '.lock');
		await fs.mkdir(lock, { recursive: true });
		await write({}, add('a')); // empty: its owner died while giving it up

		await fs.mkdir(lock);
		await fs.writeFile(join(lock, 'other'), '');
		let done = false;
		const waiting = write({}, add('b')).then(() => done = true);
		await new Promise(resolve => setTimeout(resolve, 200));
		assert.deepStrictEqual([done, await fs.readdir(lock)], [false, ['other']]);

		const old = new Date(Date.now() - 60_000);
		await fs.utimes(join(lock, 'other'), old, old);
		await waiting;
		assert.strictEqual(await exists(lock), false);
	});

	test('broken and half-written lines are skipped, and the next write starts a new line', async () => {
		await write({}, add('a'));
		await write({}, add('b'), { op: 'note', id: 'a', note: 'ghi chú' });
		await fs.appendFile(join(dir, 'journal.jsonl'), '{"line":3,"go');
		await fs.appendFile(join(dir, 'ops.jsonl'), 'null\n{"line":3,"ops":[{"op":"add"');
		await write({}, add('c', { parent: 'a' }));
		const { goals, journal } = await store.snapshot();
		assert.deepStrictEqual([goals.map(g => g.id), journal.map(l => l.line)], [['root', 'unsorted', 'a', 'b', 'c'], [1, 2, 3]]);

		// The line that added "a" is lost: what refers to it still loads
		const ops = (await fs.readFile(join(dir, 'ops.jsonl'), 'utf8')).split('\n');
		await fs.writeFile(join(dir, 'ops.jsonl'), ['{broken', ...ops.slice(1)].join('\n'));
		assert.deepStrictEqual((await store.snapshot()).goals.map(g => [g.id, g.parent]), [['root', undefined], ['unsorted', 'root'], ['b', 'root'], ['c', 'unsorted']]);
	});

	test('an update interrupted between its two writes never happened', async () => {
		await write({}, add('a'));
		const [line] = (await store.snapshot()).journal;
		await fs.appendFile(join(dir, 'journal.jsonl'), JSON.stringify({ ...line, line: 2 }) + '\n');
		assert.deepStrictEqual((await store.snapshot()).journal, [line]);
		await write({}, add('b'));
		assert.deepStrictEqual((await store.snapshot()).journal.map(l => l.line), [1, 3]);
		assert.deepStrictEqual((await goal('b')).lines, [3]);
	});

	test('an unexpected failure does not look like a refusal', async () => {
		await fs.writeFile(dir, 'a file where the folder should be');
		await assert.rejects(write({}, add('a')), (error: Error) => !(error instanceof WorkMapError));
	});
});
