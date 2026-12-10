/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Sub sessions (`session_spawn`, the `tabs` tool of every Claude chat): instead of a subagent,
 * Claude opens a chat of its own that runs the task as its first message, beside the chat that
 * asked. The user can watch it and talk to it like any chat. The tool call waits for the sub
 * session's first turn to end and returns its final answer, as an Agent call returns its
 * subagent's.
 *
 * Later the sub session reaches its parent with `send_to_parent` (a message left in the parent's
 * mailbox, the parent is not started) or `call_parent` (sent into the parent's chat). The parent
 * reads its mailbox with `read_sub_sessions`; when the user next writes to the parent, one line
 * says which sub sessions left unread messages (`promptNote`). Mailboxes live as long as the host.
 */

import { DisposableStore, IDisposable } from '../../../../base/common/lifecycle.js';
import { generateUuid } from '../../../../base/common/uuid.js';
import { IAiCliClaudeUiTabRequest } from '../../common/aiCliHost.js';
import type { SubSessionHost, SubSessionSpawner } from './services/claude/ClaudeSdkService.js';
import { IWebViewService } from './services/webViewService.js';

/** Sub sessions one chat may run at the same time. */
const MAX_RUNNING = 4;
/** Messages kept per parent (oldest dropped first) */
const MAIL_PER_PARENT = 50;
/** Longest message kept */
const MAIL_MAX_CHARS = 8000;
/** Name of the read tool as Claude sees it */
const READ_TOOL = 'mcp__tabs__read_sub_sessions';

export interface IMail {
	/** Title of the sub session that sent it */
	readonly from: string;
	readonly text: string;
	readonly at: number;
	/** The parent was already told about it (promptNote) */
	noted?: boolean;
}

/** What the backend knows of an open chat. */
export interface IClaudeChatTab {
	title: string;
	parentId?: string;
	sessionId?: string;
}

/** The open chats, kept by the backend from what the window and the chats report. */
export class ClaudeChatTabs {
	private readonly tabs = new Map<string, IClaudeChatTab>();
	private readonly closeListeners = new Set<(tabId: string) => void>();

	get(tabId: string): IClaudeChatTab | undefined {
		return this.tabs.get(tabId);
	}

	update(tabId: string, info: Partial<IClaudeChatTab>): void {
		const tab = this.tabs.get(tabId) ?? { title: '' };
		this.tabs.set(tabId, { ...tab, ...Object.fromEntries(Object.entries(info).filter(([, value]) => value !== undefined)) });
	}

	/** The open chat showing the conversation `sessionId` */
	tabOfSession(sessionId: string): string | undefined {
		for (const [id, tab] of this.tabs) {
			if (tab.sessionId === sessionId) {
				return id;
			}
		}
		return undefined;
	}

	close(tabId: string): void {
		if (this.tabs.delete(tabId)) {
			for (const listener of [...this.closeListeners]) {
				listener(tabId);
			}
		}
	}

	onClose(listener: (tabId: string) => void): IDisposable {
		this.closeListeners.add(listener);
		return { dispose: () => this.closeListeners.delete(listener) };
	}
}

export class ClaudeSubSessions implements SubSessionHost, IDisposable {
	/** Sub session chat → its parent chat, while its first turn runs. */
	private readonly running = new Map<string, string>();
	private readonly mail = new Map<string, IMail[]>();
	private readonly store = new DisposableStore();

	constructor(
		private readonly tabs: ClaudeChatTabs,
		private readonly webViews: IWebViewService,
		/** Asks the window to open a chat */
		private readonly requestTab: (request: IAiCliClaudeUiTabRequest) => void,
		/** The mailboxes changed (the window keeps them for the next start) */
		private readonly onMailChanged: () => void = () => undefined,
	) { }

	/** Unread messages, by the parent's conversation id (tab ids change when chats are restored; the conversation does not) */
	mailboxes(): Record<string, IMail[]> {
		return Object.fromEntries([...this.mail].map(([sid, list]) => [sid, list.map(m => ({ ...m }))]));
	}

	/** Adds saved mailboxes (after a restart): messages already here are not added twice */
	restoreMail(saved: Record<string, readonly IMail[]>): void {
		for (const [sid, list] of Object.entries(saved ?? {})) {
			if (!Array.isArray(list)) {
				continue;
			}
			const box = this.mail.get(sid) ?? [];
			const known = new Set(box.map(m => `${m.at}\0${m.from}\0${m.text}`));
			for (const m of list) {
				if (typeof m?.from === 'string' && typeof m.text === 'string' && typeof m.at === 'number' && !known.has(`${m.at}\0${m.from}\0${m.text}`)) {
					box.push({ from: m.from, text: m.text, at: m.at, noted: m.noted === true || undefined });
				}
			}
			box.sort((a, b) => a.at - b.at);
			if (box.length > MAIL_PER_PARENT) {
				box.splice(0, box.length - MAIL_PER_PARENT);
			}
			if (box.length) {
				this.mail.set(sid, box);
			}
		}
	}

	isSubSession(channelId: string): boolean {
		const tab = this.webViews.tabOfChannel(channelId);
		return !!tab && !!this.tabs.get(tab)?.parentId;
	}

	sendToParent(channelId: string, text: string): string {
		const { child, parent, parentSid } = this.route(channelId);
		const list = this.mail.get(parentSid) ?? [];
		list.push({ from: this.title(child), text: text.length > MAIL_MAX_CHARS ? `${text.slice(0, MAIL_MAX_CHARS)}\n(cut)` : text, at: Date.now() });
		if (list.length > MAIL_PER_PARENT) {
			list.splice(0, list.length - MAIL_PER_PARENT);
		}
		this.mail.set(parentSid, list);
		this.onMailChanged();
		return `Left for "${this.title(parent)}" (${list.length} unread there). It was not started: it reads it when it needs to.`;
	}

	callParent(channelId: string, text: string): string {
		const { child, parent, parentSid } = this.route(channelId);
		const name = this.title(child);
		const unread = this.mail.get(parentSid)?.length ?? 0;
		const body = [
			`Your sub session "${name}" calls you (call_parent):`,
			'',
			text,
			...(unread ? ['', `(${unread} earlier ${unread === 1 ? 'message' : 'messages'} from sub sessions unread: ${READ_TOOL})`] : []),
		].join('\n');
		postTabResult(this.webViews, parent, name, 'call', body);
		return `Sent to "${this.title(parent)}": it reads it now, or after the turn it is running.`;
	}

	readInbox(channelId: string, from?: string): string {
		const sid = this.sessionOf(this.webViews.tabOfChannel(channelId));
		const list = sid ? this.mail.get(sid) ?? [] : [];
		const want = from?.trim().toLowerCase();
		const taken = want ? list.filter(m => m.from.toLowerCase() === want) : list;
		const kept = want ? list.filter(m => m.from.toLowerCase() !== want) : [];
		if (sid) {
			if (kept.length) {
				this.mail.set(sid, kept);
			} else {
				this.mail.delete(sid);
			}
			if (taken.length) {
				this.onMailChanged();
			}
		}
		if (!taken.length) {
			return from ? `No unread messages from "${from}".` : 'No unread messages from sub sessions.';
		}
		return taken.map(m => `From "${m.from}" (${new Date(m.at).toLocaleString()}):\n${m.text}`).join('\n\n---\n\n');
	}

	promptNote(channelId: string): string | undefined {
		const sid = this.sessionOf(this.webViews.tabOfChannel(channelId));
		const list = sid ? this.mail.get(sid) ?? [] : [];
		const fresh = list.filter(m => !m.noted);
		if (!fresh.length) {
			return undefined;
		}
		for (const m of fresh) {
			m.noted = true;
		}
		this.onMailChanged();
		const by = new Map<string, number>();
		for (const m of list) {
			by.set(m.from, (by.get(m.from) ?? 0) + 1);
		}
		const who = [...by].map(([name, n]) => `"${name}" (${n})`).join(', ');
		return `Your sub sessions left ${list.length} unread ${list.length === 1 ? 'message' : 'messages'} for you: ${who}. `
			+ `Read them with ${READ_TOOL} only if they matter for what the user is asking now.`;
	}

	readonly spawn: SubSessionSpawner = ({ channelId, title, prompt, signal }) => {
		const parent = this.webViews.tabOfChannel(channelId);
		if (!parent) {
			return Promise.resolve({ text: 'Sub sessions can only be started from a Claude chat.', isError: true });
		}
		if (this.tabs.get(parent)?.parentId) {
			return Promise.resolve({ text: 'A sub session cannot start sub sessions of its own: use the Agent tool here.', isError: true });
		}
		if ([...this.running.values()].filter(p => p === parent).length >= MAX_RUNNING) {
			return Promise.resolve({ text: `At most ${MAX_RUNNING} sub sessions run at once: wait for one to finish.`, isError: true });
		}
		const child = generateUuid();
		const childTitle = title.trim() || 'Sub session';
		this.tabs.update(child, { title: childTitle, parentId: parent });
		this.running.set(child, parent);
		this.requestTab({ kind: 'new', tabId: parent, newTabId: child, title: childTitle, initialPrompt: prompt, parentId: parent });

		return new Promise(resolve => {
			const subs = new DisposableStore();
			this.store.add(subs);
			let lastText = '';
			const finish = (text: string, isError?: boolean): void => {
				this.store.delete(subs);
				signal?.removeEventListener('abort', onAbort);
				this.running.delete(child);
				resolve({ text, isError });
			};
			const onAbort = () => finish('Interrupted. The sub session keeps running in its own chat.', true);
			subs.add(this.webViews.onTabActivity(({ tabId, dir, message }) => {
				if (tabId !== child || dir !== 'out' || message?.type !== 'io_message') {
					return;
				}
				const m = message.message;
				if (m?.type === 'assistant' && !m.parent_tool_use_id && Array.isArray(m.message?.content)) {
					const text = (m.message.content as { type?: string; text?: unknown }[])
						.filter(b => b?.type === 'text' && typeof b.text === 'string')
						.map(b => b.text as string).join('\n').trim();
					if (text) {
						lastText = text;
					}
				} else if (m?.type === 'result') {
					const failed = m.is_error === true || (typeof m.subtype === 'string' && m.subtype.startsWith('error'));
					const answer = (typeof m.result === 'string' && m.result.trim()) || lastText || '(The sub session ended without an answer.)';
					finish(failed ? `The sub session failed: ${answer}` : answer, failed || undefined);
				}
			}));
			subs.add(this.tabs.onClose(id => {
				if (id === child) {
					finish(lastText ? `The user closed the sub session. Its last message:\n${lastText}` : 'The user closed the sub session before it answered.', true);
				}
			}));
			if (signal?.aborted) {
				onAbort();
				return;
			}
			signal?.addEventListener('abort', onAbort);
		});
	};

	/** The sub session chat of a channel and its parent; throws a message for Claude when there is none. */
	private route(channelId: string): { child: string; parent: string; parentSid: string } {
		const child = this.webViews.tabOfChannel(channelId);
		const parent = child ? this.tabs.get(child)?.parentId : undefined;
		if (!child || !parent || !this.tabs.get(parent)) {
			throw new Error('This session has no parent chat any more (it was closed).');
		}
		const parentSid = this.sessionOf(parent);
		if (!parentSid) {
			throw new Error('The parent chat has no conversation yet.');
		}
		return { child, parent, parentSid };
	}

	private sessionOf(tabId: string | undefined): string | undefined {
		return tabId ? this.tabs.get(tabId)?.sessionId : undefined;
	}

	private title(tabId: string): string {
		// Without the window's sub session marker
		return this.tabs.get(tabId)?.title.replace(/^\u21b3\s*/, '') || 'chat';
	}

	dispose(): void {
		this.store.dispose();
		this.running.clear();
	}
}

/**
 * Sends `body` into the chat `to` as a `<tab-result>` block (send_prompt: the chat sends it, or
 * the CLI queues it while a turn runs).
 */
export function postTabResult(webViews: IWebViewService, to: string, fromTitle: string, reason: string, body: string): void {
	const text = `<tab-result from="${escapeAttr(fromTitle)}" reason="${escapeAttr(reason)}">\n${body}\n</tab-result>`;
	webViews.postMessage({
		type: 'request',
		requestId: `send-prompt-${Date.now()}-${Math.random().toString(36).slice(2)}`,
		webviewId: to,
		request: { type: 'send_prompt', text },
	});
}

function escapeAttr(value: string): string {
	return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
