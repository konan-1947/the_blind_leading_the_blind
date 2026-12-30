/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { RunOnceScheduler } from '../../../../../base/common/async.js';
import { Disposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { ResourceMap, ResourceSet } from '../../../../../base/common/map.js';
import { Schemas } from '../../../../../base/common/network.js';
import { basename } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize } from '../../../../../nls.js';
import { IAiCliGitStatus } from '../../../../../platform/aiCli/common/aiCliHost.js';
import { CommandsRegistry, ICommandService } from '../../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { FileChangesEvent, IFileService } from '../../../../../platform/files/common/files.js';
import { createDecorator, IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { IUriIdentityService } from '../../../../../platform/uriIdentity/common/uriIdentity.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { ITextFileService } from '../../../../services/textfile/common/textfiles.js';
import { AiCliAgentModeActive } from '../../common/aiCli.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { AI_CLI_HOST_GIT_STATUS, AI_CLI_HOST_READ_GIT_INDEX } from '../../common/aiCliHostService.js';
import { BurstMeter } from '../../common/burstMeter.js';
import { DEFAULT_MAX_FILE_LINES, exceedsLineLimit, exceedsSizeLimitByBytes, toMaxLines } from '../../common/fileSizeLimit.js';
import { looksBinary } from '../../common/pathRules.js';
import { IAiCliDiffEditorService } from '../diff/aiCliDiffEditorService.js';
import { IAiCliDiffService } from '../diff/aiCliDiffService.js';
import { AiCliGitHeadWatcher } from './aiCliGitHeadWatcher.js';
import { AiCliPathFilter } from './aiCliPathFilter.js';
import { BaselineStore } from './baselineStore.js';

const DEBOUNCE_MS = 500;
const READ_DELAY_MS = 200;
/** A write right after VS Code saved the file is VS Code's own. */
const SAVED_BY_VSCODE_MS = 2000;
const DIRECTORY_SETTLE_MS = 300;
const DELETE_SETTLE_MS = 300;
/** Writes further apart than this start a new burst (and a new "active editor" hint). */
const ACTIVE_HINT_GAP_MS = 500;
const AUTO_OPEN_BATCH = 10;
const DEFAULT_SCAN_CONCURRENCY = 4;
/** Files changed against the git index read when the watcher starts, at most */
const SEED_MAX_FILES = 5000;
/**
 * Before it started, an outside write starts the watcher this much later, unless git turned out
 * to write it (the HEAD watcher waits 1 s): a branch switch alone does not start it.
 */
const IDLE_START_DELAY_MS = 2500;
/** Baselines kept before the clean ones (equal to the git index) are dropped */
const COMPACT_ABOVE_FILES = 1000;
const COMPACT_DELAY_MS = 30_000;
/** A file written this recently keeps its baseline through a compaction */
const RECENT_WRITE_MS = 5000;
/** The per-file state of events is cleaned up at most this often: it goes through all of it */
const PRUNE_INTERVAL_MS = 1000;
/** Captured text of open editors and created files, forgotten after this */
const EVENT_STATE_TTL_MS = 60_000;

type FolderMode = 'git' | 'scan';

/** What a file had before an outside write */
type Before =
	| { readonly kind: 'content'; readonly content: string }
	/** It did not exist */
	| { readonly kind: 'new' }
	/** Unknown (or over the size limit before): the new content only becomes the baseline */
	| { readonly kind: 'skip' };

const NEW: Before = { kind: 'new' };
const SKIP: Before = { kind: 'skip' };

interface IHeldWrite {
	readonly original: string;
	readonly existedBefore: boolean;
}

/**
 * Notices files written from outside the editor (an AI CLI in a terminal,
 * any tool) and makes them pending with the content they had before as
 * baseline, opening their diff.
 *
 * Baselines are lazy: nothing is read at startup, but writes are listened to
 * from the start. The watcher starts (`activate`) when AI is in use (the AI
 * CLI host started, an agent CLI runs in a terminal) or at the first outside
 * write. Starting asks git (through the host) which files differ from the
 * index, and reads only those. The content a file had before a write is, in
 * this order: the in-memory baseline (files read at start, saved by VS Code,
 * or written since), the text of its open editor (taken when the write is
 * noticed, before the editor reloads), its git index content (a tracked file
 * not changed since it was last saved or read has it on disk), nothing for a
 * file git does not know that was created (also in a folder just created).
 * Writes seen before the start are handled once it is done, the same way: the
 * index still has their content before, so they are not lost. Folders outside
 * git (and windows without the host) are scanned as before, when the watcher starts.
 *
 * Limits: a file changed against the index before the window opened (and not
 * saved in it) and written before the watcher started compares with its index
 * content (it shows those earlier changes too); the first write of an
 * untracked file that existed before is not shown when it comes before the
 * start or past the start-up read limit, nor that of a git-ignored file when
 * `aiCli.respectGitignore` is off, or of an unmerged file. In a folder outside
 * git a write before the start is not shown unless its file is open.
 *
 * A write is handled in this order: count it for burst detection, drop
 * the built-in excluded folders (nothing is kept for their files: they change
 * by the thousand) and VS Code's own saves, debounce per file (500 ms, plus one
 * trailing run), wait 200 ms, read, drop binary and over-limit files, then
 * compare with the content before. During a git operation (`notifyExternalBatch`)
 * writes only refresh the baselines of files that have one; files without one
 * are clean and stay so. Files of a write burst are held for
 * `aiCli.burstDetection.holdMs` in case it turns out to be a branch switch.
 * Baselines equal to the index are dropped again after git operations and
 * when many are held.
 */
export const IAiCliWorkspaceWatcher = createDecorator<IAiCliWorkspaceWatcher>('aiCliWorkspaceWatcher');

export interface IAiCliWorkspaceWatcher {
	readonly _serviceBrand: undefined;
	/** Whether content gets a baseline at all (text, within `aiCli.maxFileLines`). */
	isTrackedContent(content: string): boolean;
	/** The in-memory baseline of a workspace file (its last known content), if it has one. */
	baselineOf(file: URI): string | undefined;
	/**
	 * The content a file had before a write that already happened (OMP's before-image): its
	 * baseline, the text of its open editor, or its git index content when it was not changed.
	 */
	baselineBeforeWrite(file: URI): Promise<string | undefined>;
	/**
	 * AI is in use: start watching for real (learn from git which files are changed and read
	 * those, scan folders outside git). Outside writes start it too.
	 */
	activate(): void;
	/** A git operation is about to rewrite files: writes in the next `windowMs` only refresh baselines. */
	notifyExternalBatch(windowMs?: number): void;
	/** Size of the in-memory baselines. */
	memoryUse(): { files: number; chars: number };
}

export class AiCliWorkspaceWatcher extends Disposable implements IAiCliWorkspaceWatcher {

	declare readonly _serviceBrand: undefined;

	readonly filter: AiCliPathFilter;
	private readonly baselines: BaselineStore;
	private readonly burstMeter = new BurstMeter();

	private readonly lastProcessed: ResourceMap<number>;
	private readonly trailing: ResourceSet;
	private readonly savedByVsCode: ResourceMap<number>;
	private readonly queuedWhileScanning: ResourceMap<{ burstHold: boolean; readDelayMs: number }>;
	private readonly held: ResourceMap<IHeldWrite>;
	private holdTimer: ReturnType<typeof setTimeout> | undefined;
	private readonly timers = new Set<ReturnType<typeof setTimeout>>();
	private readonly pendingDirectoryScans: ResourceMap<ReturnType<typeof setTimeout>>;
	private readonly pendingDeletes: ResourceSet;
	private deleteTimer: ReturnType<typeof setTimeout> | undefined;

	private scansInProgress = 0;
	private state: 'idle' | 'starting' | 'started' = 'idle';
	private readonly folderModes: ResourceMap<FolderMode>;
	/** Changed at start but not read (over the limit, or unreadable) */
	private readonly unknownAtStart: ResourceSet;
	/** Tracked files missing at start: a write creates them */
	private readonly absentAtStart: ResourceSet;
	/** Text of an open editor when its file's write was noticed, before the editor reloads it */
	private readonly captured: ResourceMap<{ readonly content: string; readonly at: number }>;
	/** Files reported created, until their write is processed */
	private readonly created: ResourceMap<number>;
	/** Outside writes before the watcher started */
	private readonly idleQueue: ResourceMap<{ burstHold: boolean; readDelayMs: number }>;
	private readonly idleStart = this._register(new RunOnceScheduler(() => this.startFromIdleWrites(), IDLE_START_DELAY_MS));
	private readonly compactor = this._register(new RunOnceScheduler(() => void this.compact(), COMPACT_DELAY_MS));
	private suppressUntil = 0;
	private lastAutoOpenAt = 0;
	private lastPrunedAt = 0;

	private holdMs = 2000;
	private maxAutoOpen = 50;
	private maxLines = DEFAULT_MAX_FILE_LINES;

	private readonly autoOpenQueue: ResourceSet;
	private readonly gitignoreChanged = this._register(new RunOnceScheduler(() => {
		this.filter.clearGitignoreCache();
		this.rebuildBaselines();
	}, 500));
	private readonly textFileService: ITextFileService;
	private draining = false;
	private cappedNoticeShown = false;

	constructor(
		@IFileService private readonly fileService: IFileService,
		@ITextFileService textFileService: ITextFileService,
		@ICommandService private readonly commandService: ICommandService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@IUriIdentityService private readonly uriIdentityService: IUriIdentityService,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
		@INotificationService private readonly notificationService: INotificationService,
		@IInstantiationService instantiationService: IInstantiationService,
		@ILogService private readonly logService: ILogService,
		@IAiCliDiffService private readonly diffService: IAiCliDiffService,
		@IAiCliDiffEditorService private readonly diffEditorService: IAiCliDiffEditorService,
	) {
		super();
		const key = (uri: URI) => this.uriIdentityService.extUri.getComparisonKey(uri);
		this.baselines = new BaselineStore(key);
		this.lastProcessed = new ResourceMap(key);
		this.trailing = new ResourceSet(key);
		this.savedByVsCode = new ResourceMap(key);
		this.queuedWhileScanning = new ResourceMap(key);
		this.held = new ResourceMap(key);
		this.pendingDirectoryScans = new ResourceMap(key);
		this.pendingDeletes = new ResourceSet(key);
		this.autoOpenQueue = new ResourceSet(key);
		this.folderModes = new ResourceMap(key);
		this.unknownAtStart = new ResourceSet(key);
		this.absentAtStart = new ResourceSet(key);
		this.captured = new ResourceMap(key);
		this.created = new ResourceMap(key);
		this.idleQueue = new ResourceMap(key);
		this.textFileService = textFileService;

		this.filter = this._register(instantiationService.createInstance(AiCliPathFilter));
		this._register(instantiationService.createInstance(AiCliGitHeadWatcher, this));
		this.applyConfig();

		this._register(configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration('aiCli.burstDetection') || e.affectsConfiguration(AiCliSetting.MaxAutoOpenDiffs) || e.affectsConfiguration(AiCliSetting.MaxFileLines)) {
				this.applyConfig();
			}
			if (e.affectsConfiguration(AiCliSetting.IncludedPaths) || e.affectsConfiguration(AiCliSetting.SupportedFileDetectionMode)
				|| e.affectsConfiguration(AiCliSetting.ExcludedPaths) || e.affectsConfiguration(AiCliSetting.RespectGitignore)) {
				this.filter.refreshRules();
				this.rebuildBaselines();
			}
		}));

		// VS Code's own saves: refresh the baseline, and the write event that follows is not "outside".
		this._register(textFileService.files.onDidSave(({ model }) => {
			this.savedByVsCode.set(model.resource, Date.now());
			// Kept before the start too: a write before the start compares with it, not with the index
			const text = model.textEditorModel?.getValue();
			if (text === undefined) {
				return;
			}
			if (exceedsLineLimit(text, this.maxLines)) {
				// Marked, not just skipped: a file that later gets under the limit is not new.
				this.baselines.markSizeSkipped(model.resource);
			} else {
				this.baselines.set(model.resource, text);
			}
			this.compactWhenLarge();
		}));

		// Reverting / rejecting writes files too: those are not outside writes either.
		this._register(diffService.onDidWriteFile(({ file, content }) => {
			if (content !== undefined) {
				this.baselines.set(file, content);
			}
			this.savedByVsCode.set(file, Date.now());
		}));

		this._register(fileService.onDidFilesChange(e => this.onDidFilesChange(e)));
		this._register(workspaceService.onDidChangeWorkspaceFolders(e => {
			for (const folder of e.removed) {
				this.folderModes.delete(folder.uri);
			}
			if (this.state === 'idle') {
				return;
			}
			for (const folder of e.added) {
				this.scansInProgress++;
				void this.startFolder(folder.uri).finally(() => this.endScan());
			}
		}));

		// Without the AI CLI host (web) there is no git: every folder is scanned, at once
		if (!this.hasGit()) {
			this.activate();
		}

		this._register(toDisposable(() => {
			for (const timer of [...this.timers, ...this.pendingDirectoryScans.values()]) {
				clearTimeout(timer);
			}
			if (this.holdTimer) {
				clearTimeout(this.holdTimer);
			}
			if (this.deleteTimer) {
				clearTimeout(this.deleteTimer);
			}
		}));
	}

	private applyConfig(): void {
		const config = this.configurationService;
		const clamp = (value: unknown, min: number, max: number, fallback: number) =>
			typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
		this.burstMeter.updateConfig({
			enabled: config.getValue<boolean>(AiCliSetting.BurstDetectionEnabled) !== false,
			windowMs: clamp(config.getValue(AiCliSetting.BurstDetectionWindowMs), 50, 5000, 300),
			threshold: clamp(config.getValue(AiCliSetting.BurstDetectionThreshold), 2, 500, 8),
		});
		this.holdMs = clamp(config.getValue(AiCliSetting.BurstDetectionHoldMs), 500, 10000, 2000);
		this.maxAutoOpen = Math.floor(clamp(config.getValue(AiCliSetting.MaxAutoOpenDiffs), 0, 1000, 50));
		this.maxLines = toMaxLines(config.getValue(AiCliSetting.MaxFileLines) ?? DEFAULT_MAX_FILE_LINES);
	}

	/** Whether a file's content may get a baseline (not binary, not over `aiCli.maxFileLines`). */
	isTrackedContent(content: string): boolean {
		return !looksBinary(content) && !exceedsLineLimit(content, this.maxLines);
	}

	/** The watcher's in-memory baseline of a file: its content before the next write. */
	baselineOf(file: URI): string | undefined {
		return this.baselines.get(file);
	}

	async baselineBeforeWrite(file: URI): Promise<string | undefined> {
		const known = this.baselines.get(file) ?? this.captured.get(file)?.content;
		if (known !== undefined) {
			return known;
		}
		if (this.modeOf(file) !== 'git' || this.unknownAtStart.has(file) || this.absentAtStart.has(file) || this.baselines.hasState(file)) {
			return undefined;
		}
		const [index] = await this.readIndex([file]);
		return typeof index === 'string' && this.isTrackedContent(index) ? index : undefined;
	}

	// --- Start

	/** Whether git can be asked (the AI CLI host runs: desktop) */
	private hasGit(): boolean {
		return !!CommandsRegistry.getCommand(AI_CLI_HOST_GIT_STATUS) && !!CommandsRegistry.getCommand(AI_CLI_HOST_READ_GIT_INDEX);
	}

	private async gitStatus(folder: URI): Promise<IAiCliGitStatus | undefined> {
		if (folder.scheme !== Schemas.file || !this.hasGit()) {
			return undefined;
		}
		try {
			return await this.commandService.executeCommand<IAiCliGitStatus | undefined>(AI_CLI_HOST_GIT_STATUS, folder.fsPath);
		} catch (error) {
			this.logService.warn('[aiCli] git status failed', error);
			return undefined;
		}
	}

	private async readIndex(files: readonly URI[]): Promise<readonly (string | null)[]> {
		if (!this.hasGit() || files.some(file => file.scheme !== Schemas.file)) {
			return files.map(() => null);
		}
		try {
			return await this.commandService.executeCommand<(string | null)[]>(AI_CLI_HOST_READ_GIT_INDEX, files.map(file => file.fsPath)) ?? files.map(() => null);
		} catch {
			return files.map(() => null);
		}
	}

	private modeOf(file: URI): FolderMode | undefined {
		const folder = this.workspaceService.getWorkspaceFolder(file);
		return folder ? this.folderModes.get(folder.uri) : undefined;
	}

	activate(): void {
		if (this.state !== 'idle') {
			return;
		}
		this.state = 'starting';
		this.idleStart.cancel();
		// Writes noticed before wait for the start, as writes during a scan do
		for (const [file, write] of this.idleQueue) {
			this.queuedWhileScanning.set(file, write);
		}
		this.idleQueue.clear();
		this.scansInProgress++;
		const folders = this.workspaceService.getWorkspace().folders.map(folder => folder.uri);
		void Promise.all(folders.map(folder => this.startFolder(folder)))
			.catch(error => this.logService.error('[aiCli] starting the workspace watcher failed', error))
			.finally(() => {
				this.state = 'started';
				this.endScan();
			});
	}

	/** Writes noticed before the start: start for them, unless git turned out to write them */
	private startFromIdleWrites(): void {
		if (this.state !== 'idle') {
			return;
		}
		if (this.isSuppressed()) {
			this.forgetGitWrites([...this.idleQueue.keys()]);
			return;
		}
		this.activate();
	}

	/**
	 * Before the start, git wrote these files: their content is the index's again, which a later
	 * write compares with (a baseline from an earlier save would be stale).
	 */
	private forgetGitWrites(files: readonly URI[]): void {
		for (const file of files) {
			this.idleQueue.delete(file);
			if (this.modeOf(file) !== 'scan') {
				this.baselines.delete(file);
			}
		}
	}

	/**
	 * A git folder: read the files that differ from the index (they are the only ones whose
	 * content before a write is not in the index). Any other folder: scan it.
	 */
	private async startFolder(folder: URI): Promise<void> {
		if (this.folderModes.has(folder)) {
			return;
		}
		const status = await this.gitStatus(folder);
		if (!status) {
			this.folderModes.set(folder, 'scan');
			await this.scan(folder).catch(error => this.logService.error('[aiCli] baseline scan failed', error));
			return;
		}
		this.folderModes.set(folder, 'git');
		const extUri = this.uriIdentityService.extUri;
		const inFolder = (path: string) => {
			const file = URI.file(path);
			return extUri.isEqual(this.workspaceService.getWorkspaceFolder(file)?.uri, folder) ? file : undefined;
		};
		for (const path of status.deleted) {
			const file = inFolder(path);
			if (file && !this.baselines.hasState(file)) {
				this.absentAtStart.add(file);
			}
		}
		const toRead: URI[] = [];
		for (const path of status.changed) {
			const file = inFolder(path);
			if (!file || this.baselines.hasState(file) || !this.filter.isTextFile(file)) {
				continue;
			}
			if (this.queuedWhileScanning.has(file)) {
				// Written since the window opened: what is on disk is the write. Its content before is
				// its open editor's text (captured) or its index content, which the write did not change.
				continue;
			}
			if (toRead.length >= SEED_MAX_FILES) {
				this.unknownAtStart.add(file);
			} else {
				toRead.push(file);
			}
		}
		await this.readAll(toRead, true);
	}

	/**
	 * Drops the baselines of git folders' files that equal their index content again (git
	 * reports them unchanged): a later write reads the index instead. Run after git operations
	 * and when many baselines are held, so memory follows the changed files, not the workspace.
	 */
	private async compact(): Promise<void> {
		if (this.state !== 'started') {
			return;
		}
		if (this.isSuppressed()) {
			this.compactor.schedule(this.suppressUntil - Date.now() + 1000);
			return;
		}
		const extUri = this.uriIdentityService.extUri;
		const now = Date.now();
		for (const [folder, mode] of [...this.folderModes]) {
			if (mode !== 'git') {
				continue;
			}
			const status = await this.gitStatus(folder);
			if (!status || this.isSuppressed()) {
				continue;
			}
			const changed = new ResourceSet(uri => extUri.getComparisonKey(uri));
			for (const path of [...status.changed, ...status.deleted]) {
				changed.add(URI.file(path));
			}
			// The innermost workspace folder of the file is this one
			const clean = (file: URI) => !changed.has(file) && extUri.isEqual(this.workspaceService.getWorkspaceFolder(file)?.uri, folder);
			const busy = (file: URI) => now - (this.lastProcessed.get(file) ?? 0) < RECENT_WRITE_MS
				|| this.trailing.has(file) || this.queuedWhileScanning.has(file) || this.held.has(file) || this.captured.has(file);
			for (const file of this.baselines.files()) {
				if (clean(file) && !busy(file)) {
					this.baselines.delete(file);
				}
			}
			for (const set of [this.unknownAtStart, this.absentAtStart]) {
				for (const file of [...set.keys()]) {
					if (clean(file)) {
						set.delete(file);
					}
				}
			}
		}
	}

	private compactWhenLarge(): void {
		if (this.state === 'started' && this.baselines.size > COMPACT_ABOVE_FILES && !this.compactor.isScheduled()) {
			this.compactor.schedule();
		}
	}

	/**
	 * A git operation rewrites files (checkout, pull, rebase): for `windowMs`
	 * writes only refresh baselines, of the files git wrote (one read each, on
	 * its own change event; never a rescan). Files held for a burst are
	 * dropped: it was git. Nothing else is forgotten.
	 */
	notifyExternalBatch(windowMs = 5000): void {
		this.suppressUntil = Date.now() + windowMs;
		if (this.holdTimer) {
			clearTimeout(this.holdTimer);
			this.holdTimer = undefined;
		}
		this.held.clear();
		if (this.state === 'started') {
			// Once git is done, the baselines it made equal to the index go
			this.compactor.schedule(windowMs + 3000);
		}
	}

	/**
	 * Settings changed which files are tracked: fill in baselines for files that
	 * have none in the scanned folders (the scan skips files that have one); git
	 * folders get theirs when written. Not `notifyExternalBatch`, which would
	 * drop held writes and suppress diffs as if git had run.
	 */
	private rebuildBaselines(): void {
		for (const folder of this.workspaceService.getWorkspace().folders) {
			if (this.folderModes.get(folder.uri) === 'scan') {
				this.scanFolder(folder.uri);
			}
		}
	}

	private isSuppressed(): boolean {
		return Date.now() < this.suppressUntil;
	}

	private agentModeOn(): boolean {
		return !!this.contextKeyService.getContextKeyValue<boolean>(AiCliAgentModeActive.key);
	}

	// --- Events

	private onDidFilesChange(e: FileChangesEvent): void {
		for (const file of [...e.rawAdded, ...e.rawUpdated, ...e.rawDeleted]) {
			if (basename(file) === '.gitignore') {
				this.onGitignoreChanged(file);
			}
		}
		for (const file of e.rawUpdated) {
			if (this.isExcludedEvent(file)) {
				continue;
			}
			this.capture(file);
			this.handleWrite(file);
		}
		for (const file of e.rawAdded) {
			if (this.isExcludedEvent(file)) {
				continue;
			}
			this.created.set(file, Date.now());
			this.capture(file);
			this.handleCreate(file);
		}
		for (const file of e.rawDeleted) {
			this.handleDelete(file);
		}
	}

	/** A write below a built-in excluded folder only counts for the burst detection */
	private isExcludedEvent(file: URI): boolean {
		if (!this.filter.hasExcludedName(file)) {
			return false;
		}
		this.burstMeter.record();
		return true;
	}

	/**
	 * The text of the file's open editor, when it has no baseline: the editor
	 * reloads the file after this event (asynchronously), so until then it
	 * holds the content before the write. Not a modified editor's text (it is
	 * not what was on disk).
	 */
	private capture(file: URI): void {
		if (this.captured.has(file) || this.isSuppressed() || (this.state === 'started' && this.baselines.hasState(file))) {
			return;
		}
		const model = this.textFileService.files.get(file);
		if (!model || model.isDirty() || !this.filter.split(file) || !this.filter.isTextFile(file)) {
			return;
		}
		const content = model.textEditorModel?.getValue();
		if (content !== undefined) {
			this.captured.set(file, { content, at: Date.now() });
		}
	}

	/**
	 * A .gitignore edited while running changes what is tracked: re-read the
	 * rules and give newly un-ignored files a baseline (they would look brand
	 * new otherwise, and Revert would delete them). Ones inside built-in
	 * excluded folders (node_modules during npm install) do not count.
	 */
	private async onGitignoreChanged(file: URI): Promise<void> {
		if (await this.filter.hasExcludedSegment(file)) {
			return;
		}
		this.gitignoreChanged.schedule();
	}

	private async handleCreate(resource: URI): Promise<void> {
		if (!this.filter.split(resource)) {
			return;
		}
		try {
			const stat = await this.fileService.stat(resource);
			if (!stat.isDirectory) {
				this.handleWrite(resource);
				return;
			}
			if (stat.isSymbolicLink || await this.filter.hasExcludedSegment(resource)) {
				return;
			}
			this.scheduleDirectoryScan(resource);
		} catch {
			// moved or deleted already
		}
	}

	/** A watcher may report a new folder but miss children created with it: scan it once it settled. */
	private scheduleDirectoryScan(dir: URI): void {
		const extUri = this.uriIdentityService.extUri;
		for (const pending of this.pendingDirectoryScans.keys()) {
			if (extUri.isEqualOrParent(dir, pending)) {
				return; // an ancestor scan covers it
			}
		}
		for (const [pending, timer] of [...this.pendingDirectoryScans]) {
			if (extUri.isEqualOrParent(pending, dir)) {
				clearTimeout(timer);
				this.pendingDirectoryScans.delete(pending);
			}
		}
		this.pendingDirectoryScans.set(dir, setTimeout(() => {
			this.pendingDirectoryScans.delete(dir);
			this.scanCreatedDirectory(dir);
		}, DIRECTORY_SETTLE_MS));
	}

	private async scanCreatedDirectory(root: URI): Promise<void> {
		const pending = [root];
		while (pending.length) {
			const dir = pending.pop()!;
			let children;
			try {
				children = (await this.fileService.resolve(dir)).children ?? [];
			} catch {
				continue;
			}
			for (const child of children) {
				if (child.isSymbolicLink || await this.filter.hasExcludedSegment(child.resource)) {
					continue;
				}
				if (child.isDirectory) {
					pending.push(child.resource);
				} else if (child.isFile && this.filter.isTextFile(child.resource)) {
					// The folder had its settle delay already.
					this.created.set(child.resource, Date.now());
					this.handleWrite(child.resource, { readDelayMs: 0 });
				}
			}
		}
	}

	/**
	 * Deleted files (or folders) stop being tracked. Checked again after a short
	 * settle: many tools write by unlinking and creating the file again, and
	 * forgetting it at once would make that write look like a new file (whose
	 * revert deletes it).
	 */
	private handleDelete(resource: URI): void {
		this.pendingDeletes.add(resource);
		if (!this.deleteTimer) {
			this.deleteTimer = setTimeout(() => {
				this.deleteTimer = undefined;
				this.flushDeletes();
			}, DELETE_SETTLE_MS);
		}
	}

	private async flushDeletes(): Promise<void> {
		const extUri = this.uriIdentityService.extUri;
		// Parents first, so a folder that is really gone covers everything below it.
		const candidates = [...this.pendingDeletes.keys()].sort((a, b) => a.path.length - b.path.length);
		this.pendingDeletes.clear();
		const gone: URI[] = [];
		for (const candidate of candidates) {
			if (gone.some(root => extUri.isEqualOrParent(candidate, root))) {
				continue;
			}
			if (!await this.fileService.exists(candidate)) {
				gone.push(candidate);
			}
		}
		if (!gone.length) {
			return;
		}
		const isGone = (file: URI) => gone.some(root => extUri.isEqualOrParent(file, root));
		for (const file of [...this.held.keys()]) {
			if (isGone(file)) {
				this.held.delete(file);
			}
		}
		for (const file of [...this.queuedWhileScanning.keys()]) {
			if (isGone(file)) {
				this.queuedWhileScanning.delete(file);
			}
		}
		for (const root of gone) {
			this.baselines.deleteUnder(root);
		}
		for (const set of [this.unknownAtStart, this.absentAtStart]) {
			for (const file of [...set.keys()]) {
				if (isGone(file)) {
					set.delete(file);
				}
			}
		}
		await this.diffService.forgetDeleted(gone);
	}

	private handleWrite(file: URI, options: { burstHold?: boolean; readDelayMs?: number } = {}): void {
		const readDelayMs = options.readDelayMs ?? READ_DELAY_MS;
		// Counted before any filter: the burst decision is taken when the raw event arrives.
		const burstHold = options.burstHold ?? this.burstMeter.record();
		const now = Date.now();

		if (now - (this.savedByVsCode.get(file) ?? 0) < SAVED_BY_VSCODE_MS) {
			return;
		}

		// Debounce: writes inside the window run once more when it ends, so the last of a series is not lost.
		const last = this.lastProcessed.get(file) ?? 0;
		if (now - last < DEBOUNCE_MS) {
			if (!this.trailing.has(file)) {
				this.trailing.add(file);
				this.later(last + DEBOUNCE_MS - now + 1, () => {
					this.trailing.delete(file);
					this.handleWrite(file, { burstHold, readDelayMs });
				});
			}
			return;
		}
		this.lastProcessed.set(file, now);
		this.pruneOld(now);

		if (!this.filter.split(file) || !this.filter.isTextFile(file)) {
			return;
		}
		if (this.state === 'idle') {
			if (this.isSuppressed()) {
				this.forgetGitWrites([file]);
				return;
			}
			// An outside write starts the watcher (unless git made it), and is handled once it started
			this.idleQueue.set(file, { burstHold, readDelayMs });
			if (!this.idleStart.isScheduled()) {
				this.idleStart.schedule();
			}
			return;
		}
		if (this.scansInProgress > 0) {
			this.queuedWhileScanning.set(file, { burstHold, readDelayMs });
			return;
		}
		// Read a little later so the write is finished.
		this.later(readDelayMs, () => this.processWrite(file, burstHold));
	}

	private later(ms: number, fn: () => void): void {
		const timer = setTimeout(() => {
			this.timers.delete(timer);
			fn();
		}, Math.max(0, ms));
		this.timers.add(timer);
	}

	private pruneOld(now: number): void {
		if (now - this.lastPrunedAt < PRUNE_INTERVAL_MS) {
			return;
		}
		this.lastPrunedAt = now;
		for (const [file, at] of [...this.lastProcessed]) {
			if (now - at > 60_000) {
				this.lastProcessed.delete(file);
			}
		}
		for (const [file, at] of [...this.savedByVsCode]) {
			if (now - at > 10_000) {
				this.savedByVsCode.delete(file);
			}
		}
		for (const [file, captured] of [...this.captured]) {
			if (now - captured.at > EVENT_STATE_TTL_MS) {
				this.captured.delete(file);
			}
		}
		for (const [file, at] of [...this.created]) {
			if (now - at > EVENT_STATE_TTL_MS) {
				this.created.delete(file);
			}
		}
	}

	private async processWrite(file: URI, burstHold: boolean): Promise<void> {
		// VS Code may have saved it while this write waited.
		if (Date.now() - (this.savedByVsCode.get(file) ?? 0) < SAVED_BY_VSCODE_MS) {
			return;
		}
		if (await this.filter.isExcluded(file)) {
			return;
		}
		const created = this.wasCreated(file);
		this.created.delete(file);
		const captured = this.captured.get(file)?.content;
		this.captured.delete(file);
		const suppressed = this.isSuppressed();
		if (suppressed && this.modeOf(file) === 'git' && !this.baselines.hasState(file) && !this.unknownAtStart.has(file) && !this.absentAtStart.has(file)) {
			// Unchanged before, written by git: equal to the index again, which has it. Not read.
			return;
		}
		try {
			// Rough size check first, so a file of megabytes is not read just to be dropped. Also: does it exist.
			const stat = await this.fileService.stat(file);
			if (exceedsSizeLimitByBytes(stat.size, this.maxLines)) {
				this.forgetStartState(file);
				this.baselines.markSizeSkipped(file);
				return;
			}
			const newContent = (await this.fileService.readFile(file)).value.toString();
			// A broad includedPaths pattern may match binary files.
			if (looksBinary(newContent)) {
				return;
			}
			if (exceedsLineLimit(newContent, this.maxLines)) {
				this.forgetStartState(file);
				this.baselines.markSizeSkipped(file);
				return;
			}
			// During a git operation: refresh the baseline only, never compare a new branch with the old one.
			if (suppressed || this.isSuppressed()) {
				this.forgetStartState(file);
				this.baselines.set(file, newContent);
				return;
			}

			const before = await this.contentBefore(file, created, captured);
			this.baselines.set(file, newContent);
			this.compactWhenLarge();
			if (before.kind === 'skip') {
				return;
			}
			if (before.kind === 'new') {
				// A new file (even empty) is pending: accept keeps it, revert deletes it.
				this.diffService.recordWrite(file, undefined);
				this.resolveOrHold(file, '', false, burstHold);
				return;
			}
			const oldContent = before.content;
			// Same text once line endings and outer whitespace are ignored: nothing to review
			// (the baseline still took the new bytes above, so the next edit compares against them).
			if (normalize(oldContent) === normalize(newContent)) {
				return;
			}
			this.diffService.recordWrite(file, undefined);
			if (!this.diffService.has(file)) {
				this.resolveOrHold(file, oldContent, true, burstHold);
			} else {
				this.diffService.notifyContentChanged(file);
			}
		} catch {
			// locked, unreadable or deleted meanwhile
		}
	}

	/**
	 * Reported created, or inside a folder reported created lately: the watcher may report a file
	 * written right after its folder was made as changed (it was not watching the folder yet).
	 */
	private wasCreated(file: URI): boolean {
		if (this.created.has(file)) {
			return true;
		}
		const extUri = this.uriIdentityService.extUri;
		const folder = this.workspaceService.getWorkspaceFolder(file)?.uri;
		for (let dir = extUri.dirname(file); folder && extUri.isEqualOrParent(dir, folder) && !extUri.isEqual(dir, folder); dir = extUri.dirname(dir)) {
			if (this.created.has(dir)) {
				return true;
			}
		}
		return false;
	}

	private forgetStartState(file: URI): void {
		this.unknownAtStart.delete(file);
		this.absentAtStart.delete(file);
	}

	/**
	 * What the file had before this write: its baseline; nothing to compare when it was over the
	 * size limit; the text its open editor had; in a scanned folder, no baseline means a new file;
	 * in a git folder, what the start learnt (missing: new; changed but not read: unknown), else
	 * its index content (not in the index: new when it was created, unknown otherwise).
	 */
	private async contentBefore(file: URI, created: boolean, captured: string | undefined): Promise<Before> {
		const baseline = this.baselines.get(file);
		if (baseline !== undefined) {
			this.forgetStartState(file);
			return { kind: 'content', content: baseline };
		}
		// Skipped for its size before and now under the limit: not a new file, no baseline to compare with.
		if (this.baselines.consumeSizeSkipped(file)) {
			this.forgetStartState(file);
			return SKIP;
		}
		if (captured !== undefined) {
			this.forgetStartState(file);
			return { kind: 'content', content: captured };
		}
		if (this.modeOf(file) !== 'git') {
			return NEW;
		}
		if (this.absentAtStart.delete(file)) {
			return NEW;
		}
		if (this.unknownAtStart.delete(file)) {
			return SKIP;
		}
		const [index] = await this.readIndex([file]);
		if (typeof index !== 'string') {
			return created ? NEW : SKIP;
		}
		return this.isTrackedContent(index) ? { kind: 'content', content: index } : SKIP;
	}

	/**
	 * Under the burst threshold the diff opens now. Over it the file is held for
	 * `holdMs`: if git confirms a branch switch meanwhile (`notifyExternalBatch`)
	 * it is dropped, otherwise its diff opens as if never held.
	 */
	private resolveOrHold(file: URI, original: string, existedBefore: boolean, hold: boolean): void {
		// Remember what the user was on at the first write of a burst, before
		// the diffs opening for it change the active editor (see clearAll).
		const now = Date.now();
		if (now - this.lastAutoOpenAt > ACTIVE_HINT_GAP_MS) {
			this.diffEditorService.markActiveEditorBeforeAutoOpen();
		}
		this.lastAutoOpenAt = now;

		if (!hold) {
			this.makePending(file, original, existedBefore);
			return;
		}
		this.held.set(file, { original, existedBefore });
		if (this.holdTimer) {
			clearTimeout(this.holdTimer);
		}
		this.holdTimer = setTimeout(() => {
			this.holdTimer = undefined;
			const entries = [...this.held];
			this.held.clear();
			for (const [heldFile, write] of entries) {
				this.makePending(heldFile, write.original, write.existedBefore);
			}
		}, this.holdMs);
	}

	private makePending(file: URI, original: string, existedBefore: boolean): void {
		this.diffService.loadSnapshot(file, original, existedBefore);
		// Agent mode reviews in its own panel: the file is pending, no editor opens.
		if (this.agentModeOn()) {
			return;
		}
		this.autoOpenQueue.add(file);
		if (!this.draining) {
			this.later(0, () => this.drainAutoOpen());
		}
	}

	/**
	 * Opens the diffs of new pending files without taking focus, in tree order,
	 * at most `aiCli.maxAutoOpenDiffs` diff tabs in all, ten at a time (issue #37:
	 * an agent writing thousands of files used to open thousands of tabs).
	 */
	private async drainAutoOpen(): Promise<void> {
		if (this.draining) {
			return;
		}
		this.draining = true;
		try {
			while (this.autoOpenQueue.size > 0) {
				const entries = [...this.autoOpenQueue.keys()];
				this.autoOpenQueue.clear();
				if (this.agentModeOn()) {
					continue;
				}
				const candidates = entries
					.filter(file => this.diffService.has(file))
					.sort((a, b) => this.diffService.indexOf(a) - this.diffService.indexOf(b));
				const slots = this.maxAutoOpen > 0 ? Math.max(0, this.maxAutoOpen - this.diffEditorService.openDiffFiles().length) : candidates.length;
				const toOpen = candidates.slice(0, slots);
				const skipped = candidates.length - toOpen.length;
				if (skipped > 0) {
					if (!this.cappedNoticeShown) {
						this.cappedNoticeShown = true;
						this.notificationService.info(localize('aiCli.autoOpenCapped', "{0} changed file(s) were not opened: {1} diff tabs are already open. Review them in Pending Files.", skipped, this.maxAutoOpen));
					}
				} else if (candidates.length) {
					this.cappedNoticeShown = false;
				}
				for (let i = 0; i < toOpen.length; i += AUTO_OPEN_BATCH) {
					if (this.agentModeOn()) {
						break;
					}
					// Accept All or a branch switch may have resolved files meanwhile.
					const batch = toOpen.slice(i, i + AUTO_OPEN_BATCH).filter(file => this.diffService.has(file));
					await Promise.all(batch.map(file => this.diffEditorService.openDiff(file, { preserveFocus: true }).catch(error => {
						this.logService.error('[aiCli] auto-open diff failed', error);
					})));
					await new Promise(resolve => setTimeout(resolve, 0));
				}
			}
		} finally {
			this.draining = false;
		}
	}

	// --- Baseline scan

	private async scanFolder(folder: URI): Promise<void> {
		this.scansInProgress++;
		try {
			await this.scan(folder);
		} catch (error) {
			this.logService.error('[aiCli] baseline scan failed', error);
		} finally {
			this.endScan();
		}
	}

	/** A scan or the start ended: the writes that waited for it are handled */
	private endScan(): void {
		this.scansInProgress--;
		if (this.scansInProgress === 0) {
			const queued = [...this.queuedWhileScanning];
			this.queuedWhileScanning.clear();
			for (const [file, write] of queued) {
				this.lastProcessed.delete(file);
				this.handleWrite(file, { burstHold: write.burstHold, readDelayMs: write.readDelayMs });
			}
		}
	}

	/** Reads every tracked text file of a folder outside git into the baseline store, a few at a time. */
	private async scan(root: URI): Promise<void> {
		const files: URI[] = [];
		const dirs = [root];
		while (dirs.length) {
			const dir = dirs.pop()!;
			let children;
			try {
				children = (await this.fileService.resolve(dir)).children ?? [];
			} catch {
				continue;
			}
			for (const child of children) {
				if (child.isSymbolicLink) {
					continue;
				}
				if (child.isDirectory) {
					// Hidden folders (.github, .husky, …) are not scanned; their files get a baseline on first save.
					if (!child.name.startsWith('.') && !await this.filter.isExcluded(child.resource)) {
						dirs.push(child.resource);
					}
				} else if (child.isFile && this.filter.isTextFile(child.resource) && !this.baselines.hasState(child.resource)) {
					files.push(child.resource);
				}
			}
		}
		await this.readAll(files, false);
	}

	/** Snapshots files a few at a time; `atStart`: one that cannot be read is unknown */
	private async readAll(files: readonly URI[], atStart: boolean): Promise<void> {
		const concurrency = Math.min(16, Math.max(1, Math.floor(this.configurationService.getValue<number>(AiCliSetting.BaselineScanConcurrency) ?? DEFAULT_SCAN_CONCURRENCY)));
		let next = 0;
		await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, async () => {
			while (next < files.length) {
				const file = files[next++];
				if (!await this.snapshotFile(file) && atStart) {
					this.unknownAtStart.add(file);
				}
			}
		}));
	}

	/** Whether the file's state is known afterwards (a baseline, over the limit, binary or excluded) */
	private async snapshotFile(file: URI): Promise<boolean> {
		if (this.baselines.hasState(file) || await this.filter.isExcluded(file)) {
			return true;
		}
		try {
			const stat = await this.fileService.stat(file);
			if (exceedsSizeLimitByBytes(stat.size, this.maxLines)) {
				this.baselines.markSizeSkipped(file);
				return true;
			}
			const content = (await this.fileService.readFile(file)).value.toString();
			if (looksBinary(content)) {
				return true;
			}
			if (exceedsLineLimit(content, this.maxLines)) {
				this.baselines.markSizeSkipped(file);
				return true;
			}
			if (!this.baselines.hasState(file)) {
				this.baselines.set(file, content);
			}
			return true;
		} catch {
			// unreadable or locked
			return false;
		}
	}

	/** Baselines held in memory: files and characters (for ROADMAP measurements). */
	memoryUse(): { files: number; chars: number } {
		return { files: this.baselines.size, chars: this.baselines.totalLength() };
	}
}

function normalize(content: string): string {
	return content.trim().replace(/\r\n/g, '\n');
}
