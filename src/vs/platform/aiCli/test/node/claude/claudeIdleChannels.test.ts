/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { timeout } from '../../../../../base/common/async.js';
import { join } from '../../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { getRandomTestPath } from '../../../../../base/test/node/testUtils.js';
import { IInstantiationService } from '../../../../instantiation/common/instantiation.js';
import { IClaudeUiHost } from '../../../node/claude/services/claudeUiHost.js';
import { ChannelActivity } from '../../../node/claude/services/claude/channelActivity.js';
import { ClaudeAgentService, IClaudeAgentService } from '../../../node/claude/services/claude/ClaudeAgentService.js';
import { IClaudeSdkService } from '../../../node/claude/services/claude/ClaudeSdkService.js';
import { AsyncStream } from '../../../node/claude/services/claude/transport/index.js';
import { createClaudeUiServices } from '../../../node/claude/services/serviceRegistry.js';

/** A `claude` process: what it was started with, was told, and says */
class FakeProcess {
	readonly out = new AsyncStream<object>();
	readonly told: unknown[] = [];
	closed = false;
	constructor(readonly params: Record<string, unknown>) {
		void (async () => {
			for await (const message of params.inputStream as AsyncIterable<{ message: { content: unknown } }>) {
				this.told.push(message.message.content);
			}
		})();
	}
	readonly query = Object.assign(this.iterate(), {
		return: async () => { this.closed = true; this.out.done(); },
		setModel: async () => { },
		setPermissionMode: async () => { },
		getContextUsage: async () => ({}),
	});
	private async *iterate() {
		yield* this.out;
	}
	async says(...messages: object[]): Promise<void> {
		for (const message of messages) {
			this.out.enqueue(message);
		}
		await timeout(0);
	}
}

