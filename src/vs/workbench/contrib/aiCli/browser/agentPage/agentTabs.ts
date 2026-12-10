/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable, DisposableStore, MutableDisposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { basename } from '../../../../../base/common/path.js';
import { OS } from '../../../../../base/common/platform.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IStorageService, StorageScope, StorageTarget, WillSaveStateReason } from '../../../../../platform/storage/common/storage.js';
import { isDark } from '../../../../../platform/theme/common/theme.js';
import { IThemeService } from '../../../../../platform/theme/common/themeService.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { IAiCliClaudeUiMessage, IAiCliClaudeUiTabRequest, IAiCliHost } from '../../../../../platform/aiCli/common/aiCliHost.js';
import { IAiCliOmpEvent, IAiCliOmpUp, OmpDown } from '../../../../../platform/aiCli/common/omp.js';
import { IAiCliPtyEvent } from '../../../../../platform/aiCli/common/pty.js';
import { IPathService } from '../../../../services/path/common/pathService.js';
import { ITerminalProfileResolverService } from '../../../terminal/common/terminal.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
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
	readonly parent?: string;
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
	/** The user named it */
	readonly userTitle?: boolean;
}

export interface IAgentClaudeStart {
	/** Conversation to open */
	readonly resume?: string;
	/** `resume` is a conversation to open a copy of */
	readonly fork?: boolean;
	/** First message to send */
	readonly prompt?: string;
	/** Id to give the tab (one the chat backend already tracks: a sub session) */
	readonly id?: string;
	readonly title?: string;
	/** The chat this one is a sub session of: it opens in the background */
	readonly parentId?: string;
}

export interface IAgentOmpStart {
	/** omp session to open again */
	readonly resume?: string;
	/** omp's title, or with `userTitle` the user's */
	readonly title?: string;
	readonly userTitle?: boolean;
}

interface ITabRecord {
	readonly id: string;
	readonly kind: AgentTabKind;
	/** The automatic title: the shell's name, the chat's, omp's */
	title: string;
	rawTitle: string;
	/** Name the user gave the tab (Sessions → Rename): wins over every automatic title */
	userTitle?: string;
	exited: boolean;
	exitCode: number;
	cols: number;
	rows: number;
	pid?: number;
	/** Claude: the conversation shown; OMP: its omp session */
	resume?: string;
	/** Claude: the conversation a new tab opens a copy of, until it has its own */
	forkOf?: string;
	/** Claude: the tab that started this sub session */
	parentId?: string;
	/** OMP: omp runs for this tab */
	ompStarted?: boolean;
	/** OMP: settles once omp was asked to start: messages wait for it */
	ompStart?: Promise<unknown>;
}

/** Workspace storage key of the chat tabs kept across reloads (the extension's `ai-cli-diff-view.chatTabs`) */
export const AGENT_TABS_KEY = 'aiCli.agentTabs';

type PersistedTab =
	| { id: string; kind: 'claude'; title: string; resume?: string; forkOf?: string; parentId?: string; userTitle?: string }
	| { id: string; kind: 'ompv'; title: string; resume?: string; userTitle?: string };

interface IPersistedTabs {
	v: 1;
	tabs: PersistedTab[];
	layout?: AgentLayoutNode;
	activeId?: string;
}

const CLAUDE_TITLE = 'Claude Code';
const OMP_TITLE = 'OMP';

export const IAiCliAgentTabs = createDecorator<IAiCliAgentTabs>('aiCliAgentTabs');

