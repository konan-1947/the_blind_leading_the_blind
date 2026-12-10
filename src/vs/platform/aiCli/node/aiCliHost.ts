/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { findExecutable } from '../../../base/node/processes.js';
import { isDefined } from '../../../base/common/types.js';
import { AGENT_CLIS, IAgentCliLocation } from '../common/agentClis.js';
import { Emitter, Event } from '../../../base/common/event.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { IProcessEnvironment } from '../../../base/common/platform.js';
import { LogLevel } from '../../log/common/log.js';
import { homedir } from 'os';
import { FileAccess } from '../../../base/common/network.js';
import { dirname, join } from '../../../base/common/path.js';
import { IAiCliClaudeUiMessage, IAiCliClaudeUiState, IAiCliClaudeUiTabActivity, IAiCliClaudeUiTabRequest, IAiCliCommittedFile, IAiCliHost, IAiCliHostLogMessage, IAiCliHostPong, IClaudeCliLocation, IClaudeProcessUpdate, IClaudeSubSessionMail } from '../common/aiCliHost.js';
import { ClaudeUiBackend } from './claude/claudeUiBackend.js';
import { locateClaudeCli } from './claudeCliLocator.js';
import { IAiCliRendererResponse, RendererRequests } from '../common/rendererRequests.js';
import { readCommit } from './gitCommitReader.js';
import { ClaudeProcessWatcher } from './claudeProcesses.js';
import { IAiCliOmpEvent, IAiCliOmpStart, IAiCliOmpUp } from '../common/omp.js';
import { OmpTabs } from './omp/ompTabs.js';
import { readClipboardFiles } from './clipboardFiles.js';
import { removeLegacySoundHooks } from './claude/legacySoundHooks.js';
import { nameClaudeSession } from './claude/claudeSessionTitle.js';
import { recapClaudeSession } from './claude/claudeRecap.js';
import { IAiCliFontInstallResult, IAiCliInstallableFont, IAiCliPtyEvent, IAiCliPtySnapshot, IAiCliPtyStart } from '../common/pty.js';
import { PtySessions } from './pty/ptySessions.js';
import { installFont } from './fontInstaller.js';

export class AiCliHost extends Disposable implements IAiCliHost {

	private readonly _onLog = this._register(new Emitter<IAiCliHostLogMessage>());
	readonly onLog = this._onLog.event;

	protected readonly renderer = this._register(new RendererRequests());
	readonly onRendererRequest = this.renderer.onRequest;

	/** Environment for the CLIs the host runs: its own until the renderer sends the user's shell env. */
	private env: IProcessEnvironment = { ...process.env };

	protected log(level: LogLevel, message: string): void {
		this._onLog.fire({ level, message });
	}

	async setEnvironment(env: IProcessEnvironment): Promise<void> {
		this.env = { ...process.env, ...env };
		// The Claude UI backend and the CLIs it runs read process.env (PATH, CLAUDE_CONFIG_DIR, ...)
		Object.assign(process.env, env);
		this.log(LogLevel.Info, `environment set, PATH=${this.env.PATH ?? ''}`);
	}

	async ping(): Promise<IAiCliHostPong> {
		return { pid: process.pid, path: this.env.PATH };
	}

	readCommit(folder: string, sha: string, only: readonly string[]): Promise<IAiCliCommittedFile[]> {
		return readCommit(this.env, folder, sha, only);
	}

	async locateClaudeCli(configured: string): Promise<IClaudeCliLocation | undefined> {
		// The app's node_modules: out/ sits next to it, in a checkout and in a package.
		const nodeModules = join(dirname(FileAccess.asFileUri('').fsPath), 'node_modules');
		return locateClaudeCli({ configured, env: this.env, home: homedir(), nodeModules });
	}

	async nameClaudeChat(tabId: string, configuredCli: string): Promise<string | undefined> {
		const tab = this.claudeUiBackend?.tabInfo(tabId);
		if (!tab?.sessionId || tab.parentId) {
			return undefined;
		}
		const cli = await this.locateClaudeCli(configuredCli);
		if (!cli) {
			return undefined;
		}
		const configDir = this.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
		return nameClaudeSession(cli.path, configDir, tab.sessionId, this.env, line => this.log(LogLevel.Info, line));
	}

	async recapClaude(target: { readonly tabId?: string; readonly sessionId?: string }, configuredCli: string): Promise<string | undefined> {
		const sessionId = target.tabId ? this.claudeUiBackend?.tabInfo(target.tabId)?.sessionId : target.sessionId;
		const cli = sessionId ? await this.locateClaudeCli(configuredCli) : undefined;
		if (!sessionId || !cli) {
			return undefined;
		}
		const configDir = this.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
		return recapClaudeSession(cli.path, configDir, sessionId, this.env, line => this.log(LogLevel.Info, line));
	}

