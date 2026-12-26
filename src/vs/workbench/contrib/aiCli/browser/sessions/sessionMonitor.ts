/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { RunOnceScheduler } from '../../../../../base/common/async.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { OmpActivity } from '../../../../../platform/aiCli/common/omp.js';
import { SessionKey } from '../../common/attributionLedger.js';

const HISTORY = 8;

export type SessionRowKind = 'claude' | 'omp' | 'terminal' | 'external';

/**
 * needs: waiting for the user (permission, question). working: running a turn. doneUnseen: a
 * turn ended while its tab was not in front. idle: alive, ready for the next message. error:
 * the last turn failed (the session is still alive). ended: the session's process exited.
 */
export type SessionRowState = 'needs' | 'working' | 'doneUnseen' | 'idle' | 'error' | 'ended';

export interface ISessionRow {
	readonly key: SessionKey;
	/** The editor of this window showing it, when there is one */
	readonly tabId?: string;
	readonly kind: SessionRowKind;
	readonly label: string;
	readonly state: SessionRowState;
	/** When `state` began (ms) */
	readonly since: number;
	/** The running tool, the pending question, or the last answer */
	readonly activity: string;
	/** Running subagents' descriptions */
	readonly subagents: readonly string[];
	/** Latest activities, newest last */
	readonly history: readonly string[];
	/** Sub session: the key of the chat that started it */
	readonly parentKey?: string;
}

export interface ISessionSeen {
	readonly key: SessionKey;
	/** The user's message time: changes the session wrote before it count as seen */
	readonly at: number;
}

/** The tabs (chats, agent terminals) of the window, in their order. */
export interface ISessionTabs {
	tabs(): readonly { readonly id: string; readonly title: string; readonly kind: SessionRowKind; readonly parentId?: string }[];
	readonly activeId: string | undefined;
	/** Workspace folders and home, to shorten paths in commands */
	readonly roots: readonly string[];
	readonly home: string | undefined;
}

export interface ITracked {
	readonly key: SessionKey;
	readonly kind: SessionRowKind;
	readonly tabId?: string;
	label: string;
	busy: boolean;
	/** Text of the question / permission waiting for the user */
	needs?: string;
	error?: string;
	exited: boolean;
	/** omp said it works: busy unless a user message follows soon (`ompState`) */
	pendingWork?: ReturnType<typeof setTimeout>;
	since: number;
	activity: string;
	lastText: string;
	/** The last answer as written (lastText is cut for the row) */
	lastRaw: string;
	/** What the turn is about, in the agent's own words (see `assistantContent`) */
	todo?: string;
	narration?: string;
	toolDescription?: string;
	turn: number;
	/** `/recap` of the last finished turn: the idle line, in place of the last text */
	recap?: string;
	readonly subagents: Map<string, string>;
	unseen: boolean;
	readonly history: string[];
}

/**
 * What every agent session of the window is doing, and when the user has moved on from a
 * session's changes (Watch: a message sent while the session was idle). Sources: the protocol
 * messages of Claude chats (`onClaudeUi`), the transcripts of `claude` in terminals (see
 * `claudeTerminals.ts`).
 */
export class AiCliSessionMonitor extends Disposable {
	private readonly tracked = new Map<SessionKey, ITracked>();

	private readonly _onDidChange = this._register(new Emitter<void>());
	/** Coalesced */
	readonly onDidChange: Event<void> = this._onDidChange.event;
	private readonly changedSoon = this._register(new RunOnceScheduler(() => this._onDidChange.fire(), 150));

	private readonly _onTurnEnd = this._register(new Emitter<SessionKey>());
	/** A session finished a turn */
	readonly onTurnEnd: Event<SessionKey> = this._onTurnEnd.event;
	private readonly _onSeen = this._register(new Emitter<ISessionSeen>());
	/** A user message started a new turn (sent while the session was idle) */
	readonly onSeen: Event<ISessionSeen> = this._onSeen.event;

	constructor(private readonly tabs: ISessionTabs) {
		super();
	}

