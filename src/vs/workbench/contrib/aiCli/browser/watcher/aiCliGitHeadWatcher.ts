/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { RunOnceScheduler } from '../../../../../base/common/async.js';
import { Schemas } from '../../../../../base/common/network.js';
import { Disposable, DisposableMap, DisposableStore } from '../../../../../base/common/lifecycle.js';
import { isAbsolute } from '../../../../../base/common/path.js';
import { basename, joinPath } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize } from '../../../../../nls.js';
import { CommandsRegistry, ICommandService } from '../../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { IWorkspaceContextService, IWorkspaceFolder } from '../../../../../platform/workspace/common/workspace.js';
import { IAiCliCommittedFile } from '../../../../../platform/aiCli/common/aiCliHost.js';
import { AiCliAgentModeActive } from '../../common/aiCli.js';
import { AI_CLI_HOST_READ_COMMIT } from '../../common/aiCliHostService.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { IAiCliDiffEditorService } from '../diff/aiCliDiffEditorService.js';
import { IAiCliDiffService } from '../diff/aiCliDiffService.js';

const LAST_HEAD_KEY = 'aiCli.lastHeadByFolder';
const DEBOUNCE_MS = 1000;

/** Reflog line of a commit (amend, initial and merge commits too). */
const REFLOG_COMMIT = /^commit( \((amend|initial|merge)\))?:/i;
/** Reflog actions that rewrite the working tree on the same branch. */
const REFLOG_BATCH = /^(pull|merge|rebase|reset)\b/i;

/** What this needs of the workspace watcher that owns it. */
export interface IExternalBatchTarget {
	notifyExternalBatch(windowMs?: number): void;
}

/**
 * Watches `.git/HEAD` and `.git/logs/HEAD` of each workspace folder (following
 * `gitdir:` for worktrees and submodules).
 *
 * - HEAD content changes (branch switch, checkout of another ref): the pending
 *   baselines belong to the old branch, so everything pending is cleared, and
 *   for a few seconds the files git writes only refresh their own baselines
 *   (never a rescan of the workspace). HEAD is stored per folder, so a switch
 *   made while the window was closed is noticed at startup.
 * - Reflog says pull / merge / rebase / reset: a git batch on the same branch;
 *   the watcher drops burst-held writes and the files git writes only refresh
 *   their baselines, pending files stay.
 * - The stash's reflog changes (`git stash`, `stash pop`): a git batch too.
 * - Reflog says commit, in Agent mode's Watch style: committed content
 *   becomes the baseline of the committed files.
 *
 * The reflog format is a long-standing git convention, not an API: when a
 * message does not match, writes fall back to burst detection.
 *
 * Created and owned by the workspace watcher.
 */
export class AiCliGitHeadWatcher extends Disposable {

	private readonly folders = this._register(new DisposableMap<string, DisposableStore>());
	private readonly heads = new Map<string, string>();

	constructor(
		private readonly workspaceWatcher: IExternalBatchTarget,
		@IFileService private readonly fileService: IFileService,
		@IWorkspaceContextService workspaceService: IWorkspaceContextService,
		@IStorageService private readonly storageService: IStorageService,
		@INotificationService private readonly notificationService: INotificationService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
		@ICommandService private readonly commandService: ICommandService,
		@IAiCliDiffService private readonly diffService: IAiCliDiffService,
		@IAiCliDiffEditorService private readonly diffEditorService: IAiCliDiffEditorService,
	) {
		super();
		for (const folder of workspaceService.getWorkspace().folders) {
			this.watchFolder(folder);
		}
		this._register(workspaceService.onDidChangeWorkspaceFolders(e => {
			for (const folder of e.removed) {
				this.folders.deleteAndDispose(folder.uri.toString());
				this.heads.delete(folder.uri.toString());
			}
			for (const folder of e.added) {
				this.watchFolder(folder);
			}
		}));
	}

	private storedHeads(): Record<string, string> {
		try {
			return JSON.parse(this.storageService.get(LAST_HEAD_KEY, StorageScope.WORKSPACE) ?? '{}');
		} catch {
			return {};
		}
	}

	private storeHead(folder: string, head: string): void {
		const heads = this.storedHeads();
		heads[folder] = head;
		this.storageService.store(LAST_HEAD_KEY, JSON.stringify(heads), StorageScope.WORKSPACE, StorageTarget.MACHINE);
	}

