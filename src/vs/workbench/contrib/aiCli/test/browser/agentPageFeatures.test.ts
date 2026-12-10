/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { ResourceMap } from '../../../../../base/common/map.js';
import { join } from '../../../../../base/common/path.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { ILanguageService } from '../../../../../editor/common/languages/language.js';
import { IModelService } from '../../../../../editor/common/services/model.js';
import { ITextModelService } from '../../../../../editor/common/services/resolverService.js';
import { CommandsRegistry } from '../../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { TestConfigurationService } from '../../../../../platform/configuration/test/common/testConfigurationService.js';
import { FileOperationError, FileOperationResult, IFileService } from '../../../../../platform/files/common/files.js';
import { TestInstantiationService } from '../../../../../platform/instantiation/test/common/instantiationServiceMock.js';
import { ILogService, NullLogService } from '../../../../../platform/log/common/log.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { IThemeService } from '../../../../../platform/theme/common/themeService.js';
import { TestThemeService } from '../../../../../platform/theme/test/common/testThemeService.js';
import { IUriIdentityService } from '../../../../../platform/uriIdentity/common/uriIdentity.js';
import { UriIdentityService } from '../../../../../platform/uriIdentity/common/uriIdentityService.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { testWorkspace } from '../../../../../platform/workspace/test/common/testWorkspace.js';
import { IClaudeProcessUpdate, IAiCliHost } from '../../../../../platform/aiCli/common/aiCliHost.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { ITextFileService } from '../../../../services/textfile/common/textfiles.js';
import { TestContextService, TestStorageService } from '../../../../test/common/workbenchTestServices.js';
import { ITerminalService } from '../../../terminal/browser/terminal.js';
import { IAiCliAgentModeService } from '../../browser/agentMode/agentModeService.js';
import { AgentPageFeatures } from '../../browser/agentPage/agentPageFeatures.js';
import { AiCliAgentPages, IAiCliAgentPages, OPEN_WATCH_FILE_COMMAND, registerAgentPageCommands } from '../../browser/agentPage/agentPages.js';
import { IAiCliAgentTabs } from '../../browser/agentPage/agentTabs.js';
import { IAgentUiModule } from '../../browser/agentPage/agentUi.js';
import { IAiCliDiffEditorService } from '../../browser/diff/aiCliDiffEditorService.js';
import { IAiCliDiffService } from '../../browser/diff/aiCliDiffService.js';
import { IAiCliSessionsService } from '../../browser/sessions/aiCliCoreSessions.js';
import { AiCliClaudeTerminals } from '../../browser/sessions/claudeTerminals.js';
import { AiCliSessionMonitor, ISessionRow } from '../../browser/sessions/sessionMonitor.js';
import { createTabs, FakePtyHost } from './agentTabs.test.js';
import { FileService } from '../../../../../platform/files/common/fileService.js';

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

/** The pending files of a fake diff service: path to [baseline, writers] */
export interface IFakePending {
	readonly baseline: string;
	readonly writers: string[];
	readonly existedBefore?: boolean;
}

/** A diff service holding `pending`, and the files on disk */
export function fakeDiffService(store: DisposableStore, pending: Map<string, IFakePending>, calls: string[]) {
	const onDidChangeDiffs = store.add(new Emitter<void>());
	const uri = (path: string) => URI.file(path);
	const service = {
		onDidChangeDiffs: onDidChangeDiffs.event,
		onDidChangeAttribution: Event.None,
		files: () => [...pending.keys()].map(uri),
		has: (file: URI) => pending.has(file.fsPath),
		get: (file: URI) => {
			const p = pending.get(file.fsPath);
			return p && { content: p.baseline, existedBefore: p.existedBefore !== false };
		},
		sessionsOf: (file: URI) => pending.get(file.fsPath)?.writers ?? [],
		pendingFilesOf: (key: string) => [...pending].filter(([, p]) => p.writers.includes(key)).map(([path]) => uri(path)),
		markSeen: (files: URI[]) => { calls.push(`seen ${files.map(f => f.fsPath).join(',')}`); return files.length; },
		accept: (file: URI) => { calls.push(`accept ${file.fsPath}`); },
		revert: async (file: URI) => { calls.push(`revert ${file.fsPath}`); },
		acceptHunk: (file: URI, newOriginal: string) => { calls.push(`acceptHunk ${file.fsPath} ${JSON.stringify(newOriginal)}`); return false; },
		rejectHunk: async (file: URI, _o: string, newCurrent: string) => { calls.push(`rejectHunk ${file.fsPath} ${JSON.stringify(newCurrent)}`); return false; },
	} as unknown as IAiCliDiffService;
	return { service, onDidChangeDiffs };
}

