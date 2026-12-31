/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { IAction, SubmenuAction } from '../../../../../base/common/actions.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { URI } from '../../../../../base/common/uri.js';
import { mainWindow } from '../../../../../base/browser/window.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { ILanguageService } from '../../../../../editor/common/languages/language.js';
import { IModelService } from '../../../../../editor/common/services/model.js';
import { isIMenuItem, MenuId, MenuRegistry } from '../../../../../platform/actions/common/actions.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { TestConfigurationService } from '../../../../../platform/configuration/test/common/testConfigurationService.js';
import { IContextMenuDelegate } from '../../../../../base/browser/contextmenu.js';
import { IContextMenuService } from '../../../../../platform/contextview/browser/contextView.js';
import { IDialogService } from '../../../../../platform/dialogs/common/dialogs.js';
import { TestInstantiationService } from '../../../../../platform/instantiation/test/common/instantiationServiceMock.js';
import { ILabelService } from '../../../../../platform/label/common/label.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { IInputOptions, IQuickInputService } from '../../../../../platform/quickinput/common/quickInput.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { testWorkspace } from '../../../../../platform/workspace/test/common/testWorkspace.js';
import { IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { IWorkbenchLayoutService } from '../../../../services/layout/browser/layoutService.js';
import { TestContextService, TestStorageService } from '../../../../test/common/workbenchTestServices.js';
import { XtermTerminal } from '../../../terminal/browser/xterm/xtermTerminal.js';
import { CLAUDE_UI_APPEARANCE_KEY, AgentSettings, INTRODUCE_SEEN_KEY, TERMINAL_SETTINGS_KEY } from '../../browser/agentArea/agentSettings.js';
import { AGENT_AREA_MENU_GROUP, AiCliAgentPopups, AiCliSessionsBadge, AiCliTerminalColors, applySessionsBadge, IAiCliAgentPopups, registerAgentPopup } from '../../browser/agentArea/agentPopups.js';
import { AiCliIntroduceStartup, INTRODUCE_SLIDES, IntroducePopup } from '../../browser/agentArea/introducePopup.js';
import { pendingView, PendingPopup } from '../../browser/agentArea/pendingPopup.js';
import { SessionsPopup } from '../../browser/agentArea/sessionsPopup.js';
import { AiCliChatAppearance } from '../../browser/claudeUi/chatWebview.js';
import { IAiCliDiffEditorService } from '../../browser/diff/aiCliDiffEditorService.js';
import { IAiCliDiffService, IAiCliDiffStats } from '../../browser/diff/aiCliDiffService.js';
import { IAiCliSessionsService } from '../../browser/sessions/aiCliCoreSessions.js';
import { ISessionRow } from '../../browser/sessions/sessionMonitor.js';
import { TERMINAL_THEMES, terminalThemeOverride } from '../../common/agentSettingsData.js';
import { ago, pendingFileTree, sessionsBadge, sessionsButtonLabel, toolSteps } from '../../common/pendingFileTree.js';
import { LEGACY_EXTENSION_ID } from '../../common/legacyTabs.js';

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

function testConfiguration(values: Record<string, unknown> = {}): TestConfigurationService {
	const configuration = new TestConfigurationService(values);
	configuration.updateValue = (key: string, value: unknown) => configuration.setUserConfiguration(key, value);
	return configuration;
}

suite('AiCli agent area popups', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	// ---- Settings

	test('settings: the defaults, the stored look and the extension\'s values', () => {
		const storage = store.add(new TestStorageService());
		const settings = new AgentSettings(storage, testConfiguration());
		const payload = settings.payload();
		assert.deepStrictEqual([payload.fontSize, payload.themePreset, payload.cursorStyle, payload.agentModeStyle, payload.maxFileLines, payload.maxAutoOpenDiffs], [13, 'vscode', 'block', 'watch', 5000, 50]);
		assert.deepStrictEqual(payload.claudeUi, { fontSize: 14, fontFamily: '', codeFontFamily: '', themePreset: 'vscode', customColors: { background: '#1e1e1e', foreground: '#cccccc', accent: '#3b8eea' }, lineHeight: 22, rowGap: 14, columnMaxWidth: 840 });

		// The extension's global state, while ours is not set
		storage.store(LEGACY_EXTENSION_ID, JSON.stringify({
			'ai-cli-diff-view.terminal.settings': { fontSize: 18, themePreset: 'nord', cursorStyle: 'bar' },
			'ai-cli-diff-view.claudeUi.appearance': { fontFamily: 'Fira Code', fontSize: 99 },
			'ai-cli-diff-view.introduce.seen': true,
		}), StorageScope.PROFILE, StorageTarget.USER);
		const legacy = settings.payload();
		assert.deepStrictEqual([legacy.fontSize, legacy.themePreset, legacy.cursorStyle], [18, 'nord', 'bar']);
		// Before codeFontFamily existed, fontFamily was the code font; sizes are clamped
		assert.deepStrictEqual([legacy.claudeUi.fontFamily, legacy.claudeUi.codeFontFamily, legacy.claudeUi.fontSize], ['', 'Fira Code', 24]);
		assert.strictEqual(settings.introduceSeen(), true);

		// Ours wins, invalid values fall back
		storage.store(TERMINAL_SETTINGS_KEY, JSON.stringify({ fontSize: 99, themePreset: 'nope', customColors: { background: '#123456', foreground: 'red' } }), StorageScope.PROFILE, StorageTarget.USER);
		const ours = settings.payload();
		assert.deepStrictEqual([ours.fontSize, ours.themePreset, ours.customColors.background, ours.customColors.foreground], [13, 'vscode', '#123456', '#cccccc']);
	});

	test('settings: the terminals\' own settings show over the stored look', () => {
		const storage = store.add(new TestStorageService());
		const configuration = testConfiguration({ terminal: { integrated: { fontFamily: 'Hack', fontSize: 15, cursorStyle: 'line', cursorBlinking: false } } });
		const payload = new AgentSettings(storage, configuration).payload();
		assert.deepStrictEqual([payload.fontFamily, payload.fontSize, payload.cursorStyle, payload.cursorBlink], ['Hack', 15, 'bar', false]);
	});

	test('settings: Apply writes what changed, the terminal look to storage and terminal.integrated.*', async () => {
		const storage = store.add(new TestStorageService());
		const configuration = testConfiguration({ aiCli: { agentMode: { style: 'watch' }, maxFileLines: 20000, includedPaths: ['*.prisma'] } });
		const writes: string[] = [];
		const update = configuration.updateValue;
		configuration.updateValue = (key: string, value: unknown) => {
			writes.push(key);
			return update(key, value);
		};
		const settings = new AgentSettings(storage, configuration);

		// Nothing changed: nothing written
		await settings.save(settings.payload());
		assert.deepStrictEqual(writes, []);

		const before = settings.payload();
		await settings.save({
			...before,
			fontSize: 16,
			cursorStyle: 'bar',
			themePreset: 'dracula',
			agentModeStyle: 'review',
			maxFileLines: 500,
			includedPaths: [' *.prisma ', 'Jenkinsfile', '*.prisma'],
			preventAltMenuFocus: true,
			claudeUi: { ...before.claudeUi, fontSize: 30, themePreset: 'custom', customColors: { background: '#ffffff', foreground: '#000000', accent: 'blue' } },
		});
		assert.deepStrictEqual(writes.sort(), ['aiCli.agentMode.style', 'aiCli.includedPaths', 'aiCli.maxFileLines', 'terminal.integrated.cursorStyle', 'terminal.integrated.fontSize', 'window.customMenuBarAltFocus']);
		assert.strictEqual(configuration.getValue('terminal.integrated.fontSize'), 16);
		assert.strictEqual(configuration.getValue('terminal.integrated.cursorStyle'), 'line');
		assert.deepStrictEqual(configuration.getValue('aiCli.includedPaths'), ['*.prisma', 'Jenkinsfile']);
		assert.strictEqual(configuration.getValue('window.customMenuBarAltFocus'), false);
		const stored = JSON.parse(storage.get(TERMINAL_SETTINGS_KEY, StorageScope.PROFILE)!);
		assert.deepStrictEqual([stored.fontSize, stored.themePreset], [16, 'dracula']);
		const claude = JSON.parse(storage.get(CLAUDE_UI_APPEARANCE_KEY, StorageScope.PROFILE)!);
		assert.deepStrictEqual([claude.fontSize, claude.themePreset, claude.customColors.accent], [24, 'custom', '#3b8eea']);
		const after = settings.payload();
		assert.deepStrictEqual([after.fontSize, after.themePreset, after.agentModeStyle, after.maxFileLines, after.preventAltMenuFocus], [16, 'dracula', 'review', 500, true]);

		// Reset gives the defaults
		assert.deepStrictEqual([AgentSettings.defaults().fontSize, AgentSettings.defaults().agentModeStyle, AgentSettings.defaults().maxFileLines], [13, 'watch', 5000]);
	});

	test('settings: the Claude UI editors take their look from Settings, live', async () => {
		const storage = store.add(new TestStorageService());
		const appearance = store.add(new AiCliChatAppearance(storage, testConfiguration()));
		assert.deepStrictEqual(await appearance.current(), { zoom: 1, fontFamily: '', codeFontFamily: '', lineHeight: 22, rowGap: 14, columnMaxWidth: 840, colors: null });
		let changes = 0;
		store.add(appearance.onDidChange(() => changes++));
		storage.store(CLAUDE_UI_APPEARANCE_KEY, JSON.stringify({ fontSize: 21, themePreset: 'dracula' }), StorageScope.PROFILE, StorageTarget.USER);
		assert.strictEqual(changes, 1);
		const current = (await appearance.current())!;
		assert.deepStrictEqual([current.zoom, current.colors?.background, current.colors?.accent], [1.5, '#282a36', '#d6acff']);
	});

	// ---- Terminal colours

	test('terminal colours: none for vscode, three for custom, the palette of a preset', () => {
		const custom = { background: '#010203', foreground: '#040506', cursor: '#070809' };
		assert.strictEqual(terminalThemeOverride({ themePreset: 'vscode', customColors: custom }), undefined);
		assert.deepStrictEqual(terminalThemeOverride({ themePreset: 'custom', customColors: custom }), custom);
		const dracula = terminalThemeOverride({ themePreset: 'dracula', customColors: custom })!;
		assert.deepStrictEqual([dracula.background, dracula.red, dracula.brightWhite], ['#282a36', '#ff5555', '#ffffff']);
		assert.strictEqual(TERMINAL_THEMES.length, 15);
	});

	test('terminal colours: Settings\' preset reaches the xterm theme, and goes with it', () => {
		const storage = store.add(new TestStorageService());
		const containers = [mainWindow.document.createElement('div')];
		const layout = { containers, onDidAddContainer: Event.None } as unknown as IWorkbenchLayoutService;
		storage.store(TERMINAL_SETTINGS_KEY, JSON.stringify({ themePreset: 'nord' }), StorageScope.PROFILE, StorageTarget.USER);
		const colors = new AiCliTerminalColors(storage, testConfiguration(), layout);
		try {
			assert.strictEqual(XtermTerminal.themeOverride?.background, '#2e3440');
			assert.ok(containers[0].classList.contains('aicli-terminal-colors'));
			assert.strictEqual(containers[0].style.getPropertyValue('--aicli-terminal-background'), '#2e3440');

			// The theme of a terminal: the VS Code theme's colours, the preset's over them
			const terminal = {
				_themeService: { getColorTheme: () => undefined },
				_terminalConfigurationService: { config: {} },
				_xtermColorProvider: { getBackgroundColor: () => undefined },
			};
			const theme = { getColor: () => undefined };
			const xtermTheme = XtermTerminal.prototype.getXtermTheme.call(terminal as unknown as XtermTerminal, theme as never);
			assert.deepStrictEqual([xtermTheme.background, xtermTheme.foreground, xtermTheme.blue], ['#2e3440', '#d8dee9', '#81a1c1']);

			storage.store(TERMINAL_SETTINGS_KEY, JSON.stringify({ themePreset: 'vscode' }), StorageScope.PROFILE, StorageTarget.USER);
			assert.strictEqual(XtermTerminal.themeOverride, undefined);
			assert.ok(!containers[0].classList.contains('aicli-terminal-colors'));
			assert.strictEqual(XtermTerminal.prototype.getXtermTheme.call(terminal as unknown as XtermTerminal, theme as never).background, undefined);
		} finally {
			colors.dispose();
		}
		assert.strictEqual(XtermTerminal.themeOverride, undefined);
	});

	// ---- Sessions

	test('sessions badge and row helpers', () => {
		assert.deepStrictEqual(sessionsBadge([{ state: 'needs' }, { state: 'needs' }, { state: 'doneUnseen' }]), { needs: 2, unseen: 1 });
		assert.deepStrictEqual(sessionsBadge([{ state: 'idle' }]), { needs: 0, unseen: 0 });
		// The button's tooltip, as the extension's
		assert.deepStrictEqual([sessionsButtonLabel(2, 1), sessionsButtonLabel(1, 0), sessionsButtonLabel(0, 3), sessionsButtonLabel(0, 0)],
			['Sessions: 2 need you', 'Sessions: 1 need you', 'Sessions: 3 done, not seen', 'Sessions']);
		const container = mainWindow.document.createElement('div');
		applySessionsBadge(container, 3, true);
		assert.ok(container.classList.contains('aicli-sessions-needs') && container.classList.contains('aicli-sessions-unseen'));
		assert.strictEqual(container.style.getPropertyValue('--aicli-sessions-needs'), '"3"');
		applySessionsBadge(container, 0, false);
		assert.ok(!container.classList.contains('aicli-sessions-needs') && !container.classList.contains('aicli-sessions-unseen'));
		assert.deepStrictEqual([ago(0, 5000), ago(0, 300000), ago(0, 7200000), ago(0, 3 * 86400000)], ['5s', '5m', '2h', '3d']);
		assert.deepStrictEqual(toolSteps(['Read(a)', 'Edit(b)', 'Edit(b)']), [{ text: 'Edit(b)', n: 2 }, { text: 'Read(a)', n: 1 }]);
	});

	test('Sessions is in "⋯", its words say how many sessions wait', () => {
		let rows = [{ state: 'needs' }] as ISessionRow[];
		const onDidChange = store.add(new Emitter<void>());
		const container = mainWindow.document.createElement('div');
		const layout = { containers: [container], onDidAddContainer: Event.None } as unknown as IWorkbenchLayoutService;
		const badge = store.add(new AiCliSessionsBadge({ onDidChange: onDidChange.event, rows: () => rows } as unknown as IAiCliSessionsService, layout));
		const items = () => MenuRegistry.getMenuItems(MenuId.EditorTitle).filter(isIMenuItem).filter(item => item.command.id === 'aiCli.agentArea.sessions').map(item => [item.group, item.command.title]);
		assert.deepStrictEqual(items(), [[AGENT_AREA_MENU_GROUP, 'Sessions: 1 need you']]);
		assert.ok(container.classList.contains('aicli-sessions-needs'));
		rows = [];
		onDidChange.fire();
		assert.deepStrictEqual(items(), [[AGENT_AREA_MENU_GROUP, 'Sessions']]);
		badge.dispose();
		assert.deepStrictEqual(items(), []);
	});

	test('a menu popup opens under "⋯", at the right end of the tab strip; a click outside closes it', () => {
		const container = mainWindow.document.createElement('div');
		const part = mainWindow.document.createElement('div');
		part.style.cssText = 'position: fixed; left: 0; top: 20px; width: 700px; height: 300px;';
		container.appendChild(part);
		mainWindow.document.body.appendChild(container);
		const element = mainWindow.document.createElement('div');
		store.add(registerAgentPopup('sessions', () => ({ element, placement: 'anchor', onDidRequestClose: Event.None, focus: () => undefined, dispose: () => undefined })));
		const layout = { activeContainer: container, onDidLayoutContainer: Event.None, getContainer: () => part } as unknown as IWorkbenchLayoutService;
		const popups = store.add(new AiCliAgentPopups(store.add(new TestInstantiationService()), layout, {} as IEditorGroupsService, {} as IEditorService));
		try {
			popups.show('sessions');
			const width = Math.min(360, mainWindow.innerWidth - 16);
			assert.deepStrictEqual([element.style.top, element.style.left], ['58px', `${Math.max(8, Math.min(692 - width, mainWindow.innerWidth - width - 8))}px`]);
			part.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
			assert.strictEqual(popups.visible, undefined);
		} finally {
			container.remove();
		}
	});

	function sessionsSetup(rows: ISessionRow[], files: IAiCliDiffStats[], style: 'watch' | 'review' = 'watch') {
		const instantiation = store.add(new TestInstantiationService());
		const calls: string[] = [];
		const onDidChange = store.add(new Emitter<void>());
		const sessions: Partial<IAiCliSessionsService> = {
			onDidChange: onDidChange.event,
			rows: () => rows,
			activeKey: 'chat-a',
			reveal: key => calls.push(`reveal ${key}`),
			close: key => calls.push(`close ${key}`),
			rename: (key, title) => calls.push(`rename ${key} ${title}`),
			sendResult: (from, to) => (calls.push(`send ${from} ${to}`), true),
			wait: (source, target) => (calls.push(`wait ${source} ${target}`), true),
			unwait: (source, target) => calls.push(`unwait ${source} ${target}`),
			waitsFor: () => [],
			isChat: key => key.startsWith('chat'),
		};
		const owner = new Map<string, string>(files.map(f => [f.file.fsPath, 'chat-a']));
		const diff: Partial<IAiCliDiffService> = {
			onDidChangeDiffs: Event.None,
			onDidChangeAttribution: Event.None,
			getStats: async () => files,
			sessionsOf: file => owner.has(file.fsPath) ? [owner.get(file.fsPath)!] : [],
			pendingFilesOf: key => files.filter(f => owner.get(f.file.fsPath) === key).map(f => f.file),
			markSeen: seen => (calls.push(`seen ${seen.map(f => f.path).join(',')}`), seen.length),
		};
		instantiation.stub(IAiCliSessionsService, sessions as IAiCliSessionsService);
		instantiation.stub(IAiCliDiffService, diff as IAiCliDiffService);
		instantiation.stub(IAiCliDiffEditorService, { openDiff: async (file: URI) => (calls.push(`open ${file.path}`), true), acceptAll: async () => (calls.push('acceptAll'), 2) } as unknown as IAiCliDiffEditorService);
		instantiation.stub(IEditorService, { onDidActiveEditorChange: Event.None, openEditor: async () => undefined } as unknown as IEditorService);
		instantiation.stub(IConfigurationService, testConfiguration({ aiCli: { agentMode: { style } } }));
		instantiation.stub(ICommandService, { executeCommand: async () => undefined } as unknown as ICommandService);
		let menu: IAction[] = [];
		instantiation.stub(IDialogService, { info: async () => { calls.push('dialog'); } } as unknown as IDialogService);
		instantiation.stub(IContextMenuService, { showContextMenu: (delegate: IContextMenuDelegate) => { menu = delegate.getActions() as IAction[]; } } as unknown as IContextMenuService);
		const inputs: IInputOptions[] = [];
		instantiation.stub(IQuickInputService, { input: async (options: IInputOptions) => (inputs.push(options), 'New name') } as unknown as IQuickInputService);
		instantiation.stub(ILabelService, { getUriLabel: (uri: URI) => uri.path.replace(/^\/work\/proj\//, '') } as unknown as ILabelService);
		instantiation.stub(IModelService, { getModel: () => null } as unknown as IModelService);
		instantiation.stub(ILanguageService, { guessLanguageIdByFilepathOrFirstLine: () => null, getLanguageIdByMimeType: () => null } as unknown as ILanguageService);
		instantiation.stub(INotificationService, { info: () => undefined } as unknown as INotificationService);
		instantiation.stub(IWorkspaceContextService, new TestContextService(testWorkspace(URI.file('/work/proj'))));
		instantiation.stub(IStorageService, store.add(new TestStorageService()));
		return { instantiation, calls, menu: () => menu, onDidChange, inputs };
	}

	const row = (key: string, state: ISessionRow['state'], extra: Partial<ISessionRow> = {}): ISessionRow =>
		({ key, tabId: key, kind: 'claude', label: key, state, since: Date.now(), activity: '', subagents: [], history: [], ...extra });

	test('sessions popup: the cards, and what clicks on them do', async () => {
		const files = [{ file: URI.file('/work/proj/src/a.ts'), additions: 3, deletions: 1, hunks: 1 }, { file: URI.file('/work/proj/src/b.ts'), additions: 1, deletions: 0, hunks: 1 }];
		const { instantiation, calls, menu, inputs } = sessionsSetup([
			row('chat-a', 'working', { history: ['Read(x)', 'Edit(a.ts)'], activity: 'Edit(a.ts)' }),
			row('chat-b', 'needs'),
			row('terminal:4', 'idle', { kind: 'terminal', tabId: 'terminal:4' }),
			row('ext', 'idle', { kind: 'external', tabId: undefined }),
		], files);
		const popup = store.add(instantiation.createInstance(SessionsPopup));
		await flush();
		await flush();
		const el = popup.element;
		const cards = [...el.querySelectorAll<HTMLElement>('.ss-row')];
		assert.deepStrictEqual(cards.map(card => card.getAttribute('data-key')), ['chat-a', 'chat-b', 'terminal:4', 'ext']);
		assert.ok(cards[0].classList.contains('current') && cards[0].classList.contains('state-working'));
		assert.ok(cards[3].classList.contains('outside'));
		assert.strictEqual(el.querySelector('.ss-head-note')?.textContent, '1 needs you');
		assert.strictEqual(cards[0].querySelector('.ss-files')?.textContent, '2 files+4−1');
		assert.strictEqual(cards[1].querySelector('.ss-changes')?.textContent, 'No changes yet');
		// The session's files as a tree: the folder, then its files
		assert.deepStrictEqual([...cards[0].querySelectorAll('.ss-flist .ss-fname')].map(n => n.textContent), ['src', 'a.ts', 'b.ts']);

		let closed = 0;
		store.add(popup.onDidRequestClose(() => closed++));
		(cards[0].querySelector('.ss-seen') as HTMLElement).click();
		assert.deepStrictEqual(calls, ['seen /work/proj/src/a.ts,/work/proj/src/b.ts']);
		(cards[0].querySelector('.ss-files') as HTMLElement).click();
		assert.ok(cards[0].classList.contains('files-open'));
		(cards[0].querySelector('[data-path]') as HTMLElement).click();
		await flush();
		assert.deepStrictEqual(calls.slice(1), ['open /work/proj/src/a.ts']);
		cards[1].click();
		assert.deepStrictEqual(calls.slice(2), ['reveal chat-b']);
		// A session outside this window has no tab to bring to front: a dialog says where it is
		cards[3].click();
		assert.deepStrictEqual(calls.slice(3), ['dialog']);
		assert.strictEqual(closed, 2);

		// Right click: its tab's actions, its result to the other chats
		cards[2].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }));
		const labels = menu().map(action => action.label);
		assert.deepStrictEqual(labels, ['Open tab', 'Rename…', '', 'Send Result To', 'Send Result When Done To', '', 'Close tab']);
		const send = menu()[3] as SubmenuAction;
		assert.deepStrictEqual(send.actions.map(action => action.label), ['chat-a', 'chat-b']);
		await send.actions[1].run();
		await (menu()[4] as SubmenuAction).actions[0].run();
		await menu()[6].run();
		await menu()[1].run();
		await flush();
		assert.deepStrictEqual(calls.slice(4), ['send terminal:4 chat-b', 'wait terminal:4 chat-a', 'close terminal:4', 'rename terminal:4 New name']);
		// Rename starts from the tab's title, as the extension's
		assert.deepStrictEqual(inputs.map(o => [o.title, o.value, o.prompt]), [['Rename tab', 'terminal:4', 'Leave empty to go back to the automatic name']]);
	});

	test('sessions popup: hovering a card dims the cards outside its family', async () => {
		const { instantiation } = sessionsSetup([
			row('chat-a', 'working'),
			row('chat-sub', 'working', { parentKey: 'chat-a' }),
			row('chat-b', 'idle'),
		], []);
		const popup = store.add(instantiation.createInstance(SessionsPopup));
		await flush();
		await flush();
		const list = popup.element.querySelector<HTMLElement>('.ss-list')!;
		const cards = [...list.querySelectorAll<HTMLElement>('.ss-row')];
		assert.strictEqual(cards[1].getAttribute('data-parent'), 'chat-a');
		cards[1].dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
		assert.ok(list.classList.contains('relating'));
		assert.deepStrictEqual(cards.map(card => card.classList.contains('related')), [true, true, false]);
		list.dispatchEvent(new MouseEvent('mouseleave'));
		assert.ok(!list.classList.contains('relating'));
	});

	test('sessions popup: Mark seen only in Watch, empty list note', async () => {
		const files = [{ file: URI.file('/work/proj/a.ts'), additions: 1, deletions: 1, hunks: 1 }];
		const review = sessionsSetup([row('chat-a', 'idle')], files, 'review');
		const popup = store.add(review.instantiation.createInstance(SessionsPopup));
		await flush();
		await flush();
		assert.ok(popup.element.querySelector('.ss-files'));
		assert.strictEqual(popup.element.querySelector('.ss-seen'), null);

		const none = sessionsSetup([], []);
		const empty = store.add(none.instantiation.createInstance(SessionsPopup));
		await flush();
		assert.ok(empty.element.querySelector('.ss-note'));
	});

	// ---- Pending files

	test('pending files: one tree in Review, a tree per session in Watch', () => {
		const entry = (path: string) => ({ file: URI.file(path), additions: 1, deletions: 0, hunks: 1 });
		const entries = [entry('/work/proj/src/deep/only/x.ts'), entry('/work/proj/src/y.ts'), entry('/work/proj/README.md'), entry('/tmp/z.ts')];
		const segmentsOf = (file: URI) => file.path.startsWith('/work/proj/') ? ['proj', ...file.path.slice('/work/proj/'.length).split('/')] : [file.path.split('/').pop()!];
		const writers: Record<string, string[]> = { '/work/proj/src/y.ts': ['s1', 's2'], '/work/proj/README.md': ['s2'] };
		const sessionsOf = (file: URI) => writers[file.path] ?? [];

		const review = pendingView(entries, false, segmentsOf, sessionsOf, []);
		assert.strictEqual(review.groups, undefined);
		assert.strictEqual(review.count, 4);
		// Folders first; a run of single folders is one row
		const proj = review.tree[0];
		assert.ok(proj.type === 'folder' && proj.label === 'proj');
		const src = proj.type === 'folder' ? proj.children[0] : undefined;
		assert.ok(src?.type === 'folder' && src.label === 'src');
		const deep = src?.type === 'folder' ? src.children[0] : undefined;
		assert.ok(deep?.type === 'folder' && deep.label === 'deep/only');
		assert.strictEqual(review.tree[1].type === 'file' && review.tree[1].name, 'z.ts');

		const watch = pendingView(entries, true, segmentsOf, sessionsOf, [{ key: 's1', label: 'First' }, { key: 's2', label: 'Second' }]);
		assert.deepStrictEqual(watch.groups!.map(group => [group.key, group.label, group.count]), [['s1', 'First', 1], ['s2', 'Second', 2], ['unknown', 'Unknown session', 2]]);
	});

	test('pending files popup: the cat, Accept All in Review only, a file opens', async () => {
		const files = [{ file: URI.file('/work/proj/src/a.ts'), additions: 2, deletions: 1, hunks: 1 }];
		const watch = sessionsSetup([row('chat-a', 'idle')], files, 'watch');
		const popup = store.add(watch.instantiation.createInstance(PendingPopup));
		await flush();
		const accept = popup.element.querySelector<HTMLButtonElement>('.pending-accept-all')!;
		assert.ok(accept.hidden);
		assert.ok(!popup.element.classList.contains('no-pending'));
		assert.deepStrictEqual([...popup.element.querySelectorAll('.session-group > .folder > span:not(.chevron)')].map(n => n.textContent), ['chat-a', '1 file']);
		(popup.element.querySelector('.session-seen') as HTMLElement).click();
		assert.deepStrictEqual(watch.calls, ['seen /work/proj/src/a.ts']);
		(popup.element.querySelector('.row.file') as HTMLElement).click();
		await flush();
		assert.deepStrictEqual(watch.calls.slice(1), ['open /work/proj/src/a.ts']);

		const review = sessionsSetup([], files, 'review');
		const reviewPopup = store.add(review.instantiation.createInstance(PendingPopup));
		await flush();
		const acceptAll = reviewPopup.element.querySelector<HTMLButtonElement>('.pending-accept-all')!;
		assert.ok(!acceptAll.hidden && !acceptAll.disabled);
		acceptAll.click();
		await flush();
		assert.deepStrictEqual(review.calls, ['acceptAll']);

		const empty = sessionsSetup([], [], 'review');
		const emptyPopup = store.add(empty.instantiation.createInstance(PendingPopup));
		await flush();
		assert.ok(emptyPopup.element.classList.contains('no-pending'));
		assert.ok(emptyPopup.element.querySelector<HTMLButtonElement>('.pending-accept-all')!.disabled);
	});

	test('pending file tree: folders first, by name; compact only when asked', () => {
		const tree = pendingFileTree(['b/x.ts', 'a.ts', 'b/c/y.ts'], path => path.split('/'), false);
		assert.deepStrictEqual(tree.map(node => node.type === 'folder' ? `${node.label}/` : node.name), ['b/', 'a.ts']);
		const b = tree[0];
		assert.ok(b.type === 'folder');
		assert.deepStrictEqual(b.children.map(node => node.type === 'folder' ? `${node.path}/` : node.name), ['b/c/', 'x.ts']);
		const compact = pendingFileTree(['p/q/r.ts'], path => path.split('/'), true);
		assert.ok(compact[0].type === 'folder' && compact[0].label === 'p/q');
	});

	// ---- Introduce

	test('introduce: eight slides, Prev / Next, seen once closed; it opens by itself only the first time', () => {
		const storage = store.add(new TestStorageService());
		const configuration = testConfiguration();
		const settings = new AgentSettings(storage, configuration);
		const shown: string[] = [];
		const popups = { show: (kind: string) => shown.push(kind) } as unknown as IAiCliAgentPopups;
		new AiCliIntroduceStartup(storage, configuration, popups);
		assert.deepStrictEqual(shown, ['introduce']);

		const popup = new IntroducePopup(storage, configuration);
		assert.strictEqual(INTRODUCE_SLIDES.length, 8);
		assert.strictEqual(popup.element.querySelector('.intro-counter')?.textContent, '1 / 8');
		const [prev, next] = [...popup.element.querySelectorAll<HTMLButtonElement>('.intro-nav button')];
		assert.ok(prev.disabled);
		next.click();
		next.click();
		assert.strictEqual(popup.slide, 2);
		assert.ok(popup.element.querySelector<HTMLImageElement>('.intro-img')!.src.endsWith('agentArea/media/introduce/agent-mode.png'));
		popup.go(99);
		assert.strictEqual(next.textContent, 'Done');
		assert.strictEqual(settings.introduceSeen(), false);
		popup.dispose();
		assert.strictEqual(settings.introduceSeen(), true);
		assert.strictEqual(storage.get(INTRODUCE_SEEN_KEY, StorageScope.PROFILE), 'true');

		new AiCliIntroduceStartup(storage, configuration, popups);
		assert.deepStrictEqual(shown, ['introduce']);
	});
});
