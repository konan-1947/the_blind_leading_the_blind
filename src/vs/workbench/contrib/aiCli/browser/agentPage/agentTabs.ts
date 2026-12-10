/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable, DisposableStore, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { basename } from '../../../../../base/common/path.js';
import { OS } from '../../../../../base/common/platform.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { IAiCliPtyEvent } from '../../../../../platform/aiCli/common/pty.js';
import { ITerminalProfileResolverService } from '../../../terminal/common/terminal.js';
import { IAiCliHostService } from '../../common/aiCliHostService.js';

/** Kind of a tab of the Agent page (the extension's `SessionKind`) */
export type AgentTabKind = 'terminal' | 'claude' | 'ompv';

/** The page's split layout (the extension's `LayoutNode`, built and read by paneLayout.js) */
export type AgentLayoutNode =
	| { type: 'group'; tabs: string[]; active?: string; focused?: boolean }
	| { type: 'split'; dir: 'row' | 'col'; sizes: number[]; children: AgentLayoutNode[] };

/** What a rebuilt page draws a tab from (the extension's `SessionSnapshot`) */
export interface IAgentTabSnapshot {
	readonly id: string;
	readonly title: string;
	readonly rawTitle: string;
	readonly userTitle?: string;
	readonly kind: AgentTabKind;
	readonly serialized: string;
	readonly cols: number;
	readonly rows: number;
	readonly exited: boolean;
	readonly exitCode: number;
	readonly resume?: string;
	readonly fork?: boolean;
	readonly tsp?: unknown;
}

export interface IAgentTabCreated {
	readonly id: string;
	readonly title: string;
	readonly kind: AgentTabKind;
	readonly resume?: string;
	readonly fork?: boolean;
	readonly prompt?: string;
	readonly parent?: string;
}

export interface IAgentTabInfo {
	readonly id: string;
	readonly kind: AgentTabKind;
	readonly title: string;
	readonly exited: boolean;
	readonly pid?: number;
	readonly claudeSessionId?: string;
	readonly parentId?: string;
}

interface ITabRecord {
	readonly id: string;
	readonly kind: AgentTabKind;
	title: string;
	rawTitle: string;
	/** Name the user gave the tab (Sessions → Rename): wins over every automatic title */
	userTitle?: string;
	exited: boolean;
	exitCode: number;
	cols: number;
	rows: number;
	pid?: number;
}

export const IAiCliAgentTabs = createDecorator<IAiCliAgentTabs>('aiCliAgentTabs');

/**
 * The tabs of the Agent page (the extension's TerminalSessionStore): they outlive the page's
 * webview, which can be rebuilt (side view ↔ Agent panel) and redrawn from `snapshot()`.
 * Terminals run in the AI CLI host (`IAiCliHost.createPty`).
 */
export interface IAiCliAgentTabs {
	readonly _serviceBrand: undefined;

	readonly onCreated: Event<IAgentTabCreated>;
	readonly onClosed: Event<string>;
	readonly onData: Event<{ readonly id: string; readonly data: string }>;
	readonly onExit: Event<{ readonly id: string; readonly code: number }>;
	readonly onError: Event<{ readonly id: string; readonly message: string }>;
	readonly onTitle: Event<{ readonly id: string; readonly title: string; readonly user?: string }>;
	/** A tab asked to come to front (Sessions menu, a sub session's link) */
	readonly onActivate: Event<string>;
	readonly onActiveChanged: Event<string | undefined>;
	/** Tabs opened, closed or renamed */
	readonly onDidChange: Event<void>;

	readonly size: number;
	activeId: string | undefined;
	layout: AgentLayoutNode | undefined;

	/** A new terminal tab; `command` is typed into its shell once it starts (an agent CLI) */
	createTerminal(cols: number, rows: number, command?: string): string;
	write(id: string, data: string): void;
	resize(id: string, cols: number, rows: number): void;
	/** A fresh shell under the same id after the previous one exited */
	restart(id: string): void;
	/** Closes a tab; when the last one closes a terminal takes its place */
	close(id: string): void;
	/** An empty title goes back to the automatic one */
	rename(id: string, title: string): void;
	activate(id: string): void;
	has(id: string): boolean;
	kindOf(id: string): AgentTabKind | undefined;
	titleOf(id: string): string | undefined;
	userTitleOf(id: string): string | undefined;
	tabs(): IAgentTabInfo[];
	snapshot(): Promise<IAgentTabSnapshot[]>;
}

export class AiCliAgentTabs extends Disposable implements IAiCliAgentTabs {

	declare readonly _serviceBrand: undefined;

	private readonly records = new Map<string, ITabRecord>();
	private nextNum = 0;