	private readonly _onClaudeSubSessionMail = this._register(new Emitter<IClaudeSubSessionMail>());
	readonly onClaudeSubSessionMail: Event<IClaudeSubSessionMail> = this._onClaudeSubSessionMail.event;

	async sendClaudeTabResult(toTabId: string, fromTitle: string, reason: 'send' | 'watch', body: string): Promise<void> {
		this.claudeUiBackend?.sendTabResult(toTabId, fromTitle, reason, body);
	}

	/** Mail the window kept, for a backend not created yet (it loads the Agent SDK: not before a chat needs it) */
	private savedMail: IClaudeSubSessionMail | undefined;

	async restoreClaudeSubSessionMail(mail: IClaudeSubSessionMail): Promise<void> {
		if (this.claudeUiBackend) {
			this.claudeUiBackend.restoreSubSessionMail(mail);
		} else {
			this.savedMail = { ...this.savedMail, ...mail };
		}
	}

	private readonly _onClaudeProcessUpdate = this._register(new Emitter<IClaudeProcessUpdate>());
	readonly onClaudeProcessUpdate: Event<IClaudeProcessUpdate> = this._onClaudeProcessUpdate.event;
	private claudeProcesses: ClaudeProcessWatcher | undefined;

	private readonly _onOmpEvent = this._register(new Emitter<IAiCliOmpEvent>());
	readonly onOmpEvent: Event<IAiCliOmpEvent> = this._onOmpEvent.event;
	private ompTabs: OmpTabs | undefined;

	private omp(): OmpTabs {
		if (!this.ompTabs) {
			// omp's writes go through the window's AI diff tracking (by the tab's id: what Sessions shows)
			this.ompTabs = this._register(new OmpTabs(() => this.env, (tabId, absPath, written) => {
				this.renderer.request('_aiCli.snapshotBefore', [absPath, tabId, written]).catch(() => { /* the window went away */ });
			}));
			this._register(this.ompTabs.onEvent(event => this._onOmpEvent.fire(event)));
		}
		return this.ompTabs;
	}

