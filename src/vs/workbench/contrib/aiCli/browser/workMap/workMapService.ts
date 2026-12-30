/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { raceCancellation, RunOnceScheduler, Throttler } from '../../../../../base/common/async.js';
import { CancellationTokenSource } from '../../../../../base/common/cancellation.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable, MutableDisposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { equals } from '../../../../../base/common/objects.js';
import { generateUuid } from '../../../../../base/common/uuid.js';
import { Schemas } from '../../../../../base/common/network.js';
import { localize } from '../../../../../nls.js';
import { IWorkMapOfFolder } from '../../../../../platform/aiCli/common/workMap.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { IAiCliHostService } from '../../common/aiCliHostService.js';
import { IAiCliWorkMapService, IWorkMapConversation, IWorkMapState } from '../../common/workMapService.js';
import { IAiCliClaudeChats } from '../claudeUi/claudeChats.js';
import { IAiCliSessionsService } from '../sessions/aiCliCoreSessions.js';
import { ISessionRow, SessionRowKind } from '../sessions/sessionMonitor.js';
import { TEXT } from './workMapStrings.js';

/** Opening and closing chats, and their turns, come in bursts */
const ROWS_DELAY_MS = 50;
/** After a message or a turn: the CLI writes its transcript a little late */
const TRANSCRIPT_DELAY_MS = 2000;
/** The rows change all the time while agents work: a read that failed is not repeated for each change */
const RETRY_DELAY_MS = 2000;

/** Where a conversation is shown best, when several sessions run it and none is in front */
const KIND_ORDER: readonly SessionRowKind[] = ['claude', 'terminal', 'external'];

export class AiCliWorkMapService extends Disposable implements IAiCliWorkMapService {

	declare readonly _serviceBrand: undefined;

	private readonly _onDidChange = this._register(new Emitter<void>());
	readonly onDidChange: Event<void> = this._onDidChange.event;

	private _state: IWorkMapState | undefined;
	get state(): IWorkMapState | undefined { return this._state; }

	private _failed = false;
	get failed(): boolean { return this._failed; }

	/** What the host answered last, for `folder` */
	private loaded: { readonly folder: string; readonly data: IWorkMapOfFolder } | undefined;
	/** The view asked for the map: it is followed */
	private following = false;
	/** By conversation: the row of the session running it, as last seen */
	private openRows: ReadonlyMap<string, ISessionRow> = new Map();

	private readonly reads = this._register(new Throttler());
	private readonly hostListener = this._register(new MutableDisposable());
	/** Cancelled when the host process is replaced: the old one never answers */
	private hostAlive = new CancellationTokenSource();
	private readonly rowsSoon = this._register(new RunOnceScheduler(() => this.update(false), ROWS_DELAY_MS));
	private readonly transcriptsSoon = this._register(new RunOnceScheduler(() => void this.refresh(), TRANSCRIPT_DELAY_MS));

	private readonly retrySoon = this._register(new RunOnceScheduler(() => void this.refresh(), RETRY_DELAY_MS));

	constructor(
		@IAiCliHostService private readonly hostService: IAiCliHostService,
		@IAiCliSessionsService private readonly sessions: IAiCliSessionsService,
		@IAiCliClaudeChats private readonly claudeChats: IAiCliClaudeChats,
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@INotificationService private readonly notificationService: INotificationService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
		this._register(toDisposable(() => this.hostAlive.dispose(true)));
	}

	load(): Promise<void> {
		if (!this.following) {
			this.following = true;
			this._register(this.sessions.onDidChange(() => {
				if (!this.rowsSoon.isScheduled()) {
					this.rowsSoon.schedule();
				}
			}));
			this._register(this.workspaceService.onDidChangeWorkspaceFolders(() => this.sourceChanged()));
			this._register(this.configurationService.onDidChangeConfiguration(e => {
				if (e.affectsConfiguration(AiCliSetting.WorkMapEnabled)) {
					this.sourceChanged();
				}
			}));
			this._register(this.hostService.onDidRestart(() => {
				this.hostListener.clear();
				this.hostAlive.dispose(true);
				this.hostAlive = new CancellationTokenSource();
				void this.refresh();
			}));
		}
		return this.refresh();
	}

	async open(sessionId: string): Promise<void> {
		const row = this.rowsByConversation().get(sessionId);
		if (row && row.kind !== 'external') {
			this.sessions.reveal(row.key);
			return;
		}
		const conversation = this._state?.conversations.get(sessionId);
		if (conversation && !conversation.canOpen) {
			this.notificationService.info(localize('aiCli.workMap.cannotOpen', "This conversation cannot be opened here: its transcript is gone, or belongs to another folder."));
			return;
		}
		this.claudeChats.open({ resume: sessionId, title: conversation?.title });
	}

	buildFromHistory(): string {
		const id = generateUuid();
		this.claudeChats.open({ id, title: TEXT.historyChat, prompt: TEXT.historyPrompt });
		return id;
	}

