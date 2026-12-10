/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import * as sinon from 'sinon';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { AiCliSessionMonitor, ISessionSeen, plainBlock, toolLabel } from '../../browser/sessions/sessionMonitor.js';

suite('AiCli session monitor', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	function setup() {
		const tabs = { activeId: undefined as string | undefined, roots: ['/ws'], home: '/home/u', tabs: () => [{ id: 'c1', title: 'Fix tests', kind: 'claude' as const }, { id: 'c2', title: 'Docs', kind: 'claude' as const, parentId: 'c1' }, { id: 'o1', title: 'OMP', kind: 'omp' as const }] };
		const monitor = store.add(new AiCliSessionMonitor(tabs));
		const seen: ISessionSeen[] = [];
		const ended: string[] = [];
		store.add(monitor.onSeen(signal => seen.push(signal)));
		store.add(monitor.onTurnEnd(key => ended.push(key)));
		const out = (message: unknown) => monitor.onClaudeUi('c1', 'out', { type: 'io_message', message });
		return { tabs, monitor, seen, ended, out };
	}

	test('a turn: the user message, a tool, a permission, the result', () => {
		const { tabs, monitor, seen, ended, out } = setup();
		assert.deepStrictEqual(monitor.rows().map(row => [row.key, row.label, row.state, row.parentKey]), [['c1', 'Fix tests', 'idle', undefined], ['c2', 'Docs', 'idle', 'c1']]);

		monitor.onClaudeUi('c1', 'in', { type: 'io_message', message: { type: 'user', message: { content: 'run them' } } });
		assert.strictEqual(seen.length, 1);
		out({ type: 'assistant', message: { content: [{ type: 'text', text: 'Now I will run the tests.' }, { type: 'tool_use', name: 'Bash', input: { command: 'cd /ws && npm test' } }] } });
		let row = monitor.rows()[0];
		assert.strictEqual(row.state, 'working');
		assert.strictEqual(row.activity, 'Now I will run the tests');
		assert.deepStrictEqual(row.history, ['Bash(npm test)']);

		monitor.onClaudeUi('c1', 'out', { type: 'request', request: { type: 'tool_permission_request', toolName: 'Edit', inputs: { file_path: '/ws/a.ts' } } });
		assert.deepStrictEqual([monitor.rows()[0].state, monitor.rows()[0].activity], ['needs', 'Allow Edit(a.ts)?']);
		monitor.onClaudeUi('c1', 'in', { type: 'response' });

		out({ type: 'result', subtype: 'success', result: 'All **green**.' });
		row = monitor.rows()[0];
		assert.strictEqual(row.state, 'doneUnseen');
		assert.deepStrictEqual(ended, ['c1']);
		assert.deepStrictEqual(monitor.sessionStates()[0], { key: 'c1', turn: 1, busy: false, label: 'Fix tests' });
		assert.strictEqual(monitor.lastAnswer('c1'), 'All **green**.');

		tabs.activeId = 'c1';
		monitor.tabActivated('c1');
		assert.strictEqual(monitor.rows()[0].state, 'idle');
	});

	test('steering and another chat\'s result are not a new turn', () => {
		const { monitor, seen } = setup();
		const user = (content: string) => monitor.onClaudeUi('c1', 'in', { type: 'io_message', message: { type: 'user', message: { content } } });
		user('first');
		user('also this');
		assert.strictEqual(seen.length, 1);
		monitor.onClaudeUi('c1', 'out', { type: 'close_channel', error: 'boom' });
		assert.strictEqual(monitor.rows()[0].state, 'error');
		user('<tab-result from="Docs">done</tab-result>');
		assert.strictEqual(seen.length, 1);
		assert.strictEqual(monitor.sessionStates()[0].turn, 2);
	});

	test('an OMP tab: activity from its document, state from OSC 7501, exit', () => {
		const clock = sinon.useFakeTimers();
		try {
			const { monitor, ended } = setup();
			monitor.ompActivity('o1', { kind: 'user' });
			monitor.ompActivity('o1', { kind: 'tool', text: 'edit a.ts' });
			let row = monitor.rows().find(row => row.key === 'o1')!;
			assert.deepStrictEqual([row.kind, row.state, row.history], ['omp', 'working', ['edit a.ts']]);
			monitor.ompActivity('o1', { kind: 'ask', text: 'Allow edit?' });
			assert.strictEqual(monitor.rows().find(row => row.key === 'o1')!.state, 'needs');
			monitor.ompActivity('o1', { kind: 'turnEnd', text: 'Done.' });
			assert.deepStrictEqual(ended, ['o1']);
			assert.strictEqual(monitor.lastAnswer('o1'), 'Done.');

			// "working" alone marks it busy only when no user message follows soon
			monitor.ompState('o1', 'working');
			assert.strictEqual(monitor.rows().find(row => row.key === 'o1')!.state, 'doneUnseen');
			clock.tick(1600);
			row = monitor.rows().find(row => row.key === 'o1')!;
			assert.strictEqual(row.state, 'working');
			monitor.ompState('o1', 'idle');
			assert.deepStrictEqual(ended, ['o1', 'o1']);

			monitor.ompActivity('o1', { kind: 'user' });
			monitor.exited('o1');
			assert.deepStrictEqual([monitor.rows().find(row => row.key === 'o1')!.state, ended.length], ['ended', 3]);
			monitor.ompState('o1', 'working');
			monitor.forget('o1');
		} finally {
			clock.restore();
		}
	});

	test('formatting', () => {
		assert.strictEqual(plainBlock('# Title\n- **one** `two`\n```\ncode\n```\n[link](http://x)'), 'one two link');
		assert.strictEqual(toolLabel('Bash', { command: 'cat /home/u/x /ws/src/a.ts' }, { roots: ['/ws'], home: '/home/u' }), 'Bash(cat ~/x src/a.ts)');
		assert.strictEqual(toolLabel('Grep', { pattern: 'foo' }, { roots: [], home: undefined }), 'Grep("foo")');
	});
});
