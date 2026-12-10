/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, DisposableMap, toDisposable } from '../../../../../base/common/lifecycle.js';
import { ResourceMap } from '../../../../../base/common/map.js';
import { Schemas } from '../../../../../base/common/network.js';
import { basename, dirname, relative } from '../../../../../base/common/path.js';
import { joinPath } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { ITextModel } from '../../../../../editor/common/model.js';
import { ILanguageService } from '../../../../../editor/common/languages/language.js';
import { IModelService } from '../../../../../editor/common/services/model.js';
import { ITextModelService } from '../../../../../editor/common/services/resolverService.js';
import { localize } from '../../../../../nls.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { FileOperationError, FileOperationResult, IFileService } from '../../../../../platform/files/common/files.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { IThemeService } from '../../../../../platform/theme/common/themeService.js';
import { IUriIdentityService } from '../../../../../platform/uriIdentity/common/uriIdentity.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { IEditorService, SIDE_GROUP } from '../../../../services/editor/common/editorService.js';
import { ITextFileService } from '../../../../services/textfile/common/textfiles.js';
import { UNKNOWN_SESSION } from '../../common/attributionLedger.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { detectLanguageId, getPreviewKind, isBinaryImage } from '../../common/agentPage/previewKind.js';
import { buildSessionRows, IPendingFileStats, PageLayoutNode } from '../../common/agentPage/sessionRows.js';
import { fromLf, toLf } from '../../common/eol.js';
import { groupBySession } from '../../common/sessionGroups.js';
import { IAiCliAgentModeService } from '../agentMode/agentModeService.js';
import { IAiCliDiffEditorService } from '../diff/aiCliDiffEditorService.js';
import { IAiCliDiffService } from '../diff/aiCliDiffService.js';
import { IAiCliSessionsService } from '../sessions/aiCliCoreSessions.js';
import { IAgentPageFiles, IAiCliAgentPages } from './agentPages.js';
import { IAiCliAgentTabs } from './agentTabs.js';
import { agentMediaRoot, agentUiWebview, IAgentUiHunk, IAgentUiModule } from './agentUi.js';

/** Images over this size are not previewed */
const MAX_IMAGE_PREVIEW_BYTES = 10 * 1024 * 1024;
/** Files a Sessions row opens at most (line 3) */
const MAX_SESSION_FILES = 10;

/** A pending file as the page's diffs take it (the extension's `DiffPreviewFile`) */
export interface IAgentPageDiffFile {
	readonly filePath: string;
	/** Both sides with LF line endings */
	readonly originalContent: string;
	readonly currentContent: string;
	readonly language: string;
	readonly hunks: IAgentUiHunk[];
}

type Msg = Record<string, unknown> & { type?: unknown };

const str = (v: unknown): string => typeof v === 'string' ? v : '';

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/**
 * Runs `fn` once `waitMs` after the last `schedule()`, but no later than `maxWaitMs` after the
 * first one, so a long burst of changes still refreshes the page now and then (the extension's
 * `util/coalesce.ts`).
 */
class Coalesced extends Disposable {
	private timer: ReturnType<typeof setTimeout> | undefined;
	private firstAt = 0;

	constructor(private readonly fn: () => void, private readonly waitMs = 100, private readonly maxWaitMs = 500) {
		super();
		this._register(toDisposable(() => clearTimeout(this.timer)));
	}

	schedule(): void {
		const now = Date.now();
		if (this.timer) {
			clearTimeout(this.timer);
		} else {
			this.firstAt = now;
		}
		this.timer = setTimeout(() => {
			this.timer = undefined;
			this.fn();
		}, Math.max(0, Math.min(this.waitMs, this.firstAt + this.maxWaitMs - now)));
	}
}

/**
 * The Agent page's own features, as the extension's TerminalPanelProvider had them: the Sessions
 * menu, the Pending Files overlay, the file tabs of Agent mode's Watch style, the aggregate diff
 * preview and the file preview (Review style).
 */
export class AgentPageFeatures extends Disposable implements IAgentPageFiles {