	rebuild(): void {
		this.claudeChats.open({ title: TEXT.rebuild, prompt: TEXT.rebuildPrompt });
	}

	/** The folder the window's chats run in; undefined while there is no map to show */
	private folder(): string | undefined {
		return this.configurationService.getValue<boolean>(AiCliSetting.WorkMapEnabled)
			? this.workspaceService.getWorkspace().folders.find(folder => folder.uri.scheme === Schemas.file)?.uri.fsPath
			: undefined;
	}

	private sourceChanged(): void {
		if (this.loaded && this.loaded.folder !== this.folder()) {
			this.loaded = undefined;
			this._state = undefined;
			this._onDidChange.fire();
		}
		void this.refresh();
	}

	/** Reads the map and the conversations again; reads asked for while one runs become one */
	private async refresh(): Promise<void> {
		try {
			await this.reads.queue(() => this.read());
			this._failed = false;
		} catch (error) {
			// Once, not for each retry
			if (!this._store.isDisposed && !this._failed) {
				this._failed = true;
				this.logService.error('[aiCli] work map not read', error);
				this._onDidChange.fire();
			}
		}
	}

	private async read(): Promise<void> {
		for (let folder = this.folder(); folder && !this._store.isDisposed; folder = this.folder()) {
			const alive = this.hostAlive.token;
			const host = await this.hostService.host();
			if (this._store.isDisposed) {
				return;
			}
			// Before the read, so that no change after it is missed
			this.hostListener.value ??= host.onDidChangeWorkMap(() => void this.refresh());
			const data = await raceCancellation(host.readWorkMap(folder, [...this.rowsByConversation().keys()]), alive);
			if (data && !this._store.isDisposed && folder === this.folder()) {
				this.loaded = { folder, data };
				this.update(true);
				return;
			}
			// Another host, folder or setting meanwhile
		}
	}

	/** One session for each conversation: the one in front, else the best kind, else the one it was before */
	private rowsByConversation(): Map<string, ISessionRow> {
		const active = this.sessions.activeKey;
		const rank = (sessionId: string, row: ISessionRow) =>
			row.key === active ? -1 : KIND_ORDER.indexOf(row.kind) + (row.key === this.openRows.get(sessionId)?.key ? 0 : 0.5);
		const rows = new Map<string, ISessionRow>();
		for (const row of this.sessions.rows()) {
			const sessionId = this.sessions.conversationOf(row.key);
			const other = sessionId && rows.get(sessionId);
			if (sessionId && (!other || rank(sessionId, row) < rank(sessionId, other))) {
				rows.set(sessionId, row);
			}
		}
		return rows;
	}


	/** Puts what the host said and the sessions of the window together */
	private update(mapChanged: boolean): void {
		const before = this.openRows;
		const rows = this.openRows = this.rowsByConversation();
		if (this._failed && !mapChanged && !this.retrySoon.isScheduled()) {
			this.retrySoon.schedule();
		}
		if (!this.loaded) {
			return;
		}
		const { projectName, map, conversations: known } = this.loaded.data;
		const transcripts = new Map(known.map(transcript => [transcript.sessionId, transcript]));
		if ([...rows.keys()].some(sessionId => !transcripts.has(sessionId))) {
			void this.refresh();
		} else if ([...rows].some(([sessionId, row]) => transcriptChanged(before.get(sessionId), row))) {
			this.transcriptsSoon.schedule();
		}
		const conversations = new Map<string, IWorkMapConversation>();
		// Those no goal names: only once something was said in them
		const others = known.filter(transcript => transcript.canResume && (transcript.title || transcript.prompt)).map(transcript => transcript.sessionId);
		for (const sessionId of new Set([...map.journal.map(line => line.sessionId), ...rows.keys(), ...others])) {
			const transcript = transcripts.get(sessionId);
			conversations.set(sessionId, {
				sessionId,
				title: transcript?.title,
				...transcript?.prompt ? { prompt: transcript.prompt } : {},
				startedAt: transcript?.startedAt,
				lastActivityAt: transcript?.lastActivityAt,
				...transcript?.lastSaid ? { lastSaid: transcript.lastSaid } : {},
				rowKey: rows.get(sessionId)?.key,
				canOpen: !!transcript?.canResume,
			});
		}
		// The rows change all the time while agents work: mostly nothing that shows here
		if (mapChanged || !this._state || !equals([...conversations.values()], [...this._state.conversations.values()])) {
			this._state = { projectName, map, conversations };
			this._onDidChange.fire();
		}
	}
}

/** Its turn began (the user said something) or ended, or its chat got its title: all are in the transcript. A terminal's title is not, and may be animated. */
function transcriptChanged(before: ISessionRow | undefined, now: ISessionRow): boolean {
	if (!before) {
		return false;
	}
	// Not after `needs`: a permission given is no message
	return now.state === 'working' ? before.state !== 'working' && before.state !== 'needs' : before.state === 'working' || (now.kind === 'claude' && now.label !== before.label);
}