	/** The session's last answer, whole (empty before it said anything) */
	lastAnswer(key: SessionKey): string {
		const t = this.tracked.get(key);
		return t ? (t.lastRaw || t.lastText) : '';
	}

	/** Every chat (even before it did anything), in tab order, then sessions without a tab. */
	rows(): ISessionRow[] {
		const ordered: ITracked[] = [];
		const tabs = this.tabs.tabs();
		for (const tab of tabs) {
			const t = tab.kind === 'claude' ? this.track(tab.id, 'claude', '', tab.id) : this.tracked.get(tab.id);
			if (t) {
				ordered.push(t);
			}
		}
		for (const t of this.tracked.values()) {
			if (!t.tabId) {
				ordered.push(t);
			}
		}
		const byId = new Map(tabs.map(tab => [tab.id, tab]));
		return ordered.map(t => {
			const tab = t.tabId ? byId.get(t.tabId) : undefined;
			return {
				key: t.key,
				tabId: t.tabId,
				kind: t.kind,
				label: tab?.title || t.label,
				parentKey: tab?.parentId,
				state: this.stateOf(t),
				since: t.since,
				activity: t.needs ?? (t.busy ? this.meaning(t) : t.error ?? (t.recap || t.lastText)) ?? '',
				subagents: [...t.subagents.values()],
				history: [...t.history],
			};
		});
	}

	/** Every session with its turn and whether it is busy, for the attribution of writes. */
	sessionStates(): { key: SessionKey; turn: number; busy: boolean; label: string }[] {
		return this.rows().map(row => {
			const t = this.tracked.get(row.key);
			return { key: row.key, turn: t?.turn ?? 0, busy: t?.busy ?? false, label: row.label };
		});
	}

	/** The turn a session just finished, when it is idle without error (what a recap is for) */
	recapTurn(key: SessionKey): number | undefined {
		const t = this.tracked.get(key);
		return t && !t.busy && !t.error && !t.exited ? t.turn : undefined;
	}

	/** The recap of turn `turn`, kept only if the session is still idle on that turn */
	setRecap(key: SessionKey, turn: number, text: string): void {
		const t = this.tracked.get(key);
		if (!t || this.recapTurn(key) !== turn || !text.trim() || t.recap === text.trim()) {
			return;
		}
		t.recap = text.trim();
		this.changedSoon.schedule();
	}

	/** The tab in front, as the tabs report it */
	tabsActiveId(): string | undefined {
		return this.tabs.activeId;
	}

	/** The tab came to front: its finished turn is no longer unseen. */
	tabActivated(id: string | undefined): void {
		const t = id ? this.tracked.get(id) : undefined;
		if (t?.unseen) {
			t.unseen = false;
			this.changedSoon.schedule();
		}
	}

	forget(key: SessionKey): void {
		clearTimeout(this.tracked.get(key)?.pendingWork);
		if (this.tracked.delete(key)) {
			this.changedSoon.schedule();
		}
	}

	private stateOf(t: ITracked): SessionRowState {
		if (t.needs) {
			return 'needs';
		}
		if (t.busy) {
			return 'working';
		}
		if (t.exited) {
			return 'ended';
		}
		if (t.error) {
			return 'error';
		}
		return t.unseen ? 'doneUnseen' : 'idle';
	}

	// ---- transitions

	track(key: SessionKey, kind: SessionRowKind, label: string, tabId?: string): ITracked {
		let t = this.tracked.get(key);
		if (!t) {
			t = {
				key, kind, tabId, label, busy: false, exited: false, since: Date.now(),
				activity: '', lastText: '', lastRaw: '', turn: 0, subagents: new Map(), unseen: false, history: [],
			};
			this.tracked.set(key, t);
			this.changedSoon.schedule();
		} else if (label && t.label !== label) {
			t.label = label;
			this.changedSoon.schedule();
		}
		return t;
	}

