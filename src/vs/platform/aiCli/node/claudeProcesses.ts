/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { promises as fs, watch, FSWatcher } from 'fs';
import { RunOnceScheduler } from '../../../base/common/async.js';
import { Disposable, toDisposable } from '../../../base/common/lifecycle.js';
import { join, relative, isAbsolute } from '../../../base/common/path.js';
import { IClaudeProcessUpdate, IClaudeProcessSession } from '../common/aiCliHost.js';

const SCAN_INTERVAL_MS = 4000;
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
 */
export class ClaudeProcessWatcher extends Disposable {
	private roots = new Set<number>();
	private folders: readonly string[] = [];
	private excluded = new Set<number>();
	private readonly tails = new Map<string, ITail>();
	private readonly scanner = this._register(new RunOnceScheduler(() => void this.scan(), 300));
	private scanning = false;

	constructor(
		private readonly configDir: () => string,
		private readonly onUpdate: (update: IClaudeProcessUpdate) => void,
	) {
		super();
		if (process.platform !== 'linux') {
			return;
		}
		let watcher: FSWatcher | undefined;
		try {
			watcher = watch(join(configDir(), 'sessions'), () => this.scanner.schedule());
			watcher.on('error', () => undefined);
		} catch {
			// No sessions folder yet: the interval picks sessions up
		}
		const timer = setInterval(() => this.scanner.schedule(), SCAN_INTERVAL_MS);
		this._register(toDisposable(() => {
			watcher?.close();
			clearInterval(timer);
		}));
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
			this.onUpdate(await this.scanOnce());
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
		const parents = registry.length ? await readParents() : new Map<number, number>();
		for (const reg of registry) {
			let rootPid: number | undefined;
			let skip = !parents.has(reg.pid);
			for (let pid: number | undefined = reg.pid, hops = 0; !skip && pid && pid > 1 && hops < 32; pid = parents.get(pid), hops++) {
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
				entries.push({ sessionId: reg.sessionId, entries: read });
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

/** pid to parent pid, from /proc/<pid>/stat */
async function readParents(): Promise<Map<number, number>> {
	const parents = new Map<number, number>();
	let entries: string[];
	try {
		entries = await fs.readdir('/proc');
	} catch {
		return parents;
	}
	await Promise.all(entries.filter(entry => /^\d+$/.test(entry)).map(async pid => {
		try {
			const stat = await fs.readFile(`/proc/${pid}/stat`, 'utf8');
			// "pid (comm) state ppid ...": comm may hold spaces and parentheses
			const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
			parents.set(Number(pid), Number(rest[1]));
		} catch {
			// Exited meanwhile
		}
	}));
	return parents;
}
