/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DeferredPromise, RunOnceScheduler, timeout } from '../../../../../base/common/async.js';
import { VSBuffer } from '../../../../../base/common/buffer.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { ResourceMap } from '../../../../../base/common/map.js';
import { URI } from '../../../../../base/common/uri.js';
import { linesDiffComputers } from '../../../../../editor/common/diff/linesDiffComputers.js';
import { EndOfLineSequence } from '../../../../../editor/common/model.js';
import { IModelService } from '../../../../../editor/common/services/model.js';
import { FileOperationError, FileOperationResult, IFileService } from '../../../../../platform/files/common/files.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { IUriIdentityService } from '../../../../../platform/uriIdentity/common/uriIdentity.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { ILifecycleService } from '../../../../services/lifecycle/common/lifecycle.js';
import { ITextFileService } from '../../../../services/textfile/common/textfiles.js';
import { AttributionLedger, IAttributionEntry, SessionKey, UNKNOWN_SESSION } from '../../common/attributionLedger.js';
import { detectEol, fromLf, toLf } from '../../common/eol.js';
import { sortLikeFileTree } from '../../common/treeOrder.js';

export interface IAiCliBaseline {
	/** File content before the AI edits, with its original line endings. */
	readonly content: string;
	/** False for a file the AI created: reverting deletes it. */
	readonly existedBefore: boolean;
}

/** Counters of a pending file for the Pending Files / Agent views (no file contents). */
export interface IAiCliDiffStats {
	readonly file: URI;
	readonly additions: number;
	readonly deletions: number;
	readonly hunks: number;
}

export type AiCliSessionSource = 'extension' | 'core';

/** A session the extension or core runs, as they report them (see `setSessions`). */
export interface IAiCliSessionState {
	readonly key: SessionKey;
	readonly turn: number;
	readonly busy: boolean;
	/** Name shown for the session (its tab title), for grouping pending files by session. */
	readonly label?: string;
}

export const IAiCliDiffService = createDecorator<IAiCliDiffService>('aiCliDiffService');

/**
 * Files with pending AI changes: the content each had before the AI wrote it
 * (its baseline), who wrote it, and accepting / reverting those changes.
 * Persisted in workspace storage.
 */
export interface IAiCliDiffService {
	readonly _serviceBrand: undefined;

	/** Fires at once with the files whose baseline was set or removed (keeps diff models in sync). */
	readonly onDidChange: Event<readonly URI[]>;
	/** Coalesced: pending files or their content changed (views refresh on it). */
	readonly onDidChangeDiffs: Event<void>;
	/** Coalesced: who wrote which file changed. */
	readonly onDidChangeAttribution: Event<void>;
	/** The sessions the extension reported changed (a session started or finished a turn, was renamed...). */
	readonly onDidChangeSessions: Event<void>;
	/** This service wrote (`content`) or deleted (undefined) a file: not an outside write. */
	readonly onDidWriteFile: Event<{ readonly file: URI; readonly content: string | undefined }>;

	get(file: URI): IAiCliBaseline | undefined;
	has(file: URI): boolean;
	/** Pending files in Pending Files tree order. */
	files(): URI[];
	/** Position of a file in `files()`, -1 when not pending. */
	indexOf(file: URI): number;
	/** The pending file after `file` in tree order (wrapping), undefined when it is the only one. */
	nextAfter(file: URI): URI | undefined;

	/** Resolves with the baseline once it is known, or undefined after `timeoutMs`. */
	whenKnown(file: URI, timeoutMs: number): Promise<IAiCliBaseline | undefined>;

	/**
	 * Records the baseline of a file about to be written, unless it already has
	 * one. `knownContent` is the content before the write when the caller knows it
	 * (the watcher's baseline); otherwise the file is read. Binary files and
	 * files over `aiCli.maxFileLines` get none (`isTracked` false).
	 */
	snapshotBefore(file: URI, knownContent?: string, isTracked?: (content: string) => boolean): Promise<void>;
	/** A write was detected: the file becomes pending with `content` as baseline unless it already is. */
	loadSnapshot(file: URI, content: string, existedBefore: boolean): void;
	/** A pending file got new content (no new baseline). */
	notifyContentChanged(file: URI): void;

