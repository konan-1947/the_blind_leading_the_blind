/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { promises as fs, watch, FSWatcher } from 'fs';
import { RunOnceScheduler } from '../../../base/common/async.js';
import { Disposable, toDisposable } from '../../../base/common/lifecycle.js';
import { join, relative, isAbsolute } from '../../../base/common/path.js';
import { IClaudeProcessUpdate, IClaudeProcessSession } from '../common/aiCliHost.js';
import { withoutToolImages } from './claude/services/claude/transcriptReader.js';

/**
 * Safety net only: changes are picked up by watching the registry folder and the live sessions'
 * transcripts. The interval catches what a watcher may miss (a folder created later, a dropped event).
 */
const FALLBACK_SCAN_INTERVAL_MS = 30_000;
/** Parent chain hops followed from a registered CLI to a terminal's shell */
const MAX_HOPS = 32;
/** First read of a transcript only looks at its tail */
const FIRST_READ_BYTES = 256 * 1024;

interface IRegistered {
	readonly pid: number;
	readonly sessionId: string;
	readonly cwd: string;
	readonly status?: string;
	readonly name?: string;
}

interface ITail {
	readonly file: string;
	offset: number;
}

function isInside(child: string, parent: string): boolean {
	const rel = relative(parent, child);
	return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/**
 * `claude` CLIs running in the window's terminals, and elsewhere (another window, an outside
 * terminal) in one of its folders. Every running Claude Code session
 * registers itself in `<config>/sessions/<pid>.json` ({ pid, sessionId, cwd, status, name })
 * and writes its transcript to `<config>/projects/<cwd, non-alphanumerics as '-'>/<id>.jsonl`.
 * Both are Claude Code internals, read defensively: a session that cannot be read is left
 * out. A session is in a terminal when its process descends from a terminal's shell (`roots`,
 * through /proc parent pids: Linux only). The CLIs of core's Claude chats (children of this host)
 * and of processes the window tracks itself (`excluded`) are left out.
 *
 * Event driven: the registry folder and the transcripts of the live sessions are watched, with a
 * sparse fallback scan. Only the parent chains of the registered CLIs are read from /proc, never
 * every process of the machine.
 */
export class ClaudeProcessWatcher extends Disposable {
	private roots = new Set<number>();
	private folders: readonly string[] = [];
	private excluded = new Set<number>();
	private readonly tails = new Map<string, ITail>();
	private readonly scanner = this._register(new RunOnceScheduler(() => void this.scan(), 300));
	private scanning = false;
	/** Watchers of the live sessions' transcripts, by file */
	private readonly transcriptWatchers = new Map<string, FSWatcher>();
	private registryWatcher: FSWatcher | undefined;

	constructor(
		private readonly configDir: () => string,
		private readonly onUpdate: (update: IClaudeProcessUpdate) => void,
	) {
		super();
		if (process.platform !== 'linux') {
			return;
		}
		this.watchRegistry();
		const timer = setInterval(() => {
			// No sessions folder at first: watch it once Claude Code created it
			this.watchRegistry();
			this.requestScan();
		}, FALLBACK_SCAN_INTERVAL_MS);
		this._register(toDisposable(() => {
			this.registryWatcher?.close();
			this.registryWatcher = undefined;
			for (const watcher of this.transcriptWatchers.values()) {
				watcher.close();
			}
			this.transcriptWatchers.clear();
			clearInterval(timer);
		}));
	}

	/** Schedules a scan, without pushing back one already scheduled (a transcript written to all the time) */
	private requestScan(): void {
		if (!this.scanner.isScheduled()) {
			this.scanner.schedule();
		}
	}

	private watchRegistry(): void {
		if (this.registryWatcher) {
			return;
		}
		try {
			const watcher = watch(join(this.configDir(), 'sessions'), () => this.requestScan());
			watcher.on('error', () => {
				watcher.close();
				if (this.registryWatcher === watcher) {
					this.registryWatcher = undefined;
				}
			});
			this.registryWatcher = watcher;
		} catch {
			// No sessions folder yet: the fallback scan tries again
		}
	}

	/** Watches the transcripts of the live sessions (their new lines are read by the next scan) */
	private watchTranscripts(files: ReadonlySet<string>): void {
		for (const [file, watcher] of [...this.transcriptWatchers]) {
			if (!files.has(file)) {
				watcher.close();
				this.transcriptWatchers.delete(file);
			}
		}
		for (const file of files) {
			if (this.transcriptWatchers.has(file)) {
				continue;
			}
			try {
				const watcher = watch(file, () => this.requestScan());
				watcher.on('error', () => {
					watcher.close();
					if (this.transcriptWatchers.get(file) === watcher) {
						this.transcriptWatchers.delete(file);
					}
				});
				this.transcriptWatchers.set(file, watcher);
			} catch {
				// Not written yet: the registry's next change or the fallback scan picks it up
			}
		}
	}

	/** The shell pids of the window's terminals, its folders, and processes whose CLIs it tracks itself */
	setRoots(pids: readonly number[], folders: readonly string[] = [], excluded: readonly number[] = []): void {
		this.roots = new Set(pids);
		this.folders = folders;
		this.excluded = new Set(excluded);
		this.scanner.schedule();
	}

	async scan(): Promise<void> {
		if (this.scanning) {
			return;
		}
		this.scanning = true;
		try {
			const update = await this.scanOnce();
			if (this._store.isDisposed) {
				return;
			}
			this.watchTranscripts(new Set([...this.tails.values()].map(tail => tail.file)));
			this.onUpdate(update);
		} catch {
			// A malformed registry entry or an unreadable /proc must never break the host
		} finally {
			this.scanning = false;
		}
	}

	private async scanOnce(): Promise<IClaudeProcessUpdate> {
		const sessions: IClaudeProcessSession[] = [];
		const entries: { sessionId: string; entries: unknown[] }[] = [];
		const registry = this.roots.size || this.folders.length ? await readRegistry(this.configDir()) : [];
		const parents = new ParentCache();
		for (const reg of registry) {
			let rootPid: number | undefined;
			let skip = await parents.get(reg.pid) === undefined;
			for (let pid: number | undefined = reg.pid, hops = 0; !skip && pid && pid > 1 && hops < MAX_HOPS; pid = await parents.get(pid), hops++) {
				if ((hops > 0 && pid === process.pid) || this.excluded.has(pid)) {
					skip = true;
				} else if (this.roots.has(pid)) {
					rootPid = pid;
					break;
				}
			}
			if (skip || (rootPid === undefined && !this.folders.some(folder => isInside(reg.cwd, folder)))) {
				continue;
			}
			sessions.push({ ...reg, rootPid });
			const read = await this.readTranscript(reg);
			if (read.length) {
				entries.push({ sessionId: reg.sessionId, entries: read.map(withoutToolImages) });
			}
		}
		const live = new Set(sessions.map(session => session.sessionId));
		for (const id of [...this.tails.keys()]) {
			if (!live.has(id)) {
				this.tails.delete(id);
			}
		}
		return { sessions, entries };
	}

	/** The transcript lines written since the last read (the tail of it at first) */
	private async readTranscript(reg: IRegistered): Promise<unknown[]> {
		const file = join(this.configDir(), 'projects', reg.cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${reg.sessionId}.jsonl`);
		let tail = this.tails.get(reg.sessionId);
		if (!tail || tail.file !== file) {
			tail = { file, offset: -1 };
			this.tails.set(reg.sessionId, tail);
		}
		let size: number;
		try {
			size = (await fs.stat(file)).size;
		} catch {
			return [];
		}
		const firstRead = tail.offset < 0;
		if (firstRead) {
			tail.offset = Math.max(0, size - FIRST_READ_BYTES);
		}
		if (size < tail.offset) {
			tail.offset = 0;
		}
		if (size === tail.offset) {
			return [];
		}
		const handle = await fs.open(file, 'r');
		let text: string;
		try {
			const buffer = Buffer.alloc(size - tail.offset);
			await handle.read(buffer, 0, buffer.length, tail.offset);
			text = buffer.toString('utf8');
		} finally {
			await handle.close();
		}
		const lastNewline = text.lastIndexOf('\n');
		if (lastNewline < 0) {
			return [];
		}
		const startedMidFile = firstRead && tail.offset > 0;
		tail.offset += Buffer.byteLength(text.slice(0, lastNewline + 1), 'utf8');
		const lines = text.slice(0, lastNewline).split('\n');
		if (startedMidFile) {
			lines.shift();
		}
		const result: unknown[] = [];
		for (const line of lines) {
			try {
				const entry = JSON.parse(line);
				if (entry && entry.isSidechain !== true && (entry.type === 'user' || entry.type === 'assistant')) {
					result.push(entry);
				}
			} catch {
				// A partial line
			}
		}
		return result;
	}
}

async function readRegistry(configDir: string): Promise<IRegistered[]> {
	const dir = join(configDir, 'sessions');
	let names: string[];
	try {
		names = await fs.readdir(dir);
	} catch {
		return [];
	}
	const found: IRegistered[] = [];
	await Promise.all(names.filter(name => name.endsWith('.json')).map(async name => {
		try {
			const data = JSON.parse(await fs.readFile(join(dir, name), 'utf8'));
			if (typeof data?.pid === 'number' && typeof data.sessionId === 'string' && typeof data.cwd === 'string') {
				found.push({
					pid: data.pid,
					sessionId: data.sessionId,
					cwd: data.cwd,
					status: typeof data.status === 'string' ? data.status : undefined,
					name: typeof data.name === 'string' ? data.name : undefined,
				});
			}
		} catch {
			// Being rewritten
		}
	}));
	return found;
}

/**
 * Parent pids read from /proc/<pid>/stat on demand, once per scan: only the chains of the
 * registered CLIs are walked (a few dozen reads), not every process of the machine.
 */
export class ParentCache {
	private readonly parents = new Map<number, Promise<number | undefined>>();

	constructor(private readonly read: (pid: number) => Promise<string> = pid => fs.readFile(`/proc/${pid}/stat`, 'utf8')) { }

	/** The parent of `pid`; undefined when it is not running (or /proc cannot be read) */
	get(pid: number): Promise<number | undefined> {
		let parent = this.parents.get(pid);
		if (!parent) {
			parent = this.read(pid).then(parseParentPid, () => undefined);
			this.parents.set(pid, parent);
		}
		return parent;
	}
}

/** The ppid of a /proc/<pid>/stat line: "pid (comm) state ppid ...", comm may hold spaces and parentheses */
export function parseParentPid(stat: string): number | undefined {
	const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
	const ppid = Number(rest[1]);
	return Number.isInteger(ppid) ? ppid : undefined;
}
