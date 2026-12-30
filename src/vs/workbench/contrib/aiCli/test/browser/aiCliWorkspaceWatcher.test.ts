/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { timeout } from '../../../../../base/common/async.js';
import { VSBuffer } from '../../../../../base/common/buffer.js';
import { Event } from '../../../../../base/common/event.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { Schemas } from '../../../../../base/common/network.js';
import { joinPath } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IAiCliGitStatus } from '../../../../../platform/aiCli/common/aiCliHost.js';
import { CommandsRegistry, ICommandService } from '../../../../../platform/commands/common/commands.js';
import { IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { TestCommandService } from '../../../../../editor/test/browser/editorTestServices.js';
import { FileChangeType, IFileChange, IFileService } from '../../../../../platform/files/common/files.js';
import { FileService } from '../../../../../platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '../../../../../platform/files/common/inMemoryFilesystemProvider.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { ITextFileService } from '../../../../services/textfile/common/textfiles.js';
import { workbenchInstantiationService } from '../../../../test/browser/workbenchTestServices.js';
import { AiCliAgentModeActive } from '../../common/aiCli.js';
import { AI_CLI_HOST_GIT_STATUS, AI_CLI_HOST_READ_GIT_INDEX } from '../../common/aiCliHostService.js';
import { IAiCliDiffEditorService } from '../../browser/diff/aiCliDiffEditorService.js';
import { AiCliDiffService, IAiCliDiffService } from '../../browser/diff/aiCliDiffService.js';
import { AiCliWorkspaceWatcher } from '../../browser/watcher/aiCliWorkspaceWatcher.js';

/** Debounce (500 ms) + read delay (200 ms) and some slack. */
const SETTLE_MS = 900;
/** A write this soon after the editor saved is the save's */
const SAVED_BY_VSCODE_MS = 2100;

suite('AiCli - AiCliWorkspaceWatcher', function () {

	this.timeout(10_000);

	const disposables = ensureNoDisposablesAreLeakedInTestSuite();

	let store: DisposableStore;
	let fileService: IFileService;
	let diffService: AiCliDiffService;
	let watcher: AiCliWorkspaceWatcher;
	let contextKeyService: IContextKeyService;
	let textFileService: ITextFileService;
	let root: URI;
	let opened: URI[];

	const write = (uri: URI, content: string) => fileService.writeFile(uri, VSBuffer.fromString(content));

	async function until(condition: () => boolean, what: string, ms = 2000): Promise<void> {
		for (let i = 0; i < ms / 20 && !condition(); i++) {
			await timeout(20);
		}
		assert.ok(condition(), what);
	}

	/** Reports the creation of `.ts` files as a change, as a watcher does when it did not watch their new folder yet */
	class LateFolderWatchProvider extends InMemoryFileSystemProvider {
		addedAsUpdated = false;
		constructor() {
			super();
			const events = this.onDidChangeFile;
			(this as { onDidChangeFile: Event<readonly IFileChange[]> }).onDidChangeFile = Event.map(events, changes => !this.addedAsUpdated ? changes : changes.map(change =>
				change.type === FileChangeType.ADDED && change.resource.path.endsWith('.ts') ? { type: FileChangeType.UPDATED, resource: change.resource } : change));
		}
	}
	let provider: LateFolderWatchProvider;

	/** A fake git, through the host's commands: index content by fs path, and what status says */
	interface IFakeGit {
		index: Map<string, string>;
		status: { changed: string[]; deleted: string[] };
		statusCalls: number;
		indexReads: string[];
	}

	function fakeGit(): IFakeGit {
		const git: IFakeGit = { index: new Map(), status: { changed: [], deleted: [] }, statusCalls: 0, indexReads: [] };
		store.add(CommandsRegistry.registerCommand(AI_CLI_HOST_GIT_STATUS, (_accessor, folder: string): IAiCliGitStatus => {
			git.statusCalls++;
			return { root: folder, changed: [...git.status.changed], deleted: [...git.status.deleted] };
		}));
		store.add(CommandsRegistry.registerCommand(AI_CLI_HOST_READ_GIT_INDEX, (_accessor, files: string[]) => {
			git.indexReads.push(...files);
			return files.map(file => git.index.get(file) ?? null);
		}));
		return git;
	}

	async function start(files: Record<string, string>, withGit?: (git: IFakeGit) => void): Promise<IFakeGit | undefined> {
		store = disposables.add(new DisposableStore());
		const git = withGit ? fakeGit() : undefined;
		const instantiationService = workbenchInstantiationService({
			fileService: () => {
				const service = store.add(new FileService(new NullLogService()));
				provider = store.add(new LateFolderWatchProvider());
				store.add(service.registerProvider(Schemas.file, provider));
				return service;
			},
		}, store);
		fileService = instantiationService.get(IFileService);
		instantiationService.stub(ICommandService, new TestCommandService(instantiationService));
		contextKeyService = instantiationService.get(IContextKeyService);
		textFileService = instantiationService.get(ITextFileService);
		root = instantiationService.get(IWorkspaceContextService).getWorkspace().folders[0].uri;
		await fileService.createFolder(root);
		for (const [name, content] of Object.entries(files)) {
			await write(joinPath(root, name), content);
		}
		// Their change events are not the watcher's
		await timeout(30);

		opened = [];
		diffService = store.add(instantiationService.createInstance(AiCliDiffService));
		instantiationService.stub(IAiCliDiffService, diffService);
		instantiationService.stub(IAiCliDiffEditorService, {
			markActiveEditorBeforeAutoOpen: () => { },
			openDiffFiles: () => [],
			openDiff: async (file: URI) => { opened.push(file); return true; },
		});
		if (git && withGit) {
			for (const [name, content] of Object.entries(files)) {
				git.index.set(joinPath(root, name).fsPath, content);
			}
			withGit(git);
			watcher = store.add(instantiationService.createInstance(AiCliWorkspaceWatcher));
			return git;
		}
		watcher = store.add(instantiationService.createInstance(AiCliWorkspaceWatcher));
		const first = Object.keys(files)[0];
		if (first) {
			await until(() => watcher.baselineOf(joinPath(root, first)) !== undefined, 'baseline scan');
		}
		return undefined;
	}

	/** Starts a git watcher and waits until its start is done (`git status` asked, changed files read) */
	async function activate(git: IFakeGit, readFile?: URI): Promise<void> {
		watcher.activate();
		await until(() => git.statusCalls > 0, 'git status');
		if (readFile) {
			await until(() => watcher.baselineOf(readFile) !== undefined, 'changed file read');
		}
		await timeout(20);
	}

	test('an outside write makes the file pending with its content before as baseline', async () => {
		await start({ 'a.ts': 'old\n' });
		const a = joinPath(root, 'a.ts');
		await write(a, 'new\n');
		await until(() => diffService.has(a), 'pending');
		assert.deepStrictEqual(diffService.get(a), { content: 'old\n', existedBefore: true });
		await until(() => opened.length === 1, 'diff opened');
		assert.strictEqual(watcher.baselineOf(a), 'new\n');
	});

	test('a new file is pending as created', async () => {
		await start({ 'a.ts': 'x' });
		const b = joinPath(root, 'b.ts');
		await write(b, 'hello\n');
		await until(() => diffService.has(b), 'pending');
		assert.deepStrictEqual(diffService.get(b), { content: '', existedBefore: false });
	});

	test('files written below an excluded folder are not looked at, those beside it still are', async () => {
		await start({ 'a.ts': 'old\n', 'node_modules/p/i.ts': 'old\n', '.claude/worktrees/w/a.ts': 'old\n' }, () => { });
		const stats: string[] = [];
		const stat = fileService.stat.bind(fileService);
		fileService.stat = resource => { stats.push(resource.path); return stat(resource); };
		await write(joinPath(root, 'node_modules/p/i.ts'), 'new\n');
		await write(joinPath(root, 'node_modules/p/created.ts'), 'new\n');
		await write(joinPath(root, '.claude/worktrees/w/a.ts'), 'new\n');
		await timeout(100);
		const recorded = watcher as unknown as { lastProcessed: { size: number }; created: { size: number }; idleQueue: { size: number } };
		assert.deepStrictEqual([recorded.lastProcessed.size, recorded.created.size, recorded.idleQueue.size, stats.filter(path => /node_modules|worktrees/.test(path) && /\.ts$/.test(path)).length], [0, 0, 0, 0]);

		watcher.activate();
		const a = joinPath(root, 'a.ts');
		await write(a, 'new\n');
		await until(() => diffService.has(a), 'pending');
		assert.deepStrictEqual(diffService.get(a), { content: 'old\n', existedBefore: true });
	});

	test('a change of line endings only is not a change', async () => {
		await start({ 'a.ts': 'one\ntwo\n' });
		const a = joinPath(root, 'a.ts');
		await write(a, 'one\r\ntwo\r\n');
		await timeout(SETTLE_MS);
		assert.ok(!diffService.has(a));
	});

	test('during a git operation writes only refresh baselines', async () => {
		await start({ 'a.ts': 'old\n' });
		const a = joinPath(root, 'a.ts');
		watcher.notifyExternalBatch();
		await write(a, 'branch\n');
		await until(() => watcher.baselineOf(a) === 'branch\n', 'baseline refreshed');
		assert.ok(!diffService.has(a));
	});

	test('in Agent mode a write is pending but no diff opens', async () => {
		await start({ 'a.ts': 'old\n' });
		AiCliAgentModeActive.bindTo(contextKeyService).set(true);
		const a = joinPath(root, 'a.ts');
		await write(a, 'new\n');
		await until(() => diffService.has(a), 'pending');
		await timeout(50);
		assert.deepStrictEqual(opened, []);
	});

	test('a deleted pending file is forgotten', async () => {
		await start({ 'a.ts': 'old\n' });
		const a = joinPath(root, 'a.ts');
		await write(a, 'new\n');
		await until(() => diffService.has(a), 'pending');
		await fileService.del(a);
		await until(() => !diffService.has(a), 'forgotten');
	});

	test('excluded folders are not watched', async () => {
		await start({ 'a.ts': 'x' });
		const dep = joinPath(root, 'node_modules', 'dep.js');
		await write(dep, 'module.exports = 1;\n');
		await timeout(SETTLE_MS);
		assert.ok(!diffService.has(dep));
	});

	suite('git folders: lazy baselines', () => {

		/** `name` differs from the index (which has `indexContent`), as a file changed before the start */
		const changedBefore = (git: IFakeGit, name: string, indexContent: string) => {
			const file = joinPath(root, name);
			git.index.set(file.fsPath, indexContent);
			git.status.changed.push(file.fsPath);
		};

		test('nothing is read before the start, then only the files changed against the index', async () => {
			const git = (await start({ 'a.ts': 'a\n', 'b.ts': 'b user\n' }, git => changedBefore(git, 'b.ts', 'b\n')))!;
			const a = joinPath(root, 'a.ts');
			const b = joinPath(root, 'b.ts');
			await timeout(50);
			assert.strictEqual(git.statusCalls, 0, 'not started by itself');
			assert.strictEqual(watcher.memoryUse().files, 0);
			await activate(git, b);
			assert.strictEqual(watcher.baselineOf(a), undefined, 'an unchanged file is not read');
			assert.strictEqual(watcher.baselineOf(b), 'b user\n');
			assert.strictEqual(watcher.memoryUse().files, 1);
		});

		test('an unchanged tracked file gets its index content as baseline when written', async () => {
			const git = (await start({ 'a.ts': 'old\n' }, () => { }))!;
			await activate(git);
			const a = joinPath(root, 'a.ts');
			await write(a, 'new\n');
			await until(() => diffService.has(a), 'pending');
			assert.deepStrictEqual(diffService.get(a), { content: 'old\n', existedBefore: true });
			assert.deepStrictEqual(git.indexReads, [a.fsPath]);
			assert.strictEqual(watcher.baselineOf(a), 'new\n');
		});

		test('a changed file compares with its content at the start, not the index', async () => {
			const git = (await start({ 'a.ts': 'user\n' }, git => changedBefore(git, 'a.ts', 'index\n')))!;
			const a = joinPath(root, 'a.ts');
			await activate(git, a);
			await write(a, 'ai\n');
			await until(() => diffService.has(a), 'pending');
			assert.deepStrictEqual(diffService.get(a), { content: 'user\n', existedBefore: true });
		});

		test('a new file, and a tracked file missing at the start, are created', async () => {
			const git = (await start({}, git => git.status.deleted.push(joinPath(root, 'gone.ts').fsPath)))!;
			const gone = joinPath(root, 'gone.ts');
			git.index.set(gone.fsPath, 'gone\n');
			await activate(git);
			const fresh = joinPath(root, 'fresh.ts');
			await write(fresh, 'hello\n');
			await write(gone, 'back\n');
			await until(() => diffService.has(fresh) && diffService.has(gone), 'pending');
			assert.deepStrictEqual(diffService.get(fresh), { content: '', existedBefore: false });
			assert.deepStrictEqual(diffService.get(gone), { content: '', existedBefore: false });
		});

		test('a git operation never rescans: files without a baseline are not even read, the others are refreshed', async () => {
			const git = (await start({ 'a.ts': 'a\n', 'b.ts': 'b user\n' }, git => changedBefore(git, 'b.ts', 'b\n')))!;
			const a = joinPath(root, 'a.ts');
			const b = joinPath(root, 'b.ts');
			await activate(git, b);
			const readsBefore = git.indexReads.length;

			watcher.notifyExternalBatch();
			await write(a, 'a branch\n');
			await write(b, 'b branch\n');
			await until(() => watcher.baselineOf(b) === 'b branch\n', 'baseline refreshed');
			await timeout(SETTLE_MS);
			assert.strictEqual(watcher.baselineOf(a), undefined, 'clean before, written by git: left to the index');
			assert.ok(!diffService.has(a) && !diffService.has(b));
			assert.strictEqual(git.indexReads.length, readsBefore);
			assert.strictEqual(git.statusCalls, 1, 'no new start');
		});

		test('after a git operation, baselines equal to the index again are dropped', async function () {
			this.timeout(15_000);
			const git = (await start({ 'b.ts': 'b user\n' }, git => changedBefore(git, 'b.ts', 'b\n')))!;
			const b = joinPath(root, 'b.ts');
			await activate(git, b);
			// Committed: the index has it, status no longer lists it
			git.index.set(b.fsPath, 'b user\n');
			git.status.changed = [];
			watcher.notifyExternalBatch(100);
			for (let i = 0; i < 300 && watcher.baselineOf(b) !== undefined; i++) {
				await timeout(20);
			}
			assert.strictEqual(watcher.baselineOf(b), undefined, 'dropped');
		});

		test('an outside write starts the watcher; one git made does not', async function () {
			this.timeout(15_000);
			const git = (await start({ 'a.ts': 'a\n' }, () => { }))!;
			const a = joinPath(root, 'a.ts');
			// Git's writes (in its window) are not outside writes
			watcher.notifyExternalBatch(1000);
			await write(a, 'branch\n');
			git.index.set(a.fsPath, 'branch\n');
			await timeout(3000);
			assert.strictEqual(git.statusCalls, 0, 'a git write does not start it');

			await write(a, 'outside\n');
			git.status.changed = [a.fsPath];
			await until(() => git.statusCalls > 0, 'started', 5000);
			assert.strictEqual(git.statusCalls, 1, 'started once');
			// The write that started it is shown too: the index has the content before
			await until(() => diffService.has(a), 'pending', 3000);
			assert.deepStrictEqual(diffService.get(a), { content: 'branch\n', existedBefore: true });
			assert.strictEqual(watcher.baselineOf(a), 'outside\n');
		});

		test('a single outside write before anything started is pending against the index, and stays so', async function () {
			this.timeout(15_000);
			const git = (await start({ 'a.ts': 'head\n', 'b.ts': 'b\n' }, () => { }))!;
			const a = joinPath(root, 'a.ts');
			await write(a, 'round 1\n');
			git.status.changed = [a.fsPath];
			await until(() => diffService.has(a), 'pending', 6000);
			assert.deepStrictEqual(diffService.get(a), { content: 'head\n', existedBefore: true });
			assert.strictEqual(git.statusCalls, 1);
			// A second write keeps the first one's baseline: the diff is against the index, not round 1
			await timeout(SETTLE_MS);
			await write(a, 'round 2\n');
			await until(() => watcher.baselineOf(a) === 'round 2\n', 'second write read');
			assert.deepStrictEqual(diffService.get(a), { content: 'head\n', existedBefore: true });
		});

		test('a burst of writes before the start is all pending', async function () {
			this.timeout(20_000);
			const files: Record<string, string> = {};
			for (let i = 0; i < 50; i++) {
				files[`f${i}.ts`] = `file ${i}\n`;
			}
			const git = (await start(files, () => { }))!;
			const uris = Object.keys(files).map(name => joinPath(root, name));
			await Promise.all(uris.map((uri, i) => write(uri, `file ${i} edited\n`)));
			git.status.changed = uris.map(uri => uri.fsPath);
			await until(() => uris.every(uri => diffService.has(uri)), 'all 50 pending', 10_000);
			uris.forEach((uri, i) => assert.deepStrictEqual(diffService.get(uri), { content: `file ${i}\n`, existedBefore: true }));
		});

		test('a file saved in the editor before the start compares with what was saved, not the index', async function () {
			this.timeout(15_000);
			const git = (await start({ 'a.ts': 'head\n' }, () => { }))!;
			const a = joinPath(root, 'a.ts');
			// Saved in the editor: the file differs from the index from now on
			const model = store.add(await textFileService.files.resolve(a));
			model.textEditorModel!.setValue('saved\n');
			await model.save();
			await timeout(SAVED_BY_VSCODE_MS);
			git.status.changed = [a.fsPath];
			await write(a, 'ai\n');
			await until(() => watcher.baselineOf(a) === 'ai\n', 'written', 6000);
			await until(() => diffService.has(a), 'pending', 3000);
			assert.deepStrictEqual(diffService.get(a), { content: 'saved\n', existedBefore: true });
		});

		test('a new file in a new folder is created, even when its creation is reported as a change', async () => {
			const git = (await start({ 'a.ts': 'a\n' }, () => { }))!;
			await activate(git);
			const dir = joinPath(root, 'newfeature');
			await fileService.createFolder(dir);
			await timeout(SETTLE_MS);
			provider.addedAsUpdated = true;
			const added = joinPath(dir, 'added.ts');
			await write(added, 'export const added = 1;\n');
			await until(() => diffService.has(added), 'pending');
			assert.deepStrictEqual(diffService.get(added), { content: '', existedBefore: false });
		});
	});
});
