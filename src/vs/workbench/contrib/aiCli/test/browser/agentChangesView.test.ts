/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { buildSessionListRows, groupPendingBySession } from '../../browser/agentPage/agentChangesView.js';
import { ISessionRow } from '../../browser/sessions/sessionMonitor.js';

suite('AiCli PENDING FILES view', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const row = (key: string, extra: Partial<ISessionRow> = {}): ISessionRow => ({
		key, tabId: key, kind: 'claude', label: key, state: 'idle', since: 0, activity: '', subagents: [], history: [], ...extra,
	});
	const a = { filePath: '/ws/a.ts', additions: 3, deletions: 1, hunks: 2 };
	const b = { filePath: '/ws/b.ts', additions: 5, deletions: 0, hunks: 1 };
	const writers: Record<string, string[]> = { '/ws/a.ts': ['t1', 't2'], '/ws/b.ts': ['t2'] };
	const sessionsOf = (filePath: string) => writers[filePath] ?? [];

	test('session rows get the files their session wrote, in tab strip order, sub sessions under their parent', () => {
		const rows = buildSessionListRows(
			[row('ext', { tabId: undefined, kind: 'external' }), row('t1'), row('t3', { parentKey: 't2', state: 'working', label: '\u21b3 sub' }), row('t2')],
			[a, b],
			sessionsOf,
			{ type: 'split', dir: 'row', sizes: [1, 1], children: [{ type: 'group', tabs: ['t2'] }, { type: 'group', tabs: ['t1', 't3'] }] },
			key => key === 't1' ? ['t2'] : [],
		);
		assert.deepStrictEqual(rows.map(r => r.key), ['t2', 't3', 't1', 'ext']);
		const [t2, t3, t1, ext] = rows;
		assert.deepStrictEqual([t2.files, t2.additions, t2.deletions], [2, 8, 1]);
		assert.deepStrictEqual(t2.fileList, [a, b]);
		assert.deepStrictEqual(t2.subSessions, ['sub']);
		assert.strictEqual(t3.parentKey, 't2');
		assert.deepStrictEqual([t1.files, t1.waitsFor], [1, ['t2']]);
		assert.deepStrictEqual([ext.files, ext.waitsFor], [0, undefined]);
	});

	test('a sub session whose parent is not listed stays a row of its own', () => {
		const rows = buildSessionListRows([row('t3', { parentKey: 'gone' })], [], sessionsOf, undefined);
		assert.deepStrictEqual(rows.map(r => [r.key, r.parentKey]), [['t3', undefined]]);
	});

	test('Watch groups pending files by session, files no known session wrote last', () => {
		const c = { filePath: '/ws/c.ts', additions: 1, deletions: 1, hunks: 1 };
		const groups = groupPendingBySession([a, b, c], sessionsOf, [{ key: 't2', label: 'Two' }, { key: 't1', label: 'One' }, { key: 't9', label: 'Nine' }]);
		assert.deepStrictEqual(groups.map(g => [g.label, g.files.map(f => f.filePath)]), [
			['Two', ['/ws/a.ts', '/ws/b.ts']],
			['One', ['/ws/a.ts']],
			['Unknown session', ['/ws/c.ts']],
		]);
	});
});
