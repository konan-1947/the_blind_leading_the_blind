/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { timeout } from '../../../../../base/common/async.js';
import { VSBuffer } from '../../../../../base/common/buffer.js';
import { Emitter } from '../../../../../base/common/event.js';
import { dispose, DisposableStore, toDisposable } from '../../../../../base/common/lifecycle.js';
import { Schemas } from '../../../../../base/common/network.js';
import { OperatingSystem, OS } from '../../../../../base/common/platform.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IModelService } from '../../../../../editor/common/services/model.js';
import { TestConfigurationService } from '../../../../../platform/configuration/test/common/testConfigurationService.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { FileService } from '../../../../../platform/files/common/fileService.js';
import { InMemoryFileSystemProvider } from '../../../../../platform/files/common/inMemoryFilesystemProvider.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import { testWorkspace } from '../../../../../platform/workspace/test/common/testWorkspace.js';
import { workbenchInstantiationService } from '../../../../test/browser/workbenchTestServices.js';
import { TestContextService } from '../../../../test/common/workbenchTestServices.js';
import { TextFileEditorModelManager } from '../../../../services/textfile/common/textFileEditorModelManager.js';
import { ITextFileService } from '../../../../services/textfile/common/textfiles.js';
import { IWebview, WebviewMessageReceivedEvent } from '../../../webview/browser/webview.js';
import { agentMediaRoot, agentUiWebview, IAgentUiHunk, IAgentUiModule, loadAgentUi } from '../../browser/agentPage/agentUi.js';
import { IAiCliDiffEditorService } from '../../browser/diff/aiCliDiffEditorService.js';
import { AiCliDiffService, IAiCliDiffService } from '../../browser/diff/aiCliDiffService.js';
import { AiCliDiffWebview } from '../../browser/diff/aiCliDiffWebview.js';

/** Lets the model reference, the UI promise and the diff service's coalesced events settle. */
const settle = () => timeout(150);

