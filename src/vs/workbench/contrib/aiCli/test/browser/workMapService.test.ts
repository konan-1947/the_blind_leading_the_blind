/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { Emitter } from '../../../../../base/common/event.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { runWithFakedTimers } from '../../../../../base/test/common/timeTravelScheduler.js';
import { timeout } from '../../../../../base/common/async.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IWorkMapLine, IWorkMapOfFolder } from '../../../../../platform/aiCli/common/workMap.js';
import { ConfigurationTarget, IConfigurationChangeEvent } from '../../../../../platform/configuration/common/configuration.js';
import { TestConfigurationService } from '../../../../../platform/configuration/test/common/testConfigurationService.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import { TestNotificationService } from '../../../../../platform/notification/test/common/testNotificationService.js';
import { testWorkspace } from '../../../../../platform/workspace/test/common/testWorkspace.js';
import { TestContextService } from '../../../../test/common/workbenchTestServices.js';
import { IAiCliClaudeChats, IClaudeChatStart } from '../../browser/claudeUi/claudeChats.js';
import { IAiCliSessionsService } from '../../browser/sessions/aiCliCoreSessions.js';
import { ISessionRow, SessionRowKind, SessionRowState } from '../../browser/sessions/sessionMonitor.js';
import { AiCliWorkMapService } from '../../browser/workMap/workMapService.js';
import { FakeAiCliHost } from './fakeAiCliHost.js';

