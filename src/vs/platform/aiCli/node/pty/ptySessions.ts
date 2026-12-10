/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { IPty } from 'node-pty';
import type { Terminal as HeadlessTerminal } from '@xterm/headless';
import type { SerializeAddon } from '@xterm/addon-serialize';
import { homedir } from 'os';
import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable, IDisposable } from '../../../../base/common/lifecycle.js';
import { IProcessEnvironment } from '../../../../base/common/platform.js';
import { IAiCliPtyEvent, IAiCliPtySnapshot, IAiCliPtyStart } from '../../common/pty.js';
import { getFreshEnv } from './freshEnv.js';

/** Lines kept by the headless mirror (as the extension did) */
const SCROLLBACK_LINES = 3000;
/** Output is sent to the window in batches: at most this long after the first byte... */
const FLUSH_MS = 4;
/** ...or as soon as this much is buffered */
const FLUSH_BYTES = 64 * 1024;

interface IPtyRecord {
	readonly id: string;
	cwd: string;
	shell: string | undefined;
	cols: number;
	rows: number;
	pty: IPty | undefined;
	subs: IDisposable[];
	/** Mirror of the screen, so a page built later can be redrawn exactly */
	readonly mirror: HeadlessTerminal;
	readonly serializer: SerializeAddon;
	title: string;
	exited: boolean;
	exitCode: number;
	pending: string;
}

export function defaultShell(env: IProcessEnvironment): string {
	if (process.platform === 'win32') {
		return env.ComSpec || 'powershell.exe';
	}
	return env.SHELL || '/bin/bash';
}

/**
 * The Agent page's terminals (ported from the extension's PtySession and the pty half of
 * TerminalSessionStore): a pty per tab, mirrored into a headless xterm.
 */
export class PtySessions extends Disposable {

	private readonly records = new Map<string, IPtyRecord>();

	private readonly _onEvent = this._register(new Emitter<IAiCliPtyEvent>());
	readonly onEvent: Event<IAiCliPtyEvent> = this._onEvent.event;

	/** The shells' pids changed (one started or exited) */
	private readonly _onDidChangePids = this._register(new Emitter<void>());
	readonly onDidChangePids: Event<void> = this._onDidChangePids.event;

	private flushTimer: ReturnType<typeof setTimeout> | undefined;

	constructor(private readonly getEnv: () => IProcessEnvironment) {
		super();
	}

	pids(): number[] {
		const pids: number[] = [];
		for (const rec of this.records.values()) {
			if (rec.pty) {
				pids.push(rec.pty.pid);
			}
		}
		return pids;
	}

	async create(start: IAiCliPtyStart): Promise<void> {
		if (this.records.has(start.id)) {
			return;
		}
		const cols = Math.max(1, start.cols | 0);
		const rows = Math.max(1, start.rows | 0);
		const { Terminal } = (await import('@xterm/headless')).default;
		const { SerializeAddon } = await import('@xterm/addon-serialize');
		const mirror = new Terminal({ cols, rows, scrollback: SCROLLBACK_LINES, allowProposedApi: true });
		const serializer = new SerializeAddon();
		// The addon is typed against @xterm/xterm; the headless Terminal has the same buffer API.
		mirror.loadAddon(serializer as unknown as Parameters<HeadlessTerminal['loadAddon']>[0]);
		if (this.records.has(start.id)) { // created while the modules loaded
			mirror.dispose();
			return;
		}
		const rec: IPtyRecord = {
			id: start.id, cwd: start.cwd || homedir(), shell: start.shell, cols, rows,
			pty: undefined, subs: [], mirror, serializer, title: '', exited: false, exitCode: 0, pending: '',
		};
		mirror.onTitleChange(title => {
			rec.title = title;
			this._onEvent.fire({ type: 'title', id: rec.id, title });
		});
		this.records.set(rec.id, rec);
		await this.spawn(rec);
	}

	write(id: string, data: string): void {
		this.records.get(id)?.pty?.write(data);
	}