	/** Keeps the file as it is now: the file leaves pending. */
	accept(file: URI): void;
	/** Writes the baseline back (deletes a file the AI created): the file leaves pending. */
	revert(file: URI): Promise<void>;
	/** Accepts every pending file; returns how many. */
	acceptAll(): number;
	/** `newOriginal` (LF) is the baseline after accepting one hunk. Returns true when nothing is left. */
	acceptHunk(file: URI, newOriginal: string, newCurrent: string): boolean;
	/** `newCurrent` (LF) is the content after rejecting one hunk; it is written. Returns true when nothing is left. */
	rejectHunk(file: URI, newOriginal: string, newCurrent: string): Promise<boolean>;
	/** Forgets files (or folders) deleted from disk, except files with unsaved edits; returns the files dropped. */
	forgetDeleted(roots: readonly URI[]): Promise<URI[]>;
	/** Forgets every pending file (git branch switch). */
	clearAll(): void;
	/** Agent mode Watch: the files count as seen and leave pending. Returns how many. */
	markSeen(files: readonly URI[]): number;
	/** Watch: a commit makes the committed content the baseline (`content` null = not in the commit's tree). */
	rebaseSnapshots(entries: readonly { file: URI; content: string | null }[]): Promise<number>;

	/** Whether the baseline and the current content (open model, else disk) still differ. */
	hasChanges(file: URI): Promise<boolean>;
	/** Counters of every pending file, in tree order. */
	getStats(): Promise<IAiCliDiffStats[]>;

	// --- Attribution

	/**
	 * The sessions of a source: the extension's (its tabs) or core's (Claude chats, agent
	 * terminals). Each source replaces only its own list.
	 */
	setSessions(sessions: readonly IAiCliSessionState[], source?: AiCliSessionSource): void;
	/** The sessions as their sources last reported them: core's, then the extension's. */
	sessions(): readonly IAiCliSessionState[];
	/** `key` undefined: the writer is not known (watcher); the only busy session, else unknown. */
	recordWrite(file: URI, key: SessionKey | undefined, at?: number): void;
	reattributeWrite(file: URI, key: SessionKey, near: number): void;
	renameSessionKey(from: SessionKey, to: SessionKey): void;
	/** Who wrote a pending file: one entry per session, its latest write. */
	attributionOf(file: URI): readonly IAttributionEntry[];
	sessionsOf(file: URI): SessionKey[];
	pendingFilesOf(key: SessionKey): URI[];
	pendingFilesWrittenBefore(key: SessionKey, before: number): URI[];

	/** Old state of the AI CLI Diff View extension, read once (ignored when this has state already). */
	importLegacyState(snapshots: Record<string, unknown>, attribution: string | undefined): void;
}

const SNAPSHOTS_KEY = 'aiCli.snapshots';
const ATTRIBUTION_KEY = 'aiCli.attribution';
const IMPORTED_KEY = 'aiCli.legacyImported';

/**
 * How long a pending file's size and time on disk are taken as unchanged when no write was reported.
 * Only a limit for files nobody reports writes of (outside the workspace, or excluded from watching).
 */
const STAT_TRUST_MS = 10_000;

/** First save after a quiet spell runs at once, later ones in a burst are merged (issue #37, HOT-2). */
/** Pending snapshots are saved at most this often (and at shutdown) */
const SAVE_DELAY_MS = 2000;

interface IStoredSnapshot {
	content: string;
	fileExistedBefore: boolean;
}

function normalizeStored(value: unknown): IAiCliBaseline | undefined {
	if (typeof value === 'string') {
		return { content: value, existedBefore: true }; // very old format
	}
	if (value && typeof value === 'object' && typeof (value as IStoredSnapshot).content === 'string') {
		return { content: (value as IStoredSnapshot).content, existedBefore: (value as IStoredSnapshot).fileExistedBefore !== false };
	}
	return undefined;
}