	/** The user sent a message at `at`: a new turn when the session was idle, else steering. */
	userMessage(t: ITracked, at = Date.now()): void {
		const wasIdle = !t.busy;
		t.busy = true;
		t.error = undefined;
		t.exited = false;
		t.unseen = false;
		if (wasIdle) {
			t.turn++;
			t.since = at;
			t.recap = undefined;
			t.activity = '';
			t.narration = undefined;
			t.toolDescription = undefined;
			this._onSeen.fire({ key: t.key, at });
		}
		this.changedSoon.schedule();
	}

	/** Work seen without a user message first (a queued prompt, a resumed turn). */
	working(t: ITracked): void {
		if (!t.busy) {
			t.busy = true;
			t.turn++;
			t.recap = undefined;
			t.since = Date.now();
			t.unseen = false;
		}
	}

	private activity(t: ITracked, text: string): void {
		this.working(t);
		if (text && t.activity !== text) {
			t.activity = text;
			t.history.push(text);
			if (t.history.length > HISTORY) {
				t.history.splice(0, t.history.length - HISTORY);
			}
		}
		this.changedSoon.schedule();
	}

	needs(t: ITracked, text: string | undefined): void {
		if (t.needs === text) {
			return;
		}
		t.needs = text;
		if (text) {
			t.since = Date.now();
		}
		this.changedSoon.schedule();
	}

	/** What an OMP tab does (its omp's TSP document) */
	ompActivity(id: string, activity: OmpActivity): void {
		const t = this.track(id, 'omp', '', id);
		switch (activity.kind) {
			case 'user': this.userMessage(t); break;
			case 'tool': this.activity(t, activity.text); break;
			case 'ask': this.needs(t, activity.text); break;
			case 'turnEnd': this.turnEnd(t, activity.text); break;
		}
	}

	/**
	 * omp's OSC 7501 state. "working" may come just before the user message node, which must still
	 * start a new turn, so it only marks the session busy when no message follows shortly.
	 */
	ompState(id: string, state: string): void {
		const t = this.track(id, 'omp', '', id);
		if (state === 'working') {
			if (t.busy || t.pendingWork) {
				return;
			}
			t.pendingWork = setTimeout(() => {
				t.pendingWork = undefined;
				if (!t.busy) {
					this.working(t);
					this.changedSoon.schedule();
				}
			}, 1500);
		} else if (t.busy || t.pendingWork) {
			clearTimeout(t.pendingWork);
			t.pendingWork = undefined;
			this.turnEnd(t, undefined);
		}
	}

	/** The process of session `key` exited (it may be started again) */
	exited(key: SessionKey): void {
		const t = this.tracked.get(key);
		if (t) {
			const wasBusy = t.busy;
			t.exited = true;
			t.busy = false;
			t.needs = undefined;
			this.changedSoon.schedule();
			if (wasBusy) {
				this._onTurnEnd.fire(t.key);
			}
		}
	}

	turnEnd(t: ITracked, lastText: string | undefined, error?: string): void {
		const wasBusy = t.busy;
		t.busy = false;
		t.needs = undefined;
		t.error = error;
		if (lastText) {
			t.lastText = plainBlock(lastText);
			t.lastRaw = lastText;
		}
		t.narration = undefined;
		t.toolDescription = undefined;
		if (wasBusy) {
			t.since = Date.now();
			t.unseen = !t.tabId || this.tabs.activeId !== t.tabId;
		}
		this.changedSoon.schedule();
		if (wasBusy) {
			this._onTurnEnd.fire(t.key);
		}
	}

	/**
	 * While working: what the agent says it is doing, not the raw command. The in-progress todo's
	 * activeForm, else the sentence it wrote before its tool calls, else the tool's own
	 * description, else the tool line.
	 */
	private meaning(t: ITracked): string {
		return t.todo || t.narration || t.toolDescription || t.activity;
	}

