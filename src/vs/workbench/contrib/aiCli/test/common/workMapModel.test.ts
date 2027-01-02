/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IWorkMapApproach, IWorkMapGoal, IWorkMapLine, IWorkMapSnapshot } from '../../../../../platform/aiCli/common/workMap.js';
import { closedSessionRows, currentWork, FINISHED_GOALS, isRecentlyClosed, IWorkMapFolding, linkLanes, openSessionRows, wayOf, workMapBlocks, workMapCells, workMapHolders, WorkMapRow, workMapRows, WorkMapSessions, workMapTree } from '../../common/workMapModel.js';
import { IWorkMapConversation } from '../../common/workMapService.js';

const NOW = Date.parse('2026-12-25T10:00:00.000Z');

const goal = (id: string, parent: string | undefined, status: IWorkMapGoal['status'], lines: number[] = [], approaches: IWorkMapApproach[] = []): IWorkMapGoal =>
	({ id, parent, title: id.toUpperCase(), status, note: '', approaches, lines });
const approach = (id: string, status: IWorkMapApproach['status'], lines: number[] = []): IWorkMapApproach =>
	({ id, title: id, status, reason: '', quote: '', replacedBy: '', lines });
const line = (n: number, sessionId: string, day = 25): IWorkMapLine =>
	({ line: n, at: `2026-12-${String(day).padStart(2, '0')}T0${n % 10}:00:00.000Z`, sessionId, goal: `goal ${n}`, result: '', outcome: 'done', remaining: '' });
const folding = (over: Partial<IWorkMapFolding> = {}): IWorkMapFolding =>
	({ level: 'open', days: 0, folded: new Map(), approaches: new Map(), finished: new Set(), dropped: new Set(), sessions: new Set(), expanded: undefined, ...over });

function rowsOf(map: IWorkMapSnapshot, over: Partial<IWorkMapFolding> = {}, open: string[] = [], parents?: ReadonlyMap<string, string>): WorkMapRow[] {
	return workMapRows(workMapTree(map)!, folding(over), new WorkMapSessions(map, id => id), card => open.includes(card), NOW, parents);
}
const outline = (rows: readonly WorkMapRow[]) => rows.map(row => `${'.'.repeat(row.depth)}${row.key}`);