	private readonly _onCreated = this._register(new Emitter<IAgentTabCreated>());
	readonly onCreated = this._onCreated.event;
	private readonly _onClosed = this._register(new Emitter<string>());
	readonly onClosed = this._onClosed.event;
	private readonly _onData = this._register(new Emitter<{ readonly id: string; readonly data: string }>());
	readonly onData = this._onData.event;
	private readonly _onExit = this._register(new Emitter<{ readonly id: string; readonly code: number }>());
	readonly onExit = this._onExit.event;
	private readonly _onError = this._register(new Emitter<{ readonly id: string; readonly message: string }>());
	readonly onError = this._onError.event;
	private readonly _onTitle = this._register(new Emitter<{ readonly id: string; readonly title: string; readonly user?: string }>());
	readonly onTitle = this._onTitle.event;
	private readonly _onActivate = this._register(new Emitter<string>());
	readonly onActivate = this._onActivate.event;
	private readonly _onActiveChanged = this._register(new Emitter<string | undefined>());
	readonly onActiveChanged = this._onActiveChanged.event;
	private readonly _onDidChange = this._register(new Emitter<void>());
	readonly onDidChange = this._onDidChange.event;

	private _activeId: string | undefined;
	layout: AgentLayoutNode | undefined;

	private readonly hostListener = this._register(new MutableDisposable<DisposableStore>());
	private shellName = 'bash';

	constructor(
		@IAiCliHostService private readonly hostService: IAiCliHostService,
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@ITerminalProfileResolverService private readonly profileResolver: ITerminalProfileResolverService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
		// A restarted host lost its shells: their tabs show as exited, and restart from there
		this._register(this.hostService.onDidRestart(() => {
			this.hostListener.clear();
			for (const rec of this.records.values()) {
				if (rec.kind === 'terminal' && !rec.exited) {
					rec.exited = true;
					rec.exitCode = -1;
					rec.pid = undefined;
					this._onExit.fire({ id: rec.id, code: -1 });
				}
			}
			if (this.records.size) {
				void this.listenToHost();
			}
		}));
	}

	get size(): number {
		return this.records.size;
	}

	get activeId(): string | undefined {
		return this._activeId;
	}

	set activeId(id: string | undefined) {
		if (id !== undefined && !this.records.has(id)) {
			return;
		}
		if (this._activeId !== id) {
			this._activeId = id;
			this._onActiveChanged.fire(id);
		}
	}

	createTerminal(cols: number, rows: number, command?: string): string {
		const id = this.nextId();
		const rec: ITabRecord = {
			id, kind: 'terminal', title: this.shellName, rawTitle: '', exited: false, exitCode: 0,
			cols: Math.max(1, cols | 0), rows: Math.max(1, rows | 0),
		};
		this.records.set(id, rec);
		this.activeId = id;
		this._onCreated.fire({ id, title: rec.title, kind: rec.kind });
		this._onDidChange.fire();
		void this.startPty(rec, command);
		return id;
	}

	write(id: string, data: string): void {
		if (this.records.get(id)?.kind === 'terminal') {
			void this.host(host => host.writePty(id, data));
		}
	}

	resize(id: string, cols: number, rows: number): void {
		const rec = this.records.get(id);
		if (!rec) {
			return;
		}
		rec.cols = Math.max(1, cols | 0);
		rec.rows = Math.max(1, rows | 0);
		if (rec.kind === 'terminal') {
			void this.host(host => host.resizePty(id, rec.cols, rec.rows));
		}
	}

	restart(id: string): void {
		const rec = this.records.get(id);
		if (rec?.kind !== 'terminal') {
			return;
		}
		rec.exited = false;
		rec.exitCode = 0;
		void this.host(async host => {
			await this.listenToHost();
			// After a host restart the shell is not there to restart: start it again
			const known = (await host.snapshotPtys([id])).length > 0;
			await (known ? host.restartPty(id) : host.createPty({ id, cwd: this.cwd(), cols: rec.cols, rows: rec.rows, shell: await this.shell() }));
		});
	}

	close(id: string): void {
		const rec = this.records.get(id);
		if (!rec) {
			return;
		}
		this.records.delete(id);
		if (rec.kind === 'terminal') {
			void this.host(host => host.closePty(id));
		}
		if (this._activeId === id) {
			this.activeId = undefined;
		}
		this._onClosed.fire(id);
		this._onDidChange.fire();
		if (this.records.size === 0) {
			this.createTerminal(80, 24);
		}
	}

	rename(id: string, title: string): void {
		const rec = this.records.get(id);
		if (!rec) {
			return;
		}
		rec.userTitle = title.trim() || undefined;
		this._onTitle.fire({ id, title: rec.title, user: rec.userTitle ?? '' });
		this._onDidChange.fire();
	}

