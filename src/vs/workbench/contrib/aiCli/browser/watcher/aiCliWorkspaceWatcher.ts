/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { RunOnceScheduler } from '../../../../../base/common/async.js';
import { Disposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { ResourceMap, ResourceSet } from '../../../../../base/common/map.js';
import { basename } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize } from '../../../../../nls.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { FileChangesEvent, IFileService } from '../../../../../platform/files/common/files.js';
import { createDecorator, IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { IUriIdentityService } from '../../../../../platform/uriIdentity/common/uriIdentity.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { ITextFileService } from '../../../../services/textfile/common/textfiles.js';
import { EXTENSION_AGENT_MODE_CONTEXT } from '../../common/aiCli.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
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

interface IHeldWrite {
	readonly original: string;
	readonly existedBefore: boolean;
}

/**
 * Notices files written from outside the editor (an AI CLI in a terminal,
 * any tool) and makes them pending with the content they had before as
 * baseline, opening their diff.
 *
 * Every workspace text file has a baseline in memory (scanned at startup,
 * refreshed on each save and write). A write is handled in this order:
 * count it for burst detection, drop excluded paths and VS Code's own saves,
 * debounce per file (500 ms, plus one trailing run), wait 200 ms, read, drop
 * binary and over-limit files, then compare with the baseline. During a git
 * operation (`notifyExternalBatch`) writes only refresh baselines. Files of a
 * write burst are held for `aiCli.burstDetection.holdMs` in case it turns out
 * to be a branch switch.
 */
export const IAiCliWorkspaceWatcher = createDecorator<IAiCliWorkspaceWatcher>('aiCliWorkspaceWatcher');

export interface IAiCliWorkspaceWatcher {
	readonly _serviceBrand: undefined;
	/** Whether content gets a baseline at all (text, within `aiCli.maxFileLines`). */
	isTrackedContent(content: string): boolean;
	/** The content a workspace file had at its last known state, if tracked. */
	baselineOf(file: URI): string | undefined;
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
	private suppressUntil = 0;
	private lastAutoOpenAt = 0;

	private holdMs = 2000;
	private maxAutoOpen = 50;
	private maxLines = DEFAULT_MAX_FILE_LINES;

	private readonly autoOpenQueue: ResourceSet;
	private readonly gitignoreChanged = this._register(new RunOnceScheduler(() => {
		this.filter.clearGitignoreCache();
		this.rebuildBaselines();
	}, 500));
	private draining = false;
	private cappedNoticeShown = false;

	constructor(
		@IFileService private readonly fileService: IFileService,
		@ITextFileService textFileService: ITextFileService,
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
			this.savedByVsCode.set(model.resource, Date.now());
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
			for (const folder of e.added) {
				this.scanFolder(folder.uri);
			}
		}));

		for (const folder of workspaceService.getWorkspace().folders) {
			this.scanFolder(folder.uri);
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

	/** The watcher's baseline of a file: its content before the next write (OMP's before-image). */
	baselineOf(file: URI): string | undefined {
		return this.baselines.get(file);
	}

	/**
	 * A git operation rewrites files (checkout, pull, rebase): forget the
	 * baselines and rebuild them from disk, and for `windowMs` let writes only
	 * refresh baselines. Files held for a burst are dropped: it was git.
	 */
	notifyExternalBatch(windowMs = 5000): void {
		this.suppressUntil = Date.now() + windowMs;
		this.baselines.clear();
		if (this.holdTimer) {
			clearTimeout(this.holdTimer);
			this.holdTimer = undefined;
		}
		this.held.clear();
		this.rebuildBaselines();
	}

	/**
	 * Settings changed which files are tracked: fill in baselines for files that
	 * have none (the scan skips files that have one). Not `notifyExternalBatch`,
	 * which would drop held writes and suppress diffs as if git had run.
	 */
	private rebuildBaselines(): void {
		for (const folder of this.workspaceService.getWorkspace().folders) {
			this.scanFolder(folder.uri);
		}
	}

	private isSuppressed(): boolean {
		return Date.now() < this.suppressUntil;
	}

	private agentModeOn(): boolean {
		return !!this.contextKeyService.getContextKeyValue<boolean>(EXTENSION_AGENT_MODE_CONTEXT);
	}

	// --- Events

	private onDidFilesChange(e: FileChangesEvent): void {
		for (const file of [...e.rawAdded, ...e.rawUpdated, ...e.rawDeleted]) {
			if (basename(file) === '.gitignore') {
				this.onGitignoreChanged(file);
			}
		}
		for (const file of e.rawUpdated) {
			this.handleWrite(file);
		}
		for (const file of e.rawAdded) {
			this.handleCreate(file);
		}
		for (const file of e.rawDeleted) {
			this.handleDelete(file);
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
	}

	private async processWrite(file: URI, burstHold: boolean): Promise<void> {
		// VS Code may have saved it while this write waited.
		if (Date.now() - (this.savedByVsCode.get(file) ?? 0) < SAVED_BY_VSCODE_MS) {
			return;
		}
		if (await this.filter.isExcluded(file)) {
			return;
		}
		try {
			// Rough size check first, so a file of megabytes is not read just to be dropped. Also: does it exist.
			const stat = await this.fileService.stat(file);
			if (exceedsSizeLimitByBytes(stat.size, this.maxLines)) {
				this.baselines.markSizeSkipped(file);
				return;
			}
			const newContent = (await this.fileService.readFile(file)).value.toString();
			// A broad includedPaths pattern may match binary files.
			if (looksBinary(newContent)) {
				return;
			}
			if (exceedsLineLimit(newContent, this.maxLines)) {
				this.baselines.markSizeSkipped(file);
				return;
			}
			// During a git operation: refresh the baseline only, never compare a new branch with the old one.
			if (this.isSuppressed()) {
				this.baselines.set(file, newContent);
				return;
			}

			const oldContent = this.baselines.get(file);
			this.baselines.set(file, newContent);
			if (oldContent === undefined) {
				// Skipped for its size before and now under the limit: not a new file, no baseline to compare with.
				if (this.baselines.consumeSizeSkipped(file)) {
					return;
				}
				// A new file (even empty) is pending: accept keeps it, revert deletes it.
				this.diffService.recordWrite(file, undefined);
				this.resolveOrHold(file, '', false, burstHold);
				return;
			}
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
	}

	/** Reads every tracked text file of a folder into the baseline store, a few at a time. */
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
		const concurrency = Math.min(16, Math.max(1, Math.floor(this.configurationService.getValue<number>(AiCliSetting.BaselineScanConcurrency) ?? DEFAULT_SCAN_CONCURRENCY)));
		let next = 0;
		await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, async () => {
			while (next < files.length) {
				await this.snapshotFile(files[next++]);
			}
		}));
	}

	private async snapshotFile(file: URI): Promise<void> {
		if (this.baselines.hasState(file) || await this.filter.isExcluded(file)) {
			return;
		}
		try {
			const stat = await this.fileService.stat(file);
			if (exceedsSizeLimitByBytes(stat.size, this.maxLines)) {
				this.baselines.markSizeSkipped(file);
				return;
			}
			const content = (await this.fileService.readFile(file)).value.toString();
			if (looksBinary(content)) {
				return;
			}
			if (exceedsLineLimit(content, this.maxLines)) {
				this.baselines.markSizeSkipped(file);
				return;
			}
			if (!this.baselines.hasState(file)) {
				this.baselines.set(file, content);
			}
		} catch {
			// unreadable or locked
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