export class AiCliDiffService extends Disposable implements IAiCliDiffService {

	declare readonly _serviceBrand: undefined;

	private readonly baselines: ResourceMap<IAiCliBaseline>;
	private readonly ledger: AttributionLedger;
	private order: URI[] | undefined;
	private sessionList: readonly IAiCliSessionState[] = [];
	private readonly sessionsBySource = new Map<AiCliSessionSource, readonly IAiCliSessionState[]>();
	private readonly statsCache: ResourceMap<{ baseline: string; stamp: string; stats: IAiCliDiffStats | undefined }>;
	/** When the size and time in a file's `statsCache` stamp were read; forgotten when it is written */
	private readonly statReadAt: ResourceMap<number>;
	/** Counts the reported writes: a stat that one of them overtook is not kept */
	private writesReported = 0;

	private readonly _onDidChange = this._register(new Emitter<readonly URI[]>());
	readonly onDidChange = this._onDidChange.event;
	private readonly _onDidChangeDiffs = this._register(new Emitter<void>());
	readonly onDidChangeDiffs = this._onDidChangeDiffs.event;
	private readonly _onDidChangeAttribution = this._register(new Emitter<void>());
	readonly onDidChangeAttribution = this._onDidChangeAttribution.event;
	private readonly _onDidChangeSessions = this._register(new Emitter<void>());
	readonly onDidChangeSessions = this._onDidChangeSessions.event;
	private readonly _onDidWriteFile = this._register(new Emitter<{ readonly file: URI; readonly content: string | undefined }>());
	readonly onDidWriteFile = this._onDidWriteFile.event;

	private readonly diffsChangedSoon = this._register(new RunOnceScheduler(() => this._onDidChangeDiffs.fire(), 100));
	private readonly attributionChangedSoon = this._register(new RunOnceScheduler(() => this._onDidChangeAttribution.fire(), 200));
	private readonly saveSoon = this._register(new RunOnceScheduler(() => this.saveNow(), SAVE_DELAY_MS));
	/**
	 * Each snapshot's JSON as last saved, by the snapshot object (they are immutable): a save
	 * serializes only the snapshots that changed since, not every pending file's whole content.
	 */
	private readonly serialized = new WeakMap<IAiCliBaseline, string>();
	private lastSaveAt = 0;

	constructor(
		@IStorageService private readonly storageService: IStorageService,
		@IFileService private readonly fileService: IFileService,
		@ITextFileService private readonly textFileService: ITextFileService,
		@IModelService private readonly modelService: IModelService,
		@IUriIdentityService private readonly uriIdentityService: IUriIdentityService,
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@ILifecycleService lifecycleService: ILifecycleService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
		const key = (uri: URI) => this.uriIdentityService.extUri.getComparisonKey(uri);
		this.baselines = new ResourceMap<IAiCliBaseline>(key);
		this.statsCache = new ResourceMap(key);
		this.statReadAt = new ResourceMap(key);
		this.ledger = new AttributionLedger({
			get: () => this.storageService.get(ATTRIBUTION_KEY, StorageScope.WORKSPACE),
			set: value => this.storageService.store(ATTRIBUTION_KEY, value, StorageScope.WORKSPACE, StorageTarget.MACHINE),
		});
		this.load();
		this._register(lifecycleService.onWillShutdown(() => this.flush()));
		this._register(this.storageService.onWillSaveState(() => this.flush()));
		this._register(this.fileService.onDidFilesChange(e => this.forgetStats(file => e.affects(file))));
		this._register(this.fileService.onDidRunOperation(e => this.forgetStats(file => this.uriIdentityService.extUri.isEqualOrParent(file, e.resource) || (!!e.target && this.uriIdentityService.extUri.isEqualOrParent(file, e.target.resource)))));
		// Typing in a pending file changes its counters.
		this._register(this.textFileService.files.onDidChangeDirty(model => {
			if (this.baselines.has(model.resource)) {
				this.diffsChangedSoon.schedule();
			}
		}));
	}