	removeLegacySoundHooks(): Promise<boolean> {
		return removeLegacySoundHooks(this.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'));
	}

	readClipboardFiles(): Promise<string[]> {
		return readClipboardFiles(this.env);
	}

	async startOmp(options: IAiCliOmpStart): Promise<void> {
		await this.omp().start(options);
	}

	async sendOmpMessage(id: string, message: IAiCliOmpUp): Promise<void> {
		await this.omp().receive(id, message);
	}

	async closeOmp(id: string): Promise<void> {
		this.ompTabs?.close(id);
	}

	async setOmpDark(dark: boolean): Promise<void> {
		this.ompTabs?.setDark(dark);
	}

	/** What the renderer last passed to setClaudeProcessRoots; the Agent page's shells are added to it */
	private processRoots: { pids: readonly number[]; folders: readonly string[]; excluded: readonly number[] } | undefined;

	async setClaudeProcessRoots(pids: readonly number[], folders: readonly string[] = [], excluded: readonly number[] = []): Promise<void> {
		this.processRoots = { pids, folders, excluded };
		this.updateProcessRoots();
	}

	private updateProcessRoots(): void {
		const ptyPids = this.ptySessions?.pids() ?? [];
		if (!this.processRoots && !ptyPids.length && !this.claudeProcesses) {
			return;
		}
		if (!this.claudeProcesses) {
			this.claudeProcesses = this._register(new ClaudeProcessWatcher(
				() => this.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'),
				update => this._onClaudeProcessUpdate.fire(update),
			));
		}
		const roots = this.processRoots ?? { pids: [], folders: [], excluded: [] };
		this.claudeProcesses.setRoots([...roots.pids, ...ptyPids], roots.folders, roots.excluded);
	}

	private readonly _onPtyEvent = this._register(new Emitter<IAiCliPtyEvent>());
	readonly onPtyEvent: Event<IAiCliPtyEvent> = this._onPtyEvent.event;
	private ptySessions: PtySessions | undefined;

	private ptys(): PtySessions {
		if (!this.ptySessions) {
			const ptys = this.ptySessions = this._register(new PtySessions(() => this.env));
			this._register(ptys.onEvent(event => this._onPtyEvent.fire(event)));
			this._register(ptys.onDidChangePids(() => this.updateProcessRoots()));
		}
		return this.ptySessions;
	}

	createPty(start: IAiCliPtyStart): Promise<void> {
		return this.ptys().create(start);
	}

	async writePty(id: string, data: string): Promise<void> {
		this.ptySessions?.write(id, data);
	}

	async resizePty(id: string, cols: number, rows: number): Promise<void> {
		this.ptySessions?.resize(id, cols, rows);
	}

	async restartPty(id: string): Promise<void> {
		await this.ptySessions?.restart(id);
	}

	async closePty(id: string): Promise<void> {
		this.ptySessions?.close(id);
	}

	async snapshotPtys(ids?: readonly string[]): Promise<IAiCliPtySnapshot[]> {
		return this.ptySessions?.snapshot(ids) ?? [];
	}

	private readonly _onFontInstallProgress = this._register(new Emitter<string>());
	readonly onFontInstallProgress: Event<string> = this._onFontInstallProgress.event;

	installFont(font: IAiCliInstallableFont): Promise<IAiCliFontInstallResult> {
		return installFont(font, message => this._onFontInstallProgress.fire(message));
	}

	async findAgentClis(): Promise<IAgentCliLocation[]> {
		const found = await Promise.all(AGENT_CLIS.map(async ({ id, command }) => {
			const path = await findExecutable(command, homedir(), undefined, this.env);
			return path ? { id, path } : undefined;
		}));
		return found.filter(isDefined);
	}

	private readonly _onClaudeUiMessage = this._register(new Emitter<IAiCliClaudeUiMessage>());
	readonly onClaudeUiMessage: Event<IAiCliClaudeUiMessage> = this._onClaudeUiMessage.event;
	private readonly _onClaudeUiTabRequest = this._register(new Emitter<IAiCliClaudeUiTabRequest>());
	readonly onClaudeUiTabRequest: Event<IAiCliClaudeUiTabRequest> = this._onClaudeUiTabRequest.event;
	private readonly _onClaudeUiTabActivity = this._register(new Emitter<IAiCliClaudeUiTabActivity>());
	readonly onClaudeUiTabActivity: Event<IAiCliClaudeUiTabActivity> = this._onClaudeUiTabActivity.event;
	private claudeUiBackend: ClaudeUiBackend | undefined;
	private claudeUiState: IAiCliClaudeUiState = { workspaceFolders: [], settings: {} };

	/** Created on first use: the Claude chat backend loads the Agent SDK and its services. */
	private claudeUi(): ClaudeUiBackend {
		if (!this.claudeUiBackend) {
			const backend = this._register(new ClaudeUiBackend({
				getEnv: () => this.env,
				appOut: FileAccess.asFileUri('').fsPath,
				// UI calls wait for the user (dialogs, prompts): no timeout
				callRenderer: (method, args) => this.renderer.request(method, args),
				// The backend's levels start at Trace = 0, the log service's at Off = 0
				log: (level, message) => this.log(level + 1, `[claude] ${message}`),
			}));
			backend.setState(this.claudeUiState);
			this._register(backend.onMessage(message => this._onClaudeUiMessage.fire(message)));
			this._register(backend.onTabRequest(request => this._onClaudeUiTabRequest.fire(request)));
			this._register(backend.onTabActivity(activity => this._onClaudeUiTabActivity.fire(activity)));
			this._register(backend.onSubSessionMail(mail => this._onClaudeSubSessionMail.fire(mail)));
			if (this.savedMail) {
				backend.restoreSubSessionMail(this.savedMail);
				this.savedMail = undefined;
			}
			this.claudeUiBackend = backend;
		}
		return this.claudeUiBackend;
	}

	async setClaudeUiState(state: IAiCliClaudeUiState): Promise<void> {
		this.claudeUiState = state;
		this.claudeUiBackend?.setState(state);
	}

	async sendClaudeUiMessage(tabId: string, message: unknown): Promise<void> {
		this.claudeUi().receive(tabId, message);
	}

	async releaseClaudeUiTab(tabId: string): Promise<void> {
		this.claudeUiBackend?.releaseTab(tabId);
	}

	async updateClaudeUiTab(tabId: string, info: { readonly title?: string; readonly parentId?: string }): Promise<void> {
		this.claudeUi().updateTab(tabId, info);
	}

	async respondToRenderer(response: IAiCliRendererResponse): Promise<void> {
		this.renderer.respond(response);
	}

	async measureRendererRoundTrip(count: number): Promise<number> {
		const runs = Math.max(1, Math.min(count, 100));
		const start = performance.now();
		for (let i = 0; i < runs; i++) {
			await this.renderer.request('_aiCli.agentModeActive', [], 5000);
		}
		return (performance.now() - start) / runs;
	}
}
