/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as crypto from 'crypto';
import { promises as fs } from 'fs';
import * as os from 'os';
import { Emitter } from '../../../../base/common/event.js';
import { Disposable, DisposableStore, toDisposable } from '../../../../base/common/lifecycle.js';
import * as path from '../../../../base/common/path.js';
import { IProcessEnvironment } from '../../../../base/common/platform.js';
import { IAiCliOmpEvent, IAiCliOmpStart, IAiCliOmpUp } from '../../common/omp.js';
import { readClipboardFiles } from '../clipboardFiles.js';
import { findOmpCli } from './ompCli.js';
import { TspEngine } from './tspEngine.js';

/** Pasted images and files without a path go here (removed after a day) */
const PASTE_DIR = path.join(os.tmpdir(), 'tbltb-omp');
const IMAGE_EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp' };

interface ITab {
	readonly engine: TspEngine;
	readonly cwd: string;
	readonly store: DisposableStore;
}

/**
 * OMP tabs: the omp TUI run in a PTY that speaks the Tern Surface Protocol (`TspEngine`), its
 * document drawn by the chat app's `omp` page in a window editor. Keyed by the editor's id.
 */
export class OmpTabs extends Disposable {

	private readonly tabs = new Map<string, ITab>();
	private readonly _onEvent = this._register(new Emitter<IAiCliOmpEvent>());
	readonly onEvent = this._onEvent.event;

	constructor(
		private readonly env: () => IProcessEnvironment,
		/** Before omp writes `absPath` (the window takes the file's content first) */
		private readonly beforeWrite: (tabId: string, absPath: string, alreadyWritten: boolean) => void,
	) {
		super();
		this._register(toDisposable(() => {
			for (const tab of this.tabs.values()) {
				tab.store.dispose();
			}
			this.tabs.clear();
		}));
		void this.cleanPastes();
	}

	/** Starts the omp of tab `id`; an open one sends its document again (a reloaded editor) */
	async start(options: IAiCliOmpStart): Promise<void> {
		const open = this.tabs.get(options.id);
		if (open) {
			open.engine.dark = options.dark;
			open.engine.resize(options.cols, options.rows);
			this._onEvent.fire({ id: options.id, kind: 'tsp', msg: { t: 'reset', snap: open.engine.snapshot() } });
			return;
		}
		const cliPath = await findOmpCli(options.cliPath, this.env().PATH);
		const id = options.id;
		const engine = new TspEngine(options.cwd, options.cols, options.rows, { cliPath: () => cliPath, env: this.env }, (absPath, written) => this.beforeWrite(id, absPath, written), options.resume);
		engine.dark = options.dark;
		const store = new DisposableStore();
		store.add(engine);
		store.add(engine.onMessage(msg => this._onEvent.fire({ id, kind: 'tsp', msg })));
		store.add(engine.onTitle(title => this._onEvent.fire({ id, kind: 'title', title })));
		store.add(engine.onState(state => this._onEvent.fire({ id, kind: 'state', state })));
		store.add(engine.onActivity(activity => this._onEvent.fire({ id, kind: 'activity', activity })));
		store.add(engine.onSessionId(sessionId => this._onEvent.fire({ id, kind: 'session', sessionId })));
		store.add(engine.onError(message => this._onEvent.fire({ id, kind: 'error', message })));
		store.add(engine.onExit(code => this._onEvent.fire({ id, kind: 'tsp', msg: { t: 'exit', code } })));
		this.tabs.set(id, { engine, cwd: options.cwd, store });
		engine.start();
	}

	close(id: string): void {
		this.tabs.get(id)?.store.dispose();
		this.tabs.delete(id);
	}

	setDark(dark: boolean): void {
		for (const tab of this.tabs.values()) {
			tab.engine.dark = dark;
		}
	}