suite('AiCli Claude idle chats', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	let root: string;
	let cwd: string;
	let oldConfigDir: string | undefined;
	let instantiation: IInstantiationService;
	let agent: ClaudeAgentService;
	let settings: Record<string, unknown>;
	let processes: FakeProcess[];
	let sent: { type: string; channelId?: string; error?: string }[];
	let receive: (message: object) => void;

	setup(async () => {
		root = getRandomTestPath(await fs.realpath(tmpdir()), 'vsctests', 'aicli-claude-idle');
		cwd = join(root, 'project');
		await fs.mkdir(cwd, { recursive: true });
		oldConfigDir = process.env.CLAUDE_CONFIG_DIR;
		process.env.CLAUDE_CONFIG_DIR = join(root, 'config');
		// Idle after 0.6 ms: at once, for a test
		settings = { 'aiCli.claude.closeIdleAfterMinutes': 0.00001 };
		instantiation = createClaudeUiServices({
			_serviceBrand: undefined, env: {}, appOut: '', workspaceFolders: [], onDidChangeWorkspaceFolders: () => ({ dispose() { } }),
			ui: async () => undefined as never, log: () => { }, getSetting: key => settings[key]
		} as IClaudeUiHost);
		const services = instantiation.invokeFunction(accessor => ({ agent: accessor.get(IClaudeAgentService), sdk: accessor.get(IClaudeSdkService) }));
		agent = services.agent as ClaudeAgentService;
		processes = [];
		services.sdk.query = async params => {
			const started = new FakeProcess(params as unknown as Record<string, unknown>);
			processes.push(started);
			return started.query as never;
		};
		sent = [];
		agent.setTransport({ send: (message: never) => sent.push(message), onMessage: (callback: never) => { receive = callback; } } as never);
		void agent.start();
	});

	teardown(async () => {
		await agent.shutdown();
		(instantiation as unknown as { dispose(): void }).dispose();
		if (oldConfigDir === undefined) {
			delete process.env.CLAUDE_CONFIG_DIR;
		} else {
			process.env.CLAUDE_CONFIG_DIR = oldConfigDir;
		}
		await fs.rm(root, { recursive: true, force: true });
	});

	/** Every transcript has the definitions of the tools */
	const TOOLS = '{"tools":[{"name":"CronCreate","description":"d"},{"name":"ScheduleWakeup","description":"d"}]}\n';
	async function saved(id: string, text = TOOLS, folder = cwd): Promise<void> {
		const dir = join(root, 'config', 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'));
		await fs.mkdir(dir, { recursive: true });
		await fs.writeFile(join(dir, `${id}.jsonl`), text);
	}
	async function idle(): Promise<void> {
		await timeout(5);
		await agent.parkIdleChannels();
	}
	async function prompt(content: string): Promise<void> {
		receive({ type: 'io_message', channelId: 'c', message: { type: 'user', message: { role: 'user', content } }, done: false });
		await timeout(20);
	}
	const turn = (id: string) => [{ type: 'system', subtype: 'init', cwd, model: 'm-default', permissionMode: 'plan' }, { type: 'result', session_id: id }];
	const started = (process: FakeProcess) => ['resume', 'model', 'permissionMode', 'effort', 'resumeSessionAt', 'forkSession'].map(key => process.params[key]);

	test('an idle chat gives up its process and comes back with its conversation, model, mode and effort', async () => {
		await agent.launchClaude('c', null, cwd, null, undefined, null, 'high');
		await prompt('one');
		await idle();
		assert.strictEqual(processes[0].closed, false, 'a turn runs');
		await saved('s1');
		await processes[0].says(...turn('s1'));
		await idle();
		assert.strictEqual(processes[0].closed, true);
		assert.deepStrictEqual(sent.filter(message => message.type === 'close_channel'), [], 'the page is not told: the chat is still there');

		await agent.setPermissionMode('c', 'acceptEdits');
		assert.strictEqual(processes.length, 1, 'a mode does not need the process');
		await prompt('two');
		await prompt('three');
		assert.deepStrictEqual(processes.length, 2);
		assert.deepStrictEqual(started(processes[1]), ['s1', 'm-default', 'acceptEdits', 'high', undefined, false]);
		assert.deepStrictEqual(processes[1].told, ['two', 'three']);
	});

	test('a request that needs the process starts it once; others do not', async () => {
		await agent.launchClaude('c', null, cwd, 'm', 'default', null);
		await idle();
		assert.strictEqual(processes[0].closed, true, 'nothing was said yet: nothing to lose');
		const ask = (type: string) => agent.processRequest({ type: 'request', requestId: type, channelId: 'c', request: { type } } as never, new AbortController().signal);
		await ask('get_permissions').catch(() => { });
		assert.strictEqual(processes.length, 1);
		await Promise.all([ask('get_context_usage'), ask('get_context_usage')]);
		assert.strictEqual(processes.length, 2);
		assert.deepStrictEqual(started(processes[1]), [null, 'm', 'default', undefined, undefined, false]);
	});

	test('a fork without a turn forks again, and one with a turn does not', async () => {
		await saved('s1');
		await saved('s2');
		await agent.launchClaude('c', 's1', cwd, 'm', 'default', null, null, [], 'at', true);
		await processes[0].says({ type: 'system', subtype: 'hook_started', session_id: 's2' });
		await idle();
		await prompt('one');
		assert.deepStrictEqual(started(processes[1]).slice(0, 1).concat(started(processes[1]).slice(4)), ['s1', 'at', true]);
		await processes[1].says(...turn('s2'));
		await idle();
		await prompt('two');
		assert.deepStrictEqual(started(processes[2]).slice(0, 1).concat(started(processes[2]).slice(4)), ['s2', undefined, false]);
	});

	test('what cannot be brought back keeps its process', async () => {
		settings['aiCli.claude.closeIdleAfterMinutes'] = 0;
		await agent.launchClaude('c', null, cwd, 'm', 'default', null);
		await idle();
		assert.strictEqual(processes[0].closed, false, 'the setting is off');
		settings['aiCli.claude.closeIdleAfterMinutes'] = 0.00001;

		await processes[0].says(...turn('unsaved'));
		await idle();
		assert.strictEqual(processes[0].closed, false, 'no transcript');
		await saved('elsewhere', '{}\n', join(root, 'worktree'));
		await processes[0].says(...turn('elsewhere'));
		await idle();
		assert.strictEqual(processes[0].closed, false, 'stored under another folder');
		await saved('scheduled', '{"content":[{"type":"tool_use","name":"CronCreate","input":{}}]}\n');
		await processes[0].says(...turn('scheduled'));
		await idle();
		assert.strictEqual(processes[0].closed, false, 'has a schedule');
	});

	test('closing the tab of a chat without a process forgets it', async () => {
		await agent.launchClaude('c', null, cwd, 'm', 'default', null);
		await idle();
		agent.closeChannel('c', false);
		await prompt('late');
		assert.strictEqual(processes.length, 1);
		// and the loop still serves the others
		await agent.launchClaude('c', null, cwd, 'm', 'default', null);
		await prompt('again');
		assert.deepStrictEqual(processes[1].told, ['again']);
	});

	test('activity: turns, questions, background tasks and schedules', async () => {
		let now = 0;
		const make = () => new ChannelActivity(() => now);
		const activity = make();
		const idleNow = () => { now += 100; return activity.idleFor(100); };
		assert.strictEqual(activity.idleFor(100), false);
		assert.strictEqual(idleNow(), true);
		activity.received({ type: 'system', subtype: 'task_started', task_id: 't' });
		activity.received({ type: 'result' });
		assert.strictEqual(idleNow(), false);
		activity.received({ type: 'assistant', parent_tool_use_id: 'p', message: { content: [] } });
		activity.received({ type: 'system', subtype: 'task_updated', task_id: 't', patch: { status: 'completed' } });
		assert.strictEqual(idleNow(), true);
		activity.received({ type: 'system', subtype: 'background_tasks_changed', tasks: [{ task_id: 'a' }] });
		assert.strictEqual(idleNow(), false);
		activity.received({ type: 'system', subtype: 'background_tasks_changed', tasks: [] });
		assert.strictEqual(idleNow(), true);
		let answer!: () => void;
		const asked = activity.during(() => new Promise<void>(resolve => answer = resolve));
		assert.strictEqual(idleNow(), false);
		answer();
		await asked;
		assert.strictEqual(idleNow(), true);

		for (const keep of [
			(kept: ChannelActivity) => kept.prompted({ message: { content: [{ type: 'text', text: '/loop 5m x' }] } }),
			(kept: ChannelActivity) => kept.received({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'ScheduleWakeup' }] } }),
		]) {
			const kept = make();
			keep(kept);
			kept.received({ type: 'result' });
			now += 1000;
			assert.strictEqual(kept.idleFor(100), false);
		}
	});
});