/** A calculateHunks good enough for tests: one hunk per changed line, lines compared by index */
function lineHunks(original: string, current: string) {
	const a = original.split('\n');
	const b = current.split('\n');
	const hunks = [];
	for (let i = 0; i < Math.max(a.length, b.length); i++) {
		if (a[i] !== b[i]) {
			hunks.push({
				id: `h${i}`, groupId: `g${i}`, originalStart: i, modifiedStart: i,
				removedLines: a[i] === undefined ? [] : [{ text: a[i], originalLineIndex: i }],
				addedLines: b[i] === undefined ? [] : [{ text: b[i], modifiedLineIndex: i }],
			});
		}
	}
	return hunks;
}

export const fakeFeaturesUi = {
	calculateHunks: lineHunks,
	renderSessionList: (rows: { key: string }[], opts: { watch: boolean; currentTabId?: string }) => `sessions:${rows.map(r => r.key).join(',')}:${opts.watch}:${opts.currentTabId}`,
	renderPendingTree: (files: { filePath: string; additions: number; deletions: number }[]) => `tree:${files.map(f => `${f.filePath}+${f.additions}-${f.deletions}`).join(',')}`,
	renderPendingTreeGrouped: (groups: { label: string; files: { filePath: string }[] }[]) => `grouped:${groups.map(g => `${g.label}=${g.files.map(f => f.filePath).join('|')}`).join(',')}`,
} as unknown as IAgentUiModule;