suite('AiCli diff webview', () => {

	const disposables = ensureNoDisposablesAreLeakedInTestSuite();

	/** agentUi.js exists once `npm run compile-ai-cli-ui` has run; without it this test is skipped. */
	test('the page: Monaco and diff.monaco.* resolve into the core media folder, the skeleton follows the editor font', async function () {
		const configuration = new TestConfigurationService({ editor: { fontSize: 20, lineHeight: 0 } });
		let ui: IAgentUiModule;
		try {
			ui = await loadAgentUi(new TestContextService(testWorkspace(URI.file('/work/proj'))), configuration);
		} catch {
			return this.skip();
		}
		const html = ui.buildDiffEditorHtml({ webview: agentUiWebview, extensionUri: agentMediaRoot() });
		assert.ok(html.startsWith('<!DOCTYPE html>'));
		assert.ok(!html.includes('node_modules'), 'no node_modules URL');
		assert.ok(html.includes('window.__MONACO_BASE__ = "') && html.includes('/media/agent/vendor/monaco-editor/min/vs"'));
		assert.ok(html.includes('/media/agent/vendor/monaco-editor/min/vs/loader.js"'));
		assert.ok(html.includes('/media/agent/res/webview/diff.monaco.js"'));
		assert.ok(html.includes('/media/agent/res/webview/diff.monaco.css"'));
		assert.ok(/script-src [^;]*'nonce-[A-Za-z0-9]{32}' 'unsafe-eval'/.test(html));
		assert.ok(html.includes('worker-src blob:') && html.includes('child-src blob:'));
		assert.ok(html.includes('id="btn-accept-file"') && html.includes('title="Next file (Alt+L)"'));
		// The extension's monacoLineHeight: 1.35 (1.5 on macOS) times the font size
		const lineHeight = OS === OperatingSystem.Macintosh ? 30 : 27;
		assert.ok(html.includes(`--sk-line-height:${lineHeight}px;font-size:20px`), 'skeleton rows at the editor line height');
		assert.strictEqual(ui.detectLanguageId('/a/b.tsx'), 'typescript');
		assert.strictEqual(ui.detectLanguageId('/a/Makefile'), 'plaintext');
	});

	suite('messages', () => {

		let store: DisposableStore;
		let diffService: AiCliDiffService;
		let fileService: IFileService;
		let modelService: IModelService;
		let calls: string[];
		let posted: { type: string;[key: string]: unknown }[];
		let onMessage: Emitter<WebviewMessageReceivedEvent>;
		let html: string;
		let hunkInputs: [string, string][];

		const file = (name: string) => URI.file(`/ws/${name}`);
		const write = (uri: URI, content: string) => fileService.writeFile(uri, VSBuffer.fromString(content));
		const send = (message: unknown) => onMessage.fire({ message, transfer: undefined });
		const last = (type: string) => posted.filter(m => m.type === type).at(-1);

		const fakeUi = {
			buildDiffEditorHtml: () => '<!DOCTYPE html>diff',
			detectLanguageId: (filePath: string) => filePath.endsWith('.ts') ? 'typescript' : 'plaintext',
			calculateHunks: (original: string, current: string): IAgentUiHunk[] => {
				hunkInputs.push([original, current]);
				return [{ id: 'h0', groupId: 'g0', originalStart: 1, modifiedStart: 1, removedLines: [], addedLines: [] }];
			},
		} as unknown as IAgentUiModule;

		let instantiationService: ReturnType<typeof workbenchInstantiationService>;
		let webview: IWebview;

		setup(() => {
			store = disposables.add(new DisposableStore());
			calls = [];
			posted = [];
			html = '';
			hunkInputs = [];
			// Before the services go: the pages, then the file models (they outlive their references)
			store.add(toDisposable(() => {
				dispose(pages.splice(0));
				dispose((instantiationService.get(ITextFileService).files as TextFileEditorModelManager).models);
			}));
			instantiationService = workbenchInstantiationService({
				fileService: () => {
					const service = store.add(new FileService(new NullLogService()));
					store.add(service.registerProvider(Schemas.file, store.add(new InMemoryFileSystemProvider())));
					return service;
				},
			}, store);
			fileService = instantiationService.get(IFileService);
			modelService = instantiationService.get(IModelService);
			diffService = store.add(instantiationService.createInstance(AiCliDiffService));
			instantiationService.stub(IAiCliDiffService, diffService);
			const record = (name: string) => async (f: URI, ...args: unknown[]) => {
				calls.push(`${name} ${f.path}${args.length ? ' ' + JSON.stringify(args) : ''}`);
				return true;
			};
			instantiationService.stub(IAiCliDiffEditorService, {
				acceptHunk: record('acceptHunk'),
				rejectHunk: record('rejectHunk'),
				acceptFile: record('acceptFile'),
				revertFile: record('revertFile'),
				openDiff: record('openDiff'),
			} as unknown as IAiCliDiffEditorService);
			onMessage = store.add(new Emitter<WebviewMessageReceivedEvent>());
			webview = {
				contentOptions: {},
				setHtml: (value: string) => { html = value; },
				postMessage: async (message: { type: string }) => { posted.push(message); return true; },
				onMessage: onMessage.event,
			} as unknown as IWebview;
		});

		const pages: AiCliDiffWebview[] = [];

		async function open(uri: URI): Promise<AiCliDiffWebview> {
			const page = instantiationService.createInstance(AiCliDiffWebview, uri, webview, Promise.resolve(fakeUi));
			pages.push(page);
			await settle();
			return page;
		}

		test('ready: the page gets both sides in LF, the hunks, the language and the file counter', async () => {
			const a = file('a.ts');
			await write(a, 'one\r\nTWO\r\n');
			diffService.loadSnapshot(a, 'one\r\ntwo\r\n', true);
			await open(a);
			assert.strictEqual(html, '<!DOCTYPE html>diff');
			assert.strictEqual(webview.contentOptions.allowScripts, true);
			assert.deepStrictEqual(webview.contentOptions.localResourceRoots?.map(r => r.toString()), [agentMediaRoot().toString()]);
			assert.strictEqual(posted.length, 0, 'nothing before the page is ready');

			send({ type: 'ready' });
			const set = last('set')!;
			assert.ok(set);
			assert.deepStrictEqual(
				[set.filePath, set.language, set.originalContent, set.currentContent, set.nav, (set.hunks as IAgentUiHunk[]).length, typeof set.theme],
				[a.fsPath, 'typescript', 'one\ntwo\n', 'one\nTWO\n', { currentIdx: 1, total: 1 }, 1, 'string'],
			);
			assert.deepStrictEqual(hunkInputs.at(-1), ['one\ntwo\n', 'one\nTWO\n']);
			assert.deepStrictEqual(Object.keys(set.editorConfig as object), ['fontFamily', 'fontSize', 'lineHeight', 'tabSize', 'insertSpaces', 'wordWrap', 'renderWhitespace', 'minimapEnabled']);
		});

		test('hunk and file buttons reach the diff editor service', async () => {
			const a = file('a.ts');
			const b = file('b.ts');
			await write(a, 'new\n');
			await write(b, 'new\n');
			diffService.loadSnapshot(a, 'old\n', true);
			diffService.loadSnapshot(b, 'old\n', true);
			await open(a);
			send({ type: 'ready' });

			send({ type: 'acceptHunk', newOriginal: 'new\n', newCurrent: 'new\n' });
			send({ type: 'rejectHunk', newOriginal: 'old\n', newCurrent: 'old\n' });
			send({ type: 'acceptAll' });
			send({ type: 'rejectAll' });
			send({ type: 'nextFile' });
			send({ type: 'prevFile' });
			await settle();
			assert.deepStrictEqual(calls, [
				'acceptHunk /ws/a.ts ["new\\n","new\\n"]',
				'rejectHunk /ws/a.ts ["old\\n","old\\n"]',
				'acceptFile /ws/a.ts',
				'revertFile /ws/a.ts',
				// Two pending files: next and previous both wrap to the other one
				'openDiff /ws/b.ts',
				'openDiff /ws/b.ts',
			]);
		});

		test('edits, undo and redo go to the file\'s text model, keeping its line endings; the page is sent the result', async () => {
			const a = file('a.ts');
			await write(a, 'one\r\ntwo\r\n');
			diffService.loadSnapshot(a, 'one\r\n', true);
			await open(a);
			send({ type: 'ready' });
			const model = modelService.getModel(a)!;
			assert.ok(model);

			send({ type: 'editModified', newCurrent: 'one\ntwo\nthree\n' });
			assert.strictEqual(model.getValue(), 'one\r\ntwo\r\nthree\r\n');
			assert.strictEqual(last('set')!.currentContent, 'one\ntwo\nthree\n');

			send({ type: 'undo' });
			await settle();
			assert.strictEqual(model.getValue(), 'one\r\ntwo\r\n');
			assert.strictEqual(last('set')!.currentContent, 'one\ntwo\n');
			send({ type: 'redo' });
			await settle();
			assert.strictEqual(model.getValue(), 'one\r\ntwo\r\nthree\r\n');

			send({ type: 'cursor', line: 3, column: 2, topLine: 1 });
			send({ type: 'save' });
			await settle();
			assert.strictEqual((await fileService.readFile(a)).value.toString(), 'one\r\ntwo\r\nthree\r\n');
		});

		test('a new baseline sends everything again, a change of the pending list only the counter', async () => {
			const a = file('a.ts');
			const b = file('b.ts');
			await write(a, 'one\ntwo\n');
			await write(b, 'x\n');
			diffService.loadSnapshot(a, '', true);
			const page = await open(a);
			send({ type: 'ready' });
			posted.length = 0;

			diffService.loadSnapshot(b, '', true);
			await settle();
			assert.deepStrictEqual(posted.map(m => m.type), ['nav']);
			assert.deepStrictEqual(last('nav')!.nav, { currentIdx: 1, total: 2 });

			posted.length = 0;
			diffService.acceptHunk(a, 'one\n', 'one\ntwo\n');
			await settle();
			assert.deepStrictEqual(posted.map(m => m.type), ['set']);
			assert.strictEqual(last('set')!.originalContent, 'one\n');

			send({ type: 'cursor', line: 2, column: 1, topLine: 1 });
			assert.deepStrictEqual(page.lastCursor, { line: 2, column: 1, topLine: 1 });
		});

		test('a restored page of a file that is no longer pending asks to close', async () => {
			const a = file('a.ts');
			await write(a, 'one\n');
			const page = await open(a);
			let closed = 0;
			store.add(page.onDidRequestClose(() => closed++));
			send({ type: 'ready' });
			assert.strictEqual(closed, 1);
			assert.strictEqual(last('set'), undefined);
		});
	});
});