	// --- Persistence

	private load(): void {
		const raw = this.storageService.get(SNAPSHOTS_KEY, StorageScope.WORKSPACE);
		if (raw) {
			try {
				this.addStored(JSON.parse(raw));
			} catch (error) {
				this.logService.error('[aiCli] unreadable pending state', error);
			}
		}
		this.ledger.load(this.pendingKeys());
		this.dropMissingFiles();
	}

	private addStored(saved: Record<string, unknown>): void {
		for (const [uri, value] of Object.entries(saved ?? {})) {
			const baseline = normalizeStored(value);
			if (baseline) {
				const file = uri.includes('://') ? URI.parse(uri) : URI.file(uri);
				this.baselines.set(file, baseline);
			}
		}
		this.order = undefined;
	}

	/** Snapshots of files deleted while the window was closed (a file the AI created that is gone is no longer pending either). */
	private async dropMissingFiles(): Promise<void> {
		const files = this.files();
		const stats = await this.fileService.resolveAll(files.map(resource => ({ resource })));
		const missing = files.filter((_, i) => !stats[i].success);
		if (missing.length) {
			for (const file of missing) {
				this.deleteBaseline(file);
			}
			this.changed(missing);
			this.saveNow();
		}
	}

	importLegacyState(snapshots: Record<string, unknown>, attribution: string | undefined): void {
		if (this.storageService.getBoolean(IMPORTED_KEY, StorageScope.WORKSPACE, false)) {
			return;
		}
		this.storageService.store(IMPORTED_KEY, true, StorageScope.WORKSPACE, StorageTarget.MACHINE);
		if (this.baselines.size > 0) {
			return;
		}
		this.addStored(snapshots);
		if (attribution) {
			// Extension paths are fs paths; the ledger here is keyed by URI comparison keys.
			try {
				const parsed = JSON.parse(attribution) as Record<string, unknown>;
				const rekeyed: Record<string, unknown> = {};
				for (const [path, entries] of Object.entries(parsed)) {
					rekeyed[this.keyOf(URI.file(path))] = entries;
				}
				this.storageService.store(ATTRIBUTION_KEY, JSON.stringify(rekeyed), StorageScope.WORKSPACE, StorageTarget.MACHINE);
				this.ledger.load(this.pendingKeys());
			} catch {
				// attribution is optional
			}
		}
		this.changed(this.files());
		this.saveNow();
		this.dropMissingFiles();
	}

	private scheduleSave(): void {
		if (!this.saveSoon.isScheduled() && Date.now() - this.lastSaveAt >= SAVE_DELAY_MS) {
			this.saveNow();
		} else if (!this.saveSoon.isScheduled()) {
			this.saveSoon.schedule();
		}
	}

	private saveNow(): void {
		this.saveSoon.cancel();
		this.lastSaveAt = Date.now();
		if (this.baselines.size === 0) {
			this.storageService.remove(SNAPSHOTS_KEY, StorageScope.WORKSPACE);
		} else {
			// The JSON of `Record<uri, IStoredSnapshot>`, from the entries' cached JSON
			const entries: string[] = [];
			for (const [file, baseline] of this.baselines) {
				let json = this.serialized.get(baseline);
				if (json === undefined) {
					const stored: IStoredSnapshot = { content: baseline.content, fileExistedBefore: baseline.existedBefore };
					json = JSON.stringify(stored);
					this.serialized.set(baseline, json);
				}
				entries.push(`${JSON.stringify(file.toString())}:${json}`);
			}
			this.storageService.store(SNAPSHOTS_KEY, `{${entries.join(',')}}`, StorageScope.WORKSPACE, StorageTarget.MACHINE);
		}
		this.ledger.save(this.pendingKeys());
	}

	private flush(): void {
		if (this.saveSoon.isScheduled()) {
			this.saveNow();
		}
	}

	// --- State

