/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';

/** Files listed with a result */
const FILES_LISTED = 20;

/** What links need from the sessions */
export interface ITabLinkSessions {
	/** The sessions now: their key, title and whether they are Claude chats (the only ones that take a result) */
	sessions(): readonly { readonly key: string; readonly label: string; readonly kind: string }[];
	lastAnswer(key: string): string;
	pendingFilesOf(key: string): readonly URI[];
	relativePath(file: URI): string;
	send(toKey: string, fromTitle: string, reason: 'send' | 'watch', body: string): void;
	/** A message for the user (no result yet, a loop) */
	notify(message: string): void;
	readonly onTurnEnd: Event<string>;
}

/**
 * Links between sessions, made from the Sessions view (context menu, or a card dropped on another):
 * - "Send Result To": a session's last answer (and the files it changed) goes to a Claude chat now;
 * - "Wait For": when the source finishes its next turn, its result goes to the waiting chat, once.
 * The result goes into the target chat as a `<tab-result>` block (queued while a turn runs), so
 * the chat draws it as a block of its own and the session monitor does not take it for the user
 * moving on. Waits live in memory only.
 */
export class AiCliTabLinks extends Disposable {
	/** Source session to the chats waiting for it to finish */
	private readonly waits = new Map<string, Set<string>>();
	private readonly _onDidChange = this._register(new Emitter<void>());
	readonly onDidChange: Event<void> = this._onDidChange.event;

	constructor(private readonly sessions: ITabLinkSessions) {
		super();
		this._register(sessions.onTurnEnd(key => this.finished(key)));
	}

	/** Sessions `target` waits for */
	waitsFor(target: string): string[] {
		return [...this.waits].filter(([, targets]) => targets.has(target)).map(([source]) => source);
	}

	/** Whether `key` is a Claude chat (it can take a result) */
	isChat(key: string): boolean {
		return this.sessions.sessions().some(session => session.key === key && session.kind === 'claude');
	}

	/** Sends `from`'s last answer to the chat `to` now */
	sendResult(from: string, to: string, reason: 'send' | 'watch' = 'send'): boolean {
		if (from === to || !this.isChat(to)) {
			return false;
		}
		const answer = this.sessions.lastAnswer(from).trim();
		const files = this.sessions.pendingFilesOf(from);
		if (!answer && !files.length) {
			this.sessions.notify(`"${this.title(from)}" has no result yet.`);
			return false;
		}
		const intro = reason === 'watch'
			? `The tab "${this.title(from)}" you were waiting for has finished. Its last answer:`
			: `The user sent you the result of the tab "${this.title(from)}". Its last answer:`;
		const fileLines = files.slice(0, FILES_LISTED).map(file => `- ${this.sessions.relativePath(file)}`);
		if (files.length > FILES_LISTED) {
			fileLines.push(`- ... ${files.length - FILES_LISTED} more`);
		}
		const body = [
			intro,
			'',
			answer || '(no text answer)',
			...(fileLines.length ? ['', 'Files it changed (not reviewed yet):', ...fileLines] : []),
		].join('\n');
		this.sessions.send(to, this.title(from), reason, body);
		return true;
	}

	/** `target` waits for `source` to finish its next turn, then gets its result */
	wait(source: string, target: string): boolean {
		if (source === target || !this.isChat(target) || !this.has(source)) {
			return false;
		}
		if (this.reaches(source, target)) {
			this.sessions.notify(`"${this.title(source)}" is already waiting for "${this.title(target)}".`);
			return false;
		}
		let targets = this.waits.get(source);
		if (!targets) {
			targets = new Set();
			this.waits.set(source, targets);
		}
		targets.add(target);
		this._onDidChange.fire();
		return true;
	}

	unwait(source: string, target: string): void {
		const targets = this.waits.get(source);
		if (!targets?.delete(target)) {
			return;
		}
		if (!targets.size) {
			this.waits.delete(source);
		}
		this._onDidChange.fire();
	}

	/** Drops the waits of sessions that are gone */
	prune(): void {
		const live = new Set(this.sessions.sessions().map(session => session.key));
		let changed = false;
		for (const [source, targets] of [...this.waits]) {
			for (const target of [...targets]) {
				if (!live.has(target)) {
					targets.delete(target);
					changed = true;
				}
			}
			if (!live.has(source) || !targets.size) {
				this.waits.delete(source);
				changed = true;
			}
		}
		if (changed) {
			this._onDidChange.fire();
		}
	}

	private finished(source: string): void {
		const targets = this.waits.get(source);
		if (!targets) {
			return;
		}
		this.waits.delete(source);
		for (const target of targets) {
			this.sendResult(source, target, 'watch');
		}
		this._onDidChange.fire();
	}

	/** Whether `from` waits, directly or through others, for `to` (a new wait must not close a loop) */
	private reaches(from: string, to: string): boolean {
		const seen = new Set<string>();
		const stack = [from];
		while (stack.length) {
			const current = stack.pop()!;
			if (current === to) {
				return true;
			}
			if (!seen.has(current)) {
				seen.add(current);
				stack.push(...this.waitsFor(current));
			}
		}
		return false;
	}

	private has(key: string): boolean {
		return this.sessions.sessions().some(session => session.key === key);
	}

	title(key: string): string {
		return this.sessions.sessions().find(session => session.key === key)?.label || 'tab';
	}
}
