/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { timeout } from '../../../../../base/common/async.js';
import { VSBuffer } from '../../../../../base/common/buffer.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { Schemas } from '../../../../../base/common/network.js';
import { joinPath } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { FileService } from '../../../../../platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '../../../../../platform/files/common/inMemoryFilesystemProvider.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { workbenchInstantiationService } from '../../../../test/browser/workbenchTestServices.js';
import { EXTENSION_AGENT_MODE_CONTEXT } from '../../common/aiCli.js';
import { IAiCliDiffEditorService } from '../../browser/diff/aiCliDiffEditorService.js';
import { AiCliDiffService, IAiCliDiffService } from '../../browser/diff/aiCliDiffService.js';
import { AiCliWorkspaceWatcher } from '../../browser/watcher/aiCliWorkspaceWatcher.js';

/** Debounce (500 ms) + read delay (200 ms) and some slack. */
const SETTLE_MS = 900;

suite('AiCli - AiCliWorkspaceWatcher', function () {

	this.timeout(10_000);

	const disposables = ensureNoDisposablesAreLeakedInTestSuite();

	let store: DisposableStore;
	let fileService: IFileService;
	let diffService: AiCliDiffService;
	let watcher: AiCliWorkspaceWatcher;
	let contextKeyService: IContextKeyService;
	let root: URI;
	let opened: URI[];

	const write = (uri: URI, content: string) => fileService.writeFile(uri, VSBuffer.fromString(content));

	async function until(condition: () => boolean, what: string): Promise<void> {
		for (let i = 0; i < 100 && !condition(); i++) {
			await timeout(20);
		}
		assert.ok(condition(), what);
	}

	async function start(files: Record<string, string>): Promise<void> {
		store = disposables.add(new DisposableStore());
		const instantiationService = workbenchInstantiationService({
			fileService: () => {
				const service = store.add(new FileService(new NullLogService()));
				store.add(service.registerProvider(Schemas.file, store.add(new InMemoryFileSystemProvider())));
				return service;
			},
		}, store);
		fileService = instantiationService.get(IFileService);
		contextKeyService = instantiationService.get(IContextKeyService);
		root = instantiationService.get(IWorkspaceContextService).getWorkspace().folders[0].uri;
		await fileService.createFolder(root);
		for (const [name, content] of Object.entries(files)) {
			await write(joinPath(root, name), content);
		}

		opened = [];
		diffService = store.add(instantiationService.createInstance(AiCliDiffService));
		instantiationService.stub(IAiCliDiffService, diffService);
		instantiationService.stub(IAiCliDiffEditorService, {
			markActiveEditorBeforeAutoOpen: () => { },
			openDiffFiles: () => [],
			openDiff: async (file: URI) => { opened.push(file); return true; },
		});
		watcher = store.add(instantiationService.createInstance(AiCliWorkspaceWatcher));
		const first = Object.keys(files)[0];
		if (first) {
			await until(() => watcher.baselineOf(joinPath(root, first)) !== undefined, 'baseline scan');
		}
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
		contextKeyService.createKey(EXTENSION_AGENT_MODE_CONTEXT, true);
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
});