/**
 * The tabs of the Agent page (the extension's TerminalSessionStore): they outlive the page's
 * webview, which can be rebuilt (side view ↔ Agent panel) and redrawn from `snapshot()`.
 * Terminals run in the AI CLI host (`IAiCliHost.createPty`), Claude UI tabs talk to its chat
 * backend, OMP tabs to its omp. Chat tabs are kept across reloads (a shell cannot come back).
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
	/** A chat protocol message for a Claude UI tab, or for all of them when `id` is undefined */
	readonly onClaudeUi: Event<{ readonly id: string | undefined; readonly payload: unknown }>;
	/** A message for an OMP tab's page (TSP, or its exit) */
	readonly onTsp: Event<{ readonly id: string; readonly msg: OmpDown }>;
	/** What OMP tabs' omp did (activity, state, title, exit) */
	readonly onOmpEvent: Event<IAiCliOmpEvent>;
	/** A Claude UI tab's page sent its first message: its chat runs */
	readonly onClaudeReady: Event<string>;

	readonly size: number;
	activeId: string | undefined;
	layout: AgentLayoutNode | undefined;

	/** A new terminal tab; `command` is typed into its shell once it starts (an agent CLI) */
	createTerminal(cols: number, rows: number, command?: string): string;
	createClaude(start?: IAgentClaudeStart): string;
	createOmp(start?: IAgentOmpStart): string;
	write(id: string, data: string): void;
	resize(id: string, cols: number, rows: number): void;
	/** A fresh shell (or omp) under the same id after the previous one exited */
	restart(id: string): void;
	/** Closes a tab; when the last one closes a terminal takes its place */
	close(id: string): void;
	/** An empty title goes back to the automatic one */
	rename(id: string, title: string): void;
	/** A title the chat or Haiku gave: shown unless the user named the tab */
	setAutoTitle(id: string, title: string): void;
	activate(id: string): void;
	has(id: string): boolean;
	kindOf(id: string): AgentTabKind | undefined;
	titleOf(id: string): string | undefined;
	userTitleOf(id: string): string | undefined;
	tabs(): IAgentTabInfo[];
	snapshot(): Promise<IAgentTabSnapshot[]>;
	/** A Claude UI tab's page has sent a message since it was (re)built */
	isClaudeReady(id: string): boolean;
	/** A page was rebuilt: its chats and omp pages start over */
	pageReset(): void;
	/** A protocol message from a Claude UI tab's page, for the chat backend */
	sendClaudeUi(id: string, message: unknown): void;
	/** A message from an OMP tab's page (its bridge.ts) */
	sendOmp(id: string, message: IAiCliOmpUp | { readonly type: 'hello' }): void;
}

export class AiCliAgentTabs extends Disposable implements IAiCliAgentTabs {

	declare readonly _serviceBrand: undefined;

	private readonly records = new Map<string, ITabRecord>();
	private nextNum = 0;
	private readonly readyChats = new Set<string>();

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
	private readonly _onClaudeUi = this._register(new Emitter<{ readonly id: string | undefined; readonly payload: unknown }>());
	readonly onClaudeUi = this._onClaudeUi.event;
	private readonly _onTsp = this._register(new Emitter<{ readonly id: string; readonly msg: OmpDown }>());
	readonly onTsp = this._onTsp.event;
	private readonly _onOmpEvent = this._register(new Emitter<IAiCliOmpEvent>());
	readonly onOmpEvent = this._onOmpEvent.event;
	private readonly _onClaudeReady = this._register(new Emitter<string>());
	readonly onClaudeReady = this._onClaudeReady.event;

	private _activeId: string | undefined;
	private _layout: AgentLayoutNode | undefined;

	private readonly hostListener = this._register(new MutableDisposable<DisposableStore>());
	private shellName = 'bash';
	private persistTimer: ReturnType<typeof setTimeout> | undefined;
	/** OMP tabs waiting for their page's size to start omp (a page that never reports it: 1 s) */
	private readonly ompStartTimers = new Map<string, ReturnType<typeof setTimeout>>();

