/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { Emitter } from '../../../../../base/common/event.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import { testWorkspace } from '../../../../../platform/workspace/test/common/testWorkspace.js';
import { IAiCliClaudeUiMessage, IAiCliClaudeUiTabRequest, IAiCliHost } from '../../../../../platform/aiCli/common/aiCliHost.js';
import { IAiCliOmpEvent, IAiCliOmpStart } from '../../../../../platform/aiCli/common/omp.js';
import { IAiCliPtyEvent, IAiCliPtySnapshot, IAiCliPtyStart } from '../../../../../platform/aiCli/common/pty.js';
import { TestConfigurationService } from '../../../../../platform/configuration/test/common/testConfigurationService.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { TestThemeService } from '../../../../../platform/theme/test/common/testThemeService.js';
import { IPathService } from '../../../../services/path/common/pathService.js';
import { TestContextService, TestStorageService } from '../../../../test/common/workbenchTestServices.js';
import { ITerminalProfileResolverService } from '../../../terminal/common/terminal.js';
import { IAiCliHostService } from '../../common/aiCliHostService.js';
import { AGENT_TABS_KEY, AiCliAgentTabs } from '../../browser/agentPage/agentTabs.js';

/** The pty half of the AI CLI host, recording what the tabs ask */
export class FakePtyHost {
	readonly calls: string[] = [];
	readonly started: IAiCliPtyStart[] = [];
	readonly screens = new Map<string, string>();
	readonly onPtyEvent: Emitter<IAiCliPtyEvent>;
	readonly onRestart: Emitter<void>;
	readonly onClaudeUiMessage: Emitter<IAiCliClaudeUiMessage>;
	readonly onClaudeUiTabRequest: Emitter<IAiCliClaudeUiTabRequest>;
	readonly onOmpEvent: Emitter<IAiCliOmpEvent>;

	constructor(store: DisposableStore) {
		this.onPtyEvent = store.add(new Emitter<IAiCliPtyEvent>());
		this.onRestart = store.add(new Emitter<void>());
		this.onClaudeUiMessage = store.add(new Emitter<IAiCliClaudeUiMessage>());
		this.onClaudeUiTabRequest = store.add(new Emitter<IAiCliClaudeUiTabRequest>());
		this.onOmpEvent = store.add(new Emitter<IAiCliOmpEvent>());
	}

	readonly host = {
		onPtyEvent: (listener: (e: IAiCliPtyEvent) => void) => this.onPtyEvent.event(listener),
		createPty: async (start: IAiCliPtyStart) => { this.started.push(start); this.calls.push(`create ${start.id}`); },
		writePty: async (id: string, data: string) => { this.calls.push(`write ${id} ${JSON.stringify(data)}`); },
		resizePty: async (id: string, cols: number, rows: number) => { this.calls.push(`resize ${id} ${cols}x${rows}`); },
		restartPty: async (id: string) => { this.calls.push(`restart ${id}`); },
		closePty: async (id: string) => { this.calls.push(`close ${id}`); },
		onClaudeUiMessage: (listener: (e: IAiCliClaudeUiMessage) => void) => this.onClaudeUiMessage.event(listener),
		onClaudeUiTabRequest: (listener: (e: IAiCliClaudeUiTabRequest) => void) => this.onClaudeUiTabRequest.event(listener),
		onOmpEvent: (listener: (e: IAiCliOmpEvent) => void) => this.onOmpEvent.event(listener),
		sendClaudeUiMessage: async (id: string, message: unknown) => { this.calls.push(`claude ${id} ${JSON.stringify(message)}`); },
		releaseClaudeUiTab: async (id: string) => { this.calls.push(`release ${id}`); },
		updateClaudeUiTab: async (id: string, info: { title?: string; parentId?: string }) => { this.calls.push(`update ${id} ${info.title} ${info.parentId}`); },
		startOmp: async (start: IAiCliOmpStart) => { this.calls.push(`startOmp ${start.id} ${start.cols}x${start.rows} ${start.resume}`); },
		sendOmpMessage: async (id: string, message: { type: string }) => { this.calls.push(`omp ${id} ${message.type}`); },
		closeOmp: async (id: string) => { this.calls.push(`closeOmp ${id}`); },
		setOmpDark: async () => { },
		snapshotPtys: async (ids?: readonly string[]): Promise<IAiCliPtySnapshot[]> => [...this.screens].filter(([id]) => !ids || ids.includes(id)).map(([id, serialized]) => ({ id, serialized, cols: 80, rows: 24, exited: false, exitCode: 0, title: `title of ${id}`, pid: 1 })),
	} as unknown as IAiCliHost;

