/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { VSBuffer } from '../../../../../base/common/buffer.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { Schemas } from '../../../../../base/common/network.js';
import { URI } from '../../../../../base/common/uri.js';
import { mock } from '../../../../../base/test/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { EditorOption } from '../../../../../editor/common/config/editorOptions.js';
import { createCodeEditorServices, instantiateTestCodeEditor, ITestCodeEditor } from '../../../../../editor/test/browser/testCodeEditor.js';
import { createTextModel } from '../../../../../editor/test/common/testTextModel.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { TestConfigurationService } from '../../../../../platform/configuration/test/common/testConfigurationService.js';
import { IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '../../../../../platform/contextview/browser/contextView.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { FileService } from '../../../../../platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '../../../../../platform/files/common/inMemoryFilesystemProvider.js';
import { ServiceCollection } from '../../../../../platform/instantiation/common/serviceCollection.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { ITextFileService } from '../../../../services/textfile/common/textfiles.js';
import { workbenchInstantiationService } from '../../../../test/browser/workbenchTestServices.js';
import { AiCliChangesController } from '../../browser/diff/aiCliChangesController.js';
import { IAiCliDiffEditorService } from '../../browser/diff/aiCliDiffEditorService.js';
import { AiCliDiffService, IAiCliDiffService } from '../../browser/diff/aiCliDiffService.js';
import { AiCliNativeDiffEditorService } from '../../browser/diff/aiCliNativeDiffEditorService.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';

suite('AiCli - AI changes in native text editors', () => {

	const disposables = ensureNoDisposablesAreLeakedInTestSuite();

	let store: DisposableStore;
	let fileService: IFileService;
	let diffService: AiCliDiffService;
	let diffEditorService: AiCliNativeDiffEditorService;
	let configurationService: TestConfigurationService;
	let opened: URI[];
	let textFileService: ITextFileService;

	const file = (name: string) => URI.file(`/ws/${name}`);
	const read = async (uri: URI) => (await fileService.readFile(uri)).value.toString();
	const write = (uri: URI, content: string) => fileService.writeFile(uri, VSBuffer.fromString(content));

	setup(() => {
		store = disposables.add(new DisposableStore());
		configurationService = new TestConfigurationService({ [AiCliSetting.AgentModeStyle]: 'review' });
		const instantiationService = workbenchInstantiationService({
			fileService: () => {
				const service = store.add(new FileService(new NullLogService()));
				store.add(service.registerProvider(Schemas.file, store.add(new InMemoryFileSystemProvider())));
				return service;
			},
			configurationService: () => configurationService,
		}, store);
		fileService = instantiationService.get(IFileService);
		textFileService = instantiationService.get(ITextFileService);
		diffService = store.add(instantiationService.createInstance(AiCliDiffService));
		instantiationService.stub(IAiCliDiffService, diffService);
		opened = [];
		instantiationService.stub(IEditorService, 'openEditor', async (input: { resource: URI }) => {
			opened.push(input.resource);
			return undefined;
		});
		diffEditorService = store.add(instantiationService.createInstance(AiCliNativeDiffEditorService));
	});

	/** A code editor of `uri` with the controller, on the real diff service. */
	function editorOf(uri: URI, content: string): { editor: ITestCodeEditor; controller: AiCliChangesController } {
		const services = new ServiceCollection(
			[IAiCliDiffService, diffService],
			[IAiCliDiffEditorService, diffEditorService],
			[IConfigurationService, configurationService],
			[IContextMenuService, new class extends mock<IContextMenuService>() { }],
		);
		const instantiationService = createCodeEditorServices(store, services);
		const model = store.add(createTextModel(content, null, undefined, uri));
		const editor = store.add(instantiateTestCodeEditor(instantiationService, model));
		const controller = editor.registerAndInstantiateContribution(AiCliChangesController.ID, AiCliChangesController);
		return { editor, controller };
	}

	function lineDecorations(editor: ITestCodeEditor): string[] {
		return (editor.getModel()?.getAllDecorations() ?? [])
			.filter(d => d.options.description.startsWith('aicli-change'))
			.map(d => `${d.options.description}:${d.range.startLineNumber}-${d.range.endLineNumber}`)
			.sort();
	}

	test('a pending file shows its added / changed lines and leaves pending without a trace', () => {
		const a = file('a.ts');
		diffService.loadSnapshot(a, 'one\ntwo\nthree\nfour\n', true);
		const { editor, controller } = editorOf(a, 'zero\none\nTWO\nthree\n');

		assert.strictEqual(controller.pendingFile?.toString(), a.toString());
		assert.deepStrictEqual(controller.hunks.map(h => [h.original.startLineNumber, h.original.endLineNumberExclusive, h.modified.startLineNumber, h.modified.endLineNumberExclusive]), [
			[1, 1, 1, 2], // zero added
			[2, 3, 3, 4], // two -> TWO
			[4, 5, 5, 5], // four removed
		]);
		assert.deepStrictEqual(lineDecorations(editor), [
			'aicli-change-added:1-1',
			'aicli-change-modified:3-3',
			'aicli-change-removed:4-4',
		]);
		const contextKeys = editor.invokeWithinContext(accessor => accessor.get(IContextKeyService));
		assert.strictEqual(contextKeys.getContextKeyValue('aiCli.editorPending'), true);

		diffService.markSeen([a]);
		assert.strictEqual(controller.pendingFile, undefined);
		assert.deepStrictEqual(lineDecorations(editor), []);
		assert.strictEqual(contextKeys.getContextKeyValue('aiCli.editorPending'), false);
	});

	test('a file that is not pending shows nothing; it does once it becomes pending', () => {
		const b = file('b.ts');
		const { editor, controller } = editorOf(b, 'x\ny\n');
		assert.strictEqual(controller.pendingFile, undefined);
		assert.deepStrictEqual(lineDecorations(editor), []);

		diffService.loadSnapshot(b, 'x\n', true);
		assert.deepStrictEqual(lineDecorations(editor), ['aicli-change-added:2-2']);
	});

	test('accepting the hunk at the cursor moves it into the baseline; the file leaves pending with the last one', async () => {
		const a = file('a.ts');
		await write(a, 'a\nB\nc\nD\n');
		diffService.loadSnapshot(a, 'a\nb\nc\nd\n', true);
		const { editor, controller } = editorOf(a, 'a\nB\nc\nD\n');
		assert.strictEqual(controller.hunks.length, 2);

		editor.setPosition({ lineNumber: 4, column: 1 });
		await controller.acceptHunk();
		assert.strictEqual(diffService.get(a)?.content, 'a\nb\nc\nD\n');
		assert.strictEqual(controller.hunks.length, 1);

		await controller.acceptHunk();
		assert.ok(!diffService.has(a));
		assert.strictEqual(await read(a), 'a\nB\nc\nD\n');
	});

	test('rejecting a hunk writes the file without it', async () => {
		const a = file('a.ts');
		await write(a, 'a\nB\nc\n');
		diffService.loadSnapshot(a, 'a\nb\nc\n', true);
		const { controller } = editorOf(a, 'a\nB\nc\n');

		await controller.rejectHunk(controller.hunks[0]);
		assert.strictEqual(await read(a), 'a\nb\nc\n');
		assert.ok(!diffService.has(a));
	});

	test('accepting / reverting a whole file opens the next pending file, in place it does not', async () => {
		const a = file('a.ts');
		const b = file('b.ts');
		await write(a, 'new a\n');
		await write(b, 'new b\n');
		diffService.loadSnapshot(a, 'old a\n', true);
		diffService.loadSnapshot(b, 'old b\n', true);

		await diffEditorService.revertFile(a);
		assert.strictEqual(await read(a), 'old a\n');
		assert.deepStrictEqual(opened.map(uri => uri.toString()), [b.toString()]);

		await diffEditorService.acceptFile(b, true);
		assert.ok(!diffService.has(b));
		assert.strictEqual(opened.length, 1);
		assert.strictEqual(await read(b), 'new b\n');
	});

	test('a working writer makes the editor read only until its turn ends', () => {
		const a = file('a.ts');
		diffService.loadSnapshot(a, 'old\n', true);
		diffService.recordWrite(a, 'chat:1');
		const { editor } = editorOf(a, 'new\n');
		assert.strictEqual(editor.getOption(EditorOption.readOnly), false);

		diffService.setSessions([{ key: 'chat:1', turn: 1, busy: true, label: 'Fix bug' }], 'core');
		assert.strictEqual(editor.getOption(EditorOption.readOnly), true);
		assert.match(editor.getOption(EditorOption.readOnlyMessage)?.value ?? '', /Fix bug/);

		diffService.setSessions([{ key: 'chat:1', turn: 1, busy: false, label: 'Fix bug' }], 'core');
		assert.strictEqual(editor.getOption(EditorOption.readOnly), false);
	});

	test('Watch: your first edit to a pending file marks its changes seen; Review keeps them', async () => {
		const a = file('a.ts');
		const b = file('b.ts');
		await write(a, 'new\n');
		await write(b, 'new\n');
		diffService.loadSnapshot(a, 'old\n', true);
		diffService.loadSnapshot(b, 'old\n', true);

		const review = await textFileService.files.resolve(b);
		review.textEditorModel?.setValue('typed\n');
		assert.ok(review.isDirty());
		assert.ok(diffService.has(b));

		configurationService.setUserConfiguration(AiCliSetting.AgentModeStyle, 'watch');
		const watch = await textFileService.files.resolve(a);
		watch.textEditorModel?.setValue('typed\n');
		assert.ok(watch.isDirty());
		assert.ok(!diffService.has(a));
		await watch.revert();
		await review.revert();
		watch.dispose();
		review.dispose();
	});
});
