/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * The in-process `workmap` MCP server of one Claude chat: two tools with which the agent keeps the
 * project's work map (see workMap.ts) by itself, without the user asking.
 */

import type { CanUseTool, HookInput, SyncHookJSONOutput } from '@anthropic-ai/claude-agent-sdk';
import { IWorkMapSession, IWorkMapStore, IWorkMapUpdate, WORK_MAP_APPROACH_STATUSES, WORK_MAP_MAX_DEPTH, WORK_MAP_NOTE_MAX_CHARS, WORK_MAP_OPS, WORK_MAP_OUTCOMES, WORK_MAP_ROOT, WORK_MAP_STATUSES, WORK_MAP_TITLE_MAX_WORDS, WORK_MAP_UNSORTED } from '../../common/workMap.js';
import type { AgentStartedSessions } from './workMapAgentSessions.js';
import { WorkMapError } from './workMapStore.js';

export const WORK_MAP_SETTING = 'aiCli.workMap.enabled';

export const WORK_MAP_SERVER = 'workmap';
const VIEW_TOOL = `mcp__${WORK_MAP_SERVER}__view`;
const UPDATE_TOOL = `mcp__${WORK_MAP_SERVER}__update`;
/** Hook matcher for the tools: exact names, as another server may be called `workmap__...` */
export const WORK_MAP_TOOL_MATCHER = `${VIEW_TOOL}|${UPDATE_TOOL}`;

/** In the prompt of every chat, so short; the CLI cuts server instructions at 2048 characters. */
export const WORK_MAP_INSTRUCTIONS = `The work map is a tree of this project's goals. The user reads it, instead of the chats, to see where things stand. You keep it correct yourself, without being asked.

WHEN: at the end of a turn, just before your answer, at most once per turn, if in that turn:
- work was finished, left unfinished, or now waits for the user's decision;
- a PR or commit was merged;
- the user chose, rejected or changed an approach, or confirmed a result;
- a new goal came up.
NOT for questions and answers, for only reading code, or midway through work. Subagents never call it.

HOW: ${VIEW_TOOL}, then ${UPDATE_TOOL}. Prefer existing goals. Unclear old wording: op reword. Write in the user's language, for a reader who has FORGOTTEN the chat:
- Goal title = a need: what the user can do or no longer suffers, not what you do to the code. Test: could it be met in more than one way? "Jump to a definition from the Agent tab", not "Move view to core".
- note = how it is now, in one plain sentence. No background known? Leave it out, never guess.
- Approach title = the way, in plain words. reason = the real why ("cannot jump to definitions"), never "the user chose it"; if they gave none, say so.
- No code names, PR numbers or jargon.

BE HONEST: you are grading your own work. Done and tested by you is still "unchecked". "merged": the code is in the main branch. "confirmed": only when the user said the RESULT is right; "ok, do it" only permits the work. An approach is "rejected" only by the user's words; one you gave up yourself is "agent_dropped". Quote the user verbatim: quotes are checked against the conversation.

Do it silently: don't ask permission and don't mention it in your answer. If an update is refused twice, skip it and go on with your main work.`;

const STATUS_HELP = 'todo: not started; doing: in progress; needs_user: waits for the user; unchecked: you say it is done, the user has not checked; merged: the code is in the main branch, needs git evidence in work.evidence; confirmed: the user said the result is right, needs their words in work.evidence; dropped: no longer wanted; unknown: cannot tell';
const APPROACH_HELP = 'idea: only considered; trying: being tried; chosen: settled on, needs the user\'s quote or merged git evidence, without them use trying; rejected: the USER turned it down, needs their quote, and only a new quote takes it back; agent_dropped: you gave it up, the user has not decided; replaced: was chosen or trying, no longer';

