/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { TestConfigurationService } from '../../../../../platform/configuration/test/common/testConfigurationService.js';
import { IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { TestInstantiationService } from '../../../../../platform/instantiation/test/common/instantiationServiceMock.js';
import { MockContextKeyService } from '../../../../../platform/keybinding/test/common/mockKeybindingService.js';
import { ILogService, NullLogService } from '../../../../../platform/log/common/log.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { TestNotificationService } from '../../../../../platform/notification/test/common/testNotificationService.js';
import { IOpenerService } from '../../../../../platform/opener/common/opener.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { IThemeService } from '../../../../../platform/theme/common/themeService.js';
import { TestThemeService } from '../../../../../platform/theme/test/common/testThemeService.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { testWorkspace } from '../../../../../platform/workspace/test/common/testWorkspace.js';
import { EditorInput } from '../../../../common/editor/editorInput.js';
import { IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { IPathService } from '../../../../services/path/common/pathService.js';
import { TestContextService, TestStorageService } from '../../../../test/common/workbenchTestServices.js';
import { IOverlayWebview, IWebviewService, WebviewInitInfo, WebviewMessageReceivedEvent } from '../../../webview/browser/webview.js';
import { WebviewInput } from '../../../webviewPanel/browser/webviewEditorInput.js';
import { IWebviewWorkbenchService } from '../../../webviewPanel/browser/webviewWorkbenchService.js';
import { IAiCliHostService } from '../../common/aiCliHostService.js';
import { AGENT_TABS_KEY, AGENT_TABS_MIGRATED_KEY, AiCliChatTabsMigration, planChatTabsMigration } from '../../browser/claudeUi/chatTabsMigration.js';
import { chatTabStates, chatTabStatusClasses } from '../../browser/claudeUi/chatTabStatus.js';
import { resolveChatAppearance } from '../../browser/claudeUi/chatWebview.js';
import { AiCliClaudeChats, CLAUDE_CHAT_VIEW_TYPE, IAiCliClaudeChats, IClaudeChatStart } from '../../browser/claudeUi/claudeChats.js';
import { AiCliOmpTabs, IAiCliOmpTabs, IOmpTabStart, OMP_VIEW_TYPE } from '../../browser/omp/ompTabs.js';
import { ISessionRow } from '../../browser/sessions/sessionMonitor.js';
import { FakeAiCliHost } from './fakeAiCliHost.js';

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

type WebviewResolver = Parameters<IWebviewWorkbenchService['registerResolver']>[0];

/** An overlay webview recording what the editor does with it */
class FakeWebview {
	html = '';
	state: string | undefined;
	title: string | undefined;
	readonly posted: unknown[] = [];
	/** The Claude UI look posted to the page (kept apart from the chat's messages) */
	readonly appearances: unknown[] = [];
	readonly onMessageEmitter = new Emitter<WebviewMessageReceivedEvent>();
	readonly onMessage = this.onMessageEmitter.event;
	constructor(readonly init: WebviewInitInfo | undefined) { }
	setHtml(html: string): void { this.html = html; }
	setTitle(title: string): void { this.title = title; }
	async postMessage(message: unknown): Promise<boolean> {
		if ((message as { type?: string }).type === 'appearance') {
			this.appearances.push(message);
		} else {
			this.posted.push(message);
		}
		return true;
	}
	dispose(): void { this.onMessageEmitter.dispose(); }
	/** A message of the page */
	send(message: unknown): void { this.onMessageEmitter.fire({ message, transfer: undefined }); }
	/** The bootstrap the page got */
	boot(): Record<string, unknown> {
		const match = /window\.__AI_CLI_CHAT_EDITOR__ = (.*);/.exec(this.html);
		return match ? JSON.parse(match[1]) : {};
	}
}

/** The editors of the window (one group): the editor service as the chat services use it */
class FakeEditors {
	readonly editors: EditorInput[] = [];
	activeEditor: EditorInput | undefined;
	readonly opened: { input: EditorInput; inactive: boolean; preserveFocus: boolean; group: unknown }[] = [];
	private readonly activeChange: Emitter<void>;
	private readonly closeEmitter: Emitter<void>;
	readonly onDidActiveEditorChange: Event<void>;
	readonly onDidCloseEditor: Event<void>;

	constructor(private readonly store: DisposableStore) {
		this.activeChange = store.add(new Emitter<void>());
		this.closeEmitter = store.add(new Emitter<void>());
		this.onDidActiveEditorChange = this.activeChange.event;
		this.onDidCloseEditor = this.closeEmitter.event;
	}

	get service(): IEditorService {
		return this as unknown as IEditorService;
	}

	async openEditor(input: EditorInput, options?: { inactive?: boolean; preserveFocus?: boolean }, group?: unknown): Promise<undefined> {
		this.opened.push({ input, inactive: !!options?.inactive, preserveFocus: !!options?.preserveFocus, group });
		if (!this.editors.includes(input)) {
			this.add(input);
		}
		if (!options?.inactive) {
			this.activeEditor = input;
			this.activeChange.fire();
		}
		return undefined;
	}

	findEditors(input: EditorInput) {
		return [{ editor: input, groupId: 1 }];
	}

	async closeEditors(editors: { editor: EditorInput }[]): Promise<boolean> {
		for (const { editor } of editors) {
			this.close(editor);
		}
		return true;
	}

	add(input: EditorInput): void {
		this.editors.push(input);
		this.store.add(input);
	}

	close(input: EditorInput): void {
		this.editors.splice(this.editors.indexOf(input), 1);
		if (this.activeEditor === input) {
			this.activeEditor = undefined;
		}
		input.dispose();
		this.closeEmitter.fire();
	}
}

suite('AiCli Claude UI and OMP editors', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	function setup() {
		const disposables = store as DisposableStore;
		const host = new FakeAiCliHost(disposables);
		const editors = new FakeEditors(disposables);
		const instantiation = disposables.add(new TestInstantiationService());
		const resolvers: WebviewResolver[] = [];
		const revealed: string[] = [];
		const webviews: FakeWebview[] = [];
		instantiation.stub(IThemeService, new TestThemeService());
		instantiation.stub(IAiCliHostService, host.service);
		instantiation.stub(ILogService, new NullLogService());
		instantiation.stub(IStorageService, disposables.add(new TestStorageService()));
		instantiation.stub(IConfigurationService, new TestConfigurationService({ aiCli: { omp: { cliPath: '' } } }));
		instantiation.stub(IWorkspaceContextService, new TestContextService(testWorkspace(URI.file('/work/proj'))));
		instantiation.stub(IPathService, { resolvedUserHome: URI.file('/home/u') } as unknown as IPathService);
		instantiation.stub(INotificationService, new TestNotificationService());
		instantiation.stub(IOpenerService, {} as IOpenerService);
		instantiation.stub(IContextKeyService, disposables.add(new MockContextKeyService()));
		instantiation.stub(IEditorService, editors.service);
		instantiation.stub(IEditorGroupsService, { getGroup: (id: number) => id === 7 ? {} : undefined } as unknown as IEditorGroupsService);
		instantiation.stub(IWebviewService, {
			createWebviewOverlay: (init: WebviewInitInfo) => {
				const webview = new FakeWebview(init);
				webviews.push(webview);
				return webview as unknown as IOverlayWebview;
			},
		} as unknown as IWebviewService);
		instantiation.stub(IWebviewWorkbenchService, {
			registerResolver: (resolver: WebviewResolver) => {
				resolvers.push(resolver);
				return { dispose: () => resolvers.splice(resolvers.indexOf(resolver), 1) };
			},
			revealWebview: (input: WebviewInput, _group: unknown, preserveFocus: boolean) => revealed.push(`${input.getName()} ${preserveFocus}`),
		} as unknown as IWebviewWorkbenchService);
		/** An editor restored with the window, not resolved yet */
		const restored = (viewType: string, state: object) => {
			const webview = new FakeWebview(undefined);
			webview.state = JSON.stringify(state);
			const input = instantiation.createInstance(WebviewInput, { viewType, name: 'restored', providedId: undefined, iconPath: undefined }, webview as unknown as IOverlayWebview);
			editors.add(input);
			return { input, webview };
		};
		const resolve = async (input: WebviewInput) => {
			const resolver = resolvers.find(r => r.canResolve(input));
			await resolver!.resolveWebview(input, { isCancellationRequested: false, onCancellationRequested: Event.None });
		};
		return { host, editors, instantiation, webviews, revealed, restored, resolve };
	}

	test('a Claude UI tab: an editor whose page talks to the chat backend, its state kept in the webview', async () => {
		const { host, editors, instantiation, webviews } = setup();
		const chats = store.add(instantiation.createInstance(AiCliClaudeChats));
		chats.open({ groupId: 7 });
		const [webview] = webviews;
		const input = editors.opened[0].input as WebviewInput;
		assert.strictEqual(input.viewType, CLAUDE_CHAT_VIEW_TYPE);
		assert.strictEqual(editors.opened[0].group, 7);
		const icon = input.getIcon();
		assert.ok(URI.isUri(icon) && icon.path.endsWith('/claudeUi/media/claude.svg'));
		const id = JSON.parse(webview.state!).id;
		assert.deepStrictEqual(webview.boot(), { id, page: 'chat', appearance: null });
		assert.strictEqual(chats.activeChatId, id);
		assert.deepStrictEqual(chats.chats(), [{ id, title: 'Claude Code', parentId: undefined, userTitle: false }]);

		webview.send({ type: 'frame', message: { type: 'init' } });
		await flush();
		assert.deepStrictEqual(host.calls.filter(c => c.startsWith('claude')), [`claude ${id} {"type":"init"}`]);
		assert.strictEqual(await chats.load(id), true);

		host.onClaudeUiMessage.fire({ tabId: id, payload: { type: 'from-extension', message: { type: 'io_message', message: { session_id: 'conv-1' } } } });
		host.onClaudeUiMessage.fire({ tabId: 'other', payload: 'lost' });
		const titles = () => webview.posted.map(message => (message as { payload: { type: string; title?: string } }).payload).filter(payload => payload.type === 'tab_title').map(payload => payload.title);
		assert.deepStrictEqual(webview.posted.filter(message => (message as { payload: { type: string } }).payload.type !== 'tab_title'), [{ type: 'post', payload: { type: 'from-extension', message: { type: 'io_message', message: { session_id: 'conv-1' } } } }]);
		assert.strictEqual(JSON.parse(webview.state!).resume, 'conv-1');

		// Titles: the chat's own, then the user's, which later automatic ones leave
		host.onClaudeUiTabRequest.fire({ kind: 'rename', tabId: id, title: 'Fix tests' });
		assert.strictEqual(input.getName(), 'Fix tests');
		assert.strictEqual(titles().at(-1), 'Fix tests');
		chats.rename(id, 'Mine');
		chats.rename(id, 'Later', true);
		assert.deepStrictEqual(JSON.parse(webview.state!), { id, resume: 'conv-1', title: 'Mine', userTitle: true });
		// The page shows the title kept, also after one of its own was refused
		assert.deepStrictEqual(titles().slice(-2), ['Mine', 'Mine']);

		// A sub session opens in the background, in its parent's group
		host.onClaudeUiTabRequest.fire({ kind: 'new', tabId: id, newTabId: 'sub-1', parentId: id, title: 'Docs', initialPrompt: 'write' });
		await flush();
		assert.deepStrictEqual(editors.opened.map(o => o.preserveFocus), [false, true]);
		assert.deepStrictEqual(webviews[1].boot(), { id: 'sub-1', page: 'chat', prompt: 'write', appearance: null });
		assert.deepStrictEqual(chats.chats().find(c => c.id === 'sub-1'), { id: 'sub-1', title: '\u21b3 Docs', parentId: id, userTitle: false });
		// Requests of chats it does not have are the Agent page's
		host.onClaudeUiTabRequest.fire({ kind: 'new', tabId: 's1', title: 'page' });
		assert.strictEqual(chats.chats().length, 2);

		editors.close(input);
		await flush();
		assert.ok(host.calls.includes(`release ${id}`));
		assert.deepStrictEqual(chats.chats(), [{ id: 'sub-1', title: '\u21b3 Docs', parentId: undefined, userTitle: false }]);
	});

	test('sub sessions started together are shown one after the other: one hidden before it started would never run', async () => {
		const { host, editors, instantiation, webviews } = setup();
		const chats = store.add(instantiation.createInstance(AiCliClaudeChats));
		chats.open({ id: 'parent' });
		webviews[0].send({ type: 'frame', message: { type: 'init' } });
		await flush();
		for (const newTabId of ['sub-1', 'sub-2']) {
			host.onClaudeUiTabRequest.fire({ kind: 'new', tabId: 'parent', newTabId, parentId: 'parent', title: newTabId, initialPrompt: 'go' });
		}
		await flush();
		const opened = () => editors.opened.map(({ input }) => (input as WebviewInput).getName());
		assert.deepStrictEqual(opened(), ['Claude Code', '\u21b3 sub-1']);
		webviews[1].send({ type: 'frame', message: { type: 'init' } });
		await flush();
		assert.deepStrictEqual(opened(), ['Claude Code', '\u21b3 sub-1', '\u21b3 sub-2']);
		// The chat names itself after its first message: not one its parent named
		host.onClaudeUiTabRequest.fire({ kind: 'rename', tabId: 'sub-1', title: 'go' });
		assert.strictEqual(opened()[1], '\u21b3 sub-1');
		chats.rename('sub-1', 'Mine');
		assert.strictEqual(opened()[1], 'Mine');
		webviews[2].send({ type: 'frame', message: { type: 'init' } });
		await flush();
	});

	test('a restored Claude UI tab is listed before it is shown, and reopens its conversation', async () => {
		const { host, instantiation, revealed, restored, resolve } = setup();
		const chats = store.add(instantiation.createInstance(AiCliClaudeChats));
		const { input, webview } = restored(CLAUDE_CHAT_VIEW_TYPE, { id: 'c1', resume: 'conv-1', title: 'Fix tests', userTitle: true });
		const fork = restored(CLAUDE_CHAT_VIEW_TYPE, { id: 'c2', forkOf: 'conv-0', title: 'Copy', parentId: 'c1' });
		restored(CLAUDE_CHAT_VIEW_TYPE, { broken: true });
		assert.deepStrictEqual(chats.chats(), [
			{ id: 'c1', title: 'Fix tests', parentId: undefined, userTitle: true },
			{ id: 'c2', title: 'Copy', parentId: 'c1', userTitle: false },
		]);
		// Renaming one not shown yet changes what it saved
		chats.rename('c2', 'Copy 2');
		assert.strictEqual(JSON.parse(fork.webview.state!).title, 'Copy 2');

		// A link sends to it: it is shown (without the focus) and waited for
		const loaded = chats.load('c1');
		assert.deepStrictEqual(revealed, ['restored true']);
		await resolve(input);
		assert.deepStrictEqual(webview.boot(), { id: 'c1', page: 'chat', resume: 'conv-1', resumeTitle: 'Fix tests', appearance: null });
		assert.strictEqual(input.getName(), 'Fix tests');
		webview.send({ type: 'frame', message: { type: 'init' } });
		assert.strictEqual(await loaded, true);

		// Another conversation resumed in the chat is its own at once; a copy of one is not
		assert.strictEqual(chats.conversationOf('c1'), 'conv-1');
		webview.send({ type: 'frame', message: { type: 'launch_claude', channelId: 'a', resume: 'conv-2' } });
		webview.send({ type: 'frame', message: { type: 'launch_claude', channelId: 'b', resume: 'conv-3', forkSession: true } });
		assert.strictEqual(chats.conversationOf('c1'), 'conv-2');
		assert.strictEqual(chats.conversationOf('c2'), undefined);

		await resolve(fork.input);
		assert.deepStrictEqual(fork.webview.boot(), { id: 'c2', page: 'chat', resume: 'conv-0', fork: true, appearance: null });
		await flush();
		assert.ok(host.calls.includes('update c1 Fix tests undefined'));
		assert.ok(host.calls.includes('update c2 Copy 2 c1'));

		// A copy stays one until something is said in it: its new conversation is not on disk before
		webview.send({ type: 'frame', message: { type: 'init' } });
		await flush();
		const say = (type: string) => host.onClaudeUiMessage.fire({ tabId: 'c2', payload: { type: 'from-extension', message: { type: 'io_message', message: { type, session_id: 'conv-4' } } } });
		say('system');
		assert.strictEqual(JSON.parse(fork.webview.state!).forkOf, 'conv-0');
		assert.strictEqual(chats.conversationOf('c2'), undefined);
		say('assistant');
		assert.strictEqual(JSON.parse(fork.webview.state!).forkOf, undefined);
		assert.strictEqual(chats.conversationOf('c2'), 'conv-4');
	});

	test('an OMP tab: omp starts once the page is sized, its title and session are kept', async () => {
		const { host, editors, instantiation, webviews, restored, resolve } = setup();
		const omps = store.add(instantiation.createInstance(AiCliOmpTabs));
		omps.open({ resume: 'omp-1' });
		const [webview] = webviews;
		const input = editors.opened[0].input as WebviewInput;
		const id = JSON.parse(webview.state!).id;
		assert.strictEqual(input.viewType, OMP_VIEW_TYPE);
		assert.deepStrictEqual(webview.boot(), { id, page: 'omp', appearance: null });
		assert.strictEqual(omps.activeId, id);

		webview.send({ type: 'frame', message: { type: 'hello' } });
		webview.send({ type: 'resize', cols: 120, rows: 40 });
		webview.send({ type: 'resize', cols: 100, rows: 40 });
		webview.send({ type: 'frame', message: { type: 'input', data: 'hi' } });
		webview.send({ type: 'frame', message: { type: 'pasteClipboard' } });
		await flush();
		assert.deepStrictEqual(host.calls.filter(c => /omp/i.test(c)), [`startOmp ${id} 120x40 omp-1`, `omp ${id} resize`, `omp ${id} input`, `omp ${id} pasteClipboard`]);

		host.onOmpEvent.fire({ id, kind: 'tsp', msg: { t: 'exit', code: 0 } });
		assert.deepStrictEqual(webview.posted, [{ type: 'post', payload: { type: 'omp', msg: { t: 'exit', code: 0 } } }]);
		host.onOmpEvent.fire({ id, kind: 'title', title: 'refactor' });
		host.onOmpEvent.fire({ id, kind: 'session', sessionId: 'omp-2' });
		assert.strictEqual(input.getName(), 'OMP: refactor');
		assert.deepStrictEqual(JSON.parse(webview.state!), { id, resume: 'omp-2', ompTitle: 'refactor' });
		omps.rename(id, 'Mine');
		assert.deepStrictEqual(omps.tabs(), [{ id, title: 'Mine', userTitle: true }]);

		editors.close(input);
		await flush();
		assert.strictEqual(host.calls.at(-1), `closeOmp ${id}`);

		// Restored with the window: omp opens the session again
		const old = restored(OMP_VIEW_TYPE, { id: 'o1', resume: 'omp-3', ompTitle: 'docs' });
		assert.deepStrictEqual(omps.tabs(), [{ id: 'o1', title: 'OMP: docs', userTitle: false }]);
		await resolve(old.input);
		old.webview.send({ type: 'resize', cols: 90, rows: 30 });
		await flush();
		assert.strictEqual(host.calls.at(-1), 'startOmp o1 90x30 omp-3');
	});

	test('the Agent page\'s saved chat tabs become editors, once', async () => {
		let next = 0;
		const raw = JSON.stringify({
			v: 1, activeId: 's2',
			tabs: [
				{ id: 's3', kind: 'claude', title: '\u21b3 Docs', parentId: 's2' },
				{ id: 's2', kind: 'claude', title: 'Fix tests', resume: 'conv-1', userTitle: 'Mine' },
				{ id: 's4', kind: 'claude', title: 'Claude Code', forkOf: 'conv-0' },
				{ id: 's5', kind: 'ompv', title: 'OMP: refactor', resume: 'omp-1' },
				{ id: 's6', kind: 'ompv', title: 'OMP', userTitle: 'Named' },
				null,
			],
			layout: { type: 'group', tabs: ['s2'] },
		});
		const plan = planChatTabsMigration(raw, () => `n${++next}`);
		assert.deepStrictEqual(plan, [
			{ kind: 'claude', start: { id: 'n2', resume: 'conv-1', fork: undefined, title: 'Mine', userTitle: true, parentId: undefined } },
			{ kind: 'claude', start: { id: 'n3', resume: 'conv-0', fork: true, title: 'Claude Code', userTitle: undefined, parentId: undefined } },
			{ kind: 'claude', start: { id: 'n1', resume: undefined, fork: undefined, title: '\u21b3 Docs', userTitle: undefined, parentId: 'n2' } },
			{ kind: 'omp', start: { resume: 'omp-1', title: 'refactor', userTitle: undefined } },
			{ kind: 'omp', start: { resume: undefined, title: 'Named', userTitle: true } },
		]);
		assert.deepStrictEqual(planChatTabsMigration('{broken'), []);
		assert.deepStrictEqual(planChatTabsMigration(undefined), []);

		const { instantiation } = setup();
		const storage = instantiation.get(IStorageService);
		storage.store(AGENT_TABS_KEY, raw, StorageScope.WORKSPACE, StorageTarget.MACHINE);
		const opened: string[] = [];
		instantiation.stub(IAiCliClaudeChats, { open: (start: IClaudeChatStart) => opened.push(`claude ${start.title} ${start.inactive}`) } as unknown as IAiCliClaudeChats);
		instantiation.stub(IAiCliOmpTabs, { open: (start: IOmpTabStart) => opened.push(`omp ${start.title} ${start.inactive}`) } as unknown as IAiCliOmpTabs);
		store.add(instantiation.createInstance(AiCliChatTabsMigration));
		assert.deepStrictEqual(opened, ['claude Mine true', 'claude Claude Code true', 'claude \u21b3 Docs true', 'omp refactor true', 'omp Named true']);
		assert.strictEqual(storage.get(AGENT_TABS_KEY, StorageScope.WORKSPACE), undefined);
		assert.strictEqual(storage.getBoolean(AGENT_TABS_MIGRATED_KEY, StorageScope.WORKSPACE), true);
		// Saved again by an older version: not opened twice
		storage.store(AGENT_TABS_KEY, raw, StorageScope.WORKSPACE, StorageTarget.MACHINE);
		store.add(instantiation.createInstance(AiCliChatTabsMigration));
		assert.strictEqual(opened.length, 5);
	});

	test('tab status classes and the Claude UI look', () => {
		const row = (key: string, kind: ISessionRow['kind'], state: ISessionRow['state'], tabId?: string): ISessionRow => ({ key, tabId, kind, label: key, state, since: 0, activity: '', subagents: [], history: [] });
		const states = chatTabStates([row('c1', 'claude', 'working'), row('o1', 'omp', 'needs', 'o1'), row('terminal:1', 'terminal', 'idle')]);
		assert.deepStrictEqual([...states], [['c1', 'working'], ['o1', 'needs']]);
		assert.deepStrictEqual(chatTabStatusClasses('doneUnseen'), ['aicli-tab-status', 'aicli-tab-status-doneUnseen']);
		assert.deepStrictEqual(chatTabStatusClasses(undefined), []);

		const themes = [{ id: 'dracula', group: 'dark' as const, colors: { background: '#282a36', foreground: '#f8f8f2', blue: '#bd93f9', brightBlue: '#d6acff', green: '#50fa7b', red: '#ff5555', yellow: '#f1fa8c', magenta: '#ff79c6', brightYellow: '#ffffa5' } }];
		const base = { fontSize: 21, fontFamily: 'Inter', codeFontFamily: 'Fira Code', lineHeight: 24, rowGap: 10, columnMaxWidth: 0 };
		assert.deepStrictEqual(resolveChatAppearance({ ...base, themePreset: 'vscode' }, themes), { zoom: 1.5, fontFamily: 'Inter', codeFontFamily: 'Fira Code', lineHeight: 24, rowGap: 10, columnMaxWidth: 0, colors: null });
		assert.deepStrictEqual(resolveChatAppearance({ ...base, themePreset: 'dracula' }, themes).colors, { kind: 'dark', background: '#282a36', foreground: '#f8f8f2', accent: '#d6acff', green: '#50fa7b', red: '#ff5555', yellow: '#f1fa8c', blue: '#bd93f9', purple: '#ff79c6', orange: '#ffffa5' });
		assert.deepStrictEqual(resolveChatAppearance({ ...base, themePreset: 'custom', customColors: { background: '#ffffff', foreground: '#000000', accent: '#0000ff' } }, themes).colors, { kind: 'light', background: '#ffffff', foreground: '#000000', accent: '#0000ff' });
	});
});