	/** Content blocks of a main-chain assistant message. */
	/** `live`: written now (not a transcript line from before the window opened) */
	assistantContent(t: ITracked, content: unknown, live = true): void {
		if (!Array.isArray(content)) {
			return;
		}
		for (const block of content) {
			if (block?.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
				t.lastText = plainBlock(block.text);
				t.lastRaw = block.text;
				if (live) {
					t.narration = firstSentence(block.text);
				}
			} else if (block?.type === 'tool_use' && live) {
				const name = String(block.name ?? '');
				const input: Record<string, unknown> = block.input && typeof block.input === 'object' ? block.input : {};
				if (name === 'TodoWrite' && Array.isArray(input.todos)) {
					const doing = (input.todos as { status?: string; activeForm?: string; content?: string }[]).find(todo => todo?.status === 'in_progress');
					t.todo = doing ? firstLine(String(doing.activeForm || doing.content || '')) || undefined : undefined;
				}
				t.toolDescription = typeof input.description === 'string' && input.description.trim() ? firstLine(input.description) : undefined;
				this.activity(t, toolLabel(name, input, this.tabs));
			}
		}
		if (live) {
			this.working(t);
		}
		this.changedSoon.schedule();
	}

	private setSubagent(t: ITracked, id: string, description: string | undefined): void {
		if (description === undefined) {
			if (!t.subagents.delete(id)) {
				return;
			}
		} else {
			t.subagents.set(id, description);
		}
		this.changedSoon.schedule();
	}

	// ---- Claude chats

	/** A protocol message of the chat `tabId`: `in` from it, `out` to it. */
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	onClaudeUi(tabId: string, dir: 'in' | 'out', message: any): void {
		const type = message?.type;
		const chat = () => this.track(tabId, 'claude', '', tabId);
		if (dir === 'in') {
			if (type === 'io_message' && message.message?.type === 'user') {
				// Another chat's result sent here is not the user moving on
				if (isTabResult(message.message.message?.content)) {
					this.working(chat());
					this.changedSoon.schedule();
					return;
				}
				this.userMessage(chat());
			} else if (type === 'response') {
				const t = this.tracked.get(tabId);
				if (t) {
					this.needs(t, undefined);
				}
			}
			return;
		}
		if (type === 'request' && message.request?.type === 'tool_permission_request') {
			this.needs(chat(), permissionText(message.request.toolName, message.request.inputs, this.tabs));
			return;
		}
		if (type === 'cancel_request' || type === 'cancel_permission_request') {
			const t = this.tracked.get(tabId);
			if (t) {
				this.needs(t, undefined);
			}
			return;
		}
		if (type === 'close_channel') {
			const t = this.tracked.get(tabId);
			if (t) {
				this.turnEnd(t, undefined, typeof message.error === 'string' && message.error ? message.error : undefined);
			}
			return;
		}
		if (type !== 'io_message') {
			return;
		}
		const m = message.message;
		if (!m || typeof m !== 'object' || m.type === 'stream_event') {
			return;
		}
		if (m.type === 'assistant' && !m.parent_tool_use_id) {
			this.assistantContent(chat(), m.message?.content);
		} else if (m.type === 'result') {
			const t = chat();
			const failed = m.is_error === true || (typeof m.subtype === 'string' && m.subtype.startsWith('error'));
			if (!failed && typeof m.result === 'string' && m.result.trim()) {
				t.lastRaw = m.result;
			}
			this.turnEnd(t, undefined, failed ? firstLine(String(m.result ?? m.subtype ?? 'Error')) : undefined);
		} else if (m.type === 'system') {
			const t = this.tracked.get(tabId);
			if (!t || typeof m.task_id !== 'string') {
				return;
			}
			if (m.subtype === 'task_started') {
				this.setSubagent(t, m.task_id, String(m.description ?? m.subagent_type ?? 'subagent'));
			} else if (m.subtype === 'task_notification' || (m.subtype === 'task_updated' && ['completed', 'failed', 'killed', 'stopped'].includes(m.patch?.status))) {
				this.setSubagent(t, m.task_id, undefined);
			}
		}
	}
}

/** A user message that is another chat's result (`<tab-result ...>`). */
function isTabResult(content: unknown): boolean {
	const text = typeof content === 'string'
		? content
		: Array.isArray(content) ? String(content.find(block => block?.type === 'text')?.text ?? '') : '';
	return text.trimStart().startsWith('<tab-result');
}

