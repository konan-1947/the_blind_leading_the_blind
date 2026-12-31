/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { Emitter } from '../../../../../base/common/event.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { MenuId, MenuRegistry, isIMenuItem } from '../../../../../platform/actions/common/actions.js';
import { AGENT_CLIS } from '../../../../../platform/aiCli/common/agentClis.js';
import { ITerminalInstance } from '../../../terminal/browser/terminal.js';
import { TerminalEditorInput } from '../../../terminal/browser/terminalEditorInput.js';
import { registerAgentAreaButtons } from '../../browser/agentArea/agentArea.js';
import { contextGroup, NEW_CLAUDE_UI_COMMAND_ID, NEW_OMP_COMMAND_ID, NEW_TERMINAL_COMMAND_ID, registerAgentAreaAddTabMenu, START_AGENT_COMMAND_PREFIX } from '../../browser/agentArea/agentTerminals.js';
import { AiCliTabStatus, registerTerminalTabStatus, sessionStates, TAB_STATUS_CLASS, tabStatusClasses } from '../../browser/agentArea/tabStatus.js';
import { IAiCliSessionsService } from '../../browser/sessions/aiCliCoreSessions.js';
import { ISessionRow } from '../../browser/sessions/sessionMonitor.js';
import { alwaysShownEditorActionIds } from '../../../../browser/parts/editor/editor.js';
import { IEditorGroup, IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';

suite('AiCli agent area', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	test('status classes: one per state, none without a session', () => {
		assert.deepStrictEqual(tabStatusClasses(undefined), []);
		assert.deepStrictEqual(tabStatusClasses('working'), [TAB_STATUS_CLASS, 'aicli-tab-status-working']);
		assert.deepStrictEqual(tabStatusClasses('doneUnseen'), [TAB_STATUS_CLASS, 'aicli-tab-status-doneUnseen']);
		const all = (['needs', 'working', 'doneUnseen', 'idle', 'error', 'ended'] as const).map(state => tabStatusClasses(state)[1]);
		assert.strictEqual(new Set(all).size, all.length);
	});

	test('session states are found by key and by tab id', () => {
		const states = sessionStates([
			{ key: 'terminal:3', state: 'working' },
			{ key: 'chat-a', tabId: 'tab-1', state: 'needs' },
		]);
		assert.strictEqual(states.get('terminal:3'), 'working');
		assert.strictEqual(states.get('chat-a'), 'needs');
		assert.strictEqual(states.get('tab-1'), 'needs');
		assert.strictEqual(states.get('terminal:4'), undefined);
	});

	test('terminal editors get the status of their session, and update when it changes', () => {
		const previous = TerminalEditorInput.extraLabelClassProvider;
		registerTerminalTabStatus();
		const provider = TerminalEditorInput.extraLabelClassProvider!;
		try {
			const onDidChange = store.add(new Emitter<void>());
			let rows: Pick<ISessionRow, 'key' | 'tabId' | 'state'>[] = [{ key: 'terminal:7', state: 'idle' }];
			const sessions = { onDidChange: onDidChange.event, rows: () => rows } as unknown as IAiCliSessionsService;
			const status = store.add(new AiCliTabStatus(sessions));
			const terminal = { instanceId: 7 } as ITerminalInstance;
			assert.deepStrictEqual(provider.getClasses(terminal), [TAB_STATUS_CLASS, 'aicli-tab-status-idle']);
			assert.deepStrictEqual(provider.getClasses({ instanceId: 8 } as ITerminalInstance), []);

			let labelChanges = 0;
			let statusChanges = 0;
			store.add(provider.onDidChange(() => labelChanges++));
			store.add(status.onDidChange(() => statusChanges++));
			// The same states again: no label is redrawn
			onDidChange.fire();
			assert.strictEqual(labelChanges, 0);
			rows = [{ key: 'terminal:7', state: 'working' }];
			onDidChange.fire();
			assert.strictEqual(labelChanges, 1);
			assert.strictEqual(statusChanges, 1);
			assert.strictEqual(status.stateOf('terminal:7'), 'working');
			assert.deepStrictEqual(provider.getClasses(terminal), [TAB_STATUS_CLASS, 'aicli-tab-status-working']);
		} finally {
			TerminalEditorInput.extraLabelClassProvider = previous;
		}
	});

	test('the "+" menu: terminal, Claude UI, OMP, then each agent CLI (disabled until found)', () => {
		store.add(registerAgentAreaAddTabMenu());
		const items = MenuRegistry.getMenuItems(MenuId.EditorTabsBarAddTab).filter(isIMenuItem);
		const ids = items.map(item => item.command.id);
		assert.ok(ids.includes(NEW_TERMINAL_COMMAND_ID));
		assert.ok(ids.includes(NEW_CLAUDE_UI_COMMAND_ID));
		assert.ok(ids.includes(NEW_OMP_COMMAND_ID));
		for (const agent of AGENT_CLIS) {
			const entries = items.filter(item => item.command.id === `${START_AGENT_COMMAND_PREFIX}${agent.id}`);
			// One shown when found, one ("not installed") when not
			assert.strictEqual(entries.length, 2, agent.id);
			assert.ok(entries.every(entry => entry.group === '2_agents' && entry.when));
		}
	});

	test('"+" commands run in the group they were clicked in, else the active one', () => {
		const active = { id: 1 } as IEditorGroup;
		const other = { id: 2 } as IEditorGroup;
		const groups = { activeGroup: active, getGroup: (id: number) => id === 2 ? other : undefined } as unknown as IEditorGroupsService;
		assert.strictEqual(contextGroup(groups, { groupId: 2 }), other);
		assert.strictEqual(contextGroup(groups, { groupId: 9 }), active);
		assert.strictEqual(contextGroup(groups, undefined), active);
	});

	test('the tab bar: three buttons that never move into "⋯", what is used less in its menu', () => {
		const buttons = registerAgentAreaButtons();
		try {
			const items = MenuRegistry.getMenuItems(MenuId.EditorTitle).filter(isIMenuItem).filter(item => item.command.id.startsWith('aiCli.agentArea.'));
			const inGroup = (row: boolean) => items.filter(item => (item.group === 'navigation') === row)
				.sort((a, b) => a.group!.localeCompare(b.group!) || a.order! - b.order!).map(item => item.command.id.replace('aiCli.agentArea.', ''));
			// Join All Groups shows with several groups only
			assert.deepStrictEqual(inGroup(true), ['split', 'joinGroups', 'pendingFiles', 'toggleSecondarySideBar']);
			assert.deepStrictEqual(inGroup(false), ['settings', 'introduce', 'splitDown']);
			for (const item of items) {
				assert.strictEqual(alwaysShownEditorActionIds.has(item.command.id), item.group === 'navigation', item.command.id);
			}
		} finally {
			buttons.dispose();
		}
	});
});
