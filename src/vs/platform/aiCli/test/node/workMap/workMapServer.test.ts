/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import type { HookInput, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { z } from 'zod';
import { Event } from '../../../../../base/common/event.js';
import { join } from '../../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { getRandomTestPath } from '../../../../../base/test/node/testUtils.js';
import { CLAUDE_UI_SETTINGS } from '../../../common/aiCliHost.js';
import { IWorkMapSession, IWorkMapStore, IWorkMapSubGoal, IWorkMapUpdate } from '../../../common/workMap.js';
import { IClaudeSdkService, SdkQueryParams, SubSessionHost } from '../../../node/claude/services/claude/ClaudeSdkService.js';
import { AsyncStream } from '../../../node/claude/services/claude/transport/index.js';
import { IClaudeUiHost } from '../../../node/claude/services/claudeUiHost.js';
import { createClaudeUiServices } from '../../../node/claude/services/serviceRegistry.js';
import { WORK_MAP_INSTRUCTIONS, WORK_MAP_SETTING, WORK_MAP_TOOL_MATCHER, WORK_MAP_UPDATE_DESCRIPTION, IWorkMapServerSite, WorkMapServer, workMapUpdateSchema } from '../../../node/workMap/workMapServer.js';
import { WorkMapHistory } from '../../../node/workMap/workMapHistory.js';
import { AgentStartedSessions } from '../../../node/workMap/workMapAgentSessions.js';
import { WorkMapError } from '../../../node/workMap/workMapStore.js';

const UPDATE: IWorkMapUpdate = {
	work: { goal: 'Ship it', result: 'Shipped', outcome: 'agent_says_done', remaining: '' },
	ops: [{ op: 'status', id: 'ship', status: 'unchecked' }],
};

function preToolUse(tool: string, sessionId: string, agentId?: string): HookInput {
	return {
		hook_event_name: 'PreToolUse', tool_name: `mcp__workmap__${tool}`, tool_input: {}, tool_use_id: 't1',
		session_id: sessionId, transcript_path: `/logs/${sessionId}.jsonl`, cwd: '/p', agent_id: agentId,
	};
}

function userPrompt(sessionId: string): HookInput {
	return { hook_event_name: 'UserPromptSubmit', prompt: 'go', session_id: sessionId, transcript_path: `/logs/${sessionId}.jsonl`, cwd: '/p' };
}

suite('AiCli work map server', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	function createServer(store: Partial<IWorkMapStore> = {}, isSubSession = false, noted = new Set<string>(), resumed?: string, history: IWorkMapServerSite['history'] = new WorkMapHistory('/none', () => '/none'), goals: IWorkMapSubGoal[] = []) {
		const updates: { update: IWorkMapUpdate; session: IWorkMapSession }[] = [];
		const errors: string[] = [];
		const fake: IWorkMapStore = {
			view: async goal => `view ${goal ?? 'all'}`,
			update: async (update, session) => { updates.push({ update, session }); return 'written'; },
			snapshot: async () => ({ goals: [], journal: [] }),
			...store,
		};
		const server = new WorkMapServer({ store: async () => fake, isSubSession: () => isSubSession, takeGoal: () => goals.shift(), resumed, agentStarted: { has: async id => noted.has(id), add: async id => { noted.add(id); } }, history, logError: message => errors.push(message) });
		const hook = async (input: HookInput) => {
			const output = (await server.beforeTool(input)).hookSpecificOutput;
			return output?.hookEventName === 'PreToolUse' ? { decision: output.permissionDecision, reason: output.permissionDecisionReason } : {};
		};
		return { server, hook, updates, errors };
	}

	test('view and update reach the store, update with the conversation of the call', async () => {
		const { server, hook, updates } = createServer(undefined, true);
		assert.deepStrictEqual(await server.view(undefined), { content: [{ type: 'text', text: 'view all' }] });
		assert.deepStrictEqual(await server.view('ship'), { content: [{ type: 'text', text: 'view ship' }] });

		assert.strictEqual((await hook(preToolUse('update', 's1'))).decision, 'allow');
		assert.deepStrictEqual(await server.update(UPDATE), { content: [{ type: 'text', text: 'written' }] });
		assert.deepStrictEqual(updates, [{ update: UPDATE, session: { sessionId: 's1', transcriptPath: '/logs/s1.jsonl', startedByAgent: true } }]);
	});

	test('after /clear an update belongs to the new conversation', async () => {
		const { server, hook, updates } = createServer();
		await hook(preToolUse('update', 's1'));
		await server.update(UPDATE);
		await hook(preToolUse('view', 's2'));
		await hook(preToolUse('update', 's2'));
		await server.update(UPDATE);
		assert.deepStrictEqual(updates.map(u => u.session.sessionId), ['s1', 's2']);
		assert.strictEqual(updates[1].session.transcriptPath, '/logs/s2.jsonl');
	});

	test('a subagent may view, but its update is refused', async () => {
		const { server, hook, updates } = createServer();
		assert.strictEqual((await hook(preToolUse('view', 's1', 'agent-1'))).decision, 'allow');
		const answer = await hook(preToolUse('update', 's1', 'agent-1'));
		assert.strictEqual(answer.decision, 'deny');
		assert.match(answer.reason ?? '', /Subagents do not update the work map/);
		// Nor does it leave a conversation behind for a call without one
		assert.strictEqual((await server.update(UPDATE)).isError, true);
		assert.deepStrictEqual(updates, []);
	});

	test('the user is asked for other tools only', async () => {
		const { server } = createServer();
		const asked: string[] = [];
		const canUseTool = server.withoutAsking(async name => { asked.push(name); return { behavior: 'deny', message: 'no' }; });
		const options = { signal: new AbortController().signal, toolUseID: 't1', requestId: 'r1' };
		assert.deepStrictEqual(await canUseTool('mcp__workmap__update', { a: 1 }, options), { behavior: 'allow', updatedInput: { a: 1 } });
		assert.deepStrictEqual(await canUseTool('Bash', {}, options), { behavior: 'deny', message: 'no' });
		assert.deepStrictEqual(await canUseTool('mcp__workmap__evil__update', {}, options), { behavior: 'deny', message: 'no' });
		assert.deepStrictEqual(asked, ['Bash', 'mcp__workmap__evil__update']);
	});

	test('a server with a similar name gets no permission from the hook', async () => {
		const { hook } = createServer();
		assert.deepStrictEqual(await hook(preToolUse('evil__update', 's1')), {});
		assert.deepStrictEqual(WORK_MAP_TOOL_MATCHER.split('|'), ['mcp__workmap__view', 'mcp__workmap__update', 'mcp__workmap_history__list', 'mcp__workmap_history__read', 'mcp__workmap_history__record']);
	});

	test('a conversation an agent started stays one without its parent, reopened or forked', async () => {
		const noted = new Set<string>();
		await createServer(undefined, true, noted).server.beforePrompt(userPrompt('s1'));
		const startedByAgent = async (sessionId: string, resumed?: string) => {
			const { server, hook, updates } = createServer(undefined, false, noted, resumed);
			await hook(preToolUse('update', sessionId));
			await server.update(UPDATE);
			return updates[0].session.startedByAgent;
		};
		assert.strictEqual(await startedByAgent('s1', 's1'), true);
		assert.strictEqual(await startedByAgent('s2', 's1'), true);
		assert.strictEqual(await startedByAgent('s3'), false);
		assert.deepStrictEqual([...noted], ['s1', 's2']);
	});

	test('a sub session gets a goal of its own under its parent\'s, and is put there at its first prompt', async () => {
		const goal = { id: 'part', parent: 'ship', title: 'A part', intent: 'Have the part' };
		const parent = createServer();
		await parent.server.beforePrompt(userPrompt('main'));
		assert.strictEqual(await parent.server.startSubGoal(goal), undefined);
		assert.deepStrictEqual(parent.updates.map(u => [u.session.sessionId, u.update.ops]), [['main', [{ op: 'attach', id: 'ship' }, { op: 'add', id: 'part', parent: 'ship', title: 'A part', status: 'doing' }]]]);
		// What the user wants, not the title of the goal, which names the problem
		assert.deepStrictEqual(parent.updates[0].update.work, { goal: 'Have the part', result: '', outcome: 'unfinished', remaining: '' });

		const child = createServer(undefined, true, undefined, undefined, undefined, [goal]);
		const output = (await child.server.beforePrompt(userPrompt('sub'))).hookSpecificOutput;
		assert.match(output?.hookEventName === 'UserPromptSubmit' && output.additionalContext || '', /"part" \(A part\)/);
		assert.deepStrictEqual(await child.server.beforePrompt(userPrompt('sub')), { continue: true });
		assert.deepStrictEqual(child.updates.map(u => [u.session.sessionId, u.update.ops]), [['sub', [{ op: 'attach', id: 'part' }]]]);

		// Started again for a goal that is there
		const again = createServer({ snapshot: async () => ({ goals: [{ id: 'part', parent: 'ship', title: 'A part', status: 'merged', note: '', approaches: [], lines: [] }], journal: [] }) });
		await again.server.beforePrompt(userPrompt('main'));
		await again.server.startSubGoal(goal);
		assert.deepStrictEqual(again.updates[0].update.ops, [{ op: 'attach', id: 'ship' }, { op: 'status', id: 'part', status: 'doing' }]);

		// The agent corrects what the rules refuse; any other error does not keep the work from starting
		const refusing = createServer({ update: async () => { throw new WorkMapError('no parent'); } });
		await refusing.server.beforePrompt(userPrompt('main'));
		assert.strictEqual(await refusing.server.startSubGoal(goal), 'no parent');
		const failing = createServer({ update: async () => { throw new Error('EACCES'); } });
		await failing.server.beforePrompt(userPrompt('main'));
		assert.deepStrictEqual([await failing.server.startSubGoal(goal), failing.errors.length], [undefined, 1]);
	});

	test('old conversations: listed without those on the map, recorded as themselves with their date', async () => {
		const asked: string[][] = [];
		const { server, hook, updates } = createServer({ snapshot: async () => ({ goals: [], journal: [{ ...UPDATE.work, line: 1, at: '', sessionId: 'done' }] }) }, false, new Set(['old']), undefined, {
			list: async except => { asked.push([...except]); return 'old  2026-12-01  Title'; },
			read: async (id, part, byAgent) => `${id} ${part} ${byAgent}`,
			find: async sessionId => ({ sessionId, file: `/logs/${sessionId}.jsonl`, lastActivityAt: Date.UTC(2026, 11, 1), canResume: true }),
		});
		const call = (tool: string, agent?: string) => hook({ ...preToolUse('x', 'now', agent), tool_name: `mcp__workmap_history__${tool}` } as HookInput);
		assert.strictEqual((await call('list')).decision, 'allow');
		assert.match((await server.listHistory()).content[0].text, /^old {2}2026-12-01 {2}Title\n\nHow to/);
		assert.deepStrictEqual(asked, [['done', 'now']]);
		assert.strictEqual((await server.readHistory('old', undefined)).content[0].text, 'old 1 true');
		await server.record('old', UPDATE);
		assert.deepStrictEqual(updates, [{ update: UPDATE, session: { sessionId: 'old', transcriptPath: '/logs/old.jsonl', startedByAgent: true, at: '2026-12-01T00:00:00.000Z' } }]);
		assert.deepStrictEqual([(await call('read', 'a1')).decision, (await call('record', 'a1')).decision], ['allow', 'deny']);
	});

	test('a refusal is told to the agent; another error is only logged', async () => {
		const refusing = createServer({ view: async () => { throw new WorkMapError('no goal "x"'); } });
		assert.deepStrictEqual(await refusing.server.view('x'), { content: [{ type: 'text', text: 'no goal "x"' }], isError: true });
		assert.deepStrictEqual(refusing.errors, []);

		const failing = createServer({ view: async () => { throw new Error('EACCES /secret/path'); } });
		const result = await failing.server.view(undefined);
		assert.strictEqual(result.isError, true);
		assert.match(result.content[0].text, /^Internal error/);
		assert.strictEqual(failing.errors.length, 1);
		assert.match(failing.errors[0], /EACCES/);
	});

	test('the instructions and the tool description fit what the CLI keeps, and tell the store\'s rules', () => {
		assert.ok(WORK_MAP_INSTRUCTIONS.length <= 2048, `${WORK_MAP_INSTRUCTIONS.length}`);
		assert.ok(WORK_MAP_UPDATE_DESCRIPTION.length <= 2048, `${WORK_MAP_UPDATE_DESCRIPTION.length}`);
		for (const rule of [/At most 3 levels under "root", none under "unsorted"/, /put their ops first/, /only work\.evidence counts/]) {
			assert.match(WORK_MAP_UPDATE_DESCRIPTION, rule);
		}
		const { approachStatus } = workMapUpdateSchema(z).ops.element.shape;
		assert.match(approachStatus.description ?? '', /chosen: [^;]*without them use trying; rejected: [^;]*only a new quote takes it back/);
	});

	/** Runs queries of the real service in a home of their own, with `cli` (JS source) for the CLI. */
	async function withService(cli: string, run: (home: string, start: (settings: Record<string, unknown>, params: Partial<SdkQueryParams>, subSession?: boolean) => Promise<void>) => Promise<void>): Promise<void> {
		const home = getRandomTestPath(await fs.realpath(tmpdir()), 'vsctests', 'aicli-workmap-home');
		await fs.mkdir(home, { recursive: true });
		const oldHome = process.env.HOME;
		process.env.HOME = home;
		const cliPath = join(home, 'cli.js');
		await fs.writeFile(cliPath, `const write = value => require('fs').writeFileSync(${JSON.stringify(join(home, 'seen.json'))}, JSON.stringify(value));\n${cli}`, { mode: 0o755 });
		try {
			await run(home, async (settings, params, subSession) => {
				const host: IClaudeUiHost = {
					_serviceBrand: undefined, env: {}, workspaceFolders: [], onDidChangeWorkspaceFolders: Event.None, appOut: '',
					ui: async () => undefined as never, log: () => { },
					getSetting: <T>(key: string) => ({ 'aiCli.claude.cliPath': cliPath, ...settings } as Record<string, unknown>)[key] as T | undefined,
				};
				const instantiation = createClaudeUiServices(host);
				try {
					const sdk = instantiation.invokeFunction(accessor => accessor.get(IClaudeSdkService));
					if (subSession) {
						sdk.setSubSessions({ isSubSession: () => true, takeGoal: () => undefined, promptNote: () => undefined } as Partial<SubSessionHost> as SubSessionHost);
					}
					const query = await sdk.query({ inputStream: new AsyncStream<SDKUserMessage>(), resume: null, canUseTool: async () => ({ behavior: 'deny', message: '' }), model: null, cwd: home, ...params });
					try {
						for await (const _message of query) { /* none comes */ }
					} catch { /* the stand-in ends without a result */ }
				} finally {
					instantiation.dispose();
				}
			});
		} finally {
			process.env.HOME = oldHome;
			await fs.rm(home, { recursive: true, force: true });
		}
	}

	test('chats get the server and its hook, unless the setting is off or it is no chat', async () => {
		assert.ok(CLAUDE_UI_SETTINGS.includes(WORK_MAP_SETTING));
		// Writes down the SDK's first request
		await withService(`process.stdin.once('data', d => { write(JSON.parse(String(d).split('\\n')[0])); process.exit(0); });`, async (home, start) => {
			const seen = async (settings: Record<string, unknown>, channelId: string | undefined) => {
				await start(settings, { channelId });
				const { request } = JSON.parse(await fs.readFile(join(home, 'seen.json'), 'utf8')) as { request: { sdkMcpServers?: string[]; hooks: { PreToolUse: { matcher: string }[] } } };
				return { servers: request.sdkMcpServers ?? [], hook: request.hooks.PreToolUse.some(h => h.matcher === WORK_MAP_TOOL_MATCHER) };
			};
			assert.deepStrictEqual(await seen({}, 'c1'), { servers: ['workmap', 'workmap_history'], hook: true });
			assert.deepStrictEqual(await seen({ [WORK_MAP_SETTING]: false }, 'c1'), { servers: [], hook: false });
			assert.deepStrictEqual(await seen({}, undefined), { servers: [], hook: false });
			// Nothing is stored before the agent uses the map
			assert.ok(!(await fs.readdir(home)).some(name => name.startsWith('.tbltb')));
		});
	});

	test('the service answers for the tools itself, asks for others, and notes a sub session at its prompt', async () => {
		assert.ok(CLAUDE_UI_SETTINGS.includes(WORK_MAP_SETTING));
		// Asks for two permissions and runs the prompt hooks, as the CLI does; writes down the answers
		await withService(`
			const send = (id, request) => process.stdout.write(JSON.stringify({ type: 'control_request', request_id: id, request }) + '\\n');
			const answers = {}; let open = 0;
			const ask = (id, request) => { open++; send(id, request); };
			require('readline').createInterface({ input: process.stdin }).on('line', line => {
				const m = JSON.parse(line);
				if (m.request?.subtype === 'initialize') {
					process.stdout.write(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: {} } }) + '\\n');
					for (const name of ['mcp__workmap__update', 'Bash']) { ask(name, { subtype: 'can_use_tool', tool_name: name, input: {}, tool_use_id: name }); }
					for (const id of m.request.hooks.UserPromptSubmit.flatMap(h => h.hookCallbackIds)) {
						ask(id, { subtype: 'hook_callback', callback_id: id, input: { hook_event_name: 'UserPromptSubmit', prompt: 'go', session_id: 's1', transcript_path: '/s1.jsonl', cwd: '/' } });
					}
				} else if (m.type === 'control_response') {
					answers[m.response.request_id] = m.response.response?.behavior;
					if (!--open) { write(answers); process.exit(0); }
				}
			});`, async (home, start) => {
			await start({}, { channelId: 'c1' }, true);
			const answers = JSON.parse(await fs.readFile(join(home, 'seen.json'), 'utf8')) as Record<string, string>;
			assert.deepStrictEqual([answers.mcp__workmap__update, answers.Bash], ['allow', 'deny']);
			// A new instance: what a restarted app sees
			const sessions = new AgentStartedSessions();
			assert.deepStrictEqual([await sessions.has('s1'), await sessions.has('s2')], [true, false]);
		});
	});
});
