/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Minutes without activity after which a chat's `claude` process is closed (0: never) */
export const CLAUDE_IDLE_SETTING = 'aiCli.claude.closeIdleAfterMinutes';
export const CLAUDE_IDLE_DEFAULT_MINUTES = 30;

const FINISHED = new Set(['completed', 'failed', 'killed', 'stopped']);
/** Tools that leave something in the process that acts later, on its own */
const SCHEDULING_TOOLS = new Set(['CronCreate', 'ScheduleWakeup', 'Monitor', 'TeamCreate', 'SendMessage']);
/** Commands that change the running session only, or make it act on its own: a resumed one would not have that */
const SESSION_COMMANDS = /^\s*\/(?:model|effort|fast|add-dir|goal|loop|remote-control|rc|mcp|config|permissions|plugin)\b/;

/**
 * Whether the `claude` process of a chat can be closed without the user losing anything: it only
 * waits for the next prompt, and all it knows is in its transcript. Unsure means no.
 */
export class ChannelActivity {
	private lastActive: number;
	/** From a prompt (or work the CLI began by itself) to its result */
	private running = false;
	private readonly tasks = new Set<string>();
	/** Requests of the page being answered, and questions the user has not answered */
	private open = 0;
	/** Something only this process holds: it is never closed */
	private kept = false;

	constructor(private readonly now: () => number = Date.now) {
		this.lastActive = now();
	}

	/** Idle for `ms`, with nothing going on */
	idleFor(ms: number): boolean {
		return !this.kept && !this.running && !this.open && !this.tasks.size && this.now() - this.lastActive >= ms;
	}

	keep(): void {
		this.kept = true;
	}

	/** Runs `work` (a request, a question to the user) with the process kept */
	async during<T>(work: () => Promise<T>): Promise<T> {
		this.open++;
		try {
			return await work();
		} finally {
			this.open--;
			this.lastActive = this.now();
		}
	}

	/** A message of the user to the CLI */
	prompted(message: unknown): void {
		this.lastActive = this.now();
		this.running = true;
		const content = (message as { message?: { content?: unknown } } | undefined)?.message?.content;
		const texts = typeof content === 'string' ? [content] : Array.isArray(content) ? content.map(block => block?.text) : [];
		if (texts.some(text => typeof text === 'string' && SESSION_COMMANDS.test(text))) {
			this.kept = true;
		}
	}

	/** A message of the CLI */
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	received(message: any): void {
		this.lastActive = this.now();
		if (message?.type === 'result') {
			this.running = false;
			return;
		}
		if (message?.type === 'assistant') {
			// (a background subagent's may come after the turn: its task tells that it runs)
			this.running ||= !message.parent_tool_use_id;
			for (const block of Array.isArray(message.message?.content) ? message.message.content : []) {
				if (block?.type === 'tool_use' && SCHEDULING_TOOLS.has(block.name)) {
					this.kept = true;
				}
			}
			return;
		}
		if (message?.type !== 'system') {
			return;
		}
		switch (message.subtype) {
			case 'init':
				this.running = true;
				break;
			case 'task_started':
				this.tasks.add(message.task_id);
				break;
			case 'task_updated':
				if (FINISHED.has(message.patch?.status)) {
					this.tasks.delete(message.task_id);
				}
				break;
			case 'task_notification':
				this.tasks.delete(message.task_id);
				break;
			case 'background_tasks_changed':
				// The whole list each time
				this.tasks.clear();
				for (const task of Array.isArray(message.tasks) ? message.tasks : []) {
					this.tasks.add(task?.task_id);
				}
				break;
		}
	}
}