	/** The page sent `ready`: what is posted before it would be lost */
	private pageReady = false;
	private pendingOverlayOpen = false;
	private diffPreviewOpen = false;
	private filePreviewOpen = false;
	/** File tabs open in the page (paths as the page has them) */
	private readonly openFileTabs = new Set<string>();
	private readonly dirtyFileTabs = new Set<string>();
	/** What waits for the page's `ready` */
	private pendingFileTabs: string[] = [];
	private pendingAgentFilePath: string | undefined;
	private pendingAgentFilePreviewPath: string | undefined;
	private pendingGeneration = 0;
	private sessionsGeneration = 0;
	private readonly statsCache = new ResourceMap<{ baseline: string; stamp: string; stats: IPendingFileStats | undefined }>();
	private readonly modelListeners = this._register(new DisposableMap<ITextModel>());

	private readonly previewFilesSoon = this._register(new Coalesced(() => this.postDiffPreviewFiles()));
	private readonly pendingFilesSoon = this._register(new Coalesced(() => void this.postPendingFiles()));
	private readonly sessionsSoon = this._register(new Coalesced(() => void this.postSessions(), 200, 1000));
	private readonly fileTabsSoon = this._register(new Coalesced(() => void this.flushFileTabs(), 200, 800));

	constructor(
		readonly kind: 'view' | 'panel',
		private readonly ui: IAgentUiModule,
		private readonly post: (msg: unknown) => void,
		private readonly monacoTheme: () => string,
		@IAiCliAgentTabs private readonly tabs: IAiCliAgentTabs,
		@IAiCliAgentModeService private readonly agentModeService: IAiCliAgentModeService,
		@IAiCliDiffService private readonly diffService: IAiCliDiffService,
		@IAiCliDiffEditorService private readonly diffEditorService: IAiCliDiffEditorService,
		@IAiCliSessionsService private readonly sessions: IAiCliSessionsService,
		@IAiCliAgentPages private readonly pages: IAiCliAgentPages,
		@IConfigurationService configurationService: IConfigurationService,
		@IThemeService themeService: IThemeService,
		@IFileService private readonly fileService: IFileService,
		@IModelService private readonly modelService: IModelService,
		@ITextModelService private readonly textModelService: ITextModelService,
		@ITextFileService private readonly textFileService: ITextFileService,
		@ILanguageService private readonly languageService: ILanguageService,
		@IUriIdentityService private readonly uriIdentityService: IUriIdentityService,
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@IEditorService private readonly editorService: IEditorService,
		@INotificationService private readonly notificationService: INotificationService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
		this._register(pages.register(this));

		this._register(diffService.onDidChangeDiffs(() => {
			this.scheduleOpenFileTabs();
			if (this.diffPreviewOpen) {
				this.previewFilesSoon.schedule();
			}
			if (this.pendingOverlayOpen) {
				this.pendingFilesSoon.schedule();
			}
			this.sessionsSoon.schedule();
		}));
		this._register(diffService.onDidChangeAttribution(() => this.sessionsSoon.schedule()));
		this._register(sessions.onDidChange(() => {
			this.sessionsSoon.schedule();
			// A session starting or finishing locks or unlocks the files it wrote
			this.scheduleOpenFileTabs();
		}));
		this._register(tabs.onActiveChanged(() => this.sessionsSoon.schedule()));
		// The menu and the overlay look different in Watch
		const watchChanged = () => {
			this.sessionsSoon.schedule();
			if (this.pendingOverlayOpen) {
				this.pendingFilesSoon.schedule();
			}
		};
		this._register(agentModeService.onDidChange(watchChanged));
		this._register(configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(AiCliSetting.AgentModeStyle)) {
				watchChanged();
			}
		}));
		this._register(themeService.onDidColorThemeChange(() => {
			if (this.diffPreviewOpen) {
				this.post({ type: 'diffPreviewTheme', theme: this.monacoTheme() });
			}
		}));

		// Edits to a file anywhere (an editor, the page itself) reach its file tab and its diff
		const watchModel = (model: ITextModel) => {
			if (model.uri.scheme === Schemas.file) {
				this.modelListeners.set(model, model.onDidChangeContent(() => this.onDidChangeContent(model.uri)));
			}
		};
		modelService.getModels().forEach(watchModel);
		this._register(modelService.onModelAdded(watchModel));
		this._register(modelService.onModelRemoved(model => this.modelListeners.deleteAndDispose(model)));
	}

	/** Messages of the page this handles; false for the others */
	handle(msg: Msg): boolean {
		switch (msg.type) {
			// --- Sessions menu
			case 'markSessionSeen':
				this.diffService.markSeen(this.diffService.pendingFilesOf(str(msg.key)));
				return true;
			case 'openSessionFiles':
				void this.openSessionFiles(str(msg.key));
				return true;
			case 'openFile':
				this.openFile(str(msg.path));
				return true;
			case 'sendTabResult':
				this.sessions.sendResult(str(msg.from), str(msg.to));
				return true;
			case 'waitTab':
				this.sessions.wait(str(msg.source), str(msg.target));
				return true;
			case 'unwaitTab':
				this.sessions.unwait(str(msg.source), str(msg.target));
				return true;

			// --- Pending Files overlay
			case 'pendingOverlay':
				this.pendingOverlayOpen = !!msg.open;
				if (this.pendingOverlayOpen) {
					void this.postPendingFiles();
				}
				return true;
			case 'openPendingFile':
				if (this.isWatch()) {
					this.openFileInAgent(URI.file(str(msg.path)));
				} else {
					void this.diffEditorService.openDiff(URI.file(str(msg.path)));
				}
				return true;
			case 'acceptAllChanges':
				void this.acceptAll();
				return true;

			// --- File tabs (Watch, res/webview/fileTab.js)
			case 'fileTabOpen':
				this.openFileTabs.add(str(msg.path));
				void this.postFileTab(str(msg.path));
				return true;
			case 'fileTabClose':
				this.openFileTabs.delete(str(msg.path));
				return true;
			case 'fileTabSeen':
				this.diffService.markSeen([URI.file(str(msg.path))]);
				return true;
			case 'fileTabEdit': {
				const path = str(msg.path);
				void this.saveFileTabEdit(path, str(msg.content)).catch(err =>
					this.notificationService.error(localize('aiCli.fileTabSaveFailed', "Could not save {0}: {1}", basename(path), errorMessage(err))));
				return true;
			}
			case 'fileTabCompare':
				void this.compareFileTab(str(msg.path), str(msg.content)).catch(err => this.logService.error('[aiCli] Agent page: compare failed', err));
				return true;
			case 'fileTabRevert':
				void this.diffService.revert(URI.file(str(msg.path))).catch(err => this.logService.error('[aiCli] Agent page: revert failed', err));
				return true;
			case 'filePreviewOpenBeside':
				// The Agent panel opens it beside itself and keeps track of it (agentPanel.ts)
				if (this.kind === 'panel') {
					return false;
				}
				void this.editorService.openEditor({ resource: URI.file(str(msg.path)), options: { preserveFocus: true } }, SIDE_GROUP).catch(err =>
					this.notificationService.error(localize('aiCli.openBesideFailed', "Could not open file beside: {0}", errorMessage(err))));
				return true;

			// --- Aggregate diff preview (res/webview/aggregateDiff.js)
			case 'requestDiffPreview':
				this.diffPreviewOpen = true;
				this.pages.firePreviewVisibility(this, true);
				this.postDiffPreviewFiles();
				return true;
			case 'closeDiffPreview':
				this.diffPreviewOpen = false;
				this.pages.firePreviewVisibility(this, false);
				this.pages.firePreviewActiveFile(this, undefined);
				return true;
			case 'previewActiveFile':
				this.pages.firePreviewActiveFile(this, str(msg.path) ? URI.file(str(msg.path)) : undefined);
				return true;
			case 'requestDiffPreviewFile':
				void this.postDiffPreviewFile(str(msg.path));
				return true;
			case 'previewEditModified':
				this.diffAction(msg, path => this.applyEdit(URI.file(path), str(msg.newCurrent)));
				return true;
			case 'previewSaveFile':
				this.diffAction(msg, path => this.save(URI.file(path)));
				return true;
			case 'previewAcceptHunk':
				this.diffAction(msg, async path => { this.diffService.acceptHunk(URI.file(path), str(msg.newOriginal), str(msg.newCurrent)); });
				return true;
			case 'previewRejectHunk':
				this.diffAction(msg, path => this.diffService.rejectHunk(URI.file(path), str(msg.newOriginal), str(msg.newCurrent)));
				return true;
			case 'previewAcceptFile':
				this.diffAction(msg, async path => this.diffService.accept(URI.file(path)));
				return true;
			case 'previewRejectFile':
				this.diffAction(msg, path => this.diffService.revert(URI.file(path)));
				return true;

			// --- File preview (Review style, res/webview/preview/)
			case 'requestFilePreview': {
				const path = str(msg.path);
				this.filePreviewOpen = true;
				this.pages.firePreviewVisibility(this, true);
				void this.postFilePreview(path).catch(err => this.postFilePreviewError(path, err));
				return true;
			}
			case 'closeFilePreview':
				this.filePreviewOpen = false;
				this.pages.firePreviewVisibility(this, false);
				return true;
			case 'filePreviewEdit': {
				const path = str(msg.path);
				void this.applyEdit(URI.file(path), str(msg.content)).catch(err => this.postFilePreviewError(path, err));
				return true;
			}
			case 'filePreviewSave': {
				const path = str(msg.path);
				void this.save(URI.file(path)).catch(err => this.postFilePreviewError(path, err));
				return true;
			}
		}
		return false;
	}

	/** The page (re)loaded: it gets the Sessions rows and what waited for it */
	onReady(): void {
		this.pageReady = true;
		void this.postSessions();
		this.openFileTabs.clear();
		for (const path of this.pendingFileTabs.splice(0)) {
			this.post({ type: 'openFileTab', path });
		}
		if (this.pendingAgentFilePath) {
			this.post({ type: 'showDiffPreview', path: this.pendingAgentFilePath });
			this.pendingAgentFilePath = undefined;
		}
		if (this.pendingAgentFilePreviewPath) {
			this.post({ type: 'showFilePreview', path: this.pendingAgentFilePreviewPath });
			this.pendingAgentFilePreviewPath = undefined;
		}
	}

	toggleDiffPreview(): void {
		this.post({ type: 'toggleDiffPreview' });
	}

	// --- Opening files in the page (Agent mode)

	private isWatch(): boolean {
		return this.agentModeService.active && this.agentModeService.style === 'watch';
	}

	/** The pending file `file` is, spelled as the diff service has it */
	private pendingFile(file: URI): URI | undefined {
		return this.diffService.has(file) ? this.diffService.files().find(f => this.uriIdentityService.extUri.isEqual(f, file)) ?? file : undefined;
	}

	openFileTab(file: URI): boolean {
		if (!this.isWatch()) {
			return false;
		}
		const pending = this.pendingFile(file);
		const path = (pending ?? file).fsPath;
		this.pages.firePreviewActiveFile(this, pending);
		if (this.pageReady) {
			this.post({ type: 'openFileTab', path });
		} else {
			this.pendingFileTabs.push(path);
		}
		return true;
	}

	openPendingFileInAgent(file: URI): boolean {
		const pending = this.pendingFile(file);
		if (!this.agentModeService.active || !pending) {
			return false;
		}
		if (this.isWatch()) {
			return this.openFileTab(file);
		}
		this.filePreviewOpen = false;
		this.diffPreviewOpen = true;
		this.pages.firePreviewVisibility(this, true);
		this.pages.firePreviewActiveFile(this, pending);
		if (this.pageReady) {
			this.post({ type: 'showDiffPreview', path: pending.fsPath });
		} else {
			this.pendingAgentFilePath = pending.fsPath;
		}
		return true;
	}

	openFileInAgent(file: URI): boolean {
		if (!this.agentModeService.active) {
			return false;
		}
		if (this.isWatch()) {
			return this.openFileTab(file);
		}
		if (this.diffService.has(file)) {
			return this.openPendingFileInAgent(file);
		}
		this.diffPreviewOpen = false;
		this.pages.firePreviewVisibility(this, false);
		// Not a pending file: the pending list highlights nothing
		this.pages.firePreviewActiveFile(this, undefined);
		this.filePreviewOpen = true;
		if (this.pageReady) {
			this.post({ type: 'showFilePreview', path: file.fsPath });
		} else {
			this.pendingAgentFilePreviewPath = file.fsPath;
		}
		return true;
	}

	/** A file of the Sessions menu: in the page in Agent mode, else its diff */
	private openFile(path: string): void {
		if (this.agentModeService.active) {
			this.openFileInAgent(URI.file(path));
		} else {
			void this.diffEditorService.openDiff(URI.file(path));
		}
	}

	/** Line 3 of a Sessions row: what that session changed */
	private async openSessionFiles(key: string): Promise<void> {
		for (const file of this.diffService.pendingFilesOf(key).slice(0, MAX_SESSION_FILES)) {
			if (this.agentModeService.active) {
				this.openFileInAgent(file);
			} else {
				await this.diffEditorService.openDiff(file);
			}
		}
	}

	private async acceptAll(): Promise<void> {
		const total = await this.diffEditorService.acceptAll();
		this.notificationService.info(total === 0
			? localize('aiCli.noPendingToAccept', "No pending changes to accept.")
			: localize('aiCli.acceptedAll', "Accepted all changes in {0} file(s).", total));
	}

	// --- What the page shows

	private iconBase(): string {
		return agentUiWebview.asWebviewUri(joinPath(agentMediaRoot(), 'media', 'file-icons')).toString() + '/';
	}

	private displayPath(path: string): string {
		const folder = this.workspaceService.getWorkspaceFolder(URI.file(path));
		return (folder && relative(folder.uri.fsPath, path)) || basename(path);
	}

	/** Rows of the Sessions menu, with the pending files each session wrote (line 3) */
	private async postSessions(): Promise<void> {
		const generation = ++this.sessionsGeneration;
		const metadata = await this.metadata();
		if (generation !== this.sessionsGeneration || this._store.isDisposed) {
			return;
		}
		// Only the page's own tabs can be brought to front from it
		const sessions = this.sessions.rows().map(row => row.tabId && !this.tabs.has(row.tabId) ? { ...row, tabId: undefined } : row);
		const rows = buildSessionRows(sessions, path => this.diffService.sessionsOf(URI.file(path)), metadata, this.tabs.layout as PageLayoutNode | undefined, id => this.sessions.waitsFor(id));
		const html = this.ui.renderSessionList(rows, { watch: this.isWatch(), currentTabId: this.tabs.activeId, iconBase: this.iconBase() });
		this.post({ type: 'sessions', rows, html });
	}

	private async postPendingFiles(): Promise<void> {
		const generation = ++this.pendingGeneration;
		const metadata = await this.metadata();
		if (generation !== this.pendingGeneration || !this.pendingOverlayOpen || this._store.isDisposed) {
			return;
		}
		const html = this.isWatch()
			? this.ui.renderPendingTreeGrouped(
				groupBySession(metadata, file => this.diffService.sessionsOf(URI.file(file.filePath)), this.sessions.rows(), 'Unknown session')
					.map(group => ({ key: group.key, label: group.label, files: group.items })),
				undefined, this.iconBase())
			: this.ui.renderPendingTree(metadata, undefined, this.iconBase());
		this.post({ type: 'pendingFiles', html, count: metadata.length });
	}

	private postDiffPreviewFiles(): void {
		if (!this.diffPreviewOpen) {
			return;
		}
		const files = this.diffService.files().map(file => ({ path: file.fsPath, label: this.displayPath(file.fsPath) }));
		this.post({ type: 'diffPreviewFiles', files });
	}

	private async postDiffPreviewFile(path: string): Promise<void> {
		if (!this.diffPreviewOpen) {
			return;
		}
		const file = await this.diffFile(URI.file(path));
		if (this.diffPreviewOpen) {
			this.post({ type: 'diffPreviewFile', path, file, theme: this.monacoTheme() });
		}
	}

	/** Runs a diff preview action; a failure shows in the preview */
	private diffAction(msg: Msg, action: (path: string) => Promise<unknown>): void {
		const path = str(msg.path);
		void action(path).catch(err => this.post({ type: 'diffPreviewError', path, message: errorMessage(err) }));
	}

	private async postFilePreview(path: string): Promise<void> {
		if (!this.filePreviewOpen) {
			return;
		}
		const payload = await this.filePreviewPayload(path);
		if (this.filePreviewOpen) {
			this.post({ type: 'filePreviewData', ...payload });
		}
	}

	private postFilePreviewError(path: string, error: unknown): void {
		this.post({ type: 'filePreviewError', path, message: errorMessage(error) });
	}

	// --- File tabs

	private scheduleOpenFileTabs(): void {
		for (const path of this.openFileTabs) {
			this.dirtyFileTabs.add(path);
		}
		if (this.dirtyFileTabs.size) {
			this.fileTabsSoon.schedule();
		}
	}

	private onDidChangeContent(file: URI): void {
		if (this.openFileTabs.has(file.fsPath)) {
			this.dirtyFileTabs.add(file.fsPath);
			this.fileTabsSoon.schedule();
		}
		if (this.diffPreviewOpen && this.diffService.has(file)) {
			void this.postDiffPreviewFile(file.fsPath);
		}
	}

	private async flushFileTabs(): Promise<void> {
		const paths = [...this.dirtyFileTabs].filter(path => this.openFileTabs.has(path));
		this.dirtyFileTabs.clear();
		await Promise.all(paths.map(path => this.postFileTab(path)));
	}

	private async postFileTab(path: string): Promise<void> {
		const file = URI.file(path);
		try {
			const [preview, diff] = await Promise.all([this.filePreviewPayload(path), this.diffFile(file)]);
			const rows = this.sessions.rows();
			const labels = new Map(rows.map(row => [row.key, row.label]));
			const writers = this.diffService.sessionsOf(file);
			// A session that wrote this file and is still working (or waiting on you) owns it for now
			const busyWriter = rows.find(row => writers.includes(row.key) && (row.state === 'working' || row.state === 'needs'));
			const sessions = writers
				.map(key => labels.get(key) ?? (key === UNKNOWN_SESSION ? 'Unknown session' : undefined))
				.filter((label): label is string => !!label);
			if (!this.openFileTabs.has(path)) {
				return;
			}
			this.post({
				type: 'fileTabData',
				path,
				label: this.displayPath(path),
				theme: this.monacoTheme(),
				pending: this.diffService.has(file),
				sessions,
				lockedBy: busyWriter?.label,
				// Editor text, LF (the file's line endings come back on save)
				content: typeof preview.content === 'string' ? toLf(preview.content) : undefined,
				preview,
				diff,
			});
		} catch (err) {
			this.post({ type: 'fileTabData', path, error: errorMessage(err) });
		}
	}

	/**
	 * An edit typed in a file tab. Editing a file counts the AI's changes to it as seen, so the
	 * diff that follows only shows what the AI writes next, never the user's own code.
	 */
	private async saveFileTabEdit(path: string, content: string): Promise<void> {
		const file = URI.file(path);
		if (this.isWatch() && this.diffService.has(file)) {
			this.diffService.markSeen([file]);
		}
		await this.applyEdit(file, content);
		await this.save(file);
	}

	/** Conflict bar, Compare: the user's unsaved text beside the file on disk */
	private async compareFileTab(path: string, content: string): Promise<void> {
		const file = URI.file(path);
		await this.editorService.openEditor({
			original: { resource: file },
			modified: { resource: undefined, contents: content, languageId: this.languageService.guessLanguageIdByFilepathOrFirstLine(file) ?? undefined },
			label: localize('aiCli.compareFileTab', "{0}: on disk \u2194 your edits", basename(path)),
		}, SIDE_GROUP);
	}

	// --- Files

	/** Replaces the text of the file's model (`content` with LF line endings), unsaved */
	private async applyEdit(file: URI, content: string): Promise<void> {
		const model = (await this.textFileService.files.resolve(file)).textEditorModel;
		if (!model) {
			throw new Error(localize('aiCli.fileNotLoaded', "The file could not be loaded"));
		}
		if (model.getValue() === fromLf(content, model.getEOL() === '\r\n' ? '\r\n' : '\n')) {
			return;
		}
		model.pushEditOperations([], [{ range: model.getFullModelRange(), text: content }], () => null);
	}

	private async save(file: URI): Promise<void> {
		await this.textFileService.save(file);
	}

	/** Identifies the current content without reading it: the open model, else the file on disk */
	private async stamp(file: URI): Promise<string> {
		const model = this.modelService.getModel(file);
		if (model) {
			return `model:${model.id}:${model.getVersionId()}`;
		}
		try {
			const stat = await this.fileService.stat(file);
			return `disk:${stat.mtime}:${stat.size}`;
		} catch {
			return 'missing';
		}
	}

	/** The current content: the open model, else the file on disk ('' when it is gone) */
	private async currentContent(file: URI): Promise<string | undefined> {
		const model = this.modelService.getModel(file);
		if (model) {
			return model.getValue();
		}
		try {
			return (await this.fileService.readFile(file)).value.toString();
		} catch (err) {
			return err instanceof FileOperationError && err.fileOperationResult === FileOperationResult.FILE_NOT_FOUND ? '' : undefined;
		}
	}

	/**
	 * A pending file for the page's diffs: the baseline on the left, the current content on the
	 * right, both LF, with the extension's hunks. Undefined when nothing is left to show.
	 */
	async diffFile(file: URI): Promise<IAgentPageDiffFile | undefined> {
		const pending = this.pendingFile(file);
		const baseline = pending && this.diffService.get(pending);
		if (!pending || !baseline) {
			return undefined;
		}
		const current = await this.currentContent(pending);
		if (current === undefined) {
			return undefined;
		}
		const originalContent = toLf(baseline.content);
		const currentContent = toLf(current);
		const hunks = this.ui.calculateHunks(originalContent, currentContent);
		if (hunks.length === 0 && baseline.existedBefore) {
			return undefined;
		}
		return { filePath: pending.fsPath, originalContent, currentContent, language: detectLanguageId(pending.fsPath), hunks };
	}

	/** Counters of every pending file, from the extension's hunks (cached until a side changes) */
	async metadata(): Promise<IPendingFileStats[]> {
		const files = await Promise.all(this.diffService.files().map(async file => {
			const baseline = this.diffService.get(file);
			if (!baseline) {
				return undefined;
			}
			// The stamp is taken before reading: a change racing the read only makes the next refresh recompute
			const stamp = await this.stamp(file);
			const cached = this.statsCache.get(file);
			if (cached && cached.baseline === baseline.content && cached.stamp === stamp) {
				return cached.stats;
			}
			const diff = await this.diffFile(file);
			const stats = diff && {
				filePath: diff.filePath,
				additions: diff.hunks.reduce((total, hunk) => total + hunk.addedLines.length, 0),
				deletions: diff.hunks.reduce((total, hunk) => total + hunk.removedLines.length, 0),
				hunks: diff.hunks.length,
			};
			if (this.diffService.has(file)) {
				this.statsCache.set(file, { baseline: baseline.content, stamp, stats });
			}
			return stats;
		}));
		return files.filter((file): file is IPendingFileStats => !!file);
	}

	/** What the file preview renderers take (res/webview/preview/): kind, label, content or src */
	private async filePreviewPayload(path: string): Promise<Record<string, unknown>> {
		const file = URI.file(path);
		const kind = getPreviewKind(path);
		const label = this.displayPath(path);
		const theme = this.monacoTheme();
		const inWorkspace = !!this.workspaceService.getWorkspaceFolder(file);
		// Webview URIs only resolve inside the page's resource roots (the workspace folders)
		const assertInWorkspace = () => {
			if (!inWorkspace) {
				throw new Error(localize('aiCli.previewOutsideWorkspace', "File is outside the workspace, open it from the Explorer instead"));
			}
		};

		if (isBinaryImage(path)) {
			const stat = await this.fileService.stat(file);
			if (stat.size > MAX_IMAGE_PREVIEW_BYTES) {
				throw new Error(localize('aiCli.imageTooLarge', "Image is too large to preview ({0} MB)", (stat.size / 1048576).toFixed(1)));
			}
			assertInWorkspace();
			return { kind, path, label, theme, src: agentUiWebview.asWebviewUri(file).toString(), size: stat.size };
		}

		const ref = await this.textModelService.createModelReference(file);
		let content: string;
		let language: string;
		try {
			content = ref.object.textEditorModel.getValue();
			language = ref.object.textEditorModel.getLanguageId();
		} finally {
			ref.dispose();
		}
		const payload: Record<string, unknown> = { kind, path, label, content, language, theme };
		if (kind === 'image') {
			assertInWorkspace();
			payload.src = agentUiWebview.asWebviewUri(file).toString();
		} else if (kind === 'markdown' && inWorkspace) {
			payload.baseUri = `${agentUiWebview.asWebviewUri(URI.file(dirname(path))).toString()}/`;
		}
		return payload;
	}
}