suite('AiCli work map service', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	const folder = URI.file('/work/proj').fsPath;
	const line = (sessionId: string): IWorkMapLine => ({ line: 1, at: '2026-12-01T00:00:00.000Z', sessionId, goal: 'g', result: 'r', outcome: 'unfinished', remaining: '' });

	function setup(enabled = true) {
		const host = new FakeAiCliHost(store as DisposableStore);
		const onSessions = store.add(new Emitter<void>());
		const sessions: { key: string; kind: SessionRowKind; state: SessionRowState; label: string; conversation?: string }[] = [];
		const actions: string[] = [];
		const front: { key?: string } = {};
		let started: IClaudeChatStart | undefined;
		const journal: IWorkMapLine[] = [line('old')];
		const gone = new Set<string>();
		host.workMap = async (_folder, ids): Promise<IWorkMapOfFolder> => ({
			projectName: 'proj',
			map: { goals: [], journal: [...journal] },
			conversations: [...new Set([...journal.map(l => l.sessionId), ...ids])].map(sessionId => gone.has(sessionId)
				? { sessionId, canResume: false }
				: { sessionId, title: `T ${sessionId}`, startedAt: 1, lastActivityAt: 2, canResume: true }),
		});
		const configuration = new TestConfigurationService({ aiCli: { workMap: { enabled } } });
		store.add(configuration.onDidChangeConfigurationEmitter);
		const service = store.add(new AiCliWorkMapService(
			host.service,
			{
				onDidChange: onSessions.event,
				rows: () => sessions.map((s): ISessionRow => ({ ...s, since: 0, activity: '', subagents: [], history: [] })),
				conversationOf: (key: string) => sessions.find(s => s.key === key)?.conversation,
				get activeKey() { return front.key; },
				reveal: (key: string) => actions.push(`reveal ${key}`),
			} as unknown as IAiCliSessionsService,
			{ open: (start: IClaudeChatStart) => { started = start; actions.push(`open ${start.resume} ${start.title}`); } } as unknown as IAiCliClaudeChats,
			new TestContextService(testWorkspace(URI.file('/work/proj'))),
			configuration,
			new TestNotificationService(),
			new NullLogService(),
		));
		let fired = 0;
		store.add(service.onDidChange(() => fired++));
		const enable = async (value: boolean) => {
			await configuration.setUserConfiguration('aiCli', { workMap: { enabled: value } });
			configuration.onDidChangeConfigurationEmitter.fire({ affectsConfiguration: () => true, source: ConfigurationTarget.USER } as unknown as IConfigurationChangeEvent);
			await timeout(0);
		};
		return {
			host, sessions, actions, front, journal, gone, service, enable, started: () => started,
			fires: () => { const n = fired; fired = 0; return n; },
			changed: async (wait = 60) => { onSessions.fire(); await timeout(wait); },
			reads: () => host.calls.splice(0),
			rowKeys: () => service.state && [...service.state.conversations.values()].map(c => `${c.sessionId}:${c.rowKey ?? '-'}`),
		};
	}

	test('building from old conversations starts a chat that is told which tool to use', () => {
		const t = setup();
		const id = t.service.buildFromHistory();
		assert.strictEqual(t.started()?.id, id);
		assert.match(t.started()?.prompt ?? '', /mcp__workmap_history__list/);
	});

	test('building the tree again starts a chat that only rewords, after the user agreed', () => {
		const t = setup();
		t.service.rebuild();
		const prompt = t.started()?.prompt ?? '';
		for (const part of [/mcp__workmap__view/, /mcp__workmap__update/, /chỉ dùng op reword/, /chờ tôi đồng ý/, /không thêm, không xoá, không chuyển/]) {
			assert.match(prompt, part);
		}
	});

	test('nothing is read before load; then map changes and a restarted host are followed', () => runWithFakedTimers({}, async () => {
		const t = setup();
		await t.changed();
		assert.deepStrictEqual([t.reads(), t.service.state], [[], undefined]);

		await t.service.load();
		assert.deepStrictEqual(t.reads(), [`workMap ${folder} `]);
		assert.strictEqual(t.service.state?.projectName, 'proj');
		assert.deepStrictEqual(t.service.state.conversations.get('old'), { sessionId: 'old', title: 'T old', startedAt: 1, lastActivityAt: 2, rowKey: undefined, canOpen: true });
		assert.strictEqual(t.fires(), 1);

		t.journal.push(line('new'));
		t.host.onDidChangeWorkMap.fire();
		await timeout(0);
		assert.deepStrictEqual([t.rowKeys(), t.fires()], [['old:-', 'new:-'], 1]);

		// The host dies while it reads: that read never ends
		const answer = t.host.workMap;
		t.host.workMap = () => new Promise(() => { });
		t.host.onDidChangeWorkMap.fire();
		await timeout(0);
		t.host.workMap = answer;
		t.journal.push(line('newer'));
		t.host.onRestart.fire();
		await timeout(1);
		assert.deepStrictEqual(t.rowKeys(), ['old:-', 'new:-', 'newer:-']);
		t.reads();
		t.host.onDidChangeWorkMap.fire();
		await timeout(0);
		assert.strictEqual(t.reads().length, 1, 'follows the new host, once');
	}));

	test('the folder\'s other chats are known too, once something was said in them', () => runWithFakedTimers({}, async () => {
		const t = setup();
		const answer = t.host.workMap!;
		t.host.workMap = async (folder, ids) => {
			const map = await answer(folder, ids);
			return { ...map, conversations: [...map.conversations, { sessionId: 'stray', prompt: 'Fix it', startedAt: 1, lastActivityAt: 2, canResume: true }, { sessionId: 'empty', canResume: true }] };
		};
		await t.service.load();
		assert.deepStrictEqual(t.rowKeys(), ['old:-', 'stray:-']);
		assert.strictEqual(t.service.state?.conversations.get('stray')?.prompt, 'Fix it');
	}));

	test('open sessions are matched to conversations, also after /clear', () => runWithFakedTimers({}, async () => {
		const t = setup();
		t.sessions.push(
			{ key: 'terminal:1', kind: 'terminal', state: 'idle', label: 'zsh', conversation: 'old' },
			{ key: 'c1', kind: 'claude', state: 'idle', label: 'A', conversation: 'old' },
			{ key: 'c2', kind: 'claude', state: 'idle', label: 'B' },
		);
		await t.service.load();
		assert.deepStrictEqual(t.rowKeys(), ['old:c1']);
		t.reads();
		t.fires();

		// Nothing that shows
		await t.changed();
		assert.deepStrictEqual([t.reads(), t.fires()], [[], 0]);

		// The new chat gets its conversation; `/clear` gives c1 another one
		t.sessions[2].conversation = 'second';
		t.sessions[1].conversation = 'cleared';
		await t.changed();
		assert.deepStrictEqual(t.rowKeys(), ['old:terminal:1', 'cleared:c1', 'second:c2']);
		assert.deepStrictEqual(t.reads(), [`workMap ${folder} old,cleared,second`]);

		// Read again once the user said something and once the turn ended; not after a permission
		for (const [state, reads] of [['working', 1], ['needs', 1], ['working', 0], ['doneUnseen', 1]] as const) {
			t.sessions[2].state = state;
			await t.changed(3000);
			assert.strictEqual(t.reads().length, reads, state);
		}

		// Closed chats the journal does not know stay known
		t.sessions.splice(1, 2);
		await t.changed();
		assert.deepStrictEqual(t.rowKeys(), ['old:terminal:1', 'cleared:-', 'second:-'], 'closed chats can still be found');
	}));

	test('a conversation open in two tabs is at the one in front, and stays there when another chat comes to front', () => runWithFakedTimers({}, async () => {
		const t = setup();
		t.sessions.push(...['c1', 'c2'].map(key => ({ key, kind: 'claude' as const, state: 'idle' as const, label: 'A', conversation: 'old' })), { key: 'c3', kind: 'claude', state: 'idle', label: 'B', conversation: 'other' });
		await t.service.load();
		const at: (string | undefined)[] = [t.rowKeys()?.[0]];
		for (const key of ['c2', 'c3', 'c1']) {
			t.front.key = key;
			await t.changed();
			at.push(t.rowKeys()?.[0]);
		}
		assert.deepStrictEqual(at, ['old:c1', 'old:c2', 'old:c2', 'old:c1']);
		t.sessions.shift();
		await t.changed();
		assert.strictEqual(t.rowKeys()?.[0], 'old:c2');
	}));

	test('the user\'s last words are passed on', () => runWithFakedTimers({}, async () => {
		const t = setup();
		const answer = t.host.workMap!, lastSaid = { text: 'go on', at: 5 };
		t.host.workMap = async (folder, ids) => {
			const map = await answer(folder, ids);
			return { ...map, conversations: map.conversations.map(c => ({ ...c, lastSaid })) };
		};
		await t.service.load();
		assert.deepStrictEqual(t.service.state?.conversations.get('old')?.lastSaid, lastSaid);
	}));

	test('open: the open tab, else a chat resuming the conversation', () => runWithFakedTimers({}, async () => {
		const t = setup();
		t.journal.push(line('gone'), line('outside'));
		t.gone.add('gone');
		t.sessions.push({ key: 'c1', kind: 'claude', state: 'idle', label: 'A', conversation: 'mine' }, { key: 'ext:outside', kind: 'external', state: 'idle', label: 'X', conversation: 'outside' });
		await t.service.load();
		for (const id of ['mine', 'old', 'outside', 'gone']) {
			await t.service.open(id);
		}
		assert.deepStrictEqual(t.actions, ['reveal c1', 'open old T old', 'open outside T outside']);
	}));

	test('turned off: no state and no host; on again: loaded', () => runWithFakedTimers({}, async () => {
		const t = setup(false);
		await t.service.load();
		assert.deepStrictEqual([t.reads(), t.service.state], [[], undefined]);
		await t.enable(true);
		assert.ok(t.service.state);
		t.reads();
		await t.enable(false);
		t.host.onDidChangeWorkMap.fire();
		await t.changed();
		assert.deepStrictEqual([t.reads(), t.service.state], [[], undefined]);
	}));

	test('a read that fails is said, and tried again on later changes', () => runWithFakedTimers({}, async () => {
		const t = setup();
		const answer = t.host.workMap;
		t.host.workMap = async () => { throw new Error('unreadable'); };
		await t.service.load();
		assert.deepStrictEqual([t.service.state, t.service.failed, t.fires(), t.reads().length], [undefined, true, 1, 1]);

		// Many changes, one read; failing again is no news
		await t.changed();
		await t.changed();
		await t.changed(3000);
		assert.deepStrictEqual([t.service.failed, t.fires(), t.reads().length], [true, 0, 1]);

		t.host.workMap = answer;
		await t.changed(3000);
		assert.deepStrictEqual([t.rowKeys(), t.service.failed, t.fires()], [['old:-'], false, 1]);
		t.reads();
		await t.changed(3000);
		assert.deepStrictEqual(t.reads(), []);
	}));
});