	/** A message of the tab's page */
	async receive(id: string, up: IAiCliOmpUp): Promise<void> {
		const tab = this.tabs.get(id);
		if (!tab) {
			return;
		}
		switch (up.type) {
			case 'input':
				tab.engine.write(up.data);
				break;
			case 'tspEvent':
				tab.engine.sendEvent(up.event);
				break;
			case 'resize':
				tab.engine.resize(up.cols, up.rows);
				break;
			case 'restart':
				tab.engine.start();
				break;
			case 'dropFiles':
				this.mention(tab, up.paths);
				break;
			case 'image':
				await this.attachImage(id, tab, up.mime, up.data);
				break;
			case 'file':
				await this.attachFile(id, tab, up.name, up.data);
				break;
			case 'pasteClipboard': {
				// A file copied in the OS file manager is only on the native clipboard; nothing there:
				// ^V, so omp reads the clipboard itself (images)
				const paths = await readClipboardFiles(this.env());
				if (paths.length) {
					this.mention(tab, paths);
				} else {
					tab.engine.write('\x16');
				}
				break;
			}
		}
	}

	/** Files become `@path` mentions (relative to the cwd inside it), typed as one bracketed paste; an image is attached */
	private mention(tab: ITab, paths: readonly string[]): void {
		// omp attaches an image when a paste holds only that image's path: one paste each
		const images = paths.filter(p => /\.(png|jpe?g|gif|webp)$/i.test(p));
		for (const image of images) {
			tab.engine.write('\x1b[200~' + image + '\x1b[201~');
		}
		const files = paths.filter(p => !images.includes(p));
		if (!files.length) {
			return;
		}
		const text = files.map(p => {
			const rel = path.relative(tab.cwd, p);
			const shown = rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel : p;
			return '@' + (/\s/.test(shown) ? '"' + shown + '"' : shown);
		}).join(' ') + ' ';
		tab.engine.write('\x1b[200~' + text + '\x1b[201~');
	}

	/** An image pasted in the page: saved to a file (named by its hash) whose path is pasted */
	private async attachImage(id: string, tab: ITab, mime: string, base64: string): Promise<void> {
		const bytes = Buffer.from(base64, 'base64');
		if (!bytes.length) {
			return;
		}
		const file = path.join(PASTE_DIR, crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 32) + '.' + (IMAGE_EXT[mime] ?? 'png'));
		if (await this.save(id, file, bytes)) {
			tab.engine.write('\x1b[200~' + file + '\x1b[201~');
		}
	}

	/** A file without a path (dropped from outside, pasted): saved, keeping its name, then mentioned */
	private async attachFile(id: string, tab: ITab, name: string, base64: string): Promise<void> {
		const bytes = Buffer.from(base64, 'base64');
		const base = path.basename(name || 'file').replace(/[\\/:*?"<>|\s]/g, '_') || 'file';
		const file = path.join(PASTE_DIR, crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 12) + '-' + base);
		if (await this.save(id, file, bytes)) {
			this.mention(tab, [file]);
		}
	}

	private async save(id: string, file: string, bytes: Buffer): Promise<boolean> {
		try {
			await fs.mkdir(PASTE_DIR, { recursive: true });
			await fs.writeFile(file, bytes, { flag: 'wx' }).catch(error => {
				if (error?.code !== 'EEXIST') {
					throw error;
				}
			});
			return true;
		} catch (error) {
			this._onEvent.fire({ id, kind: 'error', message: `Could not save the pasted file: ${error instanceof Error ? error.message : String(error)}` });
			return false;
		}
	}

	private async cleanPastes(): Promise<void> {
		try {
			for (const name of await fs.readdir(PASTE_DIR)) {
				const file = path.join(PASTE_DIR, name);
				const stat = await fs.stat(file);
				if (Date.now() - stat.mtimeMs > 24 * 3600 * 1000) {
					await fs.unlink(file);
				}
			}
		} catch {
			// no folder yet, or a file in use
		}
	}
}