/** Stubs what the page's features need (agentPageFeatures.ts); `disk` holds the files' contents */
export function stubPageFeatures(instantiation: TestInstantiationService, store: DisposableStore, opts: {
	readonly pending?: Map<string, IFakePending>;
	readonly disk?: Map<string, string>;
	readonly sessions?: ISessionRow[];
	readonly agentMode?: { active: boolean; style: 'review' | 'watch' };
	readonly workspace?: IWorkspaceContextService;
} = {}) {
	const calls: string[] = [];
	const pending = opts.pending ?? new Map();
	const disk = opts.disk ?? new Map();
	const diff = fakeDiffService(store, pending, calls);
	const onSessions = store.add(new Emitter<void>());
	const sessionRows = opts.sessions ?? [];
	const notified: string[] = [];
	instantiation.stub(IAiCliDiffService, diff.service);
	instantiation.stub(IAiCliDiffEditorService, {
		openDiff: async (file: URI) => { calls.push(`openDiff ${file.fsPath}`); return true; },
		acceptAll: async () => { calls.push('acceptAll'); return pending.size; },
	} as unknown as IAiCliDiffEditorService);
	instantiation.stub(IAiCliSessionsService, {
		onDidChange: onSessions.event,
		rows: () => sessionRows,
		waitsFor: (id: string) => id === 's1' ? ['ext:x'] : [],
		sendResult: (from: string, to: string) => { calls.push(`sendResult ${from} ${to}`); return true; },
		wait: (source: string, target: string) => { calls.push(`wait ${source} ${target}`); return true; },
		unwait: (source: string, target: string) => { calls.push(`unwait ${source} ${target}`); },
	} as unknown as IAiCliSessionsService);
	const pages = store.add(new AiCliAgentPages());
	instantiation.stub(IAiCliAgentPages, pages);
	const files = new Map<string, string>(disk);
	instantiation.stub(IFileService, {
		stat: async (file: URI) => {
			if (!files.has(file.fsPath)) {
				throw new FileOperationError('missing', FileOperationResult.FILE_NOT_FOUND);
			}
			return { mtime: 1, size: files.get(file.fsPath)!.length };
		},
		readFile: async (file: URI) => {
			if (!files.has(file.fsPath)) {
				throw new FileOperationError('missing', FileOperationResult.FILE_NOT_FOUND);
			}
			return { value: { toString: () => files.get(file.fsPath)! } };
		},
	} as unknown as IFileService);
	instantiation.stub(IModelService, { getModels: () => [], getModel: () => null, onModelAdded: Event.None, onModelRemoved: Event.None } as unknown as IModelService);
	instantiation.stub(ITextModelService, {
		createModelReference: async (file: URI) => {
			if (!files.has(file.fsPath)) {
				throw new Error('missing');
			}
			return { object: { textEditorModel: { getValue: () => files.get(file.fsPath)!, getLanguageId: () => 'typescript' } }, dispose: () => { } };
		},
	} as unknown as ITextModelService);
	const models = new ResourceMap<{ value: string }>();
	instantiation.stub(ITextFileService, {
		files: {
			resolve: async (file: URI) => {
				const model = models.get(file) ?? { value: files.get(file.fsPath) ?? '' };
				models.set(file, model);
				return {
					textEditorModel: {
						getValue: () => model.value,
						getEOL: () => '\n',
						getFullModelRange: () => undefined,
						pushEditOperations: (_s: unknown, edits: { text: string }[]) => { model.value = edits[0].text; calls.push(`edit ${file.fsPath} ${JSON.stringify(model.value)}`); },
					},
				};
			},
		},
		save: async (file: URI) => {
			files.set(file.fsPath, models.get(file)?.value ?? files.get(file.fsPath) ?? '');
			calls.push(`save ${file.fsPath}`);
		},
	} as unknown as ITextFileService);
	instantiation.stub(ILanguageService, { guessLanguageIdByFilepathOrFirstLine: () => 'typescript' } as unknown as ILanguageService);
	const fileService = store.add(new FileService(new NullLogService()));
	instantiation.stub(IUriIdentityService, store.add(new UriIdentityService(fileService)));
	instantiation.stub(INotificationService, { info: (message: string) => notified.push(message), error: (message: string) => notified.push(`error ${message}`) } as unknown as INotificationService);
	instantiation.stub(IEditorService, { openEditor: async (input: { resource?: URI; original?: { resource: URI } }) => { calls.push(`openEditor ${(input.resource ?? input.original?.resource)?.fsPath}`); return undefined; } } as unknown as IEditorService);
	return { calls, pending, files, diff, onSessions, sessionRows, pages, notified };
}

