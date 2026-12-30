/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { timeout } from '../../../../../base/common/async.js';
import { VSBuffer } from '../../../../../base/common/buffer.js';
import { Schemas } from '../../../../../base/common/network.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { FileService } from '../../../../../platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '../../../../../platform/files/common/inMemoryFilesystemProvider.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import { IStorageService, StorageScope } from '../../../../../platform/storage/common/storage.js';
import { workbenchInstantiationService } from '../../../../test/browser/workbenchTestServices.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { UNKNOWN_SESSION } from '../../common/attributionLedger.js';
import { AiCliDiffService } from '../../browser/diff/aiCliDiffService.js';

suite('AiCli - AiCliDiffService', () => {

	const disposables = ensureNoDisposablesAreLeakedInTestSuite();

	let store: DisposableStore;
	let fileService: IFileService;
	let storageService: IStorageService;
	let service: AiCliDiffService;

	/** Real write times are far from 0 (the 10 s rule compares with the latest known write). */
	const T = 1_700_000_000_000;
	const file = (name: string) => URI.file(`/ws/${name}`);
	const read = async (uri: URI) => (await fileService.readFile(uri)).value.toString();
	const write = (uri: URI, content: string) => fileService.writeFile(uri, VSBuffer.fromString(content));

	setup(() => {
		store = disposables.add(new DisposableStore());
		const instantiationService = workbenchInstantiationService({
			fileService: () => {
				const service = store.add(new FileService(new NullLogService()));
				store.add(service.registerProvider(Schemas.file, store.add(new InMemoryFileSystemProvider())));
				return service;
			},
		}, store);
		fileService = instantiationService.get(IFileService);
		storageService = instantiationService.get(IStorageService);
		service = store.add(instantiationService.createInstance(AiCliDiffService));
	});

	test('a detected write makes a file pending; accept keeps the content', async () => {
		const a = file('a.ts');
		await write(a, 'new\n');
		service.loadSnapshot(a, 'old\n', true);
		assert.ok(service.has(a));
		assert.deepStrictEqual(service.get(a), { content: 'old\n', existedBefore: true });
		assert.ok(await service.hasChanges(a));

		service.accept(a);
		assert.ok(!service.has(a));
		assert.strictEqual(await read(a), 'new\n');
	});

	test('loadSnapshot keeps the first baseline', () => {
		const a = file('a.ts');
		service.loadSnapshot(a, 'first', true);
		service.loadSnapshot(a, 'second', true);
		assert.strictEqual(service.get(a)?.content, 'first');
	});

	test('revert writes the baseline back, or deletes a created file', async () => {
		const edited = file('edited.ts');
		const created = file('created.ts');
		await write(edited, 'new\n');
		await write(created, 'hello\n');
		service.loadSnapshot(edited, 'old\n', true);
		service.loadSnapshot(created, '', false);

		await service.revert(edited);
		await service.revert(created);

		assert.strictEqual(await read(edited), 'old\n');
		assert.ok(!(await fileService.exists(created)));
		assert.deepStrictEqual(service.files(), []);
	});

	test('a change of line endings only is no change', async () => {
		const a = file('a.ts');
		await write(a, 'one\r\ntwo\r\n');
		service.loadSnapshot(a, 'one\ntwo\n', true);
		assert.ok(!(await service.hasChanges(a)));
	});

	test('accepting the last hunk resolves the file; rejecting one writes it', async () => {
		const a = file('a.ts');
		await write(a, 'one\nTWO\nthree\nFOUR\n');
		service.loadSnapshot(a, 'one\ntwo\nthree\nfour\n', true);

		assert.strictEqual(service.acceptHunk(a, 'one\nTWO\nthree\nfour\n', 'one\nTWO\nthree\nFOUR\n'), false);
		assert.strictEqual(service.get(a)?.content, 'one\nTWO\nthree\nfour\n');

		assert.strictEqual(await service.rejectHunk(a, 'one\nTWO\nthree\nfour\n', 'one\nTWO\nthree\nfour\n'), true);
		assert.ok(!service.has(a));
		assert.strictEqual(await read(a), 'one\nTWO\nthree\nfour\n');
	});

	test('a rejected hunk keeps the file\'s CRLF line endings', async () => {
		const a = file('a.ts');
		await write(a, 'one\r\nTWO\r\n');
		service.loadSnapshot(a, 'one\r\ntwo\r\n', true);
		await service.rejectHunk(a, 'one\ntwo\n', 'one\ntwo\n');
		assert.strictEqual(await read(a), 'one\r\ntwo\r\n');
	});

	test('stats count added and removed lines', async () => {
		const a = file('a.ts');
		await write(a, 'one\nTWO\nthree\nextra\n');
		service.loadSnapshot(a, 'one\ntwo\nthree\n', true);
		const [stats] = await service.getStats();
		assert.deepStrictEqual({ additions: stats.additions, deletions: stats.deletions, hunks: stats.hunks }, { additions: 2, deletions: 1, hunks: 2 });
	});

	test('stats read a pending file\'s size on disk again only after a write', async () => {
		const a = file('a.ts');
		await write(a, 'one\nTWO\n');
		service.loadSnapshot(a, 'one\ntwo\n', true);
		await timeout(20); // the write's own change event
		const stats = async () => (await service.getStats()).map(({ additions, deletions }) => [additions, deletions]);
		assert.deepStrictEqual(await stats(), [[1, 1]]);

		let read = 0;
		const stat = fileService.stat.bind(fileService);
		fileService.stat = resource => { read++; return stat(resource); };
		await stats();
		await stats();
		assert.strictEqual(read, 0);

		await write(a, 'one\nTWO\nthree\n');
		read = 0;
		assert.deepStrictEqual(await stats(), [[2, 1]]);
		assert.strictEqual(read, 1);
	});

	test('snapshotBefore reads the file, or records a file that does not exist yet', async () => {
		const existing = file('existing.ts');
		const missing = file('missing.ts');
		await write(existing, 'before\n');
		await service.snapshotBefore(existing);
		await service.snapshotBefore(missing);
		assert.deepStrictEqual(service.get(existing), { content: 'before\n', existedBefore: true });
		assert.deepStrictEqual(service.get(missing), { content: '', existedBefore: false });
	});

	test('snapshotBefore skips content that is not tracked', async () => {
		const big = file('big.ts');
		await service.snapshotBefore(big, 'x'.repeat(10), () => false);
		assert.ok(!service.has(big));
	});

	test('an unknown writer is the only busy session', () => {
		const a = file('a.ts');
		const b = file('b.ts');
		service.loadSnapshot(a, 'old', true);
		service.loadSnapshot(b, 'old', true);

		service.setSessions([{ key: 'tab1', turn: 3, busy: true }, { key: 'tab2', turn: 1, busy: false }]);
		service.recordWrite(a, undefined, T);
		assert.deepStrictEqual(service.attributionOf(a), [{ sessionKey: 'tab1', turn: 3, at: T }]);

		service.setSessions([{ key: 'tab1', turn: 3, busy: true }, { key: 'tab2', turn: 1, busy: true }]);
		service.recordWrite(b, undefined, T);
		assert.deepStrictEqual(service.sessionsOf(b), [UNKNOWN_SESSION]);
	});

	test('a known writer wins over the watcher for 10 seconds', () => {
		const a = file('a.ts');
		service.loadSnapshot(a, 'old', true);
		service.setSessions([{ key: 'tab2', turn: 0, busy: true }]);
		service.recordWrite(a, 'tab1', T);
		service.recordWrite(a, undefined, T + 4000);
		assert.deepStrictEqual(service.sessionsOf(a), ['tab1']);
		service.recordWrite(a, undefined, T + 19_000);
		assert.deepStrictEqual(service.sessionsOf(a), ['tab2', 'tab1']);
		assert.deepStrictEqual(service.pendingFilesWrittenBefore('tab1', T + 1000).map(f => f.path), ['/ws/a.ts']);
		assert.deepStrictEqual(service.pendingFilesWrittenBefore('tab2', T + 1000), []);
	});

	test('each source replaces only its own sessions', () => {
		service.setSessions([{ key: 'tab1', turn: 1, busy: false }]);
		service.setSessions([{ key: 'chat1', turn: 2, busy: true, label: 'Chat' }], 'core');
		assert.deepStrictEqual(service.sessions().map(s => s.key), ['chat1', 'tab1']);
		service.setSessions([], 'extension');
		assert.deepStrictEqual(service.sessions().map(s => s.key), ['chat1']);
	});

	test('markSeen and acceptAll resolve files without writing them', async () => {
		const a = file('a.ts');
		const b = file('b.ts');
		await write(a, 'new');
		service.loadSnapshot(a, 'old', true);
		service.loadSnapshot(b, 'old', true);
		assert.strictEqual(service.markSeen([a]), 1);
		assert.strictEqual(service.acceptAll(), 1);
		assert.deepStrictEqual(service.files(), []);
		assert.strictEqual(await read(a), 'new');
	});

	test('rebaseSnapshots: a fully committed file leaves pending', async () => {
		const a = file('a.ts');
		const b = file('b.ts');
		await write(a, 'committed\n');
		await write(b, 'partly committed\nand more\n');
		service.loadSnapshot(a, 'old\n', true);
		service.loadSnapshot(b, 'old\n', true);

		assert.strictEqual(await service.rebaseSnapshots([
			{ file: a, content: 'committed\n' },
			{ file: b, content: 'partly committed\n' },
		]), 2);
		assert.ok(!service.has(a));
		assert.strictEqual(service.get(b)?.content, 'partly committed\n');
	});

	test('the state is saved to workspace storage and loaded back', async () => {
		const a = file('a.ts');
		service.loadSnapshot(a, 'old', false);
		service.recordWrite(a, 'tab1', T);
		await storageService.flush();
		const saved = JSON.parse(storageService.get('aiCli.snapshots', StorageScope.WORKSPACE) ?? '{}');
		assert.deepStrictEqual(saved[a.toString()], { content: 'old', fileExistedBefore: false });
	});

	test('the extension\'s old state is imported once', () => {
		storageService.remove('aiCli.legacyImported', StorageScope.WORKSPACE);
		service.importLegacyState({ '/ws/a.ts': { content: 'old', fileExistedBefore: true }, '/ws/b.ts': 'very old' }, JSON.stringify({ '/ws/a.ts': [{ sessionKey: 'tab1', turn: 2, at: Date.now() }] }));
		assert.deepStrictEqual(service.files().map(f => f.path), ['/ws/a.ts', '/ws/b.ts']);
		assert.deepStrictEqual(service.sessionsOf(file('a.ts')), ['tab1']);

		service.clearAll();
		service.importLegacyState({ '/ws/c.ts': 'again' }, undefined);
		assert.deepStrictEqual(service.files(), []);
		assert.ok(storageService.getBoolean('aiCli.legacyImported', StorageScope.WORKSPACE));
	});
});
