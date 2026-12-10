/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { buildSessionRows, ISessionRowSource, PageLayoutNode } from '../../common/agentPage/sessionRows.js';
import { detectLanguageId, getPreviewKind, isBinaryImage } from '../../common/agentPage/previewKind.js';

/**
 * Golden tests: the expected values are what the extension's own functions (commit ec7d421:
 * sessions/sessionRows.ts, preview/previewKind.ts, diff/language.ts) returned for these inputs.
 */
suite('AiCli agent page rows and previews', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	const row = (key: string, extra: Partial<ISessionRowSource> = {}): ISessionRowSource => ({ key, kind: 'claude', label: key, state: 'idle', since: 1, activity: '', subagents: [], history: [], ...extra });
	const sessions: ISessionRowSource[] = [
		row('s1', { tabId: 's1' }),
		row('s2', { tabId: 's2', state: 'working' }),
		row('s3', { tabId: 's3', parentKey: 's2', state: 'working', label: '\u21b3 Sub A' }),
		row('s4', { tabId: 's4', parentKey: 's2', state: 'idle', label: 'Sub B' }),
		row('s5', { tabId: 's5', parentKey: 'gone', kind: 'omp' }),
		row('ext:abc', { kind: 'external', state: 'needs' }),
		// A sub session of a sub session is not listed (as in the extension)
		row('s6', { tabId: 's6', kind: 'terminal', parentKey: 's4', state: 'needs' }),
	];
	const attribution: Record<string, string[]> = { '/w/a.ts': ['s1', 's2', 's1'], '/w/b.ts': ['s2'], '/w/c.ts': ['unknown'], '/w/d.ts': ['ext:abc'] };
	const metadata = [
		{ filePath: '/w/a.ts', additions: 3, deletions: 1, hunks: 2 },
		{ filePath: '/w/b.ts', additions: 5, deletions: 0, hunks: 1 },
		{ filePath: '/w/c.ts', additions: 0, deletions: 7, hunks: 1 },
		{ filePath: '/w/d.ts', additions: 1, deletions: 1, hunks: 1 },
	];
	const layout: PageLayoutNode = { type: 'split', children: [{ type: 'group', tabs: ['s5', 's3'] }, { type: 'split', children: [{ type: 'group', tabs: ['s2'] }, { type: 'group', tabs: ['s1', 's6'] }] }] };
	const sessionsOf = (filePath: string) => attribution[filePath] ?? [];

	/** [key, files, additions, deletions, parentKey, subSessions, waitsFor, fileList paths] as JSON has them */
	function summary(rows: ReturnType<typeof buildSessionRows>) {
		return (JSON.parse(JSON.stringify(rows)) as ReturnType<typeof buildSessionRows>).map(r => [r.key, r.files, r.additions, r.deletions, r.parentKey, r.subSessions, r.waitsFor, r.fileList?.map(f => f.filePath)]);
	}

	test('Sessions menu rows: tab-strip order, sub sessions under their parent, pending files per session', () => {
		assert.deepStrictEqual(summary(buildSessionRows(sessions, sessionsOf, metadata, layout, id => id === 's1' ? ['s2', 's5'] : [])), [
			['s5', 0, 0, 0, undefined, [], undefined, []],
			['s2', 2, 8, 1, undefined, ['Sub A'], undefined, ['/w/a.ts', '/w/b.ts']],
			['s3', 0, 0, 0, 's2', undefined, undefined, []],
			['s4', 0, 0, 0, 's2', undefined, undefined, []],
			['s1', 1, 3, 1, undefined, [], ['s2', 's5'], ['/w/a.ts']],
			['ext:abc', 1, 1, 1, undefined, [], undefined, ['/w/d.ts']],
		]);
		assert.deepStrictEqual(summary(buildSessionRows(sessions, sessionsOf, metadata, undefined)).map(r => r[0]), ['s1', 's2', 's3', 's4', 's5', 'ext:abc']);
		// The rows passed in are left as they were
		assert.strictEqual(sessions[4].parentKey, 'gone');
	});

	test('preview kind and diff language by extension', () => {
		const kinds = ['a.md', 'B.MARKDOWN', 'x.png', 'x.JPG', 'y.svg', 'd.csv', 'd.tsv', 'f.mmd', 'f.mermaid', 'z.ts', 'noext', '.png', 'constructor'].map(f => [f, getPreviewKind(f), isBinaryImage(f)]);
		assert.deepStrictEqual(kinds, [
			['a.md', 'markdown', false], ['B.MARKDOWN', 'markdown', false], ['x.png', 'image', true], ['x.JPG', 'image', true],
			['y.svg', 'image', false], ['d.csv', 'csv', false], ['d.tsv', 'csv', false], ['f.mmd', 'mermaid', false],
			['f.mermaid', 'mermaid', false], ['z.ts', 'code', false], ['noext', 'code', false], ['.png', 'code', false], ['constructor', 'code', false],
		]);
		const langs = ['a.ts', 'a.TSX', 'b.mjs', 'c.json', 'd.htm', 'e.vue', 'f.kts', 'g.hpp', 'h.zsh', 'i.yml', 'j.txt', 'k'].map(f => [f, detectLanguageId(f)]);
		assert.deepStrictEqual(langs, [
			['a.ts', 'typescript'], ['a.TSX', 'typescript'], ['b.mjs', 'javascript'], ['c.json', 'json'], ['d.htm', 'html'], ['e.vue', 'html'],
			['f.kts', 'kotlin'], ['g.hpp', 'cpp'], ['h.zsh', 'shell'], ['i.yml', 'yaml'], ['j.txt', 'plaintext'], ['k', 'plaintext'],
		]);
	});
});