	private keyOf(file: URI): string {
		return this.uriIdentityService.extUri.getComparisonKey(file);
	}

	/** For the ledger, which keeps only pending paths: one set per load / save. */
	private pendingKeys(): (key: string) => boolean {
		const keys = new Set([...this.baselines.keys()].map(file => this.keyOf(file)));
		return key => keys.has(key);
	}

	get(file: URI): IAiCliBaseline | undefined {
		return this.baselines.get(file);
	}

	has(file: URI): boolean {
		return this.baselines.has(file);
	}

	files(): URI[] {
		if (!this.order) {
			this.order = sortLikeFileTree([...this.baselines.keys()], file => this.segmentsOf(file));
		}
		return this.order.slice();
	}

	indexOf(file: URI): number {
		const key = this.keyOf(file);
		return this.files().findIndex(f => this.keyOf(f) === key);
	}

	nextAfter(file: URI): URI | undefined {
		const files = this.files();
		const index = this.indexOf(file);
		return files.length <= 1 || index === -1 ? undefined : files[(index + 1) % files.length];
	}

	private segmentsOf(file: URI): string[] {
		const folder = this.workspaceService.getWorkspaceFolder(file);
		const relative = folder ? this.uriIdentityService.extUri.relativePath(folder.uri, file) : undefined;
		return folder && relative ? [folder.name, ...relative.split('/')] : file.path.split('/').filter(Boolean);
	}

	async whenKnown(file: URI, timeoutMs: number): Promise<IAiCliBaseline | undefined> {
		const known = this.get(file);
		if (known) {
			return known;
		}
		const deferred = new DeferredPromise<IAiCliBaseline | undefined>();
		const listener = this.onDidChange(() => {
			const baseline = this.get(file);
			if (baseline) {
				deferred.complete(baseline);
			}
		});
		try {
			return await Promise.race([deferred.p, timeout(timeoutMs).then(() => undefined)]);
		} finally {
			listener.dispose();
		}
	}

	/** All baseline mutations go through these three. */
	private setBaseline(file: URI, baseline: IAiCliBaseline): void {
		if (!this.baselines.has(file)) {
			this.order = undefined;
		}
		this.baselines.set(file, baseline);
	}

	private deleteBaseline(file: URI): boolean {
		if (!this.baselines.delete(file)) {
			return false;
		}
		this.order = undefined;
		this.statsCache.delete(file);
		const key = this.keyOf(file);
		if (this.ledger.entries(key).length > 0) {
			this.ledger.prune(key);
			this.attributionChangedSoon.schedule();
		}
		return true;
	}

	private changed(files: readonly URI[]): void {
		if (files.length) {
			this._onDidChange.fire(files);
		}
		this.diffsChangedSoon.schedule();
	}

	async snapshotBefore(file: URI, knownContent?: string, isTracked: (content: string) => boolean = () => true): Promise<void> {
		if (this.has(file)) {
			return;
		}
		if (knownContent !== undefined) {
			if (isTracked(knownContent)) {
				this.setBaseline(file, { content: knownContent, existedBefore: true });
				this.changed([file]);
				this.scheduleSave();
			}
			return;
		}
		let content: string;
		try {
			content = (await this.fileService.readFile(file)).value.toString();
		} catch (error) {
			if (error instanceof FileOperationError && error.fileOperationResult === FileOperationResult.FILE_NOT_FOUND && !this.has(file)) {
				this.setBaseline(file, { content: '', existedBefore: false });
				this.changed([file]);
				this.scheduleSave();
			}
			return;
		}
		// Built-in runner writes must respect maxFileLines too, as the watcher's do.
		if (!this.has(file) && isTracked(content)) {
			this.setBaseline(file, { content, existedBefore: true });
			this.changed([file]);
			this.scheduleSave();
		}
	}

	loadSnapshot(file: URI, content: string, existedBefore: boolean): void {
		if (!this.has(file)) {
			this.setBaseline(file, { content, existedBefore });
			this.scheduleSave();
			this.changed([file]);
		} else {
			// The baseline was taken before the write (PreToolUse hook): now the right side changed.
			this.diffsChangedSoon.schedule();
		}
	}

