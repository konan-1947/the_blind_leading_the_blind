/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../../../nls.js';
import { Event } from '../../../../../base/common/event.js';
import { combinedDisposable, Disposable, MutableDisposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { createDecorator, IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { ITerminalEditorService, ITerminalService } from '../../../terminal/browser/terminal.js';
import { AiCliClaudeTerminals, terminalSessionKey, terminalSessionTitle } from './claudeTerminals.js';
import { AiCliTabLinks } from './tabLinks.js';
import { ILabelService } from '../../../../../platform/label/common/label.js';
import { INotificationHandle, INotificationService, Severity } from '../../../../../platform/notification/common/notification.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { IClaudeSubSessionMail } from '../../../../../platform/aiCli/common/aiCliHost.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IPathService } from '../../../../services/path/common/pathService.js';
import { IAiCliHostService } from '../../common/aiCliHostService.js';
import { IAiCliClaudeChats } from '../claudeUi/claudeChats.js';
import { IAiCliOmpTabs } from '../omp/ompTabs.js';
import { IAiCliDiffService } from '../diff/aiCliDiffService.js';
import { AiCliSessionMonitor, ISessionRow } from './sessionMonitor.js';
import { AiCliClaudeSessionsTrigger } from './claudeSessionsTrigger.js';

export const IAiCliSessionsService = createDecorator<IAiCliSessionsService>('aiCliSessionsService');

/** The agent sessions of the window (the Sessions view's rows) and what can be done with them. */
export interface IAiCliSessionsService {
	readonly _serviceBrand: undefined;
	/** Coalesced */
	readonly onDidChange: Event<void>;
	/** Tab order, sessions without a tab last */
	rows(): readonly ISessionRow[];
	/** The session's tab is in front */
	readonly activeKey: string | undefined;
	/** Brings the session's tab to front */
	reveal(key: string): void;
	close(key: string): void;
	rename(key: string, title: string): void;
	/** Sends `from`'s last answer (and the files it changed) into the chat `to` now */
	sendResult(from: string, to: string): boolean;
	/** The chat `target` gets `source`'s result when it finishes its next turn */
	wait(source: string, target: string): boolean;
	unwait(source: string, target: string): void;
	/** Sessions the chat `target` waits for */
	waitsFor(target: string): readonly string[];
	/** Whether the session is a Claude chat (only chats take a result) */
	isChat(key: string): boolean;
	/** The Claude conversation (session id) a session runs: a chat's, or that of a CLI in a terminal or outside */
	conversationOf(key: string): string | undefined;
	/** The `claude` CLIs under process `pid` are tracked by someone else (the extension's chats): not listed here */
	/** Sub session mailboxes of an older version (the extension's chats) */
	importLegacyMail(mail: IClaudeSubSessionMail): Promise<void>;
}

/** Wait after a turn ends, so the CLI has written the transcript's lines */
const TITLE_SETTLE_MS = 1500;
/** Workspace storage of the sub sessions' unread messages to their parents */
const SUB_SESSION_MAIL_KEY = 'aiCli.subSessionMail';
/** Recaps running at once */
const MAX_RECAPS = 2;

/** `TerminalEditorInput.ID` */
const TERMINAL_EDITOR_TYPE_ID = 'workbench.editors.terminal';

/**
 * The sessions core runs (Claude chats, `claude` in terminals): what each one does, fed to the AI diff tracking (who
 * wrote a file, the sessions' names and turns) and to Watch (a message sent while a session was
 * idle marks the changes it wrote before as seen).
 */
export class AiCliCoreSessions extends Disposable implements IAiCliSessionsService {
	declare readonly _serviceBrand: undefined;

	readonly monitor: AiCliSessionMonitor;
	private readonly links: AiCliTabLinks;
	/** The notifications of sub sessions that ask, by their chat */
	private readonly asking = new Map<string, INotificationHandle>();
	readonly onDidChange: Event<void>;
	private readonly hostListener = this._register(new MutableDisposable());
	private readonly terminals: AiCliClaudeTerminals;
	private knownChats = new Set<string>();
	/** Chats named (or tried) */
	private readonly titled = new Set<string>();
	private readonly titleTimers = new Map<string, ReturnType<typeof setTimeout>>();
	private readonly recapTimers = new Map<string, ReturnType<typeof setTimeout>>();
	/** Sessions waiting for a recap slot, one entry each (the newest turn wins) */
	private readonly recapQueue: string[] = [];
	private recapsRunning = 0;

	constructor(
		@IAiCliHostService private readonly hostService: IAiCliHostService,
		@IAiCliClaudeChats private readonly claudeChats: IAiCliClaudeChats,
		@IAiCliOmpTabs private readonly ompTabs: IAiCliOmpTabs,
		@IAiCliDiffService private readonly diffService: IAiCliDiffService,
		@IWorkspaceContextService workspaceContextService: IWorkspaceContextService,
		@IPathService pathService: IPathService,
		@ILogService private readonly logService: ILogService,
		@ITerminalService private readonly terminalService: ITerminalService,
		@ITerminalEditorService terminalEditorService: ITerminalEditorService,
		@IEditorService editorService: IEditorService,
		@IInstantiationService instantiationService: IInstantiationService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IStorageService private readonly storageService: IStorageService,
		@ILabelService labelService: ILabelService,
		@INotificationService notificationService: INotificationService,
	) {
		super();
		this.monitor = this._register(new AiCliSessionMonitor({
			tabs: () => [
				...this.claudeChats.chats().map(chat => ({ ...chat, kind: 'claude' as const })),
				...ompTabs.tabs().map(tab => ({ ...tab, kind: 'omp' as const })),
				...terminalService.instances.map(instance => ({ id: terminalSessionKey(instance), title: terminalSessionTitle(instance.title), kind: 'terminal' as const })),
			],
			get activeId() {
				const terminal = editorService.activeEditor?.typeId === TERMINAL_EDITOR_TYPE_ID ? terminalEditorService.activeInstance : undefined;
				return claudeChats.activeChatId ?? ompTabs.activeId ?? (terminal && terminalSessionKey(terminal));
			},
			get roots() { return workspaceContextService.getWorkspace().folders.map(folder => folder.uri.fsPath); },
			get home() { return pathService.resolvedUserHome?.fsPath; },
		}));

		this.links = this._register(new AiCliTabLinks({
			sessions: () => this.monitor.rows(),
			lastAnswer: key => this.monitor.lastAnswer(key),
			pendingFilesOf: key => this.diffService.pendingFilesOf(key),
			relativePath: file => labelService.getUriLabel(file, { relative: true }),
			// A restored chat not shown yet is not running: it is loaded first
			send: (to, fromTitle, reason, body) => void this.claudeChats.load(to)
				.then(async ready => {
					if (!ready) {
						notificationService.warn(localize('aiCli.resultNotSent', "The result of \"{0}\" was not sent: the chat did not start.", fromTitle));
						return;
					}
					const host = await this.hostService.host();
					await host.sendClaudeTabResult(to, fromTitle, reason, body);
				})
				.catch(error => this.logService.error('[aiCli] result not sent', error)),
			notify: message => notificationService.info(message),
			onTurnEnd: this.monitor.onTurnEnd,
		}));
		this.onDidChange = Event.any(
			this.links.onDidChange,
			this.monitor.onDidChange,
			this.claudeChats.onDidChangeChats,
			this.ompTabs.onDidChange,
			Event.map(terminalService.onAnyInstanceTitleChange, () => undefined),
			Event.map(terminalService.onDidCreateInstance, () => undefined),
			Event.map(terminalService.onDidDisposeInstance, () => undefined),
		);
		this._register(this.monitor.onDidChange(() => this.diffService.setSessions(this.monitor.sessionStates(), 'core')));
		this._register(this.monitor.onDidChange(() => this.announceAsking(notificationService)));
		// A terminal's session is named after its title
		this._register(terminalService.onAnyInstanceTitleChange(() => this.diffService.setSessions(this.monitor.sessionStates(), 'core')));
		this._register(this.monitor.onSeen(({ key, at }) => {
			if (this.configurationService.getValue<string>(AiCliSetting.AgentModeStyle) === 'watch') {
				this.diffService.markSeen(this.diffService.pendingFilesWrittenBefore(key, at));
			}
		}));
		this.terminals = this._register(instantiationService.createInstance(AiCliClaudeTerminals, this.monitor));
		// A closed chat or terminal stops waiting and is not waited for
		this._register(this.monitor.onDidChange(() => this.links.prune()));
		this._register(this.claudeChats.onDidChangeChats(() => this.links.prune()));
		this._register(this.monitor.onTurnEnd(key => {
			this.scheduleTitle(key);
			this.scheduleRecap(key);
		}));
		this._register(toDisposable(() => {
			this.titleTimers.forEach(timer => clearTimeout(timer));
			this.recapTimers.forEach(timer => clearTimeout(timer));
			this.recapQueue.length = 0;
		}));
		this._register(this.claudeChats.onDidChangeChats(() => this.chatsChanged()));
		// OMP tabs: listed from when they open; what their omp does comes from the host
		this._register(this.ompTabs.onDidChange(() => this.ompTabsChanged()));
		this._register(this.ompTabs.onDidOmpEvent(event => {
			switch (event.kind) {
				case 'activity': this.monitor.ompActivity(event.id, event.activity); break;
				case 'state': this.monitor.ompState(event.id, event.state); break;
				case 'tsp':
					if (event.msg.t === 'exit') {
						this.monitor.exited(event.id);
					}
					break;
			}
		}));
		this.ompTabsChanged();
		this._register(editorService.onDidActiveEditorChange(() => this.monitor.tabActivated(this.monitor.tabsActiveId())));
		// A chat renamed or opened in the background (the active tab may not have changed)
		this._register(Event.any(this.claudeChats.onDidChangeChats, this.ompTabs.onDidChange)(() => this.monitor.tabActivated(this.monitor.tabsActiveId())));
		// Never starts the host itself: a window that does not use AI does not run it. It follows a
		// host started for something else (a Claude UI / OMP tab, the "+" menu, a recap), and starts
		// one when a `claude` CLI registers itself (see AiCliClaudeSessionsTrigger).
		this._register(this.hostService.onDidStart(() => void this.listenToHost()));
		this.chatsChanged();
		if (this.hostService.started) {
			void this.listenToHost();
		} else {
			const trigger = this._register(instantiationService.createInstance(AiCliClaudeSessionsTrigger, () => {
				trigger.dispose();
				void this.hostService.host().catch(error => this.logService.error('[aiCli] sessions: no AI CLI host', error));
			}));
			this._register(this.hostService.onDidStart(() => trigger.dispose()));
		}
	}

	rows(): readonly ISessionRow[] {
		return this.monitor.rows();
	}

	get activeKey(): string | undefined {
		return this.monitor.tabsActiveId();
	}

	sendResult(from: string, to: string): boolean {
		return this.links.sendResult(from, to);
	}


	wait(source: string, target: string): boolean {
		return this.links.wait(source, target);
	}

	unwait(source: string, target: string): void {
		this.links.unwait(source, target);
	}

	waitsFor(target: string): readonly string[] {
		return this.links.waitsFor(target);
	}

	isChat(key: string): boolean {
		return this.links.isChat(key);
	}

	conversationOf(key: string): string | undefined {
		return this.claudeChats.conversationOf(key) ?? this.terminals.sessionIdOf(key);
	}

	reveal(key: string): void {
		const terminal = this.terminalOf(key);
		if (this.isOmp(key)) {
			this.ompTabs.reveal(key);
		} else if (terminal) {
			this.terminalService.setActiveInstance(terminal);
			void this.terminalService.revealTerminal(terminal);
			void terminal.focusWhenReady(true);
		} else {
			this.claudeChats.reveal(key);
		}
	}

	close(key: string): void {
		const terminal = this.terminalOf(key);
		if (this.isOmp(key)) {
			this.ompTabs.close(key);
		} else if (terminal) {
			void this.terminalService.safeDisposeTerminal(terminal);
		} else {
			this.claudeChats.close(key);
		}
	}

	rename(key: string, title: string): void {
		const terminal = this.terminalOf(key);
		if (this.isOmp(key)) {
			this.ompTabs.rename(key, title);
		} else if (terminal) {
			void terminal.rename(title);
		} else {
			this.claudeChats.rename(key, title);
		}
	}

	/** A sub session in the background that asks something holds up its parent: the user is told, once per question */
	private announceAsking(notificationService: INotificationService): void {
		const asking = this.monitor.rows().filter(row => row.state === 'needs' && row.parentKey);
		for (const [key, notification] of [...this.asking]) {
			if (!asking.some(row => row.key === key)) {
				this.asking.delete(key);
				notification.close();
			}
		}
		for (const row of asking) {
			if (!this.asking.has(row.key) && row.key !== this.activeKey) {
				this.asking.set(row.key, notificationService.prompt(
					Severity.Info,
					localize('aiCli.subAsks', "Sub session \"{0}\" is waiting for your answer.", row.label.replace(/^\u21b3\s*/, '')),
					[{ label: localize('aiCli.subAsks.show', "Show"), run: () => this.reveal(row.key) }],
				));
			}
		}
	}

	private isOmp(key: string): boolean {
		return this.ompTabs.tabs().some(tab => tab.id === key);
	}

	private ompTabsChanged(): void {
		const open = new Set<string>();
		for (const tab of this.ompTabs.tabs()) {
			open.add(tab.id);
			this.monitor.track(tab.id, 'omp', '', tab.id);
		}
		for (const row of this.monitor.rows()) {
			if (row.kind === 'omp' && !open.has(row.key)) {
				this.monitor.forget(row.key);
			}
		}
	}

	/**
	 * After a chat's turn (the CLI has written its transcript by then), Haiku names it from its
	 * first prompt, once: not a chat the user named, nor a sub session (named when it was started).
	 */
	private scheduleTitle(key: string): void {
		const chat = this.claudeChats.chats().find(chat => chat.id === key);
		if (!chat || chat.userTitle || chat.parentId || this.titled.has(key)) {
			return;
		}
		clearTimeout(this.titleTimers.get(key));
		this.titleTimers.set(key, setTimeout(async () => {
			this.titleTimers.delete(key);
			this.titled.add(key);
			try {
				const host = await this.hostService.host();
				const title = await host.nameClaudeChat(key, this.configurationService.getValue<string>(AiCliSetting.ClaudeCliPath) ?? '');
				if (title) {
					this.claudeChats.rename(key, title, true);
				}
			} catch (error) {
				this.logService.warn('[aiCli] naming a chat failed', error);
			}
		}, TITLE_SETTLE_MS));
	}

	/** After each finished turn (once the CLI has written it), the conversation's `/recap` becomes its idle line */
	private scheduleRecap(key: string): void {
		if (!this.configurationService.getValue<boolean>(AiCliSetting.SessionsRecap)) {
			return;
		}
		clearTimeout(this.recapTimers.get(key));
		this.recapTimers.set(key, setTimeout(() => {
			this.recapTimers.delete(key);
			if (!this.recapQueue.includes(key)) {
				this.recapQueue.push(key);
			}
			this.pumpRecaps();
		}, TITLE_SETTLE_MS));
	}

	private pumpRecaps(): void {
		while (this.recapsRunning < MAX_RECAPS && this.recapQueue.length) {
			const key = this.recapQueue.shift()!;
			// Read now: a turn that started meanwhile has no recap to wait for
			const turn = this.monitor.recapTurn(key);
			// A chat by its tab (the host knows its conversation); a CLI in a terminal or outside by its conversation
			const target = this.terminals.sessionIdOf(key) ? { sessionId: this.terminals.sessionIdOf(key) } : { tabId: key };
			if (turn === undefined || !(target.sessionId || target.tabId)) {
				continue;
			}
			this.recapsRunning++;
			void this.hostService.host()
				.then(host => host.recapClaude(target, this.configurationService.getValue<string>(AiCliSetting.ClaudeCliPath) ?? ''))
				.then(text => text && this.monitor.setRecap(key, turn, text))
				.catch(error => this.logService.warn('[aiCli] recap failed', error))
				.finally(() => {
					this.recapsRunning--;
					this.pumpRecaps();
				});
		}
	}

	private terminalOf(key: string) {
		return this.terminalService.instances.find(instance => terminalSessionKey(instance) === key);
	}

	/** Mailboxes of an older version (the extension's chats), added to the ones kept here */
	async importLegacyMail(mail: IClaudeSubSessionMail): Promise<void> {
		if (!mail || typeof mail !== 'object' || !Object.keys(mail).length) {
			return;
		}
		const merged: Record<string, IClaudeSubSessionMail[string]> = { ...this.savedMail() };
		for (const [sid, list] of Object.entries(mail)) {
			merged[sid] = [...(merged[sid] ?? []), ...(Array.isArray(list) ? list : [])];
		}
		this.saveMail(merged);
		const host = await this.hostService.host();
		await host.restoreClaudeSubSessionMail(merged);
	}

	private savedMail(): IClaudeSubSessionMail {
		try {
			const saved = JSON.parse(this.storageService.get(SUB_SESSION_MAIL_KEY, StorageScope.WORKSPACE, '{}'));
			return saved && typeof saved === 'object' ? saved : {};
		} catch {
			return {};
		}
	}

	private saveMail(mail: IClaudeSubSessionMail): void {
		if (Object.keys(mail).length) {
			this.storageService.store(SUB_SESSION_MAIL_KEY, JSON.stringify(mail), StorageScope.WORKSPACE, StorageTarget.MACHINE);
		} else {
			this.storageService.remove(SUB_SESSION_MAIL_KEY, StorageScope.WORKSPACE);
		}
	}

	private chatsChanged(): void {
		const open = new Set(this.claudeChats.chats().map(chat => chat.id));
		for (const id of this.knownChats) {
			if (!open.has(id)) {
				this.monitor.forget(id);
			}
		}
		this.knownChats = open;
		this.monitor.tabActivated(this.monitor.tabsActiveId());
		this.diffService.setSessions(this.monitor.sessionStates(), 'core');
	}

	private async listenToHost(): Promise<void> {
		try {
			const host = await this.hostService.host();
			this.hostListener.value = combinedDisposable(
				host.onClaudeUiTabActivity(({ tabId, dir, message }) => this.monitor.onClaudeUi(tabId, dir, message)),
				this.terminals.attach(host),
				host.onClaudeSubSessionMail(mail => this.saveMail(mail)),
			);
			const mail = this.savedMail();
			if (Object.keys(mail).length) {
				await host.restoreClaudeSubSessionMail(mail);
			}
		} catch (error) {
			this.logService.error('[aiCli] sessions: no AI CLI host', error);
		}
	}
}

/** Starts the sessions service once the window is restored */
export class AiCliSessionsContribution implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.sessions';

	constructor(@IAiCliSessionsService _sessions: IAiCliSessionsService) { }
}