	readonly service: IAiCliHostService = {
		_serviceBrand: undefined,
		onDidRestart: listener => this.onRestart.event(listener),
		host: async () => this.host,
		ping: async () => ({ pid: 1, path: undefined }),
	};
}

export const fakeProfileResolver = { getDefaultShell: async () => '/usr/bin/zsh' } as unknown as ITerminalProfileResolverService;

/** A tab store on the fake host; `storage` holds what it keeps across reloads */
export function createTabs(fake: FakePtyHost, storage: IStorageService, folder = URI.file('/work/proj')): AiCliAgentTabs {
	const workspace = new TestContextService(testWorkspace(folder));
	const configuration = new TestConfigurationService({ aiCli: { omp: { cliPath: '' } } });
	const pathService = { resolvedUserHome: URI.file('/home/u') } as unknown as IPathService;
	return new AiCliAgentTabs(fake.service, workspace, fakeProfileResolver, new NullLogService(), storage, configuration, new TestThemeService(), pathService);
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

suite('AiCli agent tabs', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	function setup() {
		const fake = new FakePtyHost(store as DisposableStore);
		const storage = store.add(new TestStorageService());
		const tabs = store.add(createTabs(fake, storage));
		const events: string[] = [];
		store.add(tabs.onCreated(e => events.push(`created ${e.id} ${e.kind} ${e.title}`)));
		store.add(tabs.onClosed(id => events.push(`closed ${id}`)));
		store.add(tabs.onData(e => events.push(`data ${e.id} ${e.data}`)));
		store.add(tabs.onExit(e => events.push(`exit ${e.id} ${e.code}`)));
		store.add(tabs.onTitle(e => events.push(`title ${e.id} ${e.title} ${e.user}`)));
		return { fake, tabs, events, storage };
	}

	test('a terminal runs in the host; output, exit and restart go through its id', async () => {
		const { fake, tabs, events } = setup();
		const id = tabs.createTerminal(100, 30, 'claude');
		assert.strictEqual(id, 's1');
		assert.strictEqual(tabs.activeId, 's1');
		await flush();
		assert.deepStrictEqual(fake.started, [{ id: 's1', cwd: URI.file('/work/proj').fsPath, cols: 100, rows: 30, shell: '/usr/bin/zsh' }]);
		// The agent's command is typed once the shell started
		assert.deepStrictEqual(fake.calls, ['create s1', 'write s1 "claude\\r"']);

		tabs.write('s1', 'ls\r');
		tabs.resize('s1', 90, 20);
		fake.onPtyEvent.fire({ type: 'data', id: 's1', data: 'a.ts' });
		fake.onPtyEvent.fire({ type: 'data', id: 'other', data: 'ignored' });
		fake.onPtyEvent.fire({ type: 'exit', id: 's1', code: 2 });
		await flush();
		assert.deepStrictEqual(fake.calls.slice(2), ['write s1 "ls\\r"', 'resize s1 90x20']);
		assert.deepStrictEqual(tabs.tabs(), [{ id: 's1', kind: 'terminal', title: 'zsh', exited: true, pid: undefined, claudeSessionId: undefined, parentId: undefined, userTitle: false }]);

		fake.screens.set('s1', 'old');
		tabs.restart('s1');
		await flush();
		await flush();
		assert.strictEqual(fake.calls.at(-1), 'restart s1');
		assert.deepStrictEqual(events, ['created s1 terminal bash', 'title s1 zsh ', 'data s1 a.ts', 'exit s1 2']);
	});

	test('closing the last tab opens a new terminal; rename and snapshot', async () => {
		const { fake, tabs, events } = setup();
		tabs.createTerminal(80, 24);
		tabs.createTerminal(80, 24);
		await flush();
		tabs.rename('s2', ' Build ');
		assert.strictEqual(tabs.titleOf('s2'), 'Build');
		fake.screens.set('s1', 'screen 1');
		fake.screens.set('s2', 'screen 2');
		fake.onPtyEvent.fire({ type: 'title', id: 's1', data: '', title: '~/proj' } as unknown as IAiCliPtyEvent);
		const snap = await tabs.snapshot();
		assert.deepStrictEqual(snap.map(s => [s.id, s.kind, s.serialized, s.rawTitle, s.userTitle]), [
			['s1', 'terminal', 'screen 1', 'title of s1', undefined],
			['s2', 'terminal', 'screen 2', 'title of s2', 'Build'],
		]);

		tabs.close('s1');
		tabs.close('s2');
		await flush();
		assert.deepStrictEqual(tabs.tabs().map(t => t.id), ['s3']);
		assert.ok(fake.calls.includes('close s1') && fake.calls.includes('close s2'));
		assert.deepStrictEqual(events.filter(e => e.startsWith('closed') || e.startsWith('created')), ['created s1 terminal bash', 'created s2 terminal bash', 'closed s1', 'closed s2', 'created s3 terminal zsh']);
	});

	test('a restarted host: running terminals show as exited, and restart creates them again', async () => {
		const { fake, tabs, events } = setup();
		tabs.createTerminal(80, 24);
		await flush();
		fake.onRestart.fire();
		assert.deepStrictEqual(events.at(-1), 'exit s1 -1');
		tabs.restart('s1');
		await flush();
		await flush();
		assert.deepStrictEqual(fake.calls.at(-1), 'create s1');
	});

	test('Claude UI tabs: messages both ways, the conversation kept, sub sessions', async () => {
		const { fake, tabs, events } = setup();
		const payloads: string[] = [];
		const ready: string[] = [];
		store.add(tabs.onClaudeUi(e => payloads.push(`${e.id} ${JSON.stringify(e.payload)}`)));
		store.add(tabs.onClaudeReady(id => ready.push(id)));
		const id = tabs.createClaude();
		assert.strictEqual(tabs.activeId, id);
		tabs.sendClaudeUi(id, { type: 'init' });
		tabs.sendClaudeUi(id, { type: 'more' });
		await flush();
		assert.deepStrictEqual(ready, [id]);
		assert.ok(tabs.isClaudeReady(id));
		assert.deepStrictEqual(fake.calls.filter(c => c.startsWith('claude')), [`claude ${id} {"type":"init"}`, `claude ${id} {"type":"more"}`]);

		fake.onClaudeUiMessage.fire({ tabId: id, payload: { type: 'from-extension', message: { type: 'io_message', message: { session_id: 'conv-1' } } } });
		fake.onClaudeUiMessage.fire({ tabId: undefined, payload: 'all' });
		fake.onClaudeUiMessage.fire({ tabId: 'nope', payload: 'lost' });
		assert.deepStrictEqual(payloads.map(p => p.split(' ')[0]), [id, 'undefined']);
		assert.strictEqual(tabs.tabs().find(t => t.id === id)?.claudeSessionId, 'conv-1');

		// A sub session opens in the background, after the chat that started it
		fake.onClaudeUiTabRequest.fire({ kind: 'new', tabId: id, newTabId: 'sub-1', parentId: id, title: 'Docs', initialPrompt: 'write' });
		assert.strictEqual(tabs.activeId, id);
		assert.deepStrictEqual(tabs.tabs().find(t => t.id === 'sub-1'), { id: 'sub-1', kind: 'claude', title: '\u21b3 Docs', exited: false, pid: undefined, claudeSessionId: undefined, parentId: id, userTitle: false });
		fake.onClaudeUiTabRequest.fire({ kind: 'rename', tabId: id, title: 'Fix tests' });
		tabs.rename(id, 'Mine');
		tabs.setAutoTitle(id, 'Later');
		assert.strictEqual(tabs.titleOf(id), 'Mine');
		fake.onClaudeUiTabRequest.fire({ kind: 'focus', tabId: 'sub-1' });
		assert.strictEqual(tabs.activeId, 'sub-1');

		tabs.close(id);
		await flush();
		assert.ok(fake.calls.includes(`release ${id}`));
		assert.strictEqual(tabs.tabs().find(t => t.id === 'sub-1')?.parentId, undefined);
		assert.ok(events.includes(`created sub-1 claude \u21b3 Docs`));
	});

	test('OMP tabs: omp starts once the page is sized, and again on a rebuilt page', async () => {
		const { fake, tabs } = setup();
		const tsp: string[] = [];
		store.add(tabs.onTsp(e => tsp.push(`${e.id} ${JSON.stringify(e.msg)}`)));
		const id = tabs.createOmp({ resume: 'omp-1' });
		tabs.sendOmp(id, { type: 'hello' });
		tabs.resize(id, 120, 40);
		tabs.resize(id, 100, 40);
		tabs.write(id, 'hi');
		tabs.sendOmp(id, { type: 'pasteClipboard' });
		await flush();
		assert.deepStrictEqual(fake.calls.filter(c => /omp/i.test(c)), [`startOmp ${id} 100x40 omp-1`, `omp ${id} resize`, `omp ${id} input`, `omp ${id} pasteClipboard`]);

		fake.onOmpEvent.fire({ id, kind: 'title', title: 'refactor' });
		assert.strictEqual(tabs.titleOf(id), 'OMP: refactor');
		fake.onOmpEvent.fire({ id, kind: 'session', sessionId: 'omp-2' });
		fake.onOmpEvent.fire({ id, kind: 'tsp', msg: { t: 'exit', code: 0 } });
		assert.deepStrictEqual(tsp, [`${id} {"t":"exit","code":0}`]);
		assert.strictEqual(tabs.tabs().find(t => t.id === id)?.exited, true);

		tabs.pageReset();
		tabs.resize(id, 90, 30);
		tabs.restart(id);
		tabs.close(id);
		await flush();
		assert.deepStrictEqual(fake.calls.filter(c => /omp/i.test(c)).slice(4), [`startOmp ${id} 90x30 omp-2`, `omp ${id} restart`, `closeOmp ${id}`]);
	});

	test('chat tabs are kept across reloads, with their layout, behind a new terminal', async () => {
		const { tabs, storage } = setup();
		const chat = tabs.createClaude({ resume: 'conv-1', title: 'Fix tests' });
		const sub = tabs.createClaude({ id: 'sub-1', parentId: chat, title: 'Docs' });
		const omp = tabs.createOmp({ title: 'Mine', userTitle: true });
		tabs.layout = { type: 'group', tabs: [chat, sub, omp], active: omp };
		tabs.dispose();
		const saved = JSON.parse(storage.get(AGENT_TABS_KEY, StorageScope.WORKSPACE, '{}'));
		assert.deepStrictEqual(saved.tabs.map((t: { id: string; kind: string }) => `${t.id} ${t.kind}`), [`${chat} claude`, 'sub-1 claude', `${omp} ompv`]);

		const fake = new FakePtyHost(store as DisposableStore);
		const restored = store.add(createTabs(fake, storage));
		const snap = await restored.snapshot();
		assert.deepStrictEqual(snap.map(s => [s.kind, s.title, s.userTitle, s.resume, s.parent]), [
			['terminal', 'zsh', undefined, undefined, undefined],
			['claude', 'Fix tests', undefined, 'conv-1', undefined],
			['claude', 'Docs', undefined, undefined, chat],
			['ompv', 'OMP', 'Mine', undefined, undefined],
		]);
		assert.deepStrictEqual(restored.layout, { type: 'group', tabs: [chat, sub, omp], active: omp });
		assert.strictEqual(restored.activeId, omp);
		// New tabs do not take a restored tab's id
		assert.ok(![chat, sub, omp].includes(restored.createTerminal(80, 24)));

		storage.store(AGENT_TABS_KEY, '{broken', StorageScope.WORKSPACE, StorageTarget.MACHINE);
		const empty = store.add(createTabs(new FakePtyHost(store as DisposableStore), storage));
		assert.strictEqual(empty.size, 0);
	});
});