	notifyContentChanged(file: URI): void {
		if (this.has(file)) {
			this.statsCache.delete(file);
			this.diffsChangedSoon.schedule();
		}
	}

	accept(file: URI): void {
		if (this.deleteBaseline(file)) {
			this.saveNow();
			this.changed([file]);
		}
	}

	async revert(file: URI): Promise<void> {
		const baseline = this.get(file);
		if (!baseline) {
			return;
		}
		if (baseline.existedBefore) {
			await this.writeFile(file, baseline.content);
		} else {
			await this.deleteFile(file);
		}
		this.accept(file);
	}

	acceptAll(): number {
		const files = this.files();
		if (!files.length) {
			return 0;
		}
		this.clearBaselines();
		this.saveNow();
		this.changed(files);
		return files.length;
	}

	acceptHunk(file: URI, newOriginal: string, newCurrent: string): boolean {
		const baseline = this.get(file);
		if (!baseline) {
			return false;
		}
		if (newOriginal === newCurrent) {
			this.accept(file);
			return true;
		}
		// Back to the baseline's own line endings, so a revert restores the exact bytes.
		this.setBaseline(file, { ...baseline, content: fromLf(newOriginal, detectEol(baseline.content)) });
		this.saveNow();
		this.changed([file]);
		return false;
	}

	async rejectHunk(file: URI, newOriginal: string, newCurrent: string): Promise<boolean> {
		const baseline = this.get(file);
		if (!baseline) {
			return false;
		}
		await this.writeFile(file, newCurrent, true);
		if (newOriginal !== newCurrent) {
			this.notifyContentChanged(file);
			return false;
		}
		if (!baseline.existedBefore && newCurrent.length === 0) {
			await this.deleteFile(file);
		}
		this.accept(file);
		return true;
	}

	async forgetDeleted(roots: readonly URI[]): Promise<URI[]> {
		const extUri = this.uriIdentityService.extUri;
		const candidates = this.files().filter(file =>
			roots.some(root => extUri.isEqualOrParent(file, root))
			&& !this.textFileService.isDirty(file));
		if (!candidates.length) {
			return [];
		}
		const exists = await this.fileService.resolveAll(candidates.map(resource => ({ resource })));
		const gone = candidates.filter((_, i) => !exists[i].success);
		for (const file of gone) {
			this.deleteBaseline(file);
		}
		if (gone.length) {
			this.saveNow();
			this.changed(gone);
		}
		return gone;
	}

	clearAll(): void {
		const files = this.files();
		this.clearBaselines();
		this.saveNow();
		this.changed(files);
	}

	private clearBaselines(): void {
		this.baselines.clear();
		this.statsCache.clear();
		this.statReadAt.clear();
		this.order = undefined;
		this.ledger.clear();
		this.attributionChangedSoon.schedule();
	}

	markSeen(files: readonly URI[]): number {
		const seen = files.filter(file => this.deleteBaseline(file));
		if (seen.length) {
			this.saveNow();
			this.changed(seen);
		}
		return seen.length;
	}

	async rebaseSnapshots(entries: readonly { file: URI; content: string | null }[]): Promise<number> {
		const changed: URI[] = [];
		for (const { file, content } of entries) {
			if (!this.has(file)) {
				continue;
			}
			const current = await this.currentContent(file);
			if (!this.has(file)) {
				continue;
			}
			const existed = content !== null;
			const same = current === undefined ? !existed : existed && this.sameText(content, current);
			if (same) {
				this.deleteBaseline(file);
			} else {
				this.setBaseline(file, { content: content ?? '', existedBefore: existed });
				this.statsCache.delete(file);
			}
			changed.push(file);
		}
		if (changed.length) {
			this.saveNow();
			this.changed(changed);
		}
		return changed.length;
	}

	// --- Content and counters

