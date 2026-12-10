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
import { IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { MockContextKeyService } from '../../../../../platform/keybinding/test/common/mockKeybindingService.js';
import { IOpenerService } from '../../../../../platform/opener/common/opener.js';
import { TestConfigurationService } from '../../../../../platform/configuration/test/common/testConfigurationService.js';
import { TestInstantiationService } from '../../../../../platform/instantiation/test/common/instantiationServiceMock.js';
import { ILogService, NullLogService } from '../../../../../platform/log/common/log.js';
import { IQuickInputService } from '../../../../../platform/quickinput/common/quickInput.js';
import { IStorageService } from '../../../../../platform/storage/common/storage.js';
import { IThemeService } from '../../../../../platform/theme/common/themeService.js';
import { TestThemeService } from '../../../../../platform/theme/test/common/testThemeService.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { testWorkspace } from '../../../../../platform/workspace/test/common/testWorkspace.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { IHostService } from '../../../../services/host/browser/host.js';
import { IWorkbenchLayoutService } from '../../../../services/layout/browser/layoutService.js';
import { TestContextService, TestStorageService } from '../../../../test/common/workbenchTestServices.js';
import { IWebview, WebviewMessageReceivedEvent } from '../../../webview/browser/webview.js';
import { IAiCliHostService } from '../../common/aiCliHostService.js';
import { IAiCliAgentModeService } from '../../browser/agentMode/agentModeService.js';
import { AgentPageController } from '../../browser/agentPage/agentPageController.js';
import { IAiCliAgentTabs } from '../../browser/agentPage/agentTabs.js';
import { IAgentUiModule } from '../../browser/agentPage/agentUi.js';
import { IAiCliClaudeChats } from '../../browser/claudeUi/claudeChats.js';
import { IAiCliOmpTabs } from '../../browser/omp/ompTabs.js';
import { fakeFeaturesUi, stubPageFeatures } from './agentPageFeatures.test.js';
import { createTabs, FakePtyHost } from './agentTabs.test.js';

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

const fakeUi = {
	...fakeFeaturesUi,
	buildTerminalHtml: () => '<!DOCTYPE html>page',
	findInstallableForPrimary: () => undefined,
	TERMINAL_THEMES: [{ id: 'dracula', label: 'Dracula', group: 'dark' }],
	DEFAULT_SETTINGS: { fontFamily: 'Consolas', fontSize: 13, themePreset: 'vscode', customColors: { background: '#000000', foreground: '#ffffff', cursor: '#ffffff' }, cursorStyle: 'block', cursorBlink: true },
	DEFAULT_BURST_DETECTION_SETTINGS: { burstDetectionEnabled: true, burstDetectionWindowMs: 300, burstDetectionThreshold: 8, burstDetectionHoldMs: 2000 },
	DEFAULT_FILE_LIMIT_SETTINGS: { maxFileLines: 20000, maxAutoOpenDiffs: 5 },
	DEFAULT_CLAUDE_UI_APPEARANCE: { fontSize: 14, fontFamily: '', codeFontFamily: '', themePreset: 'vscode', customColors: { background: '#000000', foreground: '#ffffff', accent: '#ff0000' }, lineHeight: 22, rowGap: 14, columnMaxWidth: 840 },
	CLAUDE_UI_LIMITS: { fontSize: { min: 10, max: 24 }, lineHeight: { min: 14, max: 40 }, rowGap: { min: 0, max: 40 }, columnMaxWidth: { min: 0, max: 4000 } },
} as unknown as IAgentUiModule;

suite('AiCli agent page controller', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	function setup() {
		const fake = new FakePtyHost(store as DisposableStore);
		const workspace = new TestContextService(testWorkspace(URI.file('/work/proj')));
		const configuration = new TestConfigurationService({ aiCli: { agentMode: { style: 'watch' }, maxFileLines: 20000 } });
		configuration.updateValue = (key: string, value: unknown) => configuration.setUserConfiguration(key, value);
		const storage = store.add(new TestStorageService());
		const tabs = store.add(createTabs(fake));
		const instantiation = store.add(new TestInstantiationService());
		// The features' services first: the stubs below replace the ones they share
		stubPageFeatures(instantiation, store as DisposableStore);
		instantiation.stub(IAiCliAgentTabs, tabs);
		instantiation.stub(IAiCliHostService, fake.service);
		instantiation.stub(IAiCliAgentModeService, { active: false, style: 'watch', onDidChange: Event.None, toggle: async () => { } } as unknown as IAiCliAgentModeService);
		instantiation.stub(IStorageService, storage);
		instantiation.stub(IConfigurationService, configuration);
		instantiation.stub(IHostService, { onDidChangeFocus: Event.None, reload: async () => { } } as unknown as IHostService);
		instantiation.stub(IWorkbenchLayoutService, {} as IWorkbenchLayoutService);
		instantiation.stub(IQuickInputService, {} as IQuickInputService);
		instantiation.stub(IWorkspaceContextService, workspace);
		instantiation.stub(IThemeService, new TestThemeService());
		instantiation.stub(ILogService, new NullLogService());
		const opened: string[] = [];
		instantiation.stub(IOpenerService, { open: async (uri: URI) => { opened.push(uri.toString()); return true; } } as unknown as IOpenerService);
		instantiation.stub(IEditorService, { openEditor: async (input: { resource: URI; options?: { selection?: { startLineNumber: number } } }) => { opened.push(`${input.resource.fsPath}:${input.options?.selection?.startLineNumber}`); return undefined; } } as unknown as IEditorService);
		const editorsOpened: string[] = [];
		instantiation.stub(IAiCliClaudeChats, { open: () => editorsOpened.push('claude') } as unknown as IAiCliClaudeChats);
		instantiation.stub(IAiCliOmpTabs, { open: () => editorsOpened.push('omp') } as unknown as IAiCliOmpTabs);
		const contextKeys = store.add(new MockContextKeyService());
		instantiation.stub(IContextKeyService, contextKeys);

		const posted: { type: string;[key: string]: unknown }[] = [];
		const onMessage = store.add(new Emitter<WebviewMessageReceivedEvent>());
		let html = '';
		const webview = {
			contentOptions: {},
			setHtml: (value: string) => { html = value; },
			postMessage: async (message: { type: string }) => { posted.push(message); return true; },
			onMessage: onMessage.event,
		} as unknown as IWebview;
		const controller = store.add(instantiation.createInstance(AgentPageController, { kind: 'view', webview }, fakeUi));
		const send = (message: unknown) => onMessage.fire({ message, transfer: undefined });
		return { fake, tabs, configuration, controller, posted, send, html: () => html, webview, opened, contextKeys, editorsOpened };
	}

	test('a first page gets a terminal, the Agent mode state and the Introduce slides', async () => {
		const { posted, send, html, webview } = setup();
		assert.strictEqual(html(), '<!DOCTYPE html>page');
		assert.strictEqual(webview.contentOptions.allowScripts, true);
		send({ type: 'ready' });
		await flush();
		assert.deepStrictEqual(posted.map(m => m.type).filter(t => t !== 'sessionTitleChanged'), ['sessionCreated', 'agentModeState', 'showIntroduce', 'sessions']);
		assert.deepStrictEqual(posted.find(m => m.type === 'agentModeState'), { type: 'agentModeState', active: false, style: 'watch' });

		send({ type: 'introduceSeen' });
		posted.length = 0;
		send({ type: 'ready' });
		await flush();
		assert.ok(!posted.some(m => m.type === 'showIntroduce'));
	});

	test('a rebuilt page is redrawn from the snapshot, output during it follows', async () => {
		const { fake, tabs, posted, send } = setup();
		tabs.createTerminal(80, 24);
		await flush();
		fake.screens.set('s1', 'old screen');
		posted.length = 0;
		send({ type: 'ready' });
		// Output arriving while the snapshot is read waits behind it
		fake.onPtyEvent.fire({ type: 'data', id: 's1', data: 'new' });
		await flush();
		await flush();
		const restore = posted.find(m => m.type === 'restoreSessions')!;
		assert.deepStrictEqual((restore.sessions as { serialized: string }[]).map(s => s.serialized), ['old screen']);
		assert.ok(posted.indexOf(restore) < posted.findIndex(m => m.type === 'data'));

		send({ type: 'input', id: 's1', data: 'x' });
		send({ type: 'createSession', kind: 'terminal', cols: 80, rows: 24, agent: 'codex' });
		await flush();
		assert.ok(fake.calls.includes('write s1 "x"'));
		assert.ok(fake.calls.includes('write s2 "codex\\r"'));
	});

	test('settings: the payload and Apply', async () => {
		const { posted, send, configuration } = setup();
		send({ type: 'getSettings' });
		const settings = posted.at(-1)!.settings as Record<string, unknown>;
		assert.deepStrictEqual([settings.fontSize, settings.agentModeStyle, settings.maxFileLines, settings.themePreset], [13, 'watch', 20000, 'vscode']);

		send({ type: 'updateSettings', settings: { ...settings, fontSize: 16, themePreset: 'dracula', agentModeStyle: 'review', maxFileLines: 500 } });
		await flush();
		const after = posted.at(-1)!.settings as Record<string, unknown>;
		assert.deepStrictEqual([after.fontSize, after.themePreset, after.maxFileLines], [16, 'dracula', 500]);
		assert.strictEqual(configuration.getValue('aiCli.agentMode.style'), 'review');
	});

	test('Claude UI and OMP tabs: the page\'s messages reach the host, and back', async () => {
		const { fake, tabs, posted, send, opened, contextKeys, editorsOpened } = setup();
		// New ones are editors (CP14)
		send({ type: 'createSession', kind: 'claude', cols: 80, rows: 24 });
		send({ type: 'createSession', kind: 'ompv', cols: 80, rows: 24 });
		assert.deepStrictEqual(editorsOpened, ['claude', 'omp']);
		const chat = tabs.createClaude();
		assert.strictEqual(tabs.kindOf(chat), 'claude');
		send({ type: 'claudeUi', id: chat, message: { type: 'init' } });
		await flush();
		fake.onClaudeUiMessage.fire({ tabId: chat, payload: { type: 'from-extension' } });
		const omp = tabs.createOmp();
		send({ type: 'resize', id: omp, cols: 100, rows: 30 });
		send({ type: 'tspEvent', id: omp, event: { t: 'click' } });
		send({ type: 'ompDropFiles', id: omp, paths: ['/work/proj/a.ts'] });
		send({ type: 'ompFocus', focused: true });
		send({ type: 'ompOpen', id: omp, href: 'src/b.ts#L4' });
		send({ type: 'ompOpen', id: omp, href: 'https://example.com/x' });
		fake.onOmpEvent.fire({ id: omp, kind: 'tsp', msg: { t: 'ops', ops: [] } });
		await flush();
		assert.ok(fake.calls.includes(`claude ${chat} {"type":"init"}`));
		assert.deepStrictEqual(fake.calls.filter(c => c.includes(omp)), [`startOmp ${omp} 100x30 undefined`, `omp ${omp} tspEvent`, `omp ${omp} dropFiles`]);
		assert.deepStrictEqual(posted.filter(m => m.type === 'claudeUi' || m.type === 'tsp').map(m => [m.type, m.id]), [['claudeUi', chat], ['tsp', omp]]);
		assert.strictEqual(contextKeys.getContextKeyValue('aiCli.ompFocused'), true);
		assert.deepStrictEqual(opened, [URI.file('/work/proj/src/b.ts').fsPath + ':4', 'https://example.com/x']);
	});
});