	private async watchFolder(folder: IWorkspaceFolder): Promise<void> {
		const key = folder.uri.toString();
		if (this.folders.has(key)) {
			return;
		}
		const gitDir = await this.resolveGitDir(folder.uri);
		if (!gitDir) {
			return;
		}
		const headFile = joinPath(gitDir, 'HEAD');
		const head = await this.read(headFile);
		if (head === undefined || this.folders.has(key)) {
			return;
		}
		const store = new DisposableStore();
		this.folders.set(key, store);
		this.heads.set(key, head);

		// Changed while the window was closed: the new branch's content is the baseline now.
		const stored = this.storedHeads()[key];
		if (stored !== undefined && stored !== head) {
			this.workspaceWatcher.notifyExternalBatch();
			this.clearPending();
		}
		this.storeHead(key, head);

		// Git replaces HEAD by renaming HEAD.lock: watch the folder, not the file.
		const headChanged = store.add(new RunOnceScheduler(() => this.onHeadChanged(key, headFile), DEBOUNCE_MS));
		const gitWatcher = store.add(this.fileService.createWatcher(gitDir, { recursive: false, excludes: [] }));
		store.add(gitWatcher.onDidChange(() => headChanged.schedule()));

		const logsDir = joinPath(gitDir, 'logs');
		const reflog = joinPath(logsDir, 'HEAD');
		if (await this.fileService.exists(reflog)) {
			const reflogChanged = store.add(new RunOnceScheduler(() => this.onReflogChanged(folder, reflog), DEBOUNCE_MS));
			const logsWatcher = store.add(this.fileService.createWatcher(logsDir, { recursive: false, excludes: [] }));
			store.add(logsWatcher.onDidChange(() => reflogChanged.schedule()));
		}

		// `git stash` (push, pop, drop) moves no HEAD and logs nothing in HEAD's reflog, but
		// rewrites files: its own reflog changes as it does, so the writes are git's.
		const refLogsDir = joinPath(logsDir, 'refs');
		if (await this.fileService.exists(refLogsDir)) {
			const refLogsWatcher = store.add(this.fileService.createWatcher(refLogsDir, { recursive: false, excludes: [] }));
			store.add(refLogsWatcher.onDidChange(e => {
				if (e.rawAdded.concat(e.rawUpdated, e.rawDeleted).some(file => basename(file) === 'stash')) {
					this.workspaceWatcher.notifyExternalBatch();
				}
			}));
		}
	}

	/** `<folder>/.git`, or the `gitdir:` a `.git` file points to (worktree, submodule). */
	private async resolveGitDir(folder: URI): Promise<URI | undefined> {
		const dotGit = joinPath(folder, '.git');
		try {
			const stat = await this.fileService.stat(dotGit);
			if (stat.isDirectory) {
				return dotGit;
			}
			const content = (await this.fileService.readFile(dotGit)).value.toString();
			const match = content.match(/^gitdir:\s*(.+)$/m);
			if (!match) {
				return undefined;
			}
			const target = match[1].trim();
			return isAbsolute(target) ? URI.file(target) : joinPath(folder, target);
		} catch {
			return undefined;
		}
	}

	private async read(file: URI): Promise<string | undefined> {
		try {
			return (await this.fileService.readFile(file)).value.toString().trim();
		} catch {
			return undefined;
		}
	}

	private async onHeadChanged(key: string, headFile: URI): Promise<void> {
		const head = await this.read(headFile);
		const previous = this.heads.get(key);
		if (head === undefined || previous === undefined || head === previous) {
			return;
		}
		this.heads.set(key, head);
		this.storeHead(key, head);
		this.workspaceWatcher.notifyExternalBatch();
		this.clearPending();
	}

	private async onReflogChanged(folder: IWorkspaceFolder, reflog: URI): Promise<void> {
		const content = await this.read(reflog);
		const lastLine = content?.split('\n').filter(line => line.trim()).pop();
		if (!lastLine) {
			return;
		}
		const tab = lastLine.indexOf('\t');
		const message = tab >= 0 ? lastLine.slice(tab + 1).trim() : '';
		if (REFLOG_COMMIT.test(message)) {
			const sha = lastLine.split(' ')[1];
			if (sha && this.watchStyleOn()) {
				void this.rebaseOnCommit(folder.uri.fsPath, sha);
			}
			return;
		}
		if (REFLOG_BATCH.test(message)) {
			// Same branch: pending diffs stay valid, only the held burst is dropped.
			this.workspaceWatcher.notifyExternalBatch();
		}
	}

	/**
	 * Watch style: the committed content becomes the baseline of the committed pending files (fully
	 * committed files leave pending). Reading the commit needs git, which the AI CLI host runs (desktop).
	 */
	private async rebaseOnCommit(folder: string, sha: string): Promise<void> {
		if (!CommandsRegistry.getCommand(AI_CLI_HOST_READ_COMMIT)) {
			return;
		}
		const pending = this.diffService.files().filter(file => file.scheme === Schemas.file).map(file => file.fsPath);
		if (!pending.length) {
			return;
		}
		try {
			const committed = await this.commandService.executeCommand<IAiCliCommittedFile[]>(AI_CLI_HOST_READ_COMMIT, folder, sha, pending);
			if (committed?.length) {
				await this.diffService.rebaseSnapshots(committed.map(entry => ({ file: URI.file(entry.path), content: entry.content })));
			}
		} catch {
			// git missing or the commit unreadable: the files simply stay pending.
		}
	}

	private watchStyleOn(): boolean {
		return !!this.contextKeyService.getContextKeyValue<boolean>(AiCliAgentModeActive.key)
			&& this.configurationService.getValue<string>(AiCliSetting.AgentModeStyle) === 'watch';
	}

	private async clearPending(): Promise<void> {
		const count = this.diffService.files().length;
		if (!count) {
			return;
		}
		await this.diffEditorService.clearAll();
		this.notificationService.info(count === 1
			? localize('aiCli.branchChangedOne', "Git branch changed — cleared 1 pending diff.")
			: localize('aiCli.branchChanged', "Git branch changed — cleared {0} pending diffs.", count));
	}
}