	activate(id: string): void {
		if (this.records.has(id)) {
			this.activeId = id;
			this._onActivate.fire(id);
		}
	}

	has(id: string): boolean {
		return this.records.has(id);
	}

	kindOf(id: string): AgentTabKind | undefined {
		return this.records.get(id)?.kind;
	}

	titleOf(id: string): string | undefined {
		const rec = this.records.get(id);
		return rec && (rec.userTitle ?? (rec.rawTitle || rec.title));
	}

	userTitleOf(id: string): string | undefined {
		return this.records.get(id)?.userTitle;
	}

	tabs(): IAgentTabInfo[] {
		return [...this.records.values()].map(rec => ({
			id: rec.id,
			kind: rec.kind,
			title: rec.userTitle ?? (rec.rawTitle || rec.title),
			exited: rec.exited,
			pid: rec.pid,
		}));
	}

	async snapshot(): Promise<IAgentTabSnapshot[]> {
		const terminals = [...this.records.values()].filter(rec => rec.kind === 'terminal').map(rec => rec.id);
		const screens = new Map<string, { serialized: string; rawTitle: string }>();
		if (terminals.length) {
			try {
				const host = await this.hostService.host();
				for (const snap of await host.snapshotPtys(terminals)) {
					screens.set(snap.id, { serialized: snap.serialized, rawTitle: snap.title });
				}
			} catch (error) {
				this.logService.error('[aiCli] Agent page: could not read the terminals', error);
			}
		}
		return [...this.records.values()].map(rec => ({
			id: rec.id,
			title: rec.title,
			rawTitle: screens.get(rec.id)?.rawTitle ?? rec.rawTitle,
			userTitle: rec.userTitle,
			kind: rec.kind,
			serialized: screens.get(rec.id)?.serialized ?? '',
			cols: rec.cols,
			rows: rec.rows,
			exited: rec.exited,
			exitCode: rec.exitCode,
		}));
	}

	private nextId(): string {
		this.nextNum += 1;
		return `s${this.nextNum}`;
	}

	/** The first workspace folder (the extension's `sessionCwd`); the host falls back to the home folder */
	private cwd(): string {
		const folder = this.workspaceService.getWorkspace().folders[0];
		return folder?.uri.scheme === 'file' ? folder.uri.fsPath : '';
	}

	/** The user's default shell, as the terminal resolves it (the extension used `vscode.env.shell`) */
	private async shell(): Promise<string | undefined> {
		try {
			const shell = await this.profileResolver.getDefaultShell({ remoteAuthority: undefined, os: OS });
			this.shellName = basename(shell).replace(/\.exe$/i, '') || this.shellName;
			return shell;
		} catch {
			return undefined;
		}
	}

	private async startPty(rec: ITabRecord, command: string | undefined): Promise<void> {
		const shell = await this.shell();
		if (rec.title !== this.shellName && !rec.rawTitle) {
			rec.title = this.shellName;
			this._onTitle.fire({ id: rec.id, title: rec.title, user: rec.userTitle ?? '' });
		}
		await this.host(async host => {
			await this.listenToHost();
			await host.createPty({ id: rec.id, cwd: this.cwd(), cols: rec.cols, rows: rec.rows, shell });
			if (command && this.records.has(rec.id)) {
				// The pty buffers input until the shell reads it, so the command runs once it starts
				await host.writePty(rec.id, command + '\r');
			}
		});
	}

	private async listenToHost(): Promise<void> {
		if (this.hostListener.value) {
			return;
		}
		const host = await this.hostService.host();
		if (this.hostListener.value) {
			return;
		}
		const store = new DisposableStore();
		store.add(host.onPtyEvent(event => this.onPtyEvent(event)));
		this.hostListener.value = store;
	}

	private onPtyEvent(event: IAiCliPtyEvent): void {
		const rec = this.records.get(event.id);
		if (!rec) {
			return;
		}
		switch (event.type) {
			case 'data':
				this._onData.fire({ id: rec.id, data: event.data });
				break;
			case 'exit':
				rec.exited = true;
				rec.exitCode = event.code;
				rec.pid = undefined;
				this._onExit.fire({ id: rec.id, code: event.code });
				break;
			case 'title':
				rec.rawTitle = event.title;
				break;
			case 'error':
				this._onError.fire({ id: rec.id, message: event.message });
				break;
		}
	}

	private async host(run: (host: Awaited<ReturnType<IAiCliHostService['host']>>) => Promise<unknown>): Promise<void> {
		try {
			await run(await this.hostService.host());
		} catch (error) {
			this.logService.error('[aiCli] Agent page terminal', error);
		}
	}
}