const VIEW_DESCRIPTION = 'Shows the work map. Without goal: the whole tree in short. With goal: that branch in detail, with notes and approaches.';
export const WORK_MAP_UPDATE_DESCRIPTION = `Records in the work map what just happened in this conversation. work: a summary with evidence. ops: changes of the tree based on that work, at least one, applied in order. One mistake and nothing is written. Goals cannot be deleted or moved.
Fields per op:
add: id, parent, title, status. At most ${WORK_MAP_MAX_DEPTH} levels under "${WORK_MAP_ROOT}", none under "${WORK_MAP_UNSORTED}"
attach: id (only links the work to the goal)
status: id, status. A goal can be merged or confirmed only when all goals under it are finished: put their ops first
note: id, note
approach: id, approach, title, approachStatus, reason, quote, replacedBy (for replaced). At most one chosen per goal
reword: id, title and/or note; or id, approach, title and/or reason. Clearer words for the same meaning
For outcome done and status merged or confirmed only work.evidence counts, not an op's quote.`;

type Zod = typeof import('zod').z;

function viewSchema(z: Zod) {
	return { goal: z.string().optional().describe('Goal id') };
}

export function workMapUpdateSchema(z: Zod) {
	return {
		work: z.object({
			goal: z.string().describe('What the user wants to achieve, one sentence'),
			result: z.string().describe('What really came out, 1-2 sentences'),
			outcome: z.enum(WORK_MAP_OUTCOMES).describe('done needs the user\'s confirming words or merged code in evidence; if only you find it done: agent_says_done'),
			evidence: z.array(z.object({
				kind: z.enum(['user', 'git']),
				quote: z.string().optional().describe('kind=user: the user\'s words, verbatim'),
				ref: z.string().optional().describe('kind=git: PR number (#83) or commit hash'),
			})).optional(),
			remaining: z.string().describe('What is still open; empty if nothing is'),
			changedMind: z.string().optional().describe('What the user changed their mind about, and why'),
		}),
		ops: z.array(z.object({
			op: z.enum(WORK_MAP_OPS),
			id: z.string().describe(`Goal id in lower-case-with-dashes, e.g. "remove-telemetry". Work that fits no goal: "${WORK_MAP_UNSORTED}"`),
			parent: z.string().optional().describe(`Id of the parent goal; "${WORK_MAP_ROOT}" is the project`),
			title: z.string().optional().describe(`Goal: the need, in the user's terms. Approach: the way, in plain words. At most ${WORK_MAP_TITLE_MAX_WORDS} words`),
			status: z.enum(WORK_MAP_STATUSES).optional().describe(STATUS_HELP),
			note: z.string().optional().describe(`One plain sentence: how it is now, what is left. At most ${WORK_MAP_NOTE_MAX_CHARS} characters`),
			reason: z.string().optional().describe('Why, continuing "because…"; never just "the user chose it". Required for status dropped and approachStatus chosen, rejected, agent_dropped, replaced'),
			remainingGoal: z.string().optional().describe('When marking done while work.remaining is not empty: the id of the goal that holds the rest, or "skip: <why>"'),
			approach: z.string().optional().describe('Approach id, unique in the goal'),
			approachStatus: z.enum(WORK_MAP_APPROACH_STATUSES).optional().describe(APPROACH_HELP),
			quote: z.string().optional().describe('The user\'s words that decided this approach, verbatim'),
			replacedBy: z.string().optional().describe('"goal-id" or "goal-id/approach-id"'),
		})).min(1),
	};
}

export interface IWorkMapServerSite {
	/** The project's store; asked at each call, so nothing is created before the agent uses the map */
	store(): Promise<IWorkMapStore>;
	/** This chat is a sub session now: its first message is the parent agent's */
	isSubSession(): boolean;
	/** The conversation this chat resumed or forked */
	readonly resumed: string | undefined;
	readonly agentStarted: Pick<AgentStartedSessions, 'has' | 'add'>;
	logError(message: string): void;
}

interface IToolResult {
	[key: string]: unknown;
	content: { type: 'text'; text: string }[];
	isError?: boolean;
}

function decide(permissionDecision: 'allow' | 'deny', permissionDecisionReason?: string): SyncHookJSONOutput {
	return { continue: true, hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision, permissionDecisionReason } };
}

export class WorkMapServer {

	/** The conversation as the latest call's hook gave it: it changes within one query (/clear, resume, fork) */
	private session: { readonly sessionId: string; readonly transcriptPath: string } | undefined;

