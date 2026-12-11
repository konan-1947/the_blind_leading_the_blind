/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { UNKNOWN_SESSION } from '../../common/attributionLedger.js';
import { groupBySession } from '../../common/sessionGroups.js';

suite('AiCli - sessionGroups', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	const writers: Record<string, string[]> = {
		'a.ts': ['tab2'],
		'b.ts': ['tab1', 'tab2'],
		'c.ts': [],
		'd.ts': ['gone'],
		'e.ts': [UNKNOWN_SESSION],
	};
	const group = (sessions: { key: string; label?: string }[]) => groupBySession(Object.keys(writers), f => writers[f], sessions, 'Unknown session')
		.map(g => [g.label, g.items.join(',')]);

	test('in session order, a file in each group that wrote it, the rest last', () => {
		assert.deepStrictEqual(group([{ key: 'tab1', label: 'Fix bug' }, { key: 'tab2', label: 'Docs' }]), [
			['Fix bug', 'b.ts'],
			['Docs', 'a.ts,b.ts'],
			['Unknown session', 'c.ts,d.ts,e.ts'],
		]);
	});

	test('groups without files are left out; a session without a label has an empty name', () => {
		assert.deepStrictEqual(group([{ key: 'tab3', label: 'Idle' }, { key: 'tab2' }]), [
			['', 'a.ts,b.ts'],
			['Unknown session', 'c.ts,d.ts,e.ts'],
		]);
	});
});
