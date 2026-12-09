/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Which session wrote which pending file (Agent mode "Watch" groups pending
 * files by session). Always recorded, in every mode, so pending diffs keep
 * their session when the user switches to Watch.
 */

/**
 * Stable id of a session: a tab id (Claude UI / OMP / terminal),
 * `ext:<claudeSessionId>` for a `claude` outside this window, `runner`, or
 * {@link UNKNOWN_SESSION} when the writer is not known.
 */
export type SessionKey = string;
export const UNKNOWN_SESSION: SessionKey = 'unknown';

/** Key of a Claude UI conversation whose tab is not known yet (renamed to the tab id once it is). */
export function claudeSessionKey(sessionId: string): SessionKey {
	return 'claude-sid:' + sessionId;
}

export interface IAttributionEntry {
	sessionKey: SessionKey;
	/** The session's turn number at the time of the write (0 when unknown). */
	turn: number;
	/** Time of the session's latest write to the file (ms). */
	at: number;
}

/** Where the ledger is persisted (workspace storage); the value is JSON. */
export interface IAttributionStore {
	get(): string | undefined;
	set(value: string): void;
}

/** Entries of a file without a snapshot (written, no diff) are dropped on save after this long. */
export const ORPHAN_TTL_MS = 60_000;

export class AttributionLedger {

	/** path -> one entry per session (its latest write). */
	private readonly map = new Map<string, IAttributionEntry[]>();

	constructor(
		private readonly store: IAttributionStore,
		private readonly now: () => number = Date.now,
	) { }

	/** `hasSnapshot`: keep only paths that are still pending. */
	load(hasSnapshot: (path: string) => boolean): void {
		let saved: unknown;
		try {
			saved = JSON.parse(this.store.get() ?? '{}');
		} catch {
			return;
		}
		if (!saved || typeof saved !== 'object') {
			return;
		}
		for (const [path, entries] of Object.entries(saved as Record<string, unknown>)) {
			if (!hasSnapshot(path) || !Array.isArray(entries)) {
				continue;
			}
			const valid = entries.filter(isEntry);
			if (valid.length > 0) {
				this.map.set(path, valid);
			}
		}
	}

	save(hasSnapshot: (path: string) => boolean): void {
		const now = this.now();
		const obj: Record<string, IAttributionEntry[]> = {};
		for (const [path, entries] of this.map) {
			if (hasSnapshot(path)) {
				obj[path] = entries;
			} else if (entries.every(e => now - e.at > ORPHAN_TTL_MS)) {
				this.map.delete(path);
			}
		}
		this.store.set(JSON.stringify(obj));
	}

	/** Records that `key` just wrote `path`. */
	record(path: string, key: SessionKey, turn: number, at: number): void {
		const entries = this.map.get(path) ?? [];
		const existing = entries.find(e => e.sessionKey === key);
		if (existing) {
			existing.at = Math.max(existing.at, at);
			existing.turn = turn;
		} else {
			entries.push({ sessionKey: key, turn, at });
		}
		this.map.set(path, entries);
	}

	entries(path: string): readonly IAttributionEntry[] {
		return this.map.get(path) ?? [];
	}

	/** Time (ms) of the latest write by a known (not unknown) session. */
	lastKnownWriteAt(path: string): number {
		let latest = 0;
		for (const e of this.map.get(path) ?? []) {
			if (e.sessionKey !== UNKNOWN_SESSION && e.at > latest) {
				latest = e.at;
			}
		}
		return latest;
	}

	/** Paths that `key` wrote, all of its writes before `before`. */
	pathsWrittenBefore(key: SessionKey, before: number): string[] {
		const result: string[] = [];
		for (const [path, entries] of this.map) {
			const mine = entries.find(e => e.sessionKey === key);
			if (mine && mine.at < before) {
				result.push(path);
			}
		}
		return result;
	}

	/**
	 * A late source (transcript, a session id mapped to a tab later) reports that
	 * `key` wrote `path` around `near`: the nearby `unknown` entry moves to `key`.
	 */
	reattribute(path: string, key: SessionKey, turn: number, near: number, windowMs: number): void {
		const entries = this.map.get(path);
		const unknown = entries?.find(e => e.sessionKey === UNKNOWN_SESSION);
		if (entries && unknown && Math.abs(unknown.at - near) <= windowMs) {
			this.map.set(path, entries.filter(e => e !== unknown));
		}
		this.record(path, key, turn, Math.max(near, unknown?.at ?? 0));
	}

	/** Renames a key (e.g. a temporary 'claude-sid:<id>' to the tab id once the tab is known). */
	renameKey(from: SessionKey, to: SessionKey): void {
		for (const [path, entries] of this.map) {
			const old = entries.find(e => e.sessionKey === from);
			if (!old) {
				continue;
			}
			this.map.set(path, entries.filter(e => e !== old));
			this.record(path, to, old.turn, old.at);
		}
	}

	prune(path: string): void {
		this.map.delete(path);
	}

	clear(): void {
		this.map.clear();
	}
}

function isEntry(value: unknown): value is IAttributionEntry {
	const e = value as IAttributionEntry;
	return !!e && typeof e.sessionKey === 'string' && typeof e.turn === 'number' && typeof e.at === 'number';
}