	/** Content of the open model, else the file on disk; undefined when it does not exist. */
	private async currentContent(file: URI): Promise<string | undefined> {
		const model = this.modelService.getModel(file);
		if (model) {
			return model.getValue();
		}
		try {
			return (await this.fileService.readFile(file)).value.toString();
		} catch {
			return undefined;
		}
	}

	/** Equal once line endings are ignored (a pure EOL change is no change). */
	private sameText(a: string, b: string): boolean {
		return toLf(a) === toLf(b);
	}

	async hasChanges(file: URI): Promise<boolean> {
		const baseline = this.get(file);
		if (!baseline) {
			return false;
		}
		const current = await this.currentContent(file);
		if (current === undefined) {
			return baseline.existedBefore;
		}
		return !this.sameText(baseline.content, current) || !baseline.existedBefore;
	}

	/** The files `written` says were written: their size and time are read again */
	private forgetStats(written: (file: URI) => boolean): void {
		this.writesReported++;
		for (const file of [...this.statReadAt.keys()]) {
			if (written(file)) {
				this.statReadAt.delete(file);
			}
		}
	}

	async getStats(): Promise<IAiCliDiffStats[]> {
		const result: IAiCliDiffStats[] = [];
		for (const file of this.files()) {
			const baseline = this.get(file);
			if (!baseline) {
				continue;
			}
			const cached = this.statsCache.get(file);
			const model = this.modelService.getModel(file);
			let stamp: string;
			if (model) {
				stamp = `m${model.getVersionId()}:${model.id}`;
				this.statReadAt.delete(file);
			} else if (cached && Date.now() - (this.statReadAt.get(file) ?? 0) < STAT_TRUST_MS) {
				stamp = cached.stamp;
			} else {
				const writes = this.writesReported;
				try {
					const stat = await this.fileService.stat(file);
					stamp = `d${stat.mtime}:${stat.size}`;
				} catch {
					stamp = 'missing';
				}
				if (writes === this.writesReported) {
					this.statReadAt.set(file, Date.now());
				}
			}
			if (cached && cached.baseline === baseline.content && cached.stamp === stamp) {
				if (cached.stats) {
					result.push(cached.stats);
				}
				continue;
			}
			const current = model ? model.getValue() : (await this.currentContent(file)) ?? '';
			const stats = this.computeStats(file, baseline, current);
			if (this.has(file)) {
				this.statsCache.set(file, { baseline: baseline.content, stamp, stats });
			}
			if (stats) {
				result.push(stats);
			}
		}
		return result;
	}

	private computeStats(file: URI, baseline: IAiCliBaseline, current: string): IAiCliDiffStats | undefined {
		const original = toLf(baseline.content).split('\n');
		const modified = toLf(current).split('\n');
		const diff = linesDiffComputers.getDefault().computeDiff(original, modified, {
			ignoreTrimWhitespace: false,
			maxComputationTimeMs: 1000,
			computeMoves: false,
		});
		if (diff.changes.length === 0 && baseline.existedBefore) {
			return undefined;
		}
		let additions = 0;
		let deletions = 0;
		for (const change of diff.changes) {
			additions += change.modified.length;
			deletions += change.original.length;
		}
		return { file, additions, deletions, hunks: diff.changes.length };
	}

	// --- Writing files

	/**
	 * Writes `content` to the file: through its model when it is open (and saves),
	 * else straight to disk. `fromLfContent`: `content` is LF and gets the file's
	 * line endings back.
	 */
	private async writeFile(file: URI, content: string, fromLfContent = false): Promise<void> {
		const model = this.textFileService.files.get(file)?.textEditorModel ?? this.modelService.getModel(file);
		let payload = content;
		if (fromLfContent) {
			let eol: '\r\n' | '\n' = '\n';
			if (model) {
				eol = model.getEndOfLineSequence() === EndOfLineSequence.CRLF ? '\r\n' : '\n';
			} else {
				try {
					eol = detectEol((await this.fileService.readFile(file)).value.toString());
				} catch {
					// new file: LF
				}
			}
			payload = fromLf(content, eol);
		}
		this._onDidWriteFile.fire({ file, content: payload });
		if (model) {
			if (model.getValue() !== payload) {
				model.pushStackElement();
				model.pushEditOperations([], [{ range: model.getFullModelRange(), text: payload }], () => null);
				model.pushStackElement();
			}
			await this.textFileService.save(file);
		} else {
			await this.fileService.writeFile(file, VSBuffer.fromString(payload));
		}
	}

