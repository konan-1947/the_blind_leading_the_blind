/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { readLegacyState } from '../../common/legacyTabs.js';

suite('AiCli legacy tabs', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('the extension\'s chat and OMP tabs, parents first, and its mail', () => {
		const raw = JSON.stringify({
			'ai-cli-diff-view.chatTabs': {
				v: 1, tabs: [
					{ id: 't2', kind: 'claude', title: '↳ Docs', sessionId: 's2', parentId: 't1' },
					{ id: 't1', kind: 'claude', title: 'Fix tests', sessionId: 's1', userTitle: true },
					{ id: 't3', kind: 'claude', title: 'Claude', forkOf: 's1' },
					{ id: 't4', kind: 'ompv', title: 'OMP: Refactor', ompSessionId: 'o1' },
					{ id: 't5', kind: 'omp2', title: 'OMP2' },
					{ id: 't6', kind: 'terminal', title: 'bash' },
					null,
				],
			},
			'ai-cli-diff-view.subSessionMail': { s1: [{ from: 'Docs', text: 'done', at: 1 }] },
			'ai-cli-diff-view.claudeUi.appearance': {},
		});
		assert.deepStrictEqual(readLegacyState(raw), {
			tabs: [
				{ kind: 'claude', id: 't1', title: 'Fix tests', userTitle: true, resume: 's1', fork: false, parentId: undefined },
				{ kind: 'claude', id: 't3', title: 'Claude', userTitle: false, resume: 's1', fork: true, parentId: undefined },
				{ kind: 'omp', title: 'Refactor', userTitle: false, resume: 'o1' },
				{ kind: 'omp', title: undefined, userTitle: false, resume: undefined },
				{ kind: 'claude', id: 't2', title: '↳ Docs', userTitle: false, resume: 's2', fork: false, parentId: 't1' },
			],
			mail: { s1: [{ from: 'Docs', text: 'done', at: 1 }] },
			snapshots: undefined,
			attribution: undefined,
		});
	});

	test('pending files an older version kept', () => {
		const raw = JSON.stringify({
			'ai-cli-diff.snapshots': { '/w/a.ts': { content: 'old', fileExistedBefore: true } },
			'ai-cli-diff.attribution': { '/w/a.ts': [{ key: 'claude:s1' }] },
		});
		assert.deepStrictEqual(readLegacyState(raw), {
			tabs: [],
			mail: undefined,
			snapshots: { '/w/a.ts': { content: 'old', fileExistedBefore: true } },
			attribution: JSON.stringify({ '/w/a.ts': [{ key: 'claude:s1' }] }),
		});
	});

	test('nothing saved, or damaged', () => {
		assert.strictEqual(readLegacyState(undefined), undefined);
		assert.strictEqual(readLegacyState('{oops'), undefined);
		assert.deepStrictEqual(readLegacyState('{}'), { tabs: [], mail: undefined, snapshots: undefined, attribution: undefined });
	});
});