suite('AiCli work map model', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const map: IWorkMapSnapshot = {
		goals: [
			goal('root', undefined, 'doing'), goal('unsorted', 'root', 'unknown'),
			goal('big', 'root', 'doing'), goal('todo', 'big', 'todo'), goal('done1', 'big', 'merged', [1]), goal('done2', 'big', 'dropped', [2]), goal('ask', 'big', 'needs_user', [3]),
			goal('old', 'root', 'merged'), goal('old1', 'old', 'confirmed', [4]),
		],
		journal: [line(1, 'a', 10), line(2, 'b', 24), line(3, 'a', 25), line(4, 'c', 1)],
	};

	test('level "open": the latest work last, nothing finished', () => {
		assert.deepStrictEqual(outline(rowsOf(map)), ['root', '.big', '..todo', '..ask']);
		// Not even what was unfolded at another level
		const unfolded = { finished: new Set(['big']), folded: new Map([[FINISHED_GOALS, false]]) };
		assert.deepStrictEqual(outline(rowsOf(map, unfolded)), ['root', '.big', '..todo', '..ask']);
		// A single finished one is no exception
		assert.deepStrictEqual(outline(rowsOf({ ...map, goals: map.goals.filter(g => g.id !== 'done2') })), ['root', '.big', '..todo', '..ask']);
		assert.deepStrictEqual(outline(rowsOf({ ...map, goals: map.goals.filter(g => g.id !== 'ask' && g.id !== 'todo').map(g => g.id === 'big' ? { ...g, status: 'confirmed' } : g) })), ['root']);
	});

	test('level "goals": finished goals behind one row, in a branch the user unfolds too', () => {
		const folded = new Map([['big', false], [FINISHED_GOALS, false]]);
		assert.deepStrictEqual(outline(rowsOf(map, { level: 'goals', folded: new Map([['big', false]]) })), ['root', `.${FINISHED_GOALS}`, '.big', '..big/*finished', '..todo', '..ask']);
		assert.deepStrictEqual(outline(rowsOf(map, { level: 'goals', finished: new Set(['big']), folded })),
			['root', `.${FINISHED_GOALS}`, '..old', '.big', '..big/*finished', '..done1', '..done2', '..todo', '..ask']);
	});

	test('an open session keeps its goal in sight, also in a folded branch', () => {
		// "c" worked on old1, in the finished goals
		assert.deepStrictEqual(outline(rowsOf(map, { level: 'goals' }, ['c'])), ['root', `.${FINISHED_GOALS}`, '..old', '...old1', '.big']);
		assert.deepStrictEqual(outline(rowsOf(map, { level: 'all', folded: new Map([[FINISHED_GOALS, true]]), days: 3 }, ['c'])), ['root', `.${FINISHED_GOALS}`, '..old', '...old1', '.big', '..todo', '..done2', '..ask']);
		// Only what is not finished: not there
		assert.deepStrictEqual(outline(rowsOf(map, {}, ['c'])), ['root', '.big', '..todo', '..ask']);
		// "a" worked on "ask" last; at the level of what is left also when it finished something since
		assert.deepStrictEqual(outline(rowsOf(map, { level: 'goals' }, ['a'])), ['root', `.${FINISHED_GOALS}`, '.big', '..ask']);
		const later = { goals: map.goals.map(g => g.id === 'done1' ? { ...g, lines: [1, 5] } : g), journal: [...map.journal, line(5, 'a', 26)] };
		assert.deepStrictEqual(outline(rowsOf(later, { level: 'goals' }, ['a'])), ['root', `.${FINISHED_GOALS}`, '.big', '..done1']);
		assert.deepStrictEqual(outline(rowsOf(later, { folded: new Map([['big', true]]) }, ['a'])), ['root', '.big', '..ask']);
	});

	test('an open session has one card, other rows link to it', () => {
		const twice = { goals: [goal('root', undefined, 'doing'), goal('x', 'root', 'todo', [1]), goal('y', 'root', 'todo', [2]), goal('z', 'root', 'todo', [3])], journal: [line(1, 'a', 1), line(2, 'b', 2), line(3, 'a', 3)] };
		const cards = (open: string[]) => rowsOf(twice, {}, open).flatMap(row => row.type === 'goal' && row.cards.length ? [[row.key, row.cards.join(), row.elsewhere.map(link => link.row).join()]] : []);
		assert.deepStrictEqual(cards(['a']), [['x', 'a', 'z'], ['y', 'b', ''], ['z', 'a', '']]);
		// Two neighbours that would share a card, but its place is further down
		const goals = [goal('root', undefined, 'doing'), goal('x', 'root', 'todo', [1]), goal('x2', 'root', 'todo', [1]), goal('y', 'root', 'todo', [2]), goal('z', 'root', 'todo', [3])];
		assert.deepStrictEqual(rowsOf({ ...twice, goals }, {}, ['a']).flatMap(row => row.type === 'goal' && row.cards.length ? [[row.key, row.elsewhere.map(link => link.row).join(), row.sharedWith]] : []),
			[['x', 'z', undefined], ['x2', 'z', undefined], ['y', '', undefined], ['z', '', undefined]]);
		assert.deepStrictEqual(cards([]), [['x', 'a', ''], ['y', 'b', ''], ['z', 'a', '']]);
		// A line at many goals says little: what was done before counts
		const tidied = { goals: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'].map(id => goal(id, 'root', 'todo', id === 'a4' ? [1, 2] : [2])).concat(goal('root', undefined, 'doing')), journal: [line(1, 'a', 1), line(2, 'a', 2)] };
		assert.strictEqual(new WorkMapSessions(tidied, id => id).home('a', () => 1), 'a4');
	});

	test('a chat and its sub sessions: the same goals and cards in the same places, whichever is in front', () => {
		const parents = new Map([['s1', 'p'], ['s2', 'p'], ['s3', 'p']]);
		const goals = [goal('root', undefined, 'doing'), goal('main', 'root', 'doing', [1]), goal('g1', 'main', 'doing', [2]), goal('g2', 'main', 'doing', [3]), goal('g3', 'main', 'doing', [4])];
		const drawn = (front: string, last: string) => {
			// Each of them recorded its work last once
			const journal = [line(1, 'p', 20), ...['s1', 's2', 's3'].map((id, i) => line(i + 2, id, id === last ? 25 : 21))];
			const rows = rowsOf({ goals, journal }, { only: { goals: new Set(['main', 'g1', 'g2', 'g3']), opened: new Set(), front } }, ['p', 's1', 's2', 's3'], parents);
			return [outline(rows), rows.find(row => row.type === 'section')?.cards];
		};
		for (const front of ['p', 's1', 's2', 's3']) {
			for (const last of ['s1', 's2', 's3']) {
				assert.deepStrictEqual(drawn(front, last), [['root', '.*front', '.main', '..g1', '..g2', '..g3'], ['p', 's1', 's2', 's3']], `${front} ${last}`);
			}
		}
	});

	test('the short tree: the goals asked for and those with an open session, the others counted where they were', () => {
		const only = (goals: string[], opened: string[] = []) => ({ only: { goals: new Set(goals), opened: new Set(opened) } });
		const all = { level: 'all' as const, folded: new Map([[FINISHED_GOALS, false]]) };
		const short = rowsOf(map, { ...all, ...only(['done1']) }, ['b']);
		assert.deepStrictEqual(outline(short), ['root', `.${FINISHED_GOALS}`, `..${FINISHED_GOALS}/*others:old`, '.big', '..big/*others:todo', '..done1', '..done2', '..big/*others:ask']);
		assert.deepStrictEqual(short.flatMap(row => row.type === 'others' ? [[row.count, row.goals.join()]] : []), [[1, 'old,old1'], [1, 'todo'], [1, 'ask']]);
		// One of the counts opened
		assert.deepStrictEqual(outline(rowsOf(map, { ...all, ...only(['done1'], ['old', 'old1']) }, ['b'])).slice(0, 4), ['root', `.${FINISHED_GOALS}`, '..old', '...old1']);
		// What the level hides stays hidden, and is not counted
		assert.deepStrictEqual(outline(rowsOf(map, only(['done1', 'ask']))), ['root', '.big', '..big/*others:todo', '..ask']);
		// Also in a folded branch
		assert.deepStrictEqual(outline(rowsOf(map, { level: 'goals', ...only(['done1']) })), ['root', `.${FINISHED_GOALS}`, '.big', '..done1']);
	});

	test('the short tree of a chat: its goals together under their branches, the other branches and sessions above', () => {
		const all = { level: 'all' as const };
		const short = (over: Partial<IWorkMapFolding>, open: string[], opened: string[] = []) => rowsOf(map, { ...all, ...over, only: { goals: new Set(['done1', 'ask']), opened: new Set(opened), front: 'a' } }, open);
		const rows = short({}, ['a', 'b', 'c']);
		assert.deepStrictEqual(outline(rows), ['root', '.*open', '.old1/*session', '.done2/*session', '.*front', '.big', '..big/*others:todo', '..done1', '..ask']);
		assert.deepStrictEqual(rows.flatMap(row => row.type === 'goal' && row.cards.length ? [[row.key, row.cards.join(), row.sharedWith, row.short?.branch?.goal.id]] : []),
			[['old1/*session', 'c', undefined, 'old'], ['done2/*session', 'b', undefined, 'big'], ['done1', 'a', '*front', 'big'], ['ask', 'a', '*front', 'big']]);
		// Branches with none of its goals: one row, or as a tree when opened
		assert.deepStrictEqual(outline(short({}, ['a'])).slice(0, 3), ['root', '.root/*others:old', '.*front']);
		assert.deepStrictEqual(outline(short({}, ['a'], ['old', 'old1'])).slice(0, 4), ['root', '.old', '..old1', '.*front']);
		// The level still hides what is finished; folded branches are no matter
		assert.deepStrictEqual(outline(short({ level: 'open' }, ['a'])), ['root', '.*front', '.big', '..big/*others:todo', '..ask']);
		assert.deepStrictEqual(outline(short({ level: 'goals', folded: new Map([['big', true]]) }, ['a'])).slice(2), ['.*front', '.big', '..big/*others:todo', '..done1', '..big/*others:done2', '..ask']);
	});

	test('the goals of a session, the latest first; not those it only tidied', () => {
		const wide = ['g1', 'g2', 'g3', 'g4', 'g5', 'g6'];
		const map = { goals: [goal('root', undefined, 'doing', [1]), ...wide.map(id => goal(id, 'root', 'todo', [3, ...id === 'g2' ? [1] : [], ...id === 'g5' ? [2] : []]))], journal: [line(1, 'a', 1), line(2, 'a', 2), line(3, 'a', 3), line(3, 'b', 3)] };
		assert.deepStrictEqual(new WorkMapSessions(map, id => id).goalsOf('a'), ['g5', 'g2']);
		assert.deepStrictEqual(new WorkMapSessions({ ...map, journal: [line(3, 'b', 3)] }, id => id).goalsOf('b'), wide);
	});

	test('a sub session is at its own goal, before it has one under the session that started it', () => {
		const goals = [goal('root', undefined, 'doing'), goal('x', 'root', 'todo', [1]), goal('y', 'root', 'todo', [2])];
		const map = { goals, journal: [line(1, 'parent'), line(2, 'kid2')] };
		const cards = (open: string[], parents: [string, string][]) => workMapRows(workMapTree(map)!, folding(), new WorkMapSessions(map, id => id), card => open.includes(card), NOW, new Map(parents))
			.flatMap(row => row.type === 'goal' && row.cards.length ? [[row.key, row.cards.join(), row.elsewhere.map(link => `${link.card}@${link.row}`).join()]] : []);
		// "kid" worked on no goal yet; "kid2" on another one
		assert.deepStrictEqual(cards(['parent', 'kid', 'kid2'], [['kid', 'parent'], ['kid2', 'parent']]), [['x', 'parent,kid', ''], ['y', 'kid2', '']]);
		// The parent is at no goal: each as any session
		assert.deepStrictEqual(cards(['other', 'kid', 'kid2'], [['kid', 'other'], ['kid2', 'other']]), [['x', 'parent', ''], ['y', 'kid2', '']]);
	});

	test('goals of sub sessions are rows of their own, each with its card; the one that started them is at the goal above', () => {
		const goals = [goal('root', undefined, 'doing'), goal('big', 'root', 'doing', [1, 2]), goal('part1', 'big', 'doing', [1, 3]), goal('part2', 'big', 'doing', [2, 4])];
		const map = { goals, journal: [line(1, 'parent', 1), line(2, 'parent', 2), line(3, 'kid1', 3), line(4, 'kid2', 4)] };
		const rows = workMapRows(workMapTree(map)!, folding(), new WorkMapSessions(map, id => id), () => true, NOW, new Map([['kid1', 'parent'], ['kid2', 'parent']]));
		assert.deepStrictEqual(rows.flatMap(row => row.type === 'goal' ? [[row.key, row.cards.join(), row.elsewhere.map(link => `${link.card}@${link.row}`).join()]] : []).slice(1),
			[['big', 'parent', ''], ['part1', 'kid1', ''], ['part2', 'kid2', '']]);
	});

	test('each line to a card at another row has its own lane, in the order with the fewest crossings', () => {
		const long = [10, 500], inside = [50, 200], apart = [600, 900];
		assert.deepStrictEqual(linkLanes([long, inside]), [1, 0]);
		assert.deepStrictEqual(linkLanes([inside, long]), [0, 1]);
		// Also when the one crossed most is the shorter
		assert.deepStrictEqual(linkLanes([[0, 100], [50, 60, 70, 400]]), [1, 0]);
		assert.deepStrictEqual([...linkLanes([long, inside, apart, long, long])].sort(), [0, 1, 2, 3, 4]);
		assert.deepStrictEqual(linkLanes([]), []);
	});

	test('a row knows its sessions behind "n more"', () => {
		const map = { goals: [goal('root', undefined, 'doing'), goal('x', 'root', 'todo', [1, 2])], journal: [line(1, 'a'), line(2, 'b')] };
		const x = rowsOf(map)[1];
		assert.deepStrictEqual(x.type === 'goal' && [x.cards, x.more, x.sessions], [['a'], 1, ['a', 'b']]);
	});

	test('levels "goals" and "all", and what a folded branch counts', () => {
		const goals = rowsOf(map, { level: 'goals' }, ['a']);
		assert.deepStrictEqual(outline(goals), ['root', `.${FINISHED_GOALS}`, '.big', '..ask']);
		assert.deepStrictEqual(goals[2].type === 'goal' && goals[2].counts, { done: 2, total: 4, needsUser: 1, open: true });
		assert.deepStrictEqual(outline(rowsOf(map, { level: 'all' })), ['root', `.${FINISHED_GOALS}`, '..old', '...old1', '.big', '..todo', '..done1', '..done2', '..ask']);
	});

	test('the days filter hides older finished work only', () => {
		assert.deepStrictEqual(outline(rowsOf(map, { level: 'all', days: 3 })), ['root', `.${FINISHED_GOALS}`, '.big', '..todo', '..done2', '..ask']);
	});

	test('an open text stays when its goal is finished meanwhile', () => {
		assert.deepStrictEqual(outline(rowsOf(map, { expanded: 'done1' })), ['root', '.big', '..todo', '..done1', '..done1#text', '..ask']);
		assert.deepStrictEqual(outline(rowsOf(map, { expanded: 'old' })), ['root', '.old', '.old#text', '.big', '..todo', '..ask']);
	});

	test('a parent is as pressing as what is under it; finished keeps its own status', () => {
		const tree = workMapTree(map)!;
		assert.deepStrictEqual(tree.kids.map(kid => [kid.goal.id, kid.status, kid.finished]), [['big', 'needs_user', false], ['old', 'merged', true]]);
		// Nothing recorded yet, and a goal whose parent is missing
		assert.strictEqual(workMapTree({ goals: [goal('root', undefined, 'doing'), goal('unsorted', 'root', 'unknown')], journal: [] }), undefined);
		assert.deepStrictEqual(workMapTree({ goals: [goal('root', undefined, 'doing'), goal('lost', 'gone', 'todo')], journal: [] })!.kids.map(kid => kid.goal.id), ['lost']);
	});

	test('approaches: past ones first, many behind one row, one alone has no rows', () => {
		const approaches = [approach('use', 'chosen'), approach('x1', 'rejected'), approach('x2', 'replaced'), approach('x3', 'rejected'), approach('x4', 'rejected'), approach('ask', 'agent_dropped')];
		const several: IWorkMapSnapshot = { goals: [goal('root', undefined, 'doing'), goal('g', 'root', 'doing', [], approaches), goal('one', 'root', 'doing', [], [approach('only', 'trying')])], journal: [] };
		const open = { approaches: new Map([['g', true], ['one', true]]) };
		const rows = rowsOf(several, open);
		assert.deepStrictEqual(outline(rows), ['root', '.g', '..g/*dropped', '..g/x3', '..g/x4', '..g/use', '..g/ask', '.one']);
		assert.deepStrictEqual(rows.flatMap(row => row.type === 'goal' ? [[row.approaches.length, row.approach?.id]] : []), [[0, undefined], [6, undefined], [0, 'only']]);
		assert.deepStrictEqual(outline(rowsOf(several, { ...open, dropped: new Set(['g']), expanded: 'g/use' })), ['root', '.g', '..g/*dropped', '..g/x1', '..g/x2', '..g/x3', '..g/x4', '..g/use', '..g/use#text', '..g/ask', '.one']);
	});

	test('the main session is the one that worked on this goal, not the one that touched all', () => {
		const shared: IWorkMapSnapshot = {
			goals: [goal('root', undefined, 'doing'), goal('x', 'root', 'doing', [1, 2]), goal('y', 'root', 'doing', [1]), goal('z', 'root', 'doing', [1])],
			journal: [line(1, 'commits'), line(2, 'works')],
		};
		assert.deepStrictEqual(new WorkMapSessions(shared, id => id).of([1, 2]), ['works', 'commits']);
		const rows = rowsOf(shared, { sessions: new Set(['x']) });
		// y and z are neighbours with the same single session: one card
		assert.deepStrictEqual(rows.flatMap(row => row.type === 'goal' ? [[row.key, row.cards.join(), row.more, row.sharedWith]] : []),
			[['root', '', 0, undefined], ['y', 'commits', 0, undefined], ['z', 'commits', 0, 'y'], ['x', 'works,commits', 1, undefined]]);
	});

	const said = (text: string, at: string) => ({ text, at: Date.parse(at) });
	/** What is worked on while the agent of `running` is in a turn, in short; that of its first goal */
	function currentOf(map: IWorkMapSnapshot, running?: string, words: Record<string, ReturnType<typeof said>> = {}) {
		const conversations = new Map(Object.entries(words).map(([sessionId, lastSaid]): [string, IWorkMapConversation] => [sessionId, { sessionId, title: '', startedAt: 1, lastActivityAt: 1, rowKey: undefined, canOpen: true, lastSaid }]));
		const now = currentWork({ projectName: 'p', map, conversations }, workMapTree(map)!, new WorkMapSessions(map, id => id), new Map(running === undefined ? [] : [[running, 'running']]));
		const [first] = now.values();
		return first && [first.kind, first.card, first.intent, [...now.keys()], first.said && [first.said.text, first.said.newer]];
	}

	test('being worked on: the goals of the session\'s last line with unfinished ones, of a branch only those under it', () => {
		const work: IWorkMapSnapshot = {
			goals: [
				goal('root', undefined, 'doing', [1, 2, 3, 4]), goal('big', 'root', 'doing', [2]), goal('one', 'big', 'doing', [2]), goal('two', 'big', 'doing', [2]), goal('next', 'big', 'todo', [2]),
				goal('alone', 'root', 'doing', [1]), goal('done', 'big', 'merged', [3]), goal('other', 'root', 'needs_user', [4]),
			],
			journal: [line(1, 'a', 1), line(2, 'a', 2), line(3, 'a', 3), line(4, 'b', 4)],
		};
		const words = { a: said('ok', '2026-12-03T00:00:00.000Z'), b: said(' go on ', '2026-12-04T09:00:00.000Z') };
		// Its last line is about finished work: an older one, without the words, which are not about that
		assert.deepStrictEqual(currentOf(work, 'a', words), ['running', 'a', 'goal 2', ['one', 'two'], undefined]);
		// Said before and after the line was recorded
		assert.deepStrictEqual(currentOf(work, 'b', words), ['running', 'b', 'goal 4', ['other'], ['go on', true]]);
		assert.deepStrictEqual(currentOf(work, 'b', { b: said('go on', '2026-12-04T01:00:00.000Z') }), ['running', 'b', 'goal 4', ['other'], ['go on', false]]);
		// No agent in a turn, or one without work: what was worked on last
		assert.deepStrictEqual([undefined, 'new'].map(front => currentOf(work, front)), Array(2).fill(['latest', 'b', 'goal 4', ['other'], undefined]));
		// The session that worked last has nothing left: the one before it
		const closed = { ...work, goals: work.goals.map(g => g.id === 'other' ? { ...g, status: 'merged' as const } : g) };
		assert.deepStrictEqual(currentOf(closed), ['latest', 'a', 'goal 2', ['one', 'two'], undefined]);
		assert.strictEqual(currentOf({ ...work, goals: work.goals.map(g => ({ ...g, status: 'merged' as const })) }), undefined);
	});

	suite('being worked on: what the agents took up', () => {
		const started = (id: string, parent: string, status: IWorkMapGoal['status'], lines: number[], at: number[]): IWorkMapGoal => ({ ...goal(id, parent, status, lines), started: at });
		const begin = (n: number, sessionId: string): IWorkMapLine => ({ ...line(n, sessionId, n), outcome: 'unfinished' });
		const end = (n: number, sessionId: string): IWorkMapLine => ({ ...begin(n, sessionId), result: 'done' });
		/** `said`: the day of the user's last words in each session; `parents`: of sub sessions */
		function goalsOf(goals: IWorkMapGoal[], journal: IWorkMapLine[], running: string[], said: Record<string, number> = {}, parents: [string, string][] = []) {
			const map = { goals: [goal('root', undefined, 'doing'), goal('big', 'root', 'doing'), ...goals], journal };
			const conversations = new Map(Object.entries(said).map(([sessionId, day]): [string, IWorkMapConversation] => [sessionId, { sessionId, title: '', startedAt: 1, lastActivityAt: 1, rowKey: undefined, canOpen: true, lastSaid: { text: 'ok', at: Date.UTC(2026, 11, day) } }]));
			const now = currentWork({ projectName: 'p', map, conversations }, workMapTree(map)!, new WorkMapSessions(map, id => id), new Map(running.map(card => [card, 'running'])), new Map(parents));
			return [...now].map(([id, { kind, card }]) => `${id} ${kind} ${card}`).sort();
		}

		test('all it took up since the user\'s last words, in one record or several', () => {
			assert.deepStrictEqual(goalsOf([started('shoes', 'big', 'doing', [1], [1]), started('lag', 'big', 'doing', [1], [1])], [begin(1, 'a')], ['a'], { a: 1 }), ['lag running a', 'shoes running a']);
			assert.deepStrictEqual(goalsOf([started('shoes', 'big', 'doing', [1], [1]), started('lag', 'big', 'doing', [2], [2])], [begin(1, 'a'), begin(2, 'a')], ['a'], { a: 1 }), ['lag running a', 'shoes running a']);
		});

		test('not what it only mentions or left behind unfinished, also not at the end of the turn', () => {
			const goals = (lag: IWorkMapGoal['status'], lines: number[]) => [started('shoes', 'big', 'doing', lines, [1]), started('lag', 'big', lag, lines, [2])];
			assert.deepStrictEqual(goalsOf(goals('doing', [1, 2]), [begin(1, 'a'), begin(2, 'a')], ['a'], { a: 2 }), ['lag running a']);
			assert.deepStrictEqual(goalsOf(goals('unchecked', [1, 2, 3]), [begin(1, 'a'), begin(2, 'a'), end(3, 'a')], ['a'], { a: 2 }), ['lag running a']);
			assert.deepStrictEqual(goalsOf(goals('unchecked', [1, 2, 3]), [begin(1, 'a'), begin(2, 'a'), end(3, 'a')], [], { a: 2 }), ['lag latest a']);
		});

		test('not what waits for the user', () => {
			assert.deepStrictEqual(goalsOf([started('shoes', 'big', 'doing', [1], [1]), started('pants', 'big', 'needs_user', [1, 2], [1])], [begin(1, 'a'), end(2, 'a')], ['a'], { a: 1 }), ['shoes running a']);
		});

		test('until something is recorded for new words, what it was at before', () => {
			const goals = [started('shoes', 'big', 'doing', [1], [1]), started('lag', 'big', 'doing', [3], [3])];
			assert.deepStrictEqual(goalsOf(goals, [begin(1, 'a'), end(2, 'a'), begin(3, 'a')], ['a'], { a: 5 }), ['lag running a']);
		});

		test('each sub session has its goal; the chat that started them has none, also when it records how they do', () => {
			const goals = [started('shoes', 'big', 'doing', [1, 3], [1, 3]), started('lag', 'big', 'doing', [2, 4, 5], [2, 4, 5])];
			const journal = [begin(1, 'main'), begin(2, 'main'), begin(3, 'x'), begin(4, 'y'), begin(5, 'main')];
			const parents: [string, string][] = [['x', 'main'], ['y', 'main']];
			assert.deepStrictEqual(goalsOf(goals, journal, ['main', 'x', 'y'], { main: 1 }, parents), ['lag running y', 'shoes running x']);
			assert.deepStrictEqual(goalsOf(goals, journal, ['y', 'x', 'main'], { main: 1 }, parents), ['lag running y', 'shoes running x']);
			// One that is through no longer has a frame, while others run
			assert.deepStrictEqual(goalsOf([{ ...goals[0], status: 'unchecked', lines: [1, 3, 6] }, goals[1]], [...journal, end(6, 'x')], ['main', 'y'], { main: 1 }, parents), ['lag running y']);
		});

		test('of a big goal and one under it, only that', () => {
			const big = started('part', 'big', 'doing', [1], [1]), small = started('small', 'part', 'doing', [1], [1]);
			assert.deepStrictEqual(goalsOf([big, small], [begin(1, 'a')], ['a'], { a: 1 }), ['small running a']);
			assert.deepStrictEqual(goalsOf([{ ...big, lines: [1, 2], started: [1, 2] }, small], [begin(1, 'a'), begin(2, 'b')], ['a', 'b']), ['small running a']);
		});
	});

	test('being worked on: never what is only noted down for later; then an older line, or nothing', () => {
		const noted: IWorkMapSnapshot = {
			goals: [goal('root', undefined, 'doing'), goal('now', 'root', 'doing', [1]), goal('later', 'root', 'todo', [2, 3])],
			journal: [line(1, 'a', 1), line(2, 'a', 2), line(3, 'b', 3)],
		};
		assert.deepStrictEqual(currentOf(noted, 'a')?.slice(0, 4), ['running', 'a', 'goal 1', ['now']]);
		// "b" only noted something down: what was worked on last
		assert.deepStrictEqual(currentOf(noted, 'b')?.slice(0, 4), ['latest', 'a', 'goal 1', ['now']]);
		assert.strictEqual(currentOf({ ...noted, goals: noted.goals.filter(g => g.id !== 'now') }, 'b'), undefined);
	});

	test('a question: being asked it is under way, beside the work; answered it is finished', () => {
		const asked = (status: IWorkMapGoal['status']): IWorkMapSnapshot => ({
			goals: [goal('root', undefined, 'doing'), goal('big', 'root', 'merged'), { ...goal('why', 'big', status, [2]), kind: 'question', note: 'because' }, goal('work', 'root', 'doing', [1])],
			journal: [line(1, 'a', 1), line(2, 'a', 2)],
		});
		assert.deepStrictEqual(currentOf(asked('doing'), 'a')?.[3], ['why']);
		assert.deepStrictEqual(outline(rowsOf(asked('doing'))), ['root', '.work', '.big', '..why']);
		assert.deepStrictEqual(currentOf(asked('answered'), 'a')?.[3], ['work']);
		assert.deepStrictEqual(outline(rowsOf(asked('answered'))), ['root', '.work']);
		assert.deepStrictEqual(outline(rowsOf(asked('answered'), { level: 'all' })), ['root', `.${FINISHED_GOALS}`, '..big', '...why', '.work']);
	});

	test('being worked on: a session that tidied the map does not work on all of it', () => {
		const many = Array.from({ length: 6 }, (_, i) => goal(`g${i}`, 'root', 'doing', i ? [2] : [1, 2]));
		const tidied: IWorkMapSnapshot = { goals: [goal('root', undefined, 'doing'), ...many], journal: [line(1, 'a', 1), line(2, 'a', 2), line(3, 'b', 3)] };
		assert.deepStrictEqual(currentOf(tidied, 'a')?.[3], ['g0']);
		assert.strictEqual((currentOf({ ...tidied, journal: [line(2, 'a', 2)] }, 'a')?.[3] as string[]).length, 6, 'when there is nothing else');
	});

	test('being worked on: what is left is told by the last line about the goal, of any session', () => {
		const left: IWorkMapSnapshot = {
			goals: [goal('root', undefined, 'doing'), { ...goal('one', 'root', 'doing', [1, 2]), started: [1] }, { ...goal('two', 'root', 'doing', [1]), started: [1] }],
			journal: [{ ...line(1, 'a', 1), remaining: 'both' }, { ...line(2, 'b', 2), remaining: ' tests ' }],
		};
		const now = currentWork({ projectName: 'p', map: left, conversations: new Map() }, workMapTree(left)!, new WorkMapSessions(left, id => id), new Map([['a', 'running']]));
		assert.deepStrictEqual([...now].map(([id, { left }]) => [id, left]), [['one', 'tests'], ['two', 'both']]);
	});

	test('being worked on: in sight at every level, in a folded branch and in the short tree, beside its session', () => {
		// `b` did most of it, `a` is the one at it
		const work: IWorkMapSnapshot = {
			goals: [goal('root', undefined, 'doing'), goal('big', 'root', 'doing'), goal('one', 'big', 'doing', [1, 2, 3]), goal('two', 'big', 'todo')],
			journal: [line(1, 'b', 1), line(2, 'b', 2), line(3, 'a', 3)],
		};
		const current = new Map([['one', { card: 'a' }]]);
		assert.deepStrictEqual(outline(rowsOf(work, { level: 'goals' })), ['root', '.big']);
		assert.deepStrictEqual(outline(rowsOf(work, { level: 'goals', current })), ['root', '.big', '..one']);
		assert.deepStrictEqual(outline(rowsOf(work, { folded: new Map([['big', true]]), current })), ['root', '.big', '..one']);
		assert.deepStrictEqual(outline(rowsOf(work, { only: { goals: new Set(), opened: new Set() }, current })), ['root', '.big', '..big/*others:two', '..one']);
		const cards = (over: Partial<IWorkMapFolding>) => rowsOf(work, over).flatMap(row => row.type === 'goal' && row.key === 'one' ? [row.cards, row.more] : []);
		assert.deepStrictEqual([cards({}), cards({ current })], [[['b'], 1], [['a'], 1]]);
	});

	test('the whole tree: the running session at the end, also when other branches were worked on later', () => {
		const tree: IWorkMapSnapshot = {
			goals: [
				goal('root', undefined, 'doing'),
				goal('app', 'root', 'doing'), goal('app1', 'app', 'doing', [2]), goal('app2', 'app', 'needs_user', [3]),
				goal('tree', 'root', 'doing'), goal('tree1', 'tree', 'doing', [4]),
				goal('old', 'root', 'merged'), goal('old1', 'old', 'merged', [1]),
			],
			journal: [line(1, 'c', 1), line(2, 'a', 2), line(3, 'b', 3), line(4, 'b', 4)],
		};
		const order = (over: Partial<IWorkMapFolding>, open: string[] = ['a', 'b', 'c'], parents?: ReadonlyMap<string, string>) =>
			rowsOf(tree, { level: 'all', ...over }, open, parents).flatMap(row => row.type === 'goal' && row.key !== 'root' ? [row.key] : []);
		const unfolded = { folded: new Map([[FINISHED_GOALS, false]]) };
		const byDate = ['old', 'old1', 'app', 'app1', 'app2', 'tree', 'tree1'];
		const aAtEnd = ['old', 'old1', 'tree', 'tree1', 'app', 'app2', 'app1'];
		assert.deepStrictEqual(order(unfolded), byDate);
		assert.deepStrictEqual(order({ ...unfolded, running: new Set(['a']), current: new Map([['app1', { card: 'a' }]]) }), aAtEnd);
		// Nothing it is at is known: where its card is
		assert.deepStrictEqual(order({ ...unfolded, running: new Set(['a']) }), aAtEnd);
		// None runs: what was worked on last, also when another branch has the same date
		assert.deepStrictEqual(order({ ...unfolded, current: new Map([['app1', { card: 'a' }]]) }), aAtEnd);
		// A finished goal is not kept at the top, among the finished ones
		assert.deepStrictEqual(order({ ...unfolded, running: new Set(['c']) }), ['app', 'app1', 'app2', 'tree', 'tree1', 'old', 'old1']);
		// Sub sessions stay in the order of their tabs, whichever of them runs
		const parents = new Map([['a', 'p'], ['b', 'p']]);
		const ofSubs = (card: string) => order({ ...unfolded, running: new Set([card]) }, ['a', 'b', 'p'], parents).filter(key => key.startsWith('app'));
		assert.deepStrictEqual([ofSubs('a'), ofSubs('b')], [['app', 'app1', 'app2'], ['app', 'app1', 'app2']]);
	});

	test('a box around each big goal and all under it; finished ones have theirs in their own branch', () => {
		const boxes = (over: Partial<IWorkMapFolding>, open: string[] = []) => {
			const rows = rowsOf(map, over, open);
			const places = workMapBlocks(rows);
			return rows.map(row => {
				const { inset, block } = places.get(row.key)!;
				return [row.key, inset, ...block ? ['box', ...block.first ? ['first'] : [], ...block.headEnd ? ['head'] : [], ...block.last ? ['last'] : []] : []].join(' ');
			});
		};
		assert.deepStrictEqual(boxes({}), ['root 0', 'big 1 box first head', 'todo 1 box', 'ask 1 box last']);
		assert.deepStrictEqual(boxes({ level: 'goals' }), ['root 0', `${FINISHED_GOALS} 1`, 'big 1 box first last']);
		assert.deepStrictEqual(boxes({ level: 'goals', expanded: 'big' }), ['root 0', `${FINISHED_GOALS} 1`, 'big 1 box first', 'big#text 1 box last']);
		assert.deepStrictEqual(boxes({ level: 'all', folded: new Map([['old', false]]), expanded: 'old' }).slice(0, 6), ['root 0', `${FINISHED_GOALS} 1`, 'old 2 box first', 'old#text 2 box head', 'old1 2 box last', 'big 1 box first head']);
		// The short tree: what is left out between two boxes is in none; the goals of the chat in front have boxes too, those only named have not
		assert.deepStrictEqual(boxes({ level: 'all', only: { goals: new Set(['old1']), opened: new Set() } }).at(-1), 'root/*others:big 1');
		const front = boxes({ level: 'all', only: { goals: new Set(['todo', 'ask']), opened: new Set(), front: 'a' } }, ['a', 'c']);
		assert.deepStrictEqual(front.filter(row => /^(old1\/|big |ask)/.test(row)), ['old1/*session 1', 'big 1 box first head', 'ask 1 box last']);
	});

	test('a cell for each goal in the box of a big one, with its text and approaches; not for the big one, nor around goals under it', () => {
		const tree: IWorkMapSnapshot = {
			goals: [goal('root', undefined, 'doing'), goal('big', 'root', 'doing'), goal('one', 'big', 'doing', [1], [approach('x', 'chosen'), approach('y', 'idea')]), goal('two', 'big', 'doing', [2]), goal('sub', 'two', 'todo', [3])],
			journal: [line(1, 'a', 1), line(2, 'a', 2), line(3, 'a', 3)],
		};
		const cellsOf = (over: Partial<IWorkMapFolding>) => {
			const rows = rowsOf(tree, { level: 'all', ...over });
			return [...workMapCells(rows, workMapBlocks(rows))].map(([key, cell]) => [key, cell.goal.key, cell.first ? 'first' : '', cell.last ? 'last' : ''].join(' ').trim());
		};
		assert.deepStrictEqual(cellsOf({}), ['one one first last', 'two two first last', 'sub sub first last']);
		assert.deepStrictEqual(cellsOf({ expanded: 'one', approaches: new Map([['one', true]]) }).slice(0, 4).map(cell => cell.replace(/ +/g, ' ')), ['one one first', 'one#text one', 'one/x one', 'one/y one last']);
	});

	test('what stays at the top: goals with rows under them, to the last of those; not the project', () => {
		const held = (over: Partial<IWorkMapFolding>) => {
			const { holders, above } = workMapHolders(rowsOf(map, over));
			return [holders.map(({ row, under, last }) => [row.key, under, last]), [...above].map(([key, n]) => `${key} ${n}`)];
		};
		assert.deepStrictEqual(held({ expanded: 'ask' }), [[['big', undefined, 'ask#text']], ['root 0', 'big 0', 'todo 1', 'ask 1', 'ask#text 1']]);
		assert.deepStrictEqual(held({ level: 'all', folded: new Map([['old', false], ['big', true]]) }), [[[FINISHED_GOALS, undefined, 'old1'], ['old', FINISHED_GOALS, 'old1']], ['root 0', `${FINISHED_GOALS} 0`, 'old 1', 'old1 2', 'big 0']]);
	});

	test('the way to a goal: chosen, else tried; none for one only proposed or a closed goal', () => {
		const way = (status: IWorkMapGoal['status'], ...approaches: IWorkMapApproach[]) => wayOf(goal('g', 'root', status, [], approaches))?.id;
		assert.deepStrictEqual([way('doing', approach('a', 'trying'), approach('b', 'chosen')), way('doing', approach('a', 'idea'), approach('b', 'trying')), way('doing', approach('a', 'idea')), way('doing', approach('a', 'rejected')), way('dropped', approach('a', 'chosen')), way('merged', approach('a', 'chosen'))],
			['b', 'b', undefined, undefined, undefined, 'a']);
	});

	test('the cards of open and closed conversations', () => {
		const conversation = (sessionId: string, extra: Partial<IWorkMapConversation>): [string, IWorkMapConversation] =>
			[sessionId, { sessionId, title: undefined, startedAt: undefined, lastActivityAt: undefined, rowKey: undefined, canOpen: false, ...extra }];
		const state = { projectName: 'p', map, conversations: new Map([conversation('a', { rowKey: 'chat', title: 'A long title of twenty-six' }), conversation('b', { title: 'B', lastActivityAt: NOW }), conversation('c', { rowKey: 'gone' })]) };
		const closed = closedSessionRows(state, new Set(['chat']), '-');
		assert.deepStrictEqual(closed.map(row => [row.key, row.label, row.activity, isRecentlyClosed(row, NOW)]), [['closed:b', 'B', 'goal 2', true], ['closed:c', '-', 'goal 4', false]]);
		const row = { key: 'chat', tabId: 'chat', kind: 'claude', label: 'A long title of twenty-s…', state: 'idle', since: 0, activity: '', subagents: [], history: [] };
		assert.deepStrictEqual(openSessionRows(state, [row]).map(r => [r.label, r.activity]), [['A long title of twenty-six', 'goal 3']]);
		assert.deepStrictEqual(openSessionRows(state, [{ ...row, label: 'Mine', activity: 'busy' }]).map(r => [r.label, r.activity]), [['Mine', 'busy']]);
	});
});