	private async deleteFile(file: URI): Promise<void> {
		this._onDidWriteFile.fire({ file, content: undefined });
		try {
			await this.fileService.del(file, { useTrash: false });
		} catch (error) {
			if (!(error instanceof FileOperationError && error.fileOperationResult === FileOperationResult.FILE_NOT_FOUND)) {
				throw error;
			}
		}
	}

	// --- Attribution

	setSessions(list: readonly IAiCliSessionState[], source: AiCliSessionSource = 'extension'): void {
		this.sessionsBySource.set(source, list);
		const sessions = [...this.sessionsBySource.get('core') ?? [], ...this.sessionsBySource.get('extension') ?? []];
		const names = (list: readonly IAiCliSessionState[]) => list.map(s => `${s.key}\0${s.label ?? ''}`).join('\n');
		const renamed = names(sessions) !== names(this.sessionList);
		const states = (list: readonly IAiCliSessionState[]) => list.map(s => `${s.key}\0${s.label ?? ''}\0${s.turn}\0${s.busy}`).join('\n');
		const changed = states(sessions) !== states(this.sessionList);
		this.sessionList = sessions;
		if (renamed) {
			// Pending files are grouped by session in Watch: the groups changed.
			this.attributionChangedSoon.schedule();
		}
		if (changed) {
			this._onDidChangeSessions.fire();
		}
	}

	sessions(): readonly IAiCliSessionState[] {
		return this.sessionList;
	}

	private implicitWriter(): SessionKey {
		const busy = this.sessionList.filter(s => s.busy);
		return busy.length === 1 ? busy[0].key : UNKNOWN_SESSION;
	}

	private turnOf(key: SessionKey): number {
		return this.sessionList.find(s => s.key === key)?.turn ?? 0;
	}

	recordWrite(file: URI, key: SessionKey | undefined, at = Date.now()): void {
		const path = this.keyOf(file);
		if (key === undefined) {
			// A source that knows the writer (hook, OMP) recorded this write already.
			if (at - this.ledger.lastKnownWriteAt(path) < 10_000) {
				return;
			}
			key = this.implicitWriter();
		}
		this.ledger.record(path, key, this.turnOf(key), at);
		this.scheduleSave();
		this.attributionChangedSoon.schedule();
	}

	reattributeWrite(file: URI, key: SessionKey, near: number): void {
		this.ledger.reattribute(this.keyOf(file), key, this.turnOf(key), near, 5_000);
		this.scheduleSave();
		this.attributionChangedSoon.schedule();
	}

	renameSessionKey(from: SessionKey, to: SessionKey): void {
		this.ledger.renameKey(from, to);
		this.scheduleSave();
		this.attributionChangedSoon.schedule();
	}

	attributionOf(file: URI): readonly IAttributionEntry[] {
		return this.ledger.entries(this.keyOf(file));
	}

	sessionsOf(file: URI): SessionKey[] {
		return [...this.ledger.entries(this.keyOf(file))]
			.sort((a: IAttributionEntry, b: IAttributionEntry) => b.at - a.at)
			.map(e => e.sessionKey);
	}

	pendingFilesOf(key: SessionKey): URI[] {
		return this.files().filter(file => this.ledger.entries(this.keyOf(file)).some(e => e.sessionKey === key));
	}

	pendingFilesWrittenBefore(key: SessionKey, before: number): URI[] {
		const paths = new Set(this.ledger.pathsWrittenBefore(key, before));
		return this.files().filter(file => paths.has(this.keyOf(file)));
	}
}