suite('AiCli agent page features', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	const p = (path: string) => URI.file(path).fsPath;
	const row = (key: string, extra: Partial<ISessionRow> = {}): ISessionRow => ({ key, kind: 'claude', label: `Chat ${key}`, state: 'idle', since: 1, activity: '', subagents: [], history: [], ...extra });

	function setup(opts: { agentMode?: { active: boolean; style: 'review' | 'watch' }; pending?: Map<string, IFakePending>; disk?: Map<string, string>; sessions?: ISessionRow[] } = {}) {
		const fake = new FakePtyHost(store as DisposableStore);
		const storage = store.add(new TestStorageService());
		const tabs = store.add(createTabs(fake, storage));
		const instantiation = store.add(new TestInstantiationService());
		const agentMode = { active: false, style: 'watch', onDidChange: Event.None, ...opts.agentMode };
		instantiation.stub(IAiCliAgentTabs, tabs);
		instantiation.stub(IAiCliAgentModeService, agentMode as unknown as IAiCliAgentModeService);
		instantiation.stub(IConfigurationService, new TestConfigurationService());
		instantiation.stub(IThemeService, new TestThemeService());
		instantiation.stub(ILogService, new NullLogService());
		const workspace = new TestContextService(testWorkspace(URI.file('/work/proj')));
		instantiation.stub(IWorkspaceContextService, workspace);
		const stubs = stubPageFeatures(instantiation, store as DisposableStore, { ...opts, workspace });
		const posted: { type: string;[key: string]: unknown }[] = [];
		const features = store.add(instantiation.createInstance(AgentPageFeatures, 'panel', fakeFeaturesUi, (msg: unknown) => posted.push(msg as { type: string }), () => 'vs-dark'));
		const send = (msg: Record<string, unknown>) => assert.ok(features.handle(msg), `${msg.type} handled`);
		return { ...stubs, tabs, features, posted, send, agentMode, instantiation };
	}

	test('Sessions menu: the rows with their files, only the page\'s tabs can be focused', async () => {
		const pending = new Map([[p('/work/proj/a.ts'), { baseline: 'a\nb', writers: ['s1'] }]]);
		const disk = new Map([[p('/work/proj/a.ts'), 'a\nB\nc']]);
		const { tabs, features, posted, send, calls, sessionRows } = setup({ pending, disk, sessions: [] });
		tabs.createClaude();
		sessionRows.push(row('s1', { tabId: 's1' }), row('terminal:3', { tabId: 'terminal:3', kind: 'terminal' }));
		features.onReady();
		await flush();
		await flush();
		const sessions = posted.find(m => m.type === 'sessions')!;
		const rows = sessions.rows as { key: string; tabId?: string; files: number; additions: number; deletions: number; waitsFor?: string[] }[];
		assert.deepStrictEqual(rows.map(r => [r.key, r.tabId, r.files, r.additions, r.deletions, r.waitsFor]), [
			['s1', 's1', 1, 2, 1, ['ext:x']],
			['terminal:3', undefined, 0, 0, 0, undefined],
		]);
		assert.strictEqual(sessions.html, 'sessions:s1,terminal:3:false:s1');

		send({ type: 'markSessionSeen', key: 's1' });
		send({ type: 'sendTabResult', from: 's2', to: 's1' });
		send({ type: 'waitTab', source: 's2', target: 's1' });
		send({ type: 'unwaitTab', source: 's2', target: 's1' });
		send({ type: 'openFile', path: p('/work/proj/a.ts') });
		await flush();
		assert.deepStrictEqual(calls, [`seen ${p('/work/proj/a.ts')}`, 'sendResult s2 s1', 'wait s2 s1', 'unwait s2 s1', `openDiff ${p('/work/proj/a.ts')}`]);
	});

	test('Pending overlay: a flat tree, grouped by session in Watch; accept all', async () => {
		const pending = new Map([
			[p('/work/proj/a.ts'), { baseline: 'a', writers: ['s1'] }],
			[p('/work/proj/b.ts'), { baseline: 'x\ny', writers: [] }],
		]);
		const disk = new Map([[p('/work/proj/a.ts'), 'a\nb'], [p('/work/proj/b.ts'), 'x']]);
		const { posted, send, agentMode, calls, notified } = setup({ pending, disk, sessions: [row('s1', { tabId: 's1' })] });
		send({ type: 'pendingOverlay', open: true });
		await flush();
		await flush();
		assert.deepStrictEqual(posted.filter(m => m.type === 'pendingFiles'), [{ type: 'pendingFiles', html: `tree:${p('/work/proj/a.ts')}+1-0,${p('/work/proj/b.ts')}+0-1`, count: 2 }]);

		agentMode.active = true;
		send({ type: 'pendingOverlay', open: true });
		await flush();
		await flush();
		assert.strictEqual(posted.at(-1)!.html, `grouped:Chat s1=${p('/work/proj/a.ts')},Unknown session=${p('/work/proj/b.ts')}`);

		send({ type: 'acceptAllChanges' });
		await flush();
		assert.ok(calls.includes('acceptAll'));
		assert.deepStrictEqual(notified, ['Accepted all changes in 2 file(s).']);
	});

	test('Watch: _aiCli.openWatchFile opens a file tab in the page; its data, edits, seen and revert', async () => {
		registerAgentPageCommands();
		const file = p('/work/proj/src/a.ts');
		const pending = new Map([[file, { baseline: 'one\ntwo', writers: ['s1'] }]]);
		const disk = new Map([[file, 'one\nTWO']]);
		const { posted, send, calls, instantiation, files } = setup({ agentMode: { active: true, style: 'watch' }, pending, disk, sessions: [row('s1', { tabId: 's1', state: 'working' })] });

		// Before the page is ready the tab waits for it
		await instantiation.invokeFunction(accessor => CommandsRegistry.getCommand(OPEN_WATCH_FILE_COMMAND)!.handler(accessor, URI.file(file)));
		assert.ok(!posted.some(m => m.type === 'openFileTab'));
		(instantiation.get(IAiCliAgentPages).page as AgentPageFeatures).onReady();
		assert.deepStrictEqual(posted.filter(m => m.type === 'openFileTab'), [{ type: 'openFileTab', path: file }]);

		send({ type: 'fileTabOpen', path: file });
		await flush();
		await flush();
		const data = posted.find(m => m.type === 'fileTabData')!;
		assert.deepStrictEqual([data.label, data.pending, data.sessions, data.lockedBy, data.content, data.theme], [join('src', 'a.ts'), true, ['Chat s1'], 'Chat s1', 'one\nTWO', 'vs-dark']);
		assert.deepStrictEqual((data.diff as { hunks: unknown[]; originalContent: string; language: string }).hunks.length, 1);
		assert.deepStrictEqual((data.preview as { kind: string }).kind, 'code');

		send({ type: 'fileTabSeen', path: file });
		send({ type: 'fileTabEdit', path: file, content: 'mine' });
		send({ type: 'fileTabRevert', path: file });
		send({ type: 'fileTabClose', path: file });
		await flush();
		await flush();
		assert.deepStrictEqual(calls, [`seen ${file}`, `seen ${file}`, `revert ${file}`, `edit ${file} "mine"`, `save ${file}`]);
		assert.strictEqual(files.get(file), 'mine');
	});

	test('no Watch page: _aiCli.openWatchFile opens the file in an editor', async () => {
		registerAgentPageCommands();
		const { calls, instantiation, posted } = setup({ agentMode: { active: false, style: 'watch' } });
		await instantiation.invokeFunction(accessor => CommandsRegistry.getCommand(OPEN_WATCH_FILE_COMMAND)!.handler(accessor, p('/work/proj/x.ts')));
		assert.deepStrictEqual(calls, [`openEditor ${p('/work/proj/x.ts')}`]);
		assert.ok(!posted.some(m => m.type === 'openFileTab'));
	});

	test('aggregate diff: files, a file with its hunks, hunk and file actions', async () => {
		const a = p('/work/proj/a.ts');
		const created = p('/work/proj/new.ts');
		const pending = new Map([[a, { baseline: 'x\r\ny', writers: [] }], [created, { baseline: '', writers: [], existedBefore: false }]]);
		const disk = new Map([[a, 'x\r\nY']]);
		const { posted, send, calls } = setup({ agentMode: { active: true, style: 'review' }, pending, disk });
		send({ type: 'requestDiffPreview' });
		assert.deepStrictEqual(posted.at(-1), { type: 'diffPreviewFiles', files: [{ path: a, label: 'a.ts' }, { path: created, label: 'new.ts' }] });
		send({ type: 'requestDiffPreviewFile', path: a });
		send({ type: 'requestDiffPreviewFile', path: created });
		await flush();
		await flush();
		const [fileA, fileNew] = posted.filter(m => m.type === 'diffPreviewFile').map(m => m.file as { originalContent: string; currentContent: string; language: string; hunks: unknown[] });
		assert.deepStrictEqual([fileA.originalContent, fileA.currentContent, fileA.language, fileA.hunks.length], ['x\ny', 'x\nY', 'typescript', 1]);
		// A created file that is gone again still shows (its baseline is "did not exist")
		assert.deepStrictEqual([fileNew.originalContent, fileNew.currentContent], ['', '']);

		send({ type: 'previewAcceptHunk', path: a, newOriginal: 'x\nY', newCurrent: 'x\nY' });
		send({ type: 'previewRejectHunk', path: a, newOriginal: 'x\ny', newCurrent: 'x\ny' });
		send({ type: 'previewAcceptFile', path: a });
		send({ type: 'previewRejectFile', path: created });
		await flush();
		assert.deepStrictEqual(calls, [`acceptHunk ${a} "x\\nY"`, `rejectHunk ${a} "x\\ny"`, `accept ${a}`, `revert ${created}`]);
	});

	test('Agent mode Review: a pending file opens in the diff preview, another in the file preview', async () => {
		const a = p('/work/proj/a.md');
		const pending = new Map([[a, { baseline: '# a', writers: [] }]]);
		const disk = new Map([[a, '# b'], [p('/work/proj/readme.md'), '# hi']]);
		const { features, posted, send, pages } = setup({ agentMode: { active: true, style: 'review' }, pending, disk });
		const visible: boolean[] = [];
		store.add(pages.onDidChangePreviewVisibility(open => visible.push(open)));
		features.onReady();
		assert.ok(features.openFileInAgent(URI.file(a)));
		assert.ok(features.openFileInAgent(URI.file(p('/work/proj/readme.md'))));
		assert.deepStrictEqual(posted.filter(m => m.type.startsWith('show')), [{ type: 'showDiffPreview', path: a }, { type: 'showFilePreview', path: p('/work/proj/readme.md') }]);
		assert.deepStrictEqual(visible, [true, false]);

		send({ type: 'requestFilePreview', path: p('/work/proj/readme.md') });
		await flush();
		await flush();
		const data = posted.find(m => m.type === 'filePreviewData')!;
		assert.deepStrictEqual([data.kind, data.label, data.content, data.language], ['markdown', 'readme.md', '# hi', 'typescript']);
		assert.ok(String(data.baseUri).endsWith('/work/proj/'), String(data.baseUri));

		send({ type: 'requestFilePreview', path: p('/elsewhere/pic.svg') });
		await flush();
		assert.strictEqual(posted.at(-1)!.type, 'filePreviewError');
	});

	test('a `claude` under a page terminal\'s shell is that tab\'s session', async () => {
		const fake = new FakePtyHost(store as DisposableStore);
		fake.screens.set('s1', '');
		const storage = store.add(new TestStorageService());
		const tabs = store.add(createTabs(fake, storage));
		tabs.createTerminal(80, 24);
		await flush();
		await flush();
		assert.strictEqual(tabs.tabs()[0].pid, 1);

		const monitor = store.add(new AiCliSessionMonitor({
			tabs: () => tabs.tabs().map(tab => ({ id: tab.id, title: tab.title, kind: 'terminal' as const })),
			activeId: undefined,
			roots: [],
			home: undefined,
		}));
		const instantiation = store.add(new TestInstantiationService());
		instantiation.stub(IAiCliAgentTabs, tabs);
		instantiation.stub(ITerminalService, { instances: [], onDidDisposeInstance: Event.None, onAnyInstanceProcessIdReady: Event.None } as unknown as ITerminalService);
		instantiation.stub(IAiCliDiffService, {} as IAiCliDiffService);
		instantiation.stub(IWorkspaceContextService, new TestContextService(testWorkspace(URI.file('/work/proj'))));
		const terminals = store.add(instantiation.createInstance(AiCliClaudeTerminals, monitor));
		const onUpdate = store.add(new Emitter<IClaudeProcessUpdate>());
		const host = { setClaudeProcessRoots: async () => { }, onClaudeProcessUpdate: onUpdate.event } as unknown as IAiCliHost;
		store.add(terminals.attach(host));
		onUpdate.fire({ sessions: [{ pid: 9, sessionId: 'conv1', cwd: '/work/proj', status: 'busy', rootPid: 1 }, { pid: 10, sessionId: 'conv2', cwd: '/work/proj', rootPid: 77 }], entries: [] });
		assert.deepStrictEqual(monitor.rows().map(r => [r.key, r.tabId, r.kind, r.state]), [['s1', 's1', 'terminal', 'working']]);
		assert.strictEqual(terminals.sessionIdOf('s1'), 'conv1');

		tabs.close('s1');
		assert.deepStrictEqual(monitor.rows().map(r => r.key), []);
		await flush();
	});
});
