/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { mainWindow } from '../../../../../base/browser/window.js';
import { Emitter } from '../../../../../base/common/event.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { MenuId, MenuRegistry, isIMenuItem } from '../../../../../platform/actions/common/actions.js';
import { AGENT_CLIS } from '../../../../../platform/aiCli/common/agentClis.js';
import { ITerminalInstance } from '../../../terminal/browser/terminal.js';
import { TerminalEditorInput } from '../../../terminal/browser/terminalEditorInput.js';
import { contextGroup, NEW_CLAUDE_UI_COMMAND_ID, NEW_OMP_COMMAND_ID, NEW_TERMINAL_COMMAND_ID, registerAgentAreaAddTabMenu, START_AGENT_COMMAND_PREFIX } from '../../browser/agentArea/agentTerminals.js';
import { isTabHidden, registerAgentAreaTabStrip, setChatTabsHidden } from '../../browser/agentArea/tabStrip.js';
import { AiCliTabStatus, registerTerminalTabStatus, sessionStates, TAB_STATUS_CLASS, tabStatusClasses } from '../../browser/agentArea/tabStatus.js';
import { CLAUDE_CHAT_VIEW_TYPE } from '../../browser/claudeUi/claudeChats.js';
import { OMP_VIEW_TYPE } from '../../browser/omp/ompTabs.js';
import { IAiCliSessionsService } from '../../browser/sessions/aiCliCoreSessions.js';
import { ISessionRow } from '../../browser/sessions/sessionMonitor.js';
import { WebviewInput } from '../../../webviewPanel/browser/webviewEditorInput.js';
import { editorTabsHook, IEditorGroupView } from '../../../../browser/parts/editor/editor.js';
import { EditorInput } from '../../../../common/editor/editorInput.js';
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

	test('only Claude UI chats lose their tab while the Sessions view shows them, and get it back', () => {
		const editor = (viewType: string): EditorInput => Object.create(WebviewInput.prototype, { viewType: { value: viewType } });
		const group = (windowId: number) => ({ groupsView: { windowId } }) as unknown as IEditorGroupView;
		const main = group(mainWindow.vscodeWindowId);
		const chat = editor(CLAUDE_CHAT_VIEW_TYPE);
		const strip = store.add(registerAgentAreaTabStrip());
		let changes = 0;
		store.add(editorTabsHook!.onDidChangeHiddenTabs!(() => changes++));
		try {
			assert.strictEqual(isTabHidden(main, chat), false);
			setChatTabsHidden(true);
			setChatTabsHidden(true);
			assert.strictEqual(changes, 1);
			assert.strictEqual(editorTabsHook!.isTabHidden!(main, chat), true);
			assert.strictEqual(isTabHidden(main, editor(OMP_VIEW_TYPE)), false);
			assert.strictEqual(isTabHidden(main, Object.create(TerminalEditorInput.prototype)), false);
			// The side bar is not beside an editor window of its own
			assert.strictEqual(isTabHidden(group(mainWindow.vscodeWindowId + 1), chat), false);
		} finally {
			setChatTabsHidden(false);
			strip.dispose();
		}
		assert.strictEqual(isTabHidden(main, chat), false);
		assert.strictEqual(changes, 2);
	});
});