	resize(id: string, cols: number, rows: number): void {
		const rec = this.records.get(id);
		if (!rec) {
			return;
		}
		rec.cols = Math.max(1, cols | 0);
		rec.rows = Math.max(1, rows | 0);
		try {
			rec.pty?.resize(rec.cols, rec.rows);
		} catch {
			// a pty can be in a transient state while it shuts down
		}
		try {
			rec.mirror.resize(rec.cols, rec.rows);
		} catch {
			// ignore
		}
	}

	/** Starts a fresh shell under the same id after the previous one exited */
	async restart(id: string): Promise<void> {
		const rec = this.records.get(id);
		if (!rec) {
			return;
		}
		this.killPty(rec);
		rec.exited = false;
		rec.exitCode = 0;
		rec.mirror.reset();
		await this.spawn(rec);
	}

	close(id: string): void {
		const rec = this.records.get(id);
		if (!rec) {
			return;
		}
		this.records.delete(id);
		this.killPty(rec);
		rec.mirror.dispose();
		this._onDidChangePids.fire();
	}

	/** The screens of `ids` (all terminals when undefined), once the mirrors caught up with the output */
	async snapshot(ids?: readonly string[]): Promise<IAiCliPtySnapshot[]> {
		this.flush();
		const records = [...this.records.values()].filter(rec => !ids || ids.includes(rec.id));
		await Promise.all(records.map(rec => new Promise<void>(resolve => rec.mirror.write('', resolve))));
		return records.filter(rec => this.records.has(rec.id)).map(rec => ({
			id: rec.id,
			serialized: rec.serializer.serialize(),
			cols: rec.cols,
			rows: rec.rows,
			exited: rec.exited,
			exitCode: rec.exitCode,
			title: rec.title,
			pid: rec.pty?.pid,
		}));
	}

	override dispose(): void {
		if (this.flushTimer) {
			clearTimeout(this.flushTimer);
		}
		for (const rec of this.records.values()) {
			this.killPty(rec);
			rec.mirror.dispose();
		}
		this.records.clear();
		super.dispose();
	}

	private async spawn(rec: IPtyRecord): Promise<void> {
		const env = this.getEnv();
		const file = rec.shell || defaultShell(env);
		let pty: IPty;
		try {
			const ptyModule = await import('node-pty');
			pty = ptyModule.spawn(file, [], {
				name: 'xterm-256color',
				cols: rec.cols,
				rows: rec.rows,
				cwd: rec.cwd,
				env: getFreshEnv(env),
			});
		} catch (err) {
			this._onEvent.fire({ type: 'error', id: rec.id, message: `failed to spawn ${file}: ${err instanceof Error ? err.message : String(err)}` });
			return;
		}
		if (!this.records.has(rec.id)) { // closed while node-pty loaded
			pty.kill();
			return;
		}
		rec.pty = pty;
		rec.subs.push(
			pty.onData(data => {
				rec.mirror.write(data);
				this.queue(rec, data);
			}),
			pty.onExit(({ exitCode }) => {
				if (rec.pty !== pty) {
					return;
				}
				this.flush();
				rec.pty = undefined;
				rec.exited = true;
				rec.exitCode = exitCode;
				this._onEvent.fire({ type: 'exit', id: rec.id, code: exitCode });
				this._onDidChangePids.fire();
			}),
		);
		this._onDidChangePids.fire();
	}

	private killPty(rec: IPtyRecord): void {
		for (const d of rec.subs.splice(0)) {
			d.dispose();
		}
		const pty = rec.pty;
		rec.pty = undefined;
		rec.pending = '';
		try {
			pty?.kill();
		} catch {
			// already gone
		}
	}

	private queue(rec: IPtyRecord, data: string): void {
		rec.pending += data;
		if (rec.pending.length >= FLUSH_BYTES) {
			this.flush();
		} else if (!this.flushTimer) {
			this.flushTimer = setTimeout(() => this.flush(), FLUSH_MS);
		}
	}

	private flush(): void {
		if (this.flushTimer) {
			clearTimeout(this.flushTimer);
			this.flushTimer = undefined;
		}
		for (const rec of this.records.values()) {
			if (rec.pending) {
				const data = rec.pending;
				rec.pending = '';
				this._onEvent.fire({ type: 'data', id: rec.id, data });
			}
		}
	}
}