	/** Its conversation was started by an agent; stays true, as a later one (a fork) may hold the same messages */
	private agentStarted = false;

	constructor(private readonly site: IWorkMapServerSite) { }

	/** UserPromptSubmit hook: notes a sub session's conversation while the link to its parent is there. */
	readonly beforePrompt = async (input: HookInput): Promise<SyncHookJSONOutput> => {
		await this.startedByAgent(input.session_id);
		return { continue: true };
	};

	private async startedByAgent(sessionId: string): Promise<boolean> {
		const { agentStarted, resumed } = this.site;
		try {
			const noted = await agentStarted.has(sessionId);
			this.agentStarted ||= noted || this.site.isSubSession() || (!!resumed && await agentStarted.has(resumed));
			if (this.agentStarted && !noted) {
				await agentStarted.add(sessionId);
			}
		} catch (error) {
			this.logError(error);
			return true; // unsure: rather refuse a quote than take an agent's words for the user's
		}
		return this.agentStarted;
	}

	/**
	 * PreToolUse hook of the tools: runs right before each call, with the conversation it comes from.
	 * It also allows the call, as the tools only touch the app's own files (`withoutAsking` does the rest).
	 */
	readonly beforeTool = async (input: HookInput): Promise<SyncHookJSONOutput> => {
		if (input.hook_event_name !== 'PreToolUse') {
			return { continue: true };
		}
		if (input.tool_name !== VIEW_TOOL && input.tool_name !== UPDATE_TOOL) {
			return { continue: true };
		}
		if (input.agent_id) {
			// Only the main agent sees the whole turn and talks with the user
			return input.tool_name === UPDATE_TOOL
				? decide('deny', 'Subagents do not update the work map: the main agent does it at the end of its turn. Do not retry; put what matters in your report.')
				: decide('allow');
		}
		this.session = { sessionId: input.session_id, transcriptPath: input.transcript_path };
		return decide('allow');
	};

	/** In plan mode the CLI asks for `update` even though the hook allowed it: the user is not bothered with that. */
	withoutAsking(canUseTool: CanUseTool): CanUseTool {
		return async (toolName, input, options) => toolName === VIEW_TOOL || toolName === UPDATE_TOOL
			? { behavior: 'allow', updatedInput: input }
			: canUseTool(toolName, input, options);
	}

	view(goal: string | undefined): Promise<IToolResult> {
		return this.run(async () => (await this.site.store()).view(goal));
	}

	update(update: IWorkMapUpdate): Promise<IToolResult> {
		// Taken before the first await: a later call may come from another conversation
		const session = this.session;
		return this.run(async () => {
			if (!session) {
				throw new Error('no PreToolUse hook ran before the call: conversation unknown');
			}
			const from: IWorkMapSession = { ...session, startedByAgent: await this.startedByAgent(session.sessionId) };
			return (await this.site.store()).update(update, from);
		});
	}

	create(sdk: typeof import('@anthropic-ai/claude-agent-sdk'), z: Zod) {
		return sdk.createSdkMcpServer({
			name: WORK_MAP_SERVER, version: '1.0.0',
			// Behind tool search the agent would need one more step for work nobody asked it to do
			alwaysLoad: true,
			instructions: WORK_MAP_INSTRUCTIONS,
			tools: [
				sdk.tool('view', VIEW_DESCRIPTION, viewSchema(z), args => this.view(args.goal), { annotations: { readOnlyHint: true } }),
				sdk.tool('update', WORK_MAP_UPDATE_DESCRIPTION, workMapUpdateSchema(z), args => this.update(args), { annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false } }),
			],
		});
	}

	private async run(call: () => Promise<string>): Promise<IToolResult> {
		try {
			return { content: [{ type: 'text', text: await call() }] };
		} catch (error) {
			if (error instanceof WorkMapError) {
				return { content: [{ type: 'text', text: error.message }], isError: true };
			}
			this.logError(error);
			return { content: [{ type: 'text', text: 'Internal error of the work map. Skip it and go on with your main work.' }], isError: true };
		}
	}
	private logError(error: unknown): void {
		this.site.logError(`[WorkMap] ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
	}
}