	constructor(
		@IAiCliHostService private readonly hostService: IAiCliHostService,
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@ITerminalProfileResolverService private readonly profileResolver: ITerminalProfileResolverService,
		@ILogService private readonly logService: ILogService,
		@IStorageService private readonly storageService: IStorageService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IThemeService private readonly themeService: IThemeService,
		@IPathService private readonly pathService: IPathService,
	) {
		super();
		// A restarted host lost its shells and omps, and its chats start over
		this._register(this.hostService.onDidRestart(() => {
			this.hostListener.clear();
			for (const rec of this.records.values()) {
				if (rec.kind === 'terminal' && !rec.exited) {
					rec.exited = true;
					rec.exitCode = -1;
					rec.pid = undefined;
					this._onExit.fire({ id: rec.id, code: -1 });
				}
				rec.ompStarted = false;
			}
			if (this.records.size) {
				void this.listenToHost();
			}
		}));
		this._register(this.themeService.onDidColorThemeChange(() => {
			if ([...this.records.values()].some(rec => rec.ompStarted)) {
				void this.host(host => host.setOmpDark(this.dark()));
			}
		}));
		this._register(this.storageService.onWillSaveState(e => {
			if (e.reason === WillSaveStateReason.SHUTDOWN) {
				this.persistNow();
			}
		}));
		this._register(toDisposable(() => {
			// The last change is kept
			if (this.persistTimer) {
				this.persistNow();
			}
			this.ompStartTimers.forEach(timer => clearTimeout(timer));
		}));
		this.restoreChats();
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
			this.schedulePersist();
		}
	}

	get layout(): AgentLayoutNode | undefined {
		return this._layout;
	}

	set layout(layout: AgentLayoutNode | undefined) {
		this._layout = layout;
		this.schedulePersist();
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

	createClaude(start: IAgentClaudeStart = {}): string {
		const id = start.id && !this.records.has(start.id) ? start.id : this.nextId();
		const parentId = start.parentId && this.records.has(start.parentId) ? start.parentId : undefined;
		const rec: ITabRecord = {
			id, kind: 'claude', title: start.title || CLAUDE_TITLE, rawTitle: '', exited: false, exitCode: 0, cols: 80, rows: 24,
			resume: start.fork ? undefined : start.resume,
			forkOf: start.fork ? start.resume : undefined,
			parentId,
		};
		this.records.set(id, rec);
		if (!parentId) {
			this.activeId = id;
		}
		void this.listenToHost();
		if (start.title || parentId) {
			// The backend needs them for sub sessions (a restored chat's backend starts empty)
			void this.host(host => host.updateClaudeUiTab(id, { title: start.title, parentId }));
		}
		this._onCreated.fire({
			id, title: rec.title, kind: 'claude',
			resume: rec.resume ?? rec.forkOf, fork: !rec.resume && !!rec.forkOf,
			prompt: start.prompt || undefined, parent: parentId,
		});
		this._onDidChange.fire();
		this.schedulePersist();
		return id;
	}

	createOmp(start: IAgentOmpStart = {}): string {
		const id = this.nextId();
		const rec: ITabRecord = {
			id, kind: 'ompv', title: start.title && !start.userTitle ? ompTitle(start.title) : OMP_TITLE,
			userTitle: start.userTitle ? start.title : undefined,
			rawTitle: '', exited: false, exitCode: 0, cols: 100, rows: 30, resume: start.resume,
		};
		this.records.set(id, rec);
		this.activeId = id;
		void this.listenToHost();
		this._onCreated.fire({ id, title: rec.userTitle ?? rec.title, kind: 'ompv' });
		this._onDidChange.fire();
		this.schedulePersist();
		return id;
	}

	write(id: string, data: string): void {
		const kind = this.records.get(id)?.kind;
		if (kind === 'terminal') {
			void this.host(host => host.writePty(id, data));
		} else if (kind === 'ompv') {
			this.sendOmp(id, { type: 'input', data });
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
		} else if (rec.kind === 'ompv') {
			if (rec.ompStarted) {
				this.toOmp(rec, { type: 'resize', cols: rec.cols, rows: rec.rows });
			} else {
				this.startOmp(rec);
			}
		}
	}

	restart(id: string): void {
		const rec = this.records.get(id);
		if (rec?.kind === 'ompv') {
			rec.exited = false;
			if (rec.ompStarted) {
				this.toOmp(rec, { type: 'restart' });
			} else {
				this.startOmp(rec);
			}
			return;
		}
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
			await this.readPid(host, rec);
		});
	}

	close(id: string): void {
		const rec = this.records.get(id);
		if (!rec) {
			return;
		}
		this.records.delete(id);
		this.readyChats.delete(id);
		clearTimeout(this.ompStartTimers.get(id));
		this.ompStartTimers.delete(id);
		switch (rec.kind) {
			case 'terminal': void this.host(host => host.closePty(id)); break;
			case 'claude': void this.host(host => host.releaseClaudeUiTab(id)); break;
			case 'ompv': {
				// After what was sent before (a restart must not outlive the tab)
				const closeOmp = () => this.host(host => host.closeOmp(id));
				void (rec.ompStart ? rec.ompStart.then(closeOmp) : closeOmp());
				break;
			}
		}
		// Sub sessions of a closed tab become tabs of their own
		for (const other of this.records.values()) {
			if (other.parentId === id) {
				other.parentId = undefined;
			}
		}
		if (this._activeId === id) {
			this.activeId = undefined;
		}
		this._onClosed.fire(id);
		this._onDidChange.fire();
		this.schedulePersist();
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
		this.schedulePersist();
	}

	setAutoTitle(id: string, title: string): void {
		const rec = this.records.get(id);
		const next = title.trim();
		if (!rec || !next || rec.title === next) {
			return;
		}
		rec.title = next;
		this._onTitle.fire({ id, title: next, user: rec.userTitle ?? '' });
		this._onDidChange.fire();
		this.schedulePersist();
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
		return rec && (rec.userTitle ?? (rec.kind === 'terminal' && rec.rawTitle || rec.title));
	}

	userTitleOf(id: string): string | undefined {
		return this.records.get(id)?.userTitle;
	}

	tabs(): IAgentTabInfo[] {
		return [...this.records.values()].map(rec => ({
			id: rec.id,
			kind: rec.kind,
			title: this.titleOf(rec.id)!,
			exited: rec.exited,
			pid: rec.pid,
			claudeSessionId: rec.kind === 'claude' ? rec.resume : undefined,
			parentId: rec.parentId,
			userTitle: !!rec.userTitle,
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
			resume: rec.kind === 'claude' ? rec.resume ?? rec.forkOf : undefined,
			fork: rec.kind === 'claude' && !rec.resume && !!rec.forkOf,
			parent: rec.parentId,
		}));
	}

	isClaudeReady(id: string): boolean {
		return this.readyChats.has(id);
	}

	pageReset(): void {
		this.readyChats.clear();
		// omp sends its document again once the new page reports its size
		for (const rec of this.records.values()) {
			rec.ompStarted = false;
		}
	}

	sendClaudeUi(id: string, message: unknown): void {
		if (this.records.get(id)?.kind !== 'claude') {
			return;
		}
		if (!this.readyChats.has(id)) {
			this.readyChats.add(id);
			this._onClaudeReady.fire(id);
		}
		void this.host(async host => {
			await this.listenToHost();
			await host.sendClaudeUiMessage(id, message);
		});
	}

	sendOmp(id: string, message: IAiCliOmpUp | { readonly type: 'hello' }): void {
		const rec = this.records.get(id);
		if (rec?.kind !== 'ompv') {
			return;
		}
		switch (message.type) {
			case 'hello':
				// A page loaded (again): omp starts, or sends its document again, once the page is sized
				rec.ompStarted = false;
				clearTimeout(this.ompStartTimers.get(id));
				this.ompStartTimers.set(id, setTimeout(() => this.startOmp(rec), 1000));
				return;
			case 'resize':
				this.resize(id, message.cols, message.rows);
				return;
			case 'restart':
				this.restart(id);
				return;
		}
		this.toOmp(rec, message);
	}

	/** A message for a tab's omp, after its start */
	private toOmp(rec: ITabRecord, message: IAiCliOmpUp): void {
		const send = () => this.host(host => host.sendOmpMessage(rec.id, message));
		rec.ompStart = rec.ompStart ? rec.ompStart.then(send) : send();
	}

	private startOmp(rec: ITabRecord): void {
		clearTimeout(this.ompStartTimers.get(rec.id));
		this.ompStartTimers.delete(rec.id);
		if (rec.ompStarted || !this.records.has(rec.id)) {
			return;
		}
		rec.ompStarted = true;
		const started = this.host(async host => {
			await this.listenToHost();
			await host.startOmp({
				id: rec.id,
				cwd: this.cwd() || this.pathService.resolvedUserHome?.fsPath || '/',
				cols: rec.cols,
				rows: rec.rows,
				resume: rec.resume,
				dark: this.dark(),
				cliPath: this.configurationService.getValue<string>(AiCliSetting.OmpCliPath) || undefined,
			});
		});
		rec.ompStart = started;
		void started.then(ok => {
			if (!ok) {
				rec.ompStarted = false;
			}
		});
	}

	private nextId(): string {
		do {
			this.nextNum += 1;
		} while (this.records.has(`s${this.nextNum}`));
		return `s${this.nextNum}`;
	}

	/** The first workspace folder (the extension's `sessionCwd`); the host falls back to the home folder */
	private cwd(): string {
		const folder = this.workspaceService.getWorkspace().folders[0];
		return folder?.uri.scheme === 'file' ? folder.uri.fsPath : '';
	}

	private dark(): boolean {
		return isDark(this.themeService.getColorTheme().type);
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
			await this.readPid(host, rec);
			if (command && this.records.has(rec.id)) {
				// The pty buffers input until the shell reads it, so the command runs once it starts
				await host.writePty(rec.id, command + '\r');
			}
		});
	}

	/** The shell's pid: a `claude` the host finds under it is the session of this tab */
	private async readPid(host: IAiCliHost, rec: ITabRecord): Promise<void> {
		const [snap] = await host.snapshotPtys([rec.id]);
		if (this.records.get(rec.id) === rec && !rec.exited) {
			rec.pid = snap?.pid;
		}
	}

	private async listenToHost(): Promise<void> {
		if (this.hostListener.value) {
			return;
		}
		const host = await this.hostService.host();
		if (this.hostListener.value || this._store.isDisposed) {
			return;
		}
		const store = new DisposableStore();
		store.add(host.onPtyEvent(event => this.onPtyEvent(event)));
		store.add(host.onClaudeUiMessage(message => this.onClaudeUiMessage(message)));
		store.add(host.onClaudeUiTabRequest(request => this.onClaudeUiTabRequest(request)));
		store.add(host.onOmpEvent(event => this.onOmpHostEvent(event)));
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

	private onClaudeUiMessage({ tabId, payload }: IAiCliClaudeUiMessage): void {
		if (tabId !== undefined) {
			const rec = this.records.get(tabId);
			if (rec?.kind !== 'claude') {
				return;
			}
			// Remember the conversation shown, so a reload reopens it
			const message = (payload as { message?: { type?: string; message?: { session_id?: unknown } } }).message;
			const sessionId = message?.type === 'io_message' ? message.message?.session_id : undefined;
			if (typeof sessionId === 'string' && sessionId && sessionId !== rec.resume) {
				rec.resume = sessionId;
				rec.forkOf = undefined;
				this._onDidChange.fire();
				this.schedulePersist();
			}
		}
		this._onClaudeUi.fire({ id: tabId, payload });
	}

	private onClaudeUiTabRequest(request: IAiCliClaudeUiTabRequest): void {
		switch (request.kind) {
			case 'new':
				this.createClaude({
					resume: request.forkOf,
					fork: !!request.forkOf,
					prompt: request.initialPrompt,
					id: request.newTabId,
					title: request.parentId && request.title ? `\u21b3 ${request.title}` : request.title,
					parentId: request.parentId,
				});
				break;
			case 'rename':
				if (request.title) {
					this.setAutoTitle(request.tabId, request.title);
				}
				break;
			case 'focus':
				this.activate(request.tabId);
				break;
		}
	}

	private onOmpHostEvent(event: IAiCliOmpEvent): void {
		const rec = this.records.get(event.id);
		if (rec?.kind !== 'ompv') {
			return;
		}
		switch (event.kind) {
			case 'tsp':
				if (event.msg.t === 'exit') {
					rec.exited = true;
					rec.exitCode = event.msg.code;
				}
				this._onTsp.fire({ id: rec.id, msg: event.msg });
				break;
			case 'title': {
				// omp starts as plain "omp": a resumed tab keeps the title its conversation had
				const title = event.title.trim();
				rec.rawTitle = title;
				if (!(title === 'omp' && rec.title !== OMP_TITLE)) {
					this.setAutoTitle(rec.id, ompTitle(title));
				}
				break;
			}
			case 'session':
				rec.resume = event.sessionId;
				this.schedulePersist();
				break;
			case 'error':
				this._onError.fire({ id: rec.id, message: event.message });
				break;
		}
		this._onOmpEvent.fire(event);
	}

	/** The chat tabs an earlier window kept; the window opens with a terminal first, as without them */
	private restoreChats(): void {
		let saved: IPersistedTabs | undefined;
		try {
			saved = JSON.parse(this.storageService.get(AGENT_TABS_KEY, StorageScope.WORKSPACE, 'null'));
		} catch {
			saved = undefined;
		}
		if (!saved || saved.v !== 1 || !Array.isArray(saved.tabs) || !saved.tabs.length) {
			return;
		}
		// The terminal comes first, under an id no saved tab has
		for (const tab of saved.tabs) {
			const num = /^s(\d+)$/.exec(String(tab?.id))?.[1];
			this.nextNum = Math.max(this.nextNum, Number(num ?? 0));
		}
		this.createTerminal(80, 24);
		for (const tab of saved.tabs) {
			if (!tab || typeof tab.id !== 'string' || this.records.has(tab.id)) {
				continue;
			}
			const rec: ITabRecord = {
				id: tab.id, kind: tab.kind === 'claude' ? 'claude' : 'ompv', title: tab.title || (tab.kind === 'claude' ? CLAUDE_TITLE : OMP_TITLE),
				userTitle: tab.userTitle || undefined, rawTitle: '', exited: false, exitCode: 0,
				cols: tab.kind === 'claude' ? 80 : 100, rows: tab.kind === 'claude' ? 24 : 30, resume: tab.resume,
			};
			if (tab.kind === 'claude') {
				rec.forkOf = tab.resume ? undefined : tab.forkOf;
				rec.parentId = tab.parentId;
			}
			this.records.set(rec.id, rec);
		}
		// Sub session links to tabs that did not come back are dropped
		for (const rec of this.records.values()) {
			if (rec.parentId && !this.records.has(rec.parentId)) {
				rec.parentId = undefined;
			}
		}
		for (const rec of this.records.values()) {
			if (rec.kind === 'claude' && (rec.parentId || rec.title !== CLAUDE_TITLE)) {
				void this.host(host => host.updateClaudeUiTab(rec.id, { title: rec.title, parentId: rec.parentId }));
			}
		}
		this._layout = saved.layout;
		if (saved.activeId && this.records.has(saved.activeId)) {
			this._activeId = saved.activeId;
		}
		void this.listenToHost().catch(() => { /* no host yet */ });
	}

	private schedulePersist(): void {
		clearTimeout(this.persistTimer);
		this.persistTimer = setTimeout(() => this.persistNow(), 300);
	}

	private persistNow(): void {
		clearTimeout(this.persistTimer);
		this.persistTimer = undefined;
		const tabs: PersistedTab[] = [];
		for (const rec of this.records.values()) {
			if (rec.kind === 'claude') {
				tabs.push({ id: rec.id, kind: 'claude', title: rec.title, resume: rec.resume, forkOf: rec.forkOf, parentId: rec.parentId, userTitle: rec.userTitle });
			} else if (rec.kind === 'ompv') {
				tabs.push({ id: rec.id, kind: 'ompv', title: rec.title, resume: rec.resume, userTitle: rec.userTitle });
			}
		}
		if (!tabs.length) {
			this.storageService.remove(AGENT_TABS_KEY, StorageScope.WORKSPACE);
			return;
		}
		const state: IPersistedTabs = { v: 1, tabs, layout: this._layout, activeId: this._activeId };
		this.storageService.store(AGENT_TABS_KEY, JSON.stringify(state), StorageScope.WORKSPACE, StorageTarget.MACHINE);
	}

	/** Runs `run` on the host; false when it failed (logged) */
	private async host(run: (host: IAiCliHost) => Promise<unknown>): Promise<boolean> {
		try {
			await run(await this.hostService.host());
			return true;
		} catch (error) {
			this.logService.error('[aiCli] Agent page', error);
			return false;
		}
	}
}

function ompTitle(title: string): string {
	return title && title !== OMP_TITLE ? `${OMP_TITLE}: ${title}` : OMP_TITLE;
}