// ---- formatting

/** First sentence of a message, for "what it is doing": `Now let me run the tests.` */
export function firstSentence(text: string): string | undefined {
	const line = firstLine(text.replace(/^[#>*\-\s]+/, ''));
	const m = /^(.{8,}?[.!?:])(\s|$)/.exec(line);
	const sentence = (m ? m[1] : line).replace(/[.:]$/, '').trim();
	return sentence ? sentence.slice(0, 120) : undefined;
}

/**
 * A message as one plain paragraph for a narrow row: code blocks and table rows dropped,
 * markdown marks removed, lines joined.
 */
export function plainBlock(text: string): string {
	return text
		.replace(/```[\s\S]*?(```|$)/g, ' ')
		.split('\n')
		.map(line => line.trim())
		.filter(line => line && !/^\|/.test(line) && !/^[-*_]{3,}$/.test(line) && !/^#{1,6}\s/.test(line))
		.map(line => line.replace(/^(>\s*|[-*+]\s+|\d+[.)]\s+)/, ''))
		.join(' ')
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/(\*\*|\*|`)(\S(?:.*?\S)?)\1/g, '$2')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, 600);
}

export function firstLine(text: string): string {
	const line = text.split('\n').map(l => l.trim()).find(l => l.length > 0) ?? '';
	return line.replace(/\s+/g, ' ').slice(0, 200);
}

/** A Bash command as it reads in a narrow row: no leading `cd <dir> &&`, workspace paths relative, home as `~`. */
function shortCommand(cmd: string, where: Pick<ISessionTabs, 'roots' | 'home'>): string {
	let s = firstLine(cmd).replace(/^cd\s+("[^"]*"|'[^']*'|\S+)\s*(&&|;)\s*/, '');
	for (const root of [...where.roots].sort((a, b) => b.length - a.length)) {
		s = s.split(root + '/').join('').split(root).join('.');
	}
	return where.home ? s.split(where.home).join('~') : s;
}

function baseName(path: string): string {
	return path.split(/[\\/]/).pop() || path;
}

/** `Edit(diffManager.ts)`, `Bash(npm run compile)`, `Grep("cleanup")`. */
export function toolLabel(name: string, input: unknown, where: Pick<ISessionTabs, 'roots' | 'home'>): string {
	const i: Record<string, unknown> = input && typeof input === 'object' ? input as Record<string, unknown> : {};
	const str = (v: unknown): string => (typeof v === 'string' ? v : '');
	const file = str(i.file_path) || str(i.notebook_path) || str(i.path);
	let arg = '';
	switch (name) {
		case 'Bash': arg = shortCommand(str(i.command), where); break;
		case 'Grep': case 'Glob': arg = str(i.pattern) ? `"${str(i.pattern)}"` : ''; break;
		case 'WebFetch': arg = str(i.url); break;
		case 'WebSearch': arg = str(i.query); break;
		case 'Agent': case 'Task': arg = str(i.description); break;
		case 'mcp__tabs__message_sub_session': return firstLine(`Sub session(${str(i.to)})`).slice(0, 120);
		case 'mcp__tabs__session_spawn': return firstLine(`Sub session(${str(i.title)})`).slice(0, 120);
		default: arg = file ? baseName(file) : str(i.description);
	}
	return firstLine(arg ? `${name}(${arg})` : name).slice(0, 120);
}

function permissionText(toolName: string, inputs: unknown, where: Pick<ISessionTabs, 'roots' | 'home'>): string {
	if (toolName === 'AskUserQuestion') {
		const questions = (inputs as { questions?: { question?: string }[] } | undefined)?.questions;
		const question = Array.isArray(questions) ? questions[0]?.question : undefined;
		return question ? firstLine(question) : 'Question waiting for your answer';
	}
	if (toolName === 'ExitPlanMode') {
		return 'Plan waiting for your approval';
	}
	return `Allow ${toolLabel(toolName, inputs, where)}?`;
}
