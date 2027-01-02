/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { mainWindow } from '../../../../../base/browser/window.js';
import { IContextMenuDelegate } from '../../../../../base/browser/contextmenu.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { toDisposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { ILanguageService } from '../../../../../editor/common/languages/language.js';
import { IModelService } from '../../../../../editor/common/services/model.js';
import { IWorkMapGoal, IWorkMapLine } from '../../../../../platform/aiCli/common/workMap.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { ConfigurationTarget, IConfigurationChangeEvent, IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { TestConfigurationService } from '../../../../../platform/configuration/test/common/testConfigurationService.js';
import { IContextMenuService } from '../../../../../platform/contextview/browser/contextView.js';
import { IDialogService } from '../../../../../platform/dialogs/common/dialogs.js';
import { TestInstantiationService } from '../../../../../platform/instantiation/test/common/instantiationServiceMock.js';
import { ILabelService } from '../../../../../platform/label/common/label.js';
import { IQuickInputService } from '../../../../../platform/quickinput/common/quickInput.js';
import { IStorageService } from '../../../../../platform/storage/common/storage.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { testWorkspace } from '../../../../../platform/workspace/test/common/testWorkspace.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { TestContextService, TestStorageService } from '../../../../test/common/workbenchTestServices.js';
import { IAiCliDiffEditorService } from '../../browser/diff/aiCliDiffEditorService.js';
import { IAiCliDiffService } from '../../browser/diff/aiCliDiffService.js';
import { IAiCliSessionsService } from '../../browser/sessions/aiCliCoreSessions.js';
import { ISessionRow } from '../../browser/sessions/sessionMonitor.js';
import { askHistory, CARD_TAG, CARD_TEXT, currentLabel, goalCount, inBranch, sessionCount, shownSessionGoals, STATUS_SHORT, STATUS_WORD, TEXT, timeAgo, waitingOutOfSight } from '../../browser/workMap/workMapStrings.js';
import { WorkMapWidget } from '../../browser/workMap/workMapWidget.js';
import { IAiCliWorkMapService, IWorkMapConversation, IWorkMapState } from '../../common/workMapService.js';

const settle = () => new Promise(resolve => setTimeout(resolve, 70));

suite('AiCli work map widget', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	const goal = (id: string, parent: string | undefined, status: IWorkMapGoal['status'], lines: number[] = []): IWorkMapGoal => ({ id, parent, title: id, status, note: `note of ${id}`, approaches: [], lines });
	const line = (n: number, sessionId: string): IWorkMapLine => ({ line: n, at: `2026-12-0${n}T00:00:00.000Z`, sessionId, goal: `goal ${n}`, result: '', outcome: 'done', remaining: '' });
	const row = (key: string, extra: Partial<ISessionRow> = {}): ISessionRow => ({ key, tabId: key, kind: 'claude', label: key, state: 'idle', since: Date.now(), activity: '', subagents: [], history: [], ...extra });
	const conversation = (sessionId: string, rowKey?: string, canOpen = true): [string, IWorkMapConversation] => [sessionId, { sessionId, title: `title ${sessionId}`, startedAt: 1, lastActivityAt: 1, rowKey, canOpen }];

	const goals = [goal('root', undefined, 'doing'), goal('big', 'root', 'doing', [1]), goal('one', 'big', 'todo', [1]), goal('two', 'big', 'doing', [2]), goal('three', 'big', 'todo', [3])];
	const fullState = (): IWorkMapState => ({
		projectName: 'p',
		map: { goals, journal: [{ ...line(1, 's1'), at: '2026-12-02T12:00:00.000Z' }, line(2, 's2'), line(3, 's3')] },
		conversations: new Map([conversation('s1', 'chat-1'), conversation('s2'), conversation('s3', undefined, false)]),
	});

	function setup(options: { state?: IWorkMapState; rows?: ISessionRow[]; conversationOf?: (key: string) => string | undefined; enabled?: boolean; noFolder?: boolean; failed?: boolean; storage?: TestStorageService; active?: string } = {}) {
		const calls: string[] = [];
		const onRows = store.add(new Emitter<void>()), onMap = store.add(new Emitter<void>());
		const data = { active: options.active ?? 'chat-1' as string | undefined, state: 'state' in options ? options.state : fullState(), rows: options.rows ?? [row('chat-1'), row('new'), row('omp', { kind: 'omp' }), row('ext:1', { kind: 'external', tabId: undefined })] };
		const instantiation = store.add(new TestInstantiationService());
		const storage = options.storage ?? store.add(new TestStorageService());
		let menu: string[] = [];
		instantiation.stub(IAiCliSessionsService, {
			onDidChange: onRows.event, rows: () => data.rows, get activeKey() { return data.active; }, reveal: (key: string) => calls.push(`reveal ${key}`),
			conversationOf: options.conversationOf ?? (() => undefined), waitsFor: () => [], isChat: (key: string) => key !== 'omp',
		} as unknown as IAiCliSessionsService);
		instantiation.stub(IAiCliWorkMapService, { onDidChange: onMap.event, get state() { return data.state; }, failed: !!options.failed, load: async () => { }, open: async (id: string) => { calls.push(`open ${id}`); }, buildFromHistory: () => { calls.push('build'); return 'builder'; }, rebuild: () => { calls.push('rebuild'); } } as unknown as IAiCliWorkMapService);
		instantiation.stub(IAiCliDiffService, { onDidChangeDiffs: Event.None, onDidChangeAttribution: Event.None, getStats: async () => [], sessionsOf: () => [], pendingFilesOf: () => [] } as unknown as IAiCliDiffService);
		instantiation.stub(IAiCliDiffEditorService, {} as IAiCliDiffEditorService);
		instantiation.stub(IEditorService, {} as IEditorService);
		const configuration = new TestConfigurationService({ aiCli: { workMap: { enabled: options.enabled ?? true } } });
		store.add(configuration.onDidChangeConfigurationEmitter);
		instantiation.stub(IConfigurationService, configuration);
		instantiation.stub(ICommandService, { executeCommand: async (id: string) => { calls.push(`command ${id}`); } } as unknown as ICommandService);
		instantiation.stub(IContextMenuService, { showContextMenu: (delegate: IContextMenuDelegate) => { menu = delegate.getActions().map(action => action.label); } } as unknown as IContextMenuService);
		instantiation.stub(IQuickInputService, {} as IQuickInputService);
		instantiation.stub(IDialogService, { info: async () => { calls.push('dialog'); } } as unknown as IDialogService);
		instantiation.stub(ILabelService, {} as ILabelService);
		instantiation.stub(IModelService, {} as IModelService);
		instantiation.stub(ILanguageService, {} as ILanguageService);
		instantiation.stub(IWorkspaceContextService, new TestContextService(testWorkspace(...options.noFolder ? [] : [URI.file('/p')])));
		instantiation.stub(IStorageService, storage);
		const host = mainWindow.document.createElement('div');
		host.className = 'monaco-workbench';
		// The view's CSS is not in effect in this test: without these rules the lines would push the tree they are
		// drawn over, and the mascot would make a card higher than the view
		const style = mainWindow.document.createElement('style');
		style.textContent = '.wm-lines, .wm-live { position: absolute; } .wm-stuck { position: sticky; z-index: 6; top: 0; height: 0; } .wm-stuck-goal { position: absolute; height: 28px; } .ss-icon svg { width: 20px; height: 20px; }';
		host.append(style);
		mainWindow.document.body.append(host);
		store.add(toDisposable(() => host.remove()));
		const widget = store.add(instantiation.createInstance(WorkMapWidget));
		widget.element.classList.add('aicli-popup');
		host.append(widget.element);
		const all = (selector: string) => [...widget.element.querySelectorAll<HTMLElement>(selector)];
		const mapRow = (key: string) => all('.wm-row').find(el => el.dataset.row === key)!;
		const card = (key: string) => all('.ss-row').find(el => el.dataset.key === key)!;
		return { widget, configuration, calls, data, onRows, onMap, storage, menu: () => menu, all, mapRow, card, click: (el: HTMLElement) => el.click(), listed: (id: string) => all(`.wm-sessions[data-row="list:${id}"] .ss-row`).map(el => el.dataset.key) };
	}

	test('hidden: nothing is drawn; shown again: drawn once, with all that changed', async () => {
		const t = setup();
		await settle();
		t.widget.setVisible(false);
		const before = t.widget.element.innerHTML;
		t.data.rows = [row('chat-1', { label: 'Renamed' })];
		t.onRows.fire();
		t.onMap.fire();
		await settle();
		assert.strictEqual(t.widget.element.innerHTML, before);

		t.widget.setVisible(true);
		await settle();
		assert.strictEqual(t.card('chat-1').querySelector('.ss-name')?.textContent, 'Renamed');
	});

	test('open sessions: on their goal; the others below the tree, only at "all"', async () => {
		const t = setup();
		await settle();
		assert.deepStrictEqual(t.all('.wm-row').map(el => el.dataset.row), ['root', 'big', 'two', 'one', 'three']);
		const listedAt = (level: string) => {
			t.click(t.all(`[data-level="${level}"]`)[0]);
			assert.ok(t.card('chat-1') && t.all('.wm-new').length === 1, level);
			return t.listed('loose');
		};
		assert.deepStrictEqual(['goals', 'all', 'open'].map(listedAt), [[], ['new', 'omp', 'ext:1'], []]);
		// One card; from the other goal it worked on a line goes to it
		assert.deepStrictEqual(t.all('.ss-row[data-key="chat-1"]').map(el => el.closest<HTMLElement>('.wm-row')?.dataset.row), ['one']);
		assert.deepStrictEqual(t.all('.ss-row[data-key="chat-1"] .wm-tag').map(el => el.textContent), [TEXT.shownSession]);
		assert.strictEqual(t.mapRow('big').textContent?.includes('chat-1'), false);
		assert.deepStrictEqual(t.all('.wm-lines .link').map(el => el.dataset.card), ['chat-1']);
		// Folded away: still there
		t.click(t.mapRow('big').querySelector<HTMLElement>('.wm-twist')!);
		assert.deepStrictEqual(t.all('.wm-row').map(el => el.dataset.row), ['root', 'big', 'one']);
		// Neighbours with the same single session share its card
		assert.ok(t.mapRow('big').contains(t.card('chat-1')));
		t.click(t.all('.wm-new')[0]);
		assert.strictEqual(t.calls.at(-1), 'command aiCli.claudeUi.new');
	});

	test('a new chat: a button below the sessions, none where only goals are shown', () => {
		const shown = (t: ReturnType<typeof setup>) => {
			const place = t.all('.wm-new-place')[0];
			return [!place.hidden, t.widget.element.classList.contains('has-new')];
		};
		const beside = (t: ReturnType<typeof setup>) => t.all('.wm-new-place')[0].classList.contains('beside');
		const t = setup();
		const column = (which: string) => t.click(t.all(`[data-column="${which}"]`)[0]);
		assert.deepStrictEqual(shown(t), [true, true]);
		assert.strictEqual(t.all('.wm-scroll > *').at(-1), t.all('.wm-new-place')[0]);
		// In the column of the sessions, not below the goals too
		assert.strictEqual(beside(t), true);
		column('goals');
		assert.deepStrictEqual([shown(t), beside(t)], [[true, true], false]);
		t.click(t.all('.wm-new')[0]);
		assert.strictEqual(t.calls.at(-1), 'command aiCli.claudeUi.new');
		column('goals');
		column('sessions');
		assert.deepStrictEqual(shown(t), [false, false]);
		// No map yet: its sessions are listed, whatever was chosen
		assert.deepStrictEqual(shown(setup({ storage: t.storage, enabled: false })), [true, true]);
	});

	test('a card behind the button for a new chat is out of sight', async () => {
		const { t, scroller, seen, jump, touch } = await far();
		const place = t.all('.wm-new-place')[0];
		place.style.cssText = 'position: sticky; bottom: 0; height: 48px; z-index: 5;';
		touch();
		const show = (above: number) => {
			scroller.scrollTop += t.card('chat-1').getBoundingClientRect().top - (scroller.getBoundingClientRect().bottom - above);
			t.onMap.fire();
		};
		show(40);
		assert.strictEqual(jump(), TEXT.chatBelow);
		t.click(t.all('.wm-jump')[0]);
		assert.deepStrictEqual([seen('chat-1'), t.card('chat-1').getBoundingClientRect().bottom <= place.getBoundingClientRect().top, jump()], [true, true, undefined]);
	});

	const cardGoals = (card: HTMLElement) => [...card.querySelectorAll<HTMLElement>('[data-goal]')].map(el => [el.dataset.goal, el.querySelector('.where')!.textContent]);

	test('the card of the chat in front names its goals; a click goes to one, also a hidden one', () => {
		const state = fullState();
		const more = [...goals.map(g => g.id === 'three' ? { ...g, status: 'merged' as const, lines: [3, 4] } : g), goal('far', 'root', 'doing', []), goal('under', 'far', 'doing', [5]), goal('six', 'far', 'doing', [6])];
		const t = setup({ state: { ...state, map: { goals: more, journal: [...state.map.journal, line(4, 's1'), line(5, 's1'), line(6, 's6')] }, conversations: new Map([...state.conversations, conversation('s6', 'new')]) } });
		const toggle = () => t.card('chat-1').querySelector<HTMLElement>('[data-goals]')!;
		assert.deepStrictEqual(cardGoals(t.card('chat-1')), [['under', TEXT.sameRow], ['three', TEXT.goalHidden], ['big', TEXT.goalAbove]]);
		assert.ok(t.card('chat-1').textContent!.includes(inBranch('big')));
		// The last ones behind a button
		t.click(t.card('chat-1').querySelector<HTMLElement>('[data-goals="all"]')!);
		assert.deepStrictEqual(cardGoals(t.card('chat-1')).slice(3), [['one', TEXT.goalAbove]]);
		t.click(toggle());
		assert.deepStrictEqual([cardGoals(t.card('chat-1')), mainWindow.document.activeElement], [[], toggle()]);
		t.click(toggle());
		// One goal, that of its row: nothing to add
		assert.strictEqual(t.card('new').querySelector('.wm-card-goals'), null);
		t.click(t.card('chat-1').querySelector<HTMLElement>('[data-goal="big"]')!);
		assert.deepStrictEqual(t.all('.wm-found').map(el => el.dataset.row), ['big']);
		// Finished: the level that shows it
		t.click(t.card('chat-1').querySelector<HTMLElement>('[data-goal="three"]')!);
		assert.deepStrictEqual(t.all('.wm-found').map(el => el.dataset.row), ['three']);
		assert.strictEqual(t.all('[data-level="all"]')[0].getAttribute('aria-pressed'), 'true');
		// None of these opened the chat
		assert.deepStrictEqual(t.calls, []);
		t.click(t.mapRow('big'));
		assert.strictEqual(t.all('.wm-found').length, 0);
	});

	test('a session whose work is all finished is one line, until something is left of it or it is in view', async () => {
		const state = (two: IWorkMapGoal['status']): IWorkMapState => ({
			projectName: 'p', conversations: new Map([conversation('s1', 'chat-1'), conversation('s2', 'chat-2'), conversation('s3')]),
			map: { goals: [goal('root', undefined, 'doing'), goal('left', 'root', 'doing', [1]), goal('one', 'root', 'merged', [3]), goal('two', 'root', two, [2]), goal('three', 'root', 'merged', [2])], journal: [line(1, 's1'), line(2, 's2'), line(3, 's3')] },
		});
		const t = setup({ state: state('confirmed'), rows: [row('chat-1'), row('chat-2'), row('new')] });
		t.click(t.all('[data-level="all"]')[0]);
		const folded = () => t.all('.ss-row.folded').map(el => el.dataset.key).sort();
		assert.deepStrictEqual(folded(), ['chat-2', 'closed:s3']);
		// Agents say it is done, the user has not checked: work left
		t.data.state = state('unchecked');
		t.onMap.fire();
		assert.deepStrictEqual(folded(), ['closed:s3']);
		t.data.state = state('confirmed');
		for (const [changed, expected] of [[{ state: 'doneUnseen' }, false], [{ state: 'working' }, false], [{ state: 'idle' }, true]] as const) {
			t.data.rows = [row('chat-1'), row('chat-2', changed), row('new')];
			t.onRows.fire();
			await settle();
			assert.strictEqual(folded().includes('chat-2'), expected, changed.state);
		}
		t.click(t.card('chat-2'));
		t.data.active = 'chat-2';
		t.onRows.fire();
		await settle();
		assert.deepStrictEqual([t.calls, folded()], [['reveal chat-2'], ['closed:s3']]);
	});

	test('a card says in words that its session waits for the user, and what it did in Vietnamese', () => {
		const t = setup({ rows: [row('chat-1', { state: 'needs' }), row('done', { state: 'doneUnseen' }), row('failed', { state: 'error' }), row('ext:1', { kind: 'external', tabId: undefined, state: 'doneUnseen' })] });
		t.click(t.all('[data-level="all"]')[0]);
		const tag = (key: string) => t.card(key).querySelector('.wm-tag')?.textContent;
		assert.deepStrictEqual(['chat-1', 'done', 'failed', 'ext:1'].map(tag), [`${CARD_TAG.needs} · ${TEXT.shownSession}`, CARD_TAG.doneUnseen, CARD_TAG.error, undefined]);
		assert.deepStrictEqual(['done', 'ext:1'].map(key => t.card(key).querySelector('.ss-changes')!.textContent), [CARD_TEXT.noChanges, CARD_TEXT.outside]);
		// Only the goals are shown: on the button in place of the card
		t.click(t.all('[data-column="sessions"]')[0]);
		assert.strictEqual(t.all('.wm-sessions-of.current')[0].textContent, CARD_TAG.needs);
	});

	test('the short tree: the goals of the chat in front, the others on a click; it is remembered', () => {
		const t = setup();
		const shown = (w = t) => w.all('.wm-row').map(el => el.dataset.row);
		t.click(t.all('[data-level="all"]')[0]);
		const whole = shown();
		t.click(t.all('[data-short]')[0]);
		assert.deepStrictEqual(shown(), ['root', 'big', 'big/*others:two', 'one', 'big/*others:three']);
		t.click(t.mapRow('big/*others:two'));
		assert.deepStrictEqual(shown(), ['root', 'big', 'two', 'one', 'big/*others:three']);
		assert.ok(setup({ storage: t.storage }).mapRow('big/*others:two'));
		t.click(t.all('[data-short]')[0]);
		assert.deepStrictEqual(shown(), whole);
	});

	test('the short tree: one card beside the goals of the chat in front, a line from each; other open sessions above', async () => {
		const state = fullState();
		const t = setup({ state: { ...state, map: { ...state.map, goals: state.map.goals.map(g => g.id === 'two' ? { ...g, lines: [1, 2] } : g) }, conversations: new Map([...state.conversations, conversation('s2', 'new')]) } });
		t.click(t.all('[data-level="all"]')[0]);
		t.click(t.all('[data-short]')[0]);
		await settle();
		assert.deepStrictEqual(t.all('.wm-section').map(el => el.textContent), [TEXT.otherOpenSessions, TEXT.sessionInFront]);
		assert.deepStrictEqual(t.all('.wm-row').map(el => el.dataset.row), ['root', 'two/*session', 'big', 'one', 'two', 'big/*others:three']);
		assert.deepStrictEqual([t.all('.ss-row[data-key="chat-1"]').length, !!t.card('chat-1').closest('.wm-front-cards'), t.mapRow('two/*session').contains(t.card('new'))], [1, true, true]);
		// They are beside it: not named on it once more
		assert.deepStrictEqual([t.card('chat-1').querySelector('.wm-tag')!.textContent, t.card('chat-1').querySelector('.wm-card-goals')], [shownSessionGoals(3), null]);
		assert.deepStrictEqual(t.all('.wm-lines .front').map(el => el.dataset.row), ['big', 'one', 'two']);
		assert.strictEqual(t.all('.wm-lines .link').length, 0);
		t.mapRow('one').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
		await new Promise(resolve => setTimeout(resolve, 150));
		assert.deepStrictEqual(t.all('.wm-lines .front.wm-lit').map(el => el.dataset.row), ['one']);
		// Dashed where goals are left out
		assert.strictEqual(t.all('.wm-lines .gap').length, 1);
		// Nothing folds here
		assert.strictEqual(t.mapRow('big').querySelector('.wm-twist'), null);
		// The goal both work on: to its own row
		assert.ok(t.mapRow('two/*session').textContent!.includes(TEXT.againInFront));
		t.click(t.mapRow('two/*session'));
		assert.deepStrictEqual(t.all('.wm-found').map(el => el.dataset.row), ['two']);
		const key = (el: HTMLElement, code: string) => { el.focus(); el.dispatchEvent(new KeyboardEvent('keydown', { key: code, bubbles: true })); return mainWindow.document.activeElement; };
		assert.strictEqual(key(t.mapRow('one'), 'ArrowRight'), t.card('chat-1'));
		assert.strictEqual(key(t.card('chat-1'), 'ArrowLeft'), t.mapRow('big'));
		// Another chat comes to front
		t.data.active = 'new';
		t.onRows.fire();
		await settle();
		assert.deepStrictEqual(t.all('.wm-front-cards .ss-row').map(el => el.dataset.key), ['new']);
	});

	test('the short tree: going to a sub session moves no card and hides no goal; a line from each goal to its own session', async () => {
		const state: IWorkMapState = {
			projectName: 'p', conversations: new Map([conversation('s1', 'main'), conversation('s2', 'sub-1'), conversation('s3', 'sub-2')]),
			map: { goals: [goal('root', undefined, 'doing'), goal('work', 'root', 'doing', [1]), goal('one', 'work', 'doing', [2]), goal('two', 'work', 'doing', [3]), goal('other', 'root', 'doing')], journal: [line(1, 's1'), line(2, 's2'), line(3, 's3')] },
		};
		const t = setup({ state, active: 'main', rows: [row('main'), row('sub-1', { parentKey: 'main' }), row('sub-2', { parentKey: 'main' })] });
		t.click(t.all('[data-short]')[0]);
		const seen = async (active: string) => {
			t.data.active = active;
			t.onRows.fire();
			await settle();
			return [t.all('.wm-row').map(el => el.dataset.row), t.all('.wm-front-cards .ss-row').map(el => el.dataset.key), t.all('.wm-lines .front').map(el => `${el.dataset.row} ${el.dataset.card}`).sort()];
		};
		const first = await seen('main');
		assert.deepStrictEqual(first, [['root', 'root/*others:other', 'work', 'one', 'two'], ['main', 'sub-1', 'sub-2'], ['one sub-1', 'two sub-2', 'work main']]);
		// What was opened stays open too
		t.click(t.mapRow('root/*others:other'));
		const opened = await seen('main');
		for (const active of ['sub-2', 'sub-1', 'main']) {
			assert.deepStrictEqual(await seen(active), opened, active);
			assert.strictEqual(t.card(active).querySelector('.wm-tag')!.textContent, shownSessionGoals(1));
		}
	});

	test('a sub session that worked on no goal yet is under its parent on the tree, not below it', () => {
		const t = setup({ rows: [row('chat-1'), row('new'), row('sub', { parentKey: 'chat-1' }), row('sub-new', { parentKey: 'new' })] });
		t.click(t.all('[data-level="all"]')[0]);
		const cards = [...t.mapRow('one').querySelectorAll<HTMLElement>('.ss-row')];
		assert.deepStrictEqual(cards.map(el => [el.dataset.key, el.classList.contains('child'), el.classList.contains('last')]), [['chat-1', false, false], ['sub', true, true]]);
		assert.deepStrictEqual(t.listed('loose'), ['new', 'sub-new']);
		assert.ok(t.card('sub-new').classList.contains('child'));
	});

	test('a conversation open in two tabs has one card, on its goal', () => {
		const rows = [row('copy'), row('chat-1'), row('new')];
		const conversationOf = (key: string) => key === 'new' ? undefined : 's1';
		const atAll = (options: Parameters<typeof setup>[0]) => {
			const t = setup(options);
			t.click(t.all('[data-level="all"]')[0]);
			return t;
		};
		const t = atAll({ rows, conversationOf });
		assert.deepStrictEqual(t.listed('loose'), ['new']);
		assert.deepStrictEqual(t.all('.ss-row[data-key="chat-1"]').map(el => el.closest<HTMLElement>('.wm-row')?.dataset.row), ['one']);
		assert.strictEqual(t.card('copy'), undefined);
		// The tab the map knew was just closed: the other one is not lost meanwhile
		assert.deepStrictEqual(atAll({ rows: [rows[0], rows[2]], conversationOf }).listed('loose'), ['copy', 'new']);
	});

	test('clicks: a goal opens its text in place, a card its chat', () => {
		const t = setup();
		t.click(t.mapRow('one'));
		assert.strictEqual(t.mapRow('one').nextElementSibling?.textContent, `2/12${new Date().getFullYear() === 2026 ? '' : '/2026'} · ${STATUS_WORD.todo}. note of one`);
		assert.deepStrictEqual(t.calls, []);
		t.click(t.card('chat-1'));
		t.click(t.card('closed:s2'));
		// Outside this window: where it is, not a second copy of it
		t.click(t.all('[data-level="all"]')[0]);
		t.click(t.card('ext:1'));
		assert.deepStrictEqual(t.calls, ['reveal chat-1', 'open s2', 'dialog']);
		assert.ok(t.card('closed:s3').classList.contains('cannot-open') && t.card('closed:s3').title.includes(TEXT.cannotOpen));
		assert.ok(t.all('.wm-text').length === 1);
		t.card('omp').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
		assert.deepStrictEqual(t.menu(), ['Open tab', 'Rename…', '', 'Send Result To', 'Send Result When Done To', '', 'Close tab']);
		// A chat's Split is here too, as in its tab's menu
		t.card('chat-1').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
		assert.deepStrictEqual(t.menu().slice(3, 5), ['Split Right', 'Split Down']);
	});

	test('a goal: its name and how it stands, one that waits for the user always in words; the rest when it is open', () => {
		const state = fullState();
		const way = { id: 'w', title: 'the way', status: 'chosen' as const, reason: 'it is short', quote: '', replacedBy: '', lines: [] };
		const status = { one: 'needs_user', three: 'merged' } as Record<string, IWorkMapGoal['status']>;
		const t = setup({ state: { ...state, map: { ...state.map, goals: goals.map(g => ({ ...g, status: status[g.id] ?? g.status, approaches: g.id === 'three' ? [way] : [] })) } } });
		t.click(t.all('[data-level="all"]')[0]);
		const text = (key: string, selector: string) => [...t.mapRow(key).querySelectorAll(selector)].map(el => el.textContent);
		assert.deepStrictEqual(['big', 'one', 'three'].map(key => [text(key, '.wm-status'), text(key, '.wm-counts')]),
			[[[STATUS_WORD.needs_user], [goalCount(3)]], [[STATUS_WORD.needs_user], []], [[STATUS_SHORT.merged], []]]);
		// Folded away: the branch still says it
		t.click(t.mapRow('big').querySelector<HTMLElement>('.wm-twist')!);
		assert.deepStrictEqual(text('big', '.wm-status'), [STATUS_WORD.needs_user]);
		t.click(t.mapRow('big').querySelector<HTMLElement>('.wm-twist')!);

		assert.deepStrictEqual([text('three', '.wm-way span'), t.mapRow('three').getAttribute('aria-expanded'), t.mapRow('three').textContent!.includes('note of')], [['the way'], 'false', false]);
		const press = () => { t.mapRow('three').focus(); t.mapRow('three').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); };
		press();
		assert.deepStrictEqual([text('three', '.wm-way span'), t.mapRow('three').getAttribute('aria-expanded')], [['the way'], 'true']);
		const open = t.all('.wm-text')[0];
		assert.ok(open.id === t.mapRow('three').getAttribute('aria-describedby') && ['3/12', STATUS_WORD.merged, 'note of three', 'it is short'].every(part => open.textContent!.includes(part)), open.textContent!);
		press();
		assert.deepStrictEqual([t.all('.wm-text').length, t.mapRow('three').getAttribute('aria-expanded')], [0, 'false']);
	});

	test('a finished goal tells its result: how it was reached, else its note; not one that was dropped', () => {
		const state = fullState();
		const status = { one: 'merged', two: 'dropped', three: 'todo' } as Record<string, IWorkMapGoal['status']>;
		const t = setup({ state: { ...state, map: { ...state.map, goals: goals.map(g => ({ ...g, status: status[g.id] ?? g.status })) } } });
		t.click(t.all('[data-level="all"]')[0]);
		const result = (key: string) => t.mapRow(key).querySelector('.wm-way span')?.textContent;
		assert.deepStrictEqual(['one', 'two', 'three'].map(result), ['note of one', undefined, undefined]);
		// Open, its text says it
		t.click(t.mapRow('one'));
		assert.strictEqual(result('one'), undefined);
	});

	test('the box around a big goal goes on over its open text and follows what is folded', () => {
		const t = setup();
		const boxes = () => t.all('.wm-block').map(el => [el.dataset.row, ...['first', 'last'].filter(part => el.classList.contains(`wm-block-${part}`))].join(' '));
		assert.deepStrictEqual(boxes(), ['big first', 'two', 'one', 'three last']);
		const kept = t.mapRow('two');
		t.click(t.mapRow('big'));
		t.click(t.mapRow('three'));
		assert.deepStrictEqual(boxes(), ['big first', 'two', 'one', 'three', 'three#text last']);
		t.click(t.mapRow('big'));
		assert.deepStrictEqual(boxes(), ['big first', 'big#text', 'two', 'one', 'three last']);
		assert.strictEqual(t.mapRow('two'), kept);
	});

	test('updates keep what is open and focused, and the untouched cards', async () => {
		const t = setup();
		t.click(t.all('[data-level="all"]')[0]);
		await settle();
		t.click(t.mapRow('one'));
		t.mapRow('two').focus();
		const kept = t.card('closed:s2');
		t.data.state = { ...fullState(), map: { ...fullState().map, goals: goals.map(g => g.id === 'one' ? { ...g, status: 'merged' } : g) } };
		t.onMap.fire();
		assert.ok(t.all('.wm-text')[0].textContent!.includes(STATUS_WORD.merged));
		assert.strictEqual(mainWindow.document.activeElement, t.mapRow('two'));
		assert.strictEqual(t.card('closed:s2'), kept);
		// While the button is held nothing is replaced
		t.data.rows = [...t.data.rows, row('later')];
		const pressed = t.card('new');
		pressed.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
		t.onRows.fire();
		await settle();
		assert.strictEqual(t.card('later'), undefined);
		pressed.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }));
		await settle();
		assert.ok(t.card('later'));
	});

	test('columns, level and folding are remembered; one column always stays', () => {
		const t = setup();
		const column = (which: string) => t.all(`[data-column="${which}"]`)[0];
		t.click(column('goals'));
		assert.strictEqual(t.all('.wm-row').length, 0);
		assert.deepStrictEqual(t.listed('open'), ['chat-1', 'new', 'omp', 'ext:1']);
		t.click(column('sessions'));
		assert.strictEqual(column('sessions').getAttribute('aria-pressed'), 'true');
		t.click(column('goals'));
		t.click(column('sessions'));
		assert.deepStrictEqual(t.all('.wm-row .wm-sessions-of').map(el => el.textContent), [TEXT.shownSession, sessionCount(1), TEXT.shownSession, sessionCount(1)]);
		t.click(t.all('[data-level="goals"]')[0]);
		assert.deepStrictEqual(t.all('.wm-row').map(el => el.dataset.row), ['root', 'big', 'one']);
		const again = setup({ storage: t.storage });
		assert.deepStrictEqual(again.all('.wm-row').map(el => el.dataset.row), ['root', 'big', 'one']);
		assert.strictEqual(again.widget.shownColumns, 'goals');
	});

	test('keyboard: arrows move, fold and reach the card, Enter opens', () => {
		const t = setup();
		const press = (key: string) => mainWindow.document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
		const at = () => (mainWindow.document.activeElement as HTMLElement).dataset.row ?? (mainWindow.document.activeElement as HTMLElement).dataset.key;
		t.mapRow('root').focus();
		press('ArrowDown');
		press('ArrowDown');
		assert.strictEqual(at(), 'two');
		press('ArrowRight');
		assert.strictEqual(at(), 'closed:s2');
		press('Enter');
		assert.deepStrictEqual(t.calls, ['open s2']);
		press('ArrowDown');
		assert.strictEqual(at(), 'chat-1');
		press('ArrowLeft');
		assert.strictEqual(at(), 'one');
		press('Enter');
		assert.strictEqual(t.all('.wm-text').length, 1);
		press('ArrowLeft');
		assert.strictEqual(at(), 'big');
		press('ArrowLeft');
		assert.strictEqual(t.mapRow('big').getAttribute('aria-expanded'), 'false');
		assert.strictEqual(at(), 'big');
	});

	test('without a map: why, and the sessions', () => {
		const note = (t: ReturnType<typeof setup>) => [t.all('.wm-note').map(el => el.textContent), t.listed('open').length, t.all('.wm-bar')[0].hidden];
		assert.deepStrictEqual(note(setup({ state: undefined })), [[TEXT.loading], 4, true]);
		assert.deepStrictEqual(note(setup({ state: undefined, failed: true })), [[TEXT.notRead], 4, true]);
		assert.deepStrictEqual(note(setup({ state: undefined, noFolder: true })), [[TEXT.noFolder], 4, true]);
		assert.deepStrictEqual(note(setup({ state: undefined, enabled: false })), [[], 4, true]);
		assert.deepStrictEqual(note(setup({ state: undefined, enabled: false, rows: [] })), [[TEXT.noSessions], 0, true]);
		assert.deepStrictEqual(note(setup({ state: { projectName: 'p', map: { goals: [goals[0]], journal: [] }, conversations: new Map() } })), [[TEXT.noMap], 4, true]);
	});

	test('without a map but with old conversations: asks whether to build it from them', async () => {
		const state: IWorkMapState = { projectName: 'p', map: { goals: [goals[0]], journal: [] }, conversations: new Map([conversation('s1', 'chat-1'), conversation('s2'), conversation('s3')]) };
		const seen = (t: ReturnType<typeof setup>) => [t.all('.wm-note').map(el => el.textContent), t.all('.wm-ask button').map(el => el.textContent)];
		const asks = [[askHistory(2)], [TEXT.buildFromHistory, TEXT.notNow]];
		const t = setup({ state });
		assert.deepStrictEqual(seen(t), asks);
		// Not replaced under the pointer
		const button = t.all('.wm-ask button')[0];
		t.onMap.fire();
		assert.strictEqual(t.all('.wm-ask button')[0], button);

		t.click(button);
		t.data.rows = [...t.data.rows, row('builder')];
		t.onRows.fire();
		await settle();
		assert.deepStrictEqual([t.calls, seen(t)], [['build'], [[TEXT.building], []]]);
		// Known again after a reload; closed without a tree, the question is back
		assert.deepStrictEqual(seen(setup({ state, storage: t.storage, rows: [row('builder')] })), [[TEXT.building], []]);
		assert.deepStrictEqual(seen(setup({ state, storage: t.storage })), asks);

		// Declined: not asked again, but still possible
		const other = setup({ state });
		other.click(other.all('.wm-ask button')[1]);
		const declined = [[TEXT.noMap], [TEXT.buildFromHistory]];
		assert.deepStrictEqual(seen(other), declined);
		assert.deepStrictEqual(seen(setup({ state, storage: other.storage })), declined);
		assert.deepStrictEqual(other.calls, []);
	});

	test('everything finished: a note in place of the goals, until "all" is chosen', () => {
		const full = fullState();
		const t = setup({ state: { ...full, map: { ...full.map, goals: goals.map(g => g.id === 'root' ? g : { ...g, status: 'confirmed' }) } } });
		const seen = () => [t.all('.wm-row').map(el => el.dataset.row), t.all('.wm-note').map(el => el.textContent)];
		assert.deepStrictEqual(seen(), [['root'], [TEXT.allFinished]]);
		// Its chat is hidden with it, and is at its goal again at "all"
		assert.deepStrictEqual([t.listed('loose'), t.card('chat-1')], [[], undefined]);
		t.click(t.all('[data-level="all"]')[0]);
		assert.ok(t.card('chat-1').closest('.wm-row'));
		assert.deepStrictEqual(t.all('.wm-note').length, 0);
		assert.ok(t.all('.wm-row').length > 5);
	});

	/** A branch of 60 goals in a view of 400px, scrolled into its middle */
	async function scrolled() {
		const state = (status: (i: number) => IWorkMapGoal['status'], latest?: string): IWorkMapState => ({
			projectName: 'p', conversations: new Map(),
			map: { journal: [line(1, 's1')], goals: [goal('root', undefined, 'doing'), goal('big', 'root', 'doing'), ...Array.from({ length: 60 }, (_, i) => goal(`g${i}`, 'big', status(i), `g${i}` === latest ? [1] : []))] },
		});
		const t = setup({ state: state(i => i < 2 ? 'merged' : 'todo'), rows: [] });
		const scroller = t.all('.wm-scroll')[0];
		scroller.style.height = '400px';
		scroller.style.overflow = 'auto';
		await settle();
		// The first drawing in a laid out view scrolls to the chat in front
		t.onMap.fire();
		scroller.dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
		scroller.scrollTop = 1000;
		const view = scroller.getBoundingClientRect();
		const inSight = t.all('.wm-row').filter(el => el.getBoundingClientRect().top >= view.top && el.getBoundingClientRect().top < view.bottom).map(el => el.dataset.row!);
		assert.ok(inSight.length > 3 && inSight[0] !== 'root');
		return { t, inSight, top: (key: string) => t.mapRow(key).getBoundingClientRect().top, set: (status: (i: number) => IWorkMapGoal['status'], latest?: string) => { t.data.state = state(status, latest); t.onMap.fire(); } };
	}

	for (const [name, status] of [['finished', 'merged'], ['moved to the end', 'todo']] as const) {
		test(`the view stays where it is when its first row is ${name}`, async () => {
			const { t, inSight, top, set } = await scrolled();
			const before = top(inSight[1]);
			set(i => i < 2 ? 'merged' : `g${i}` === inSight[0] ? status : 'todo', inSight[0]);
			assert.strictEqual(t.all('.wm-row').at(-1)!.dataset.row === inSight[0], status === 'todo');
			assert.ok(Math.abs(top(inSight[1]) - before) < 1, `${before} -> ${top(inSight[1])}`);
		});
	}

	test('nothing in sight is left: the branch it was in', async () => {
		const { t, inSight, set } = await scrolled();
		const gone = new Set(inSight);
		set(i => i < 2 || gone.has(`g${i}`) ? 'merged' : 'todo');
		const view = t.all('.wm-scroll')[0].getBoundingClientRect();
		const { top } = t.mapRow('big').getBoundingClientRect();
		assert.ok(top >= view.top - 1 && top < view.bottom);
	});

	test('a focused row keeps the focus when it moves', async () => {
		const { t, inSight, set } = await scrolled();
		t.mapRow(inSight[2]).focus();
		set(i => i < 2 ? 'merged' : 'todo', inSight[2]);
		assert.strictEqual(t.all('.wm-row').at(-1)!.dataset.row, inSight[2]);
		assert.strictEqual(mainWindow.document.activeElement, t.mapRow(inSight[2]));
	});

	/** 60 goals in a view of 400px; `chat-1` works at `g50`, `chat-2` at `g5` */
	async function far(active = 'chat-1') {
		const state = (at: string): IWorkMapState => ({
			projectName: 'p', conversations: new Map([conversation('s1', 'chat-1'), conversation('s2', 'chat-2')]),
			map: {
				// Each goal was worked on after the one before it: they stay in this order
				journal: [line(1, 's1'), line(2, 's2'), ...Array.from({ length: 60 }, (_, i) => ({ ...line(100 + i, 'before'), at: `2026-12-10T00:${String(i).padStart(2, '0')}:00.000Z` }))],
				goals: [goal('root', undefined, 'doing'), goal('big', 'root', 'doing'), ...Array.from({ length: 60 }, (_, i) => goal(`g${i}`, 'big', 'todo', [...`g${i}` === at ? [1] : i === 5 ? [2] : [], 100 + i]))],
			},
		});
		const t = setup({ state: state('g50'), rows: [row('chat-1'), row('chat-2')], active });
		const scroller = t.all('.wm-scroll')[0];
		scroller.style.height = '400px';
		scroller.style.overflow = 'auto';
		await settle();
		const seen = (key: string) => {
			const view = scroller.getBoundingClientRect(), rect = t.card(key).getBoundingClientRect();
			return rect.top >= view.top && rect.bottom <= view.bottom;
		};
		const jump = () => { const button = t.all('.wm-jump')[0]; return button.hidden ? undefined : button.textContent; };
		return { t, scroller, seen, jump, moveTo: (goal: string) => { t.data.state = state(goal); t.onMap.fire(); }, touch: () => scroller.dispatchEvent(new WheelEvent('wheel', { bubbles: true })) };
	}

	test('opened at its end, and there until the user touches it or another chat comes to front', async () => {
		const { t, scroller, seen, moveTo, touch } = await far('chat-2');
		// The height is rounded, the scroll position is not
		const fromEnd = () => Math.floor(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop);
		assert.deepStrictEqual([fromEnd(), scroller.scrollTop > 0, seen('chat-2')], [0, true, false]);
		moveTo('g20');
		await settle();
		assert.strictEqual(fromEnd(), 0);
		touch();
		scroller.scrollTop = 300;
		moveTo('g30');
		await settle();
		assert.ok(fromEnd() > 0);
		t.widget.showEnd();
		assert.strictEqual(fromEnd(), 0);
		t.data.active = 'chat-1';
		t.onRows.fire();
		await settle();
		assert.deepStrictEqual([seen('chat-1'), fromEnd() > 0], [true, true]);
	});

	test('the chat in front stays in sight: when another comes to front, when its goal changes', async () => {
		const { t, seen, jump, moveTo } = await far();
		t.data.active = 'chat-2';
		t.onRows.fire();
		await settle();
		assert.deepStrictEqual([seen('chat-2'), seen('chat-1'), jump()], [true, false, undefined]);
		t.data.active = 'chat-1';
		t.onRows.fire();
		await settle();
		moveTo('g20');
		assert.deepStrictEqual([seen('chat-1'), jump()], [true, undefined]);
	});

	test('reading elsewhere: the view stays, a button leads back to the chat', async () => {
		const { t, scroller, seen, jump, moveTo, touch } = await far();
		touch();
		scroller.scrollTop = 0;
		moveTo('g40');
		await settle();
		assert.deepStrictEqual([scroller.scrollTop, seen('chat-1'), jump()], [0, false, TEXT.chatBelow]);
		// A file in front for a while is not another chat
		t.data.active = undefined;
		t.onRows.fire();
		await settle();
		assert.strictEqual(jump(), undefined);
		t.data.active = 'chat-1';
		t.onRows.fire();
		await settle();
		assert.strictEqual(scroller.scrollTop, 0);
		scroller.scrollTop = scroller.scrollHeight;
		moveTo('g3');
		await settle();
		assert.strictEqual(jump(), TEXT.chatAbove);
		t.click(t.all('.wm-jump')[0]);
		assert.deepStrictEqual([seen('chat-1'), jump()], [true, undefined]);
	});

	test('a session that waits for the user out of sight: a button at the foot goes to it; the view never moves by itself', async () => {
		const { t, scroller, seen, touch } = await far();
		const jump = t.all('.wm-jump:not(.waiting)')[0];
		const waiting = () => { const button = t.all('.wm-jump.waiting')[0]; return button.hidden ? undefined : button.textContent; };
		t.click(jump);
		touch();
		const place = () => Math.round(t.card('chat-1').getBoundingClientRect().top - scroller.getBoundingClientRect().top), before = place();
		const calling = () => t.all('.ss-row.calling').map(el => el.dataset.key);
		assert.deepStrictEqual([seen('chat-1'), waiting(), calling()], [true, undefined, []]);
		const change = async (one: ISessionRow['state'], two: ISessionRow['state'], ...more: ISessionRow[]) => {
			t.data.rows = [row('chat-1', { state: one }), row('chat-2', { state: two }), ...more];
			t.onRows.fire();
			await settle();
		};
		await change('idle', 'working');
		assert.deepStrictEqual([waiting(), calling()], [undefined, []]);
		await change('idle', 'doneUnseen');
		assert.deepStrictEqual([waiting(), calling(), place()], [waitingOutOfSight(1, 'above'), ['chat-2'], before]);
		// Both go to the end of the tree, and the view with the chat in front, which was in sight: nothing to go to
		await change('needs', 'needs');
		assert.deepStrictEqual([seen('chat-1'), seen('chat-2'), waiting(), calling().sort()], [true, true, undefined, ['chat-1', 'chat-2']]);
		touch();
		scroller.scrollTop = 0;
		t.onMap.fire();
		assert.deepStrictEqual([scroller.scrollTop, waiting()], [0, waitingOutOfSight(2, 'below')]);
		t.click(t.all('.wm-jump.waiting')[0]);
		assert.deepStrictEqual([seen('chat-2'), waiting()], [true, undefined]);
		touch();
		scroller.scrollTop = 0;
		t.onMap.fire();
		// The way to the chat in front is beside it, where there is room
		assert.strictEqual(jump.hidden, false);
		t.widget.element.style.width = '200px';
		t.onMap.fire();
		await settle();
		assert.deepStrictEqual([jump.hidden, waiting()], [true, waitingOutOfSight(2, 'below')]);
		await change('idle', 'idle');
		assert.deepStrictEqual([waiting(), jump.hidden], [undefined, false]);
	});

	test('a session that waits for the user in a folded branch, or at no goal: the button unfolds the way to it', async () => {
		const { t, seen } = await far();
		const button = () => t.all('.wm-jump.waiting')[0];
		t.data.rows = [row('chat-1'), row('chat-2'), row('new', { state: 'needs' })];
		t.onRows.fire();
		await settle();
		assert.deepStrictEqual([button().textContent, t.card('new')], [waitingOutOfSight(1, undefined), undefined]);
		t.click(button());
		assert.deepStrictEqual([seen('new'), button().hidden], [true, true]);

		// Only the sessions are shown, and the list of the open ones is folded
		t.click(t.all('[data-column="goals"]')[0]);
		t.click(t.all('[data-list="open"]')[0]);
		assert.deepStrictEqual([t.card('new'), button().hidden], [undefined, false]);
		t.click(button());
		assert.deepStrictEqual([seen('new'), button().hidden], [true, true]);
	});

	suite('being worked on', () => {
		const MINUTE = 60_000;
		/** `chat-1` works on `one` and `two`; its last words came `after` its journal line (or before it) */
		function working(options: { after?: boolean; state?: ISessionRow['state']; active?: string; remaining?: string } = {}) {
			const at = Date.now() - 60 * MINUTE;
			const chosen = { id: 'way', title: 'the way', status: 'chosen' as const, reason: '', quote: '', replacedBy: '', lines: [] };
			const lastSaid = { text: 'do it', at: at + (options.after ? 30 : -30) * MINUTE };
			const state: IWorkMapState = {
				projectName: 'p',
				map: {
					goals: [goal('root', undefined, 'doing'), goal('big', 'root', 'doing', [2]), { ...goal('one', 'big', 'doing', [2]), approaches: [chosen] }, goal('two', 'big', 'doing', [2]), { ...goal('three', 'big', 'todo', [1]), note: '', approaches: [chosen] }],
					journal: [line(1, 's3'), { ...line(2, 's1'), at: new Date(at).toISOString(), goal: 'the wish', remaining: options.remaining ?? 'the rest' }],
				},
				conversations: new Map([conversation('s1', 'chat-1'), conversation('s3')].map(([id, c]): [string, IWorkMapConversation] => [id, id === 's1' ? { ...c, lastSaid } : c])),
			};
			const t = setup({ state, rows: [row('chat-1', { state: options.state ?? 'needs' }), row('new')], active: options.active });
			const css = mainWindow.document.createElement('style');
			// What the test checks of workMap.css
			css.textContent = '@keyframes t { 50% { opacity: 0.5; } } .wm-row.wm-current:is(.waiting, .running) .wm-now .wm-mark, .wm-live .moving { animation: t 2s infinite; }';
			t.widget.element.append(css);
			// Lines are drawn once it is laid out
			t.onMap.fire();
			return { ...t, framed: () => t.all('.wm-current').map(el => el.dataset.row), text: (selector: string, key = 'one') => [...t.mapRow(key).querySelectorAll(selector)].map(el => el.textContent) };
		}

		test('each goal has its approach below its name; those an agent is at are framed, with what the user wanted', () => {
			const t = working();
			assert.deepStrictEqual([t.framed(), t.text('.wm-badge')], [['one', 'two'], [currentLabel('waiting')]]);
			assert.deepStrictEqual([t.text('.wm-way span'), t.text('.wm-way span', 'three'), t.text('.wm-way', 'two')], [['the way'], ['the way'], []]);
			// The note is in the open text; the frame says itself that it is being worked on
			assert.deepStrictEqual([t.text('.wm-title > small', 'three'), t.text('.wm-status'), t.text('.wm-status', 'three')], [[], [], [STATUS_SHORT[t.data.state!.map.goals.find(g => g.id === 'three')!.status]]]);
			assert.deepStrictEqual(t.text('.wm-want > *'), [TEXT.youWant, 'the wish', `${TEXT.youWrote}: “do it” · ${timeAgo(Date.now() - 90 * MINUTE)}`]);
			assert.deepStrictEqual(t.text('.wm-left'), [`${TEXT.left} the rest`]);
			const label = t.mapRow('one').getAttribute('aria-label')!;
			assert.ok(['the way', 'the wish', 'do it', 'the rest'].every(part => label.includes(part)), label);
			assert.deepStrictEqual([t.mapRow('one').getAttribute('aria-current'), t.mapRow('three').getAttribute('aria-current')], ['true', null]);
			assert.deepStrictEqual(working({ remaining: '' }).text('.wm-left'), []);
		});

		test('each running session has its frames and lines; what one left behind has none', async () => {
			const at = new Date().toISOString();
			const begin = (n: number, sessionId: string) => ({ ...line(n, sessionId), at, goal: `wish ${n}`, outcome: 'unfinished' as const, result: '', remaining: '' });
			const started = (id: string, n: number): IWorkMapGoal => ({ ...goal(id, 'root', 'doing', [n]), started: [n] });
			const state: IWorkMapState = {
				projectName: 'p',
				map: {
					goals: [goal('root', undefined, 'doing'), started('left', 1), started('one', 3), started('two', 3), started('other', 4)],
					journal: [begin(1, 's1'), { ...begin(2, 's1'), result: 'so far' }, begin(3, 's1'), begin(4, 's2')],
				},
				conversations: new Map([conversation('s1', 'chat-1'), conversation('s2', 'chat-2')]),
			};
			const t = setup({ state, rows: [row('chat-1', { state: 'working' }), row('chat-2', { state: 'needs' })] });
			t.onMap.fire();
			const frames = () => t.all('.wm-current').map(el => [el.dataset.row, el.querySelector('.wm-badge')?.textContent, el.querySelector('.wm-want b')?.textContent]).sort();
			const lines = () => t.all('.wm-live path.live').map(el => [el.dataset.row, el.classList.contains('moving')]).sort();
			assert.deepStrictEqual(frames(), [['one', currentLabel('running'), 'wish 3'], ['other', currentLabel('waiting'), 'wish 4'], ['two', currentLabel('running'), 'wish 3']]);
			assert.deepStrictEqual(lines(), [['one', true], ['other', false], ['two', true]]);
			assert.ok(t.mapRow('left'), 'still a row');
			// Nobody is at anything: the last one
			t.data.rows = [row('chat-1'), row('chat-2')];
			t.onRows.fire();
			await settle();
			assert.deepStrictEqual([frames(), lines()], [[['other', currentLabel('latest'), 'wish 4']], [['other', false]]]);
		});

		test('words said after the last record come first, not as those behind the older intent', () => {
			const t = working({ after: true, state: 'working' });
			assert.deepStrictEqual(t.text('.wm-want > *'), [`${TEXT.youWrote} · ${timeAgo(Date.now() - 30 * MINUTE)}`, '“do it”', `${TEXT.before} the wish`]);
			assert.deepStrictEqual(t.text('.wm-badge'), [currentLabel('running')]);
		});

		test('no agent in a turn: what was worked on last, framed, standing still', () => {
			const t = working({ active: 'new', state: 'idle' });
			assert.deepStrictEqual([t.framed(), t.text('.wm-badge')], [['one', 'two'], [currentLabel('latest')]]);
			assert.strictEqual(t.all('.wm-current').some(el => el.classList.contains('waiting') || el.classList.contains('running') || el.hasAttribute('aria-current')), false);
			assert.strictEqual(t.all('.wm-live .moving').length, 0);
		});

		test('a line from each to the card is always there, its dashes move while the agent runs; none in one column', async () => {
			const t = working();
			const lines = () => t.all('.wm-live path.live').map(el => [el.dataset.row, el.classList.contains('moving')]);
			assert.deepStrictEqual(lines(), [['one', false], ['two', false]]);
			t.data.rows = [row('chat-1', { state: 'working' })];
			t.onRows.fire();
			await settle();
			assert.deepStrictEqual(lines(), [['one', true], ['two', true]]);
			t.click(t.all('.wm-short')[0]);
			assert.deepStrictEqual([lines(), t.framed()], [[['one', true], ['two', true]], ['one', 'two']]);
			t.click(t.all('[data-column="sessions"]')[0]);
			assert.deepStrictEqual([lines(), t.framed()], [[], ['one', 'two']]);
		});

		test('redraws do not start the animations over', () => {
			const t = working({ state: 'working' });
			const animations = () => [...t.all('.wm-now .wm-mark'), ...t.all('.wm-live .moving')].flatMap(el => el.getAnimations());
			const before = animations();
			assert.strictEqual(before.length, 4);
			t.onMap.fire();
			assert.deepStrictEqual(animations().map(a => before.includes(a)), Array(4).fill(true), 'nothing changed: the same ones');
			const { map } = t.data.state!;
			t.data.state = { ...t.data.state!, map: { ...map, goals: map.goals.map(g => g.id === 'one' ? { ...g, title: 'renamed' } : g) } };
			t.onMap.fire();
			assert.deepStrictEqual(animations().map(a => a.startTime), Array(4).fill(0), 'a mark drawn anew is in step with the others');
		});

		test('blinking can be turned off', async () => {
			const t = working();
			assert.strictEqual(t.widget.element.classList.contains('still'), false);
			await t.configuration.setUserConfiguration('aiCli', { workMap: { enabled: true, blink: false } });
			t.configuration.onDidChangeConfigurationEmitter.fire({ affectsConfiguration: (key: string) => key === 'aiCli.workMap.blink', source: ConfigurationTarget.USER } as unknown as IConfigurationChangeEvent);
			assert.strictEqual(t.widget.element.classList.contains('still'), true);
		});
	});

	test('questions: a dashed frame with the user\'s words and the conclusion, beside the work; answered only at "all"', async () => {
		const said = { text: 'nó có nút gì thế', at: Date.parse('2026-12-02T00:00:00.000Z') - 1 };
		const state = (status: IWorkMapGoal['status']): IWorkMapState => ({
			projectName: 'p', map: {
				goals: [goal('root', undefined, 'doing'), { ...goal('why', 'root', status, [2]), kind: 'question' }, { ...goal('work', 'root', 'doing', [1]), from: 'why' }],
				journal: [line(1, 's1'), line(2, 's1')],
			}, conversations: new Map([['s1', { ...conversation('s1', 'chat-1')[1], lastSaid: said }]]),
		});
		const t = setup({ state: state('doing'), rows: [row('chat-1', { state: 'working' })] });
		t.widget.element.style.width = '900px';
		await settle();
		const text = (key: string, selector: string) => t.mapRow(key).querySelector(selector)?.textContent;
		assert.deepStrictEqual(t.all('.wm-current').map(el => [el.dataset.row, el.classList.contains('wm-asking'), el.querySelector('.wm-badge')?.textContent]), [['why', true, '? Đang hỏi']]);
		assert.deepStrictEqual([text('why', '.wm-want small'), text('why', '.wm-want b'), text('why', '.wm-answer')], [TEXT.youAsked, '“nó có nút gì thế”', `${TEXT.conclusion} note of why`]);
		assert.deepStrictEqual([text('work', '.wm-from'), text('why', '.wm-mark text')], ['Từ câu hỏi: “why”', '?']);
		assert.match(t.mapRow('why').getAttribute('aria-label')!, /^Đang hỏi, why, Đang hỏi, Bạn hỏi: “nó có nút gì thế”, .*, Kết luận: note of why$/);
		assert.deepStrictEqual(t.all('.wm-live path.live').map(el => [el.dataset.row, el.classList.contains('asking')]), [['why', true]]);

		t.data.state = state('answered');
		t.onMap.fire();
		await settle();
		assert.deepStrictEqual([!!t.mapRow('why'), text('work', '.wm-from')], [false, 'Từ câu hỏi: “why”']);
		t.click(t.all('[data-level="all"]')[0]);
		t.click(t.mapRow('*finished'));
		assert.deepStrictEqual([text('why', '.wm-answer'), t.mapRow('why').querySelectorAll('.wm-now, .wm-mark text').length], [`${TEXT.conclusion} note of why`, 0]);
		assert.ok(text('why', '.wm-status') === STATUS_WORD.answered);
	});

	test('the goals above what is in sight stay at the top, until the end of their branch; a click goes to them', async () => {
		const goals = [goal('root', undefined, 'doing'), ...['a', 'b'].flatMap(big => [goal(big, 'root', 'doing'), goal(`${big}0`, big, 'doing'), ...Array.from({ length: 12 }, (_, i) => goal(`${big}0-${i}`, `${big}0`, 'todo')), goal(`${big}1`, big, 'todo'), goal(`${big}2`, big, 'todo')])];
		const t = setup({ state: { projectName: 'p', map: { goals, journal: [] }, conversations: new Map() }, rows: [] });
		const style = mainWindow.document.createElement('style');
		// A mark is in the middle of its row, as in workMap.css
		style.textContent = '.wm-name { display: flex; align-items: center; }';
		t.widget.element.append(style);
		const scroller = t.all('.wm-scroll')[0];
		scroller.style.height = '300px';
		scroller.style.overflow = 'auto';
		await settle();
		scroller.dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
		const stuck = () => t.all('.wm-stuck-goal').map(el => el.dataset.stuck);
		const at = (key: string) => Math.round(t.mapRow(key).getBoundingClientRect().top - scroller.getBoundingClientRect().top);
		/** The row's top at this height of the view */
		const scrollTo = (key: string, top: number) => {
			scroller.scrollTop += at(key) - top;
			// Told with the next frame, which a hidden test window may draw a second later
			scroller.dispatchEvent(new UIEvent('scroll'));
		};
		scrollTo('root', 0);
		assert.deepStrictEqual(stuck(), []);
		scrollTo('a0-5', 56);
		assert.deepStrictEqual([stuck(), t.all('.wm-stuck-goal').map(el => el.style.top)], [['a', 'a0'], ['0px', '28px']]);
		// The lines go on to what is below: of the project, `a` and `a0`; and an elbow to each
		assert.deepStrictEqual(t.all('.wm-stuck-goal').map(el => el.querySelectorAll('path').length), [3, 4]);
		// The end of a branch pushes its goal out, below the one it is under
		scrollTo('a1', 46);
		assert.deepStrictEqual([stuck(), t.all('.wm-stuck-goal').map(el => el.style.top)], [['a', 'a0'], ['0px', '18px']]);
		scrollTo('a1', 28);
		assert.deepStrictEqual(stuck(), ['a']);
		scrollTo('b0-5', 56);
		assert.deepStrictEqual(stuck(), ['b', 'b0']);
		t.click(t.all('.wm-stuck-goal')[1]);
		assert.deepStrictEqual([at('b0'), stuck(), mainWindow.document.activeElement === t.mapRow('b0')], [28, ['b'], true]);
		scrollTo('b0-5', 56);
		t.click(t.all('[data-column="goals"]')[0]);
		assert.deepStrictEqual(stuck(), []);
	});

	test('hiding the tree and showing it again keeps its place', async () => {
		const { t, scroller, touch } = await far();
		touch();
		scroller.scrollTop = 700;
		t.click(t.all('[data-column="goals"]')[0]);
		assert.strictEqual(scroller.scrollTop, 0);
		t.click(t.all('[data-column="goals"]')[0]);
		assert.strictEqual(scroller.scrollTop, 700);
		// The rows get other heights once the side bar has its width back
		const top = () => Math.round(t.mapRow('g20').getBoundingClientRect().top);
		const before = top();
		t.mapRow('g2').style.paddingBottom = '50px';
		// A resize is told with the next frame, which a hidden test window may draw a second later
		for (let i = 0; i < 100 && top() !== before; i++) {
			await new Promise(resolve => setTimeout(resolve, 15));
		}
		assert.strictEqual(top(), before);
	});

	test('closed chats no goal names are below the tree, folded; not among the unfinished work', () => {
		const full = fullState();
		const state = { ...full, conversations: new Map([...full.conversations, conversation('stray')]) };
		const t = setup({ state });
		assert.strictEqual(t.all('[data-list="others"]').length, 0);
		t.click(t.all('[data-level="all"]')[0]);
		assert.deepStrictEqual([t.all('[data-list="others"]')[0].textContent, t.listed('others')], [`▸ ${TEXT.otherChats} (1)`, []]);
		t.click(t.all('[data-list="others"]')[0]);
		assert.deepStrictEqual(t.listed('others'), ['closed:stray']);
		t.click(t.card('closed:stray'));
		assert.deepStrictEqual(t.calls, ['open stray']);
	});

	test('each level keeps its folding; choosing it again starts it over', () => {
		const t = setup();
		const level = (name: string) => t.click(t.all(`[data-level="${name}"]`)[0]);
		const folded = () => t.mapRow('big').getAttribute('aria-expanded') === 'false';
		level('all');
		t.click(t.mapRow('big').querySelector<HTMLElement>('.wm-twist')!);
		assert.strictEqual(folded(), true);
		level('open');
		assert.strictEqual(folded(), false);
		const again = setup({ storage: t.storage });
		again.click(again.all('[data-level="all"]')[0]);
		assert.strictEqual(again.mapRow('big').getAttribute('aria-expanded'), 'false');
		level('all');
		assert.strictEqual(folded(), true);
		level('all');
		assert.strictEqual(folded(), false);
	});

	test('the buttons of the bar and the menu are not replaced by an update', () => {
		const t = setup();
		t.widget.toggleMenu(true);
		const buttons = t.all('.wm-bar button, .wm-menu button');
		t.data.state = { ...fullState(), projectName: 'q' };
		t.onMap.fire();
		assert.deepStrictEqual(buttons.map(button => button.isConnected), buttons.map(() => true));
		// They follow what they show
		t.click(t.all('[data-level="all"]')[0]);
		t.click(t.all('[data-action="days"][data-value="3"]')[0]);
		assert.deepStrictEqual(t.all('[aria-pressed="true"]').map(el => el.dataset.column ?? el.dataset.level ?? el.dataset.value), ['goals', 'sessions', 'all', '3']);
	});

	test('the menu can build the tree again, once there is one', () => {
		const t = setup();
		t.widget.toggleMenu(true);
		const button = t.all('.wm-menu [data-action="rebuild"]')[0];
		assert.deepStrictEqual([button.textContent, button.title], [TEXT.rebuild + TEXT.rebuildAbout, TEXT.rebuildTitle]);
		t.click(button);
		assert.deepStrictEqual([t.calls, t.widget.menuOpen], [['rebuild'], false]);

		const empty = setup({ state: { projectName: 'p', map: { goals: [goals[0]], journal: [] }, conversations: new Map() } });
		empty.widget.toggleMenu(true);
		assert.deepStrictEqual(empty.all('[data-action="rebuild"]'), []);
	});

	test('goals only: the open sessions without a button are listed', () => {
		const full = fullState();
		const state: IWorkMapState = {
			...full, conversations: new Map([conversation('s1', 'chat-1'), conversation('s2', 'chat-2'), conversation('s3', 'chat-3')]),
			map: { ...full.map, goals: [goal('root', undefined, 'doing'), goal('one', 'root', 'todo', [1, 2]), goal('branch', 'root', 'doing'), goal('kid', 'branch', 'todo', [3])] },
		};
		const t = setup({ state, rows: ['chat-1', 'chat-2', 'chat-3', 'new'].map(key => row(key)) });
		const reachable = () => [...t.all('[data-action="open"]').map(el => el.dataset.value), ...t.all('.ss-row').map(el => el.dataset.key)].sort();
		t.click(t.all('[data-column="sessions"]')[0]);
		// The second chat of a goal has no button there; one without a goal is only at "all"
		assert.strictEqual(t.listed('loose').length, 1);
		assert.deepStrictEqual(reachable(), ['chat-1', 'chat-2', 'chat-3']);
		t.click(t.all('[data-level="all"]')[0]);
		assert.strictEqual(t.listed('loose').length, 2);
		assert.deepStrictEqual(reachable(), ['chat-1', 'chat-2', 'chat-3', 'new']);
		t.click(t.mapRow('branch').querySelector<HTMLElement>('.wm-twist')!);
		assert.strictEqual(t.listed('loose').length, 2);
		assert.deepStrictEqual(reachable(), ['chat-1', 'chat-2', 'chat-3', 'new']);
	});

	async function realCss(element: HTMLElement): Promise<void> {
		await Promise.all(['agentArea/media/agentPopups.css', 'workMap/media/workMap.css'].map(path => new Promise((resolve, reject) => {
			const link = mainWindow.document.createElement('link');
			link.rel = 'stylesheet';
			link.onload = resolve;
			link.onerror = reject;
			link.href = new URL(`../../browser/${path}`, import.meta.url).href;
			element.before(link);
		})));
	}

	test('the short tree: the lines to a chat and its sub sessions run apart, left of all their cards', async () => {
		const state: IWorkMapState = {
			projectName: 'p', conversations: new Map([conversation('s1', 'main'), conversation('s2', 'sub-1'), conversation('s3', 'sub-2')]),
			map: { goals: [goal('root', undefined, 'doing'), goal('work', 'root', 'doing', [1]), goal('one', 'work', 'doing', [2]), goal('two', 'work', 'doing', [3])], journal: [line(1, 's1'), line(2, 's2'), line(3, 's3')] },
		};
		for (const width of [700, 1100]) {
			const t = setup({ state, active: 'sub-2', rows: [row('main'), row('sub-1', { parentKey: 'main' }), row('sub-2', { parentKey: 'main' })] });
			await realCss(t.widget.element);
			t.widget.element.style.width = `${width}px`;
			t.widget.layout(width);
			t.click(t.all('[data-short]')[0]);
			await settle();
			// (the hidden window of the tests draws no frames, and so reports no resize: as in laidOut)
			t.onMap.fire();
			await settle();
			const base = t.all('.wm-tree')[0].getBoundingClientRect();
			const left = t.card('main').getBoundingClientRect().left - base.left;
			const lanes = (t.all('.wm-lines .front') as unknown as SVGPathElement[]).map(path => {
				const card = t.card(path.dataset.card!).getBoundingClientRect(), end = path.getPointAtLength(path.getTotalLength());
				assert.ok(Math.abs(end.x - (card.left - base.left)) < 1 && end.y > card.top - base.top && end.y < card.bottom - base.top, `${width}: ${path.dataset.card} ${path.getAttribute('d')} ends ${end.x},${end.y}, card ${card.left - base.left},${card.top - base.top}-${card.bottom - base.top}`);
				const vertical = /V/.test(path.getAttribute('d')!) ? Number(/Q([\d.]+) /.exec(path.getAttribute('d')!)![1]) : undefined;
				assert.ok(vertical === undefined || vertical < left - 2, `${width}: ${vertical} is not left of ${left}`);
				return vertical;
			}).filter(x => x !== undefined);
			assert.strictEqual(new Set(lanes).size, lanes.length, `${width}: ${lanes}`);
			assert.ok(lanes.length >= 2);
		}
	});

	/**
	 * With the real CSS. "sub" is a sub session of "main" and worked at "home" last, where its card is; "alone", "own" and
	 * "far" worked on it too: "alone" has no other session, "own" a second one with its card elsewhere, "far" cards of its own.
	 */
	async function laidOut(width = 700) {
		const at = (n: number, sessionId: string): IWorkMapLine => ({ ...line(1, sessionId), line: n, at: `2026-12-10T00:0${n}:00.000Z` });
		const state: IWorkMapState = {
			projectName: 'p', conversations: new Map([conversation('s1', 'main'), conversation('s2', 'sub'), conversation('s3'), conversation('s4', 'own-chat'), conversation('s5')]),
			map: {
				journal: [at(1, 's1'), at(2, 's3'), at(3, 's2'), at(4, 's5'), at(5, 's4'), at(6, 's2'), at(7, 's5'), at(8, 's4'), at(9, 's2')],
				goals: [goal('root', undefined, 'doing'), goal('home', 'root', 'doing', [1, 9]), goal('between', 'root', 'merged', [2]), goal('alone', 'root', 'todo', [3]),
				goal('closed', 'root', 'doing', [4]), goal('own', 'root', 'doing', [5, 6]), goal('far', 'root', 'doing', [7, 8, 3])],
			},
		};
		const t = setup({ state, rows: [row('main'), row('sub', { parentKey: 'main' }), row('own-chat')], active: 'own-chat' });
		await realCss(t.widget.element);
		t.widget.element.style.width = `${width}px`;
		t.widget.layout(width);
		t.click(t.all('[data-level="all"]')[0]);
		for (const button of ['own', 'far'].map(key => t.mapRow(key).querySelector<HTMLElement>('[data-action="sessions"]'))) {
			button?.click();
		}
		t.onMap.fire();
		await settle();
		const lines = (selector: string) => t.all(`.wm-lines ${selector}`) as unknown as SVGPathElement[];
		const point = (element: Element | undefined) => (element ?? t.all('.wm-list')[0]).dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
		const lit = () => ({
			links: lines('.link.wm-lit').map(el => `${el.dataset.row} ${el.dataset.card}`).sort(),
			own: lines('.connector.wm-lit:not(.link)').length,
			dimmed: t.all('.wm-name > *, .ss-row, .wm-lines > *').filter(el => mainWindow.getComputedStyle(el).opacity !== '1').length,
		});
		return { ...t, lines, point, lit, rest: () => new Promise(resolve => setTimeout(resolve, 150)) };
	}
	const NOTHING = { links: [], own: 0, dimmed: 0 };

	test('the open text of a row is right below it, in the same box and in the hue of its status', async () => {
		for (const width of [400, 560, 1100]) {
			const t = await laidOut(width);
			t.click(t.mapRow('own'));
			await settle();
			const [text] = t.all('.wm-text'), status = [...t.mapRow('own').classList].find(name => name.startsWith('goal-'))!;
			assert.ok(text.classList.contains(status));
			const row = t.mapRow('own').getBoundingClientRect(), box = text.firstElementChild!.getBoundingClientRect(), title = t.mapRow('own').querySelector('.wm-t')!.getBoundingClientRect();
			assert.ok(box.top >= title.bottom && box.top - row.bottom < 8 && box.width > 100, `${width}: ${box.top} ${row.bottom} ${box.width}`);
		}
	});

	test('each line goes from the edge of the box or frame, at the mark of its goal, to the edge of its card, at the first row of that; cards never lie on each other', async () => {
		for (const width of [560, 700, 1100]) {
			for (const height of [0, 30, 300]) {
				const t = await laidOut(width);
				if (height) {
					// Whatever cards look like
					const style = mainWindow.document.createElement('style');
					style.textContent = `.monaco-workbench .aicli-work-map .ss-row { box-sizing: border-box !important; height: ${height}px !important; overflow: hidden; }`;
					t.widget.element.append(style);
					t.onMap.fire();
					// The scroll bar may come or go with them, which makes the tree narrower or wider
					await settle();
					t.onMap.fire();
				}
				const base = t.all('.wm-tree')[0].getBoundingClientRect(), name = `${width}, ${height}`;
				assert.deepStrictEqual(t.lines('.link').map(el => `${el.dataset.row} ${el.dataset.card}`).sort(), ['alone sub', 'far sub', 'own own-chat', 'own sub'], name);
				for (const path of t.lines('.connector')) {
					const card = t.all('.wm-tree .ss-row').filter(el => el.dataset.key === path.dataset.card).map(el => ({ el, rect: el.getBoundingClientRect() }));
					const start = path.getPointAtLength(0), end = path.getPointAtLength(path.getTotalLength());
					const mark = t.mapRow(path.dataset.row!).querySelector('.wm-mark')!.getBoundingClientRect(), row = t.mapRow(path.dataset.row!);
					// One being worked on has a frame in the box
					const box = (row.querySelector('.wm-now') ?? row.querySelector('.wm-name'))!.getBoundingClientRect();
					const at = `${name}: ${path.dataset.row} ${path.dataset.card} ${path.getAttribute('d')}`;
					assert.ok(Math.abs(start.x + base.left - box.right) < 0.5 && Math.abs(start.y + base.top - mark.top - mark.height / 2) < 0.5, at);
					assert.ok(card.some(({ el, rect }) => {
						const top = rect.height < 48 ? rect : el.querySelector('.ss-top')!.getBoundingClientRect();
						return Math.abs(end.x + base.left - rect.left) < 0.5 && Math.abs(end.y + base.top - top.top - top.height / 2) < 0.5;
					}), at);
				}
				const cards = t.all('.wm-tree .ss-row').map(el => el.getBoundingClientRect()).sort((a, b) => a.top - b.top);
				assert.ok(cards.every((card, i) => i === 0 || card.top >= cards[i - 1].bottom), name);
				assert.ok(cards.at(-1)!.bottom < base.bottom && base.bottom <= t.all('.wm-list')[0].getBoundingClientRect().bottom, name);
				// A high card takes its room beside the goals below, and not without end
				assert.ok(t.all('.wm-row').every(el => el.getBoundingClientRect().height < 400), name);
			}
		}
	});

	test('a goal with a high card is as high as its own text', async () => {
		const t = await laidOut();
		const heights = () => t.all('.wm-row .wm-name').map(el => Math.round(el.getBoundingClientRect().height));
		const before = heights(), style = mainWindow.document.createElement('style');
		style.textContent = '.ss-row[data-key="own-chat"] { min-height: 130px; }';
		t.widget.element.append(style);
		t.onMap.fire();
		assert.deepStrictEqual(heights(), before);
		// Not the last row, which makes room for its cards
		const row = t.mapRow('far').getBoundingClientRect(), card = t.card('own-chat').getBoundingClientRect();
		assert.ok(card.height >= 130 && row.height < 60 && card.bottom > row.bottom, `${row.height} ${card.height}`);
	});

	test('the way from the project to the goal of the chat in front is drawn apart, and its line to the card', async () => {
		const t = await laidOut();
		const on = () => [t.lines('.branch.on').length, [...new Set(t.lines('.connector.on').map(el => el.dataset.card))]];
		assert.deepStrictEqual(on(), [1, ['own-chat']]);
		t.data.active = 'main';
		t.onRows.fire();
		await settle();
		assert.deepStrictEqual(on(), [1, ['main']]);
		// Also where its goals are drawn together
		t.click(t.all('[data-short]')[0]);
		assert.deepStrictEqual(t.lines('.connector.on').map(el => el.dataset.card), ['main']);
		t.click(t.all('[data-short]')[0]);
		t.data.active = undefined;
		t.data.rows = [];
		t.onRows.fire();
		await settle();
		assert.deepStrictEqual(on(), [0, []]);
	});

	test('several approaches are behind the line that tells the chosen one; they open as a list, each with its mark', () => {
		const state = fullState();
		const approach = (id: string, status: 'chosen' | 'rejected' | 'idea') => ({ id, title: `way ${id}`, status, reason: '', quote: '', replacedBy: '', lines: [] });
		const t = setup({ state: { ...state, map: { ...state.map, goals: goals.map(g => g.id === 'one' ? { ...g, approaches: [approach('a', 'rejected'), approach('b', 'chosen')] } : g.id === 'two' ? { ...g, approaches: [approach('c', 'rejected'), approach('d', 'idea')] } : g) } } });
		const way = (key: string) => t.mapRow(key).querySelector<HTMLElement>('button.wm-way')!;
		assert.deepStrictEqual([way('one').textContent, way('one').getAttribute('aria-expanded')], ['→way b2 phương án ▸', 'false']);
		// None chosen: what it is is said
		assert.strictEqual(way('two').textContent, '→Đề xuất: way d2 phương án ▸');
		way('one').click();
		assert.deepStrictEqual([way('one').getAttribute('aria-expanded'), ['a', 'b'].map(id => t.mapRow(`one/${id}`).querySelector('.wm-mark')!.classList[1])], ['true', ['approach-rejected', 'approach-chosen']]);
		way('one').click();
		assert.strictEqual(t.mapRow('one/a'), undefined);
	});

	test('pointing at a goal lights the lines to its sessions, at a card those to its goals; nothing is dimmed', async () => {
		const t = await laidOut();
		t.point(t.mapRow('own').querySelector('.wm-t')!);
		// Not at once: passing over does not flicker
		assert.deepStrictEqual(t.lit(), NOTHING);
		await t.rest();
		assert.deepStrictEqual(t.lit(), { links: ['own own-chat', 'own sub'], own: 0, dimmed: 0 });
		// The other long lines are not seen
		assert.deepStrictEqual(t.lines('.link').filter(el => mainWindow.getComputedStyle(el).visibility === 'visible').map(el => el.dataset.row), ['own', 'own']);
		t.point(t.card('sub').querySelector('.ss-name')!);
		await t.rest();
		// Its own goal by the line to the card it hangs on
		assert.deepStrictEqual(t.lit(), { links: ['alone sub', 'far sub', 'own sub'], own: 1, dimmed: 0 });
		// Lines on top of each other: see-through ones would add up to a dark one
		assert.ok(t.lines('.connector').every(el => mainWindow.getComputedStyle(el).opacity === '1'));
		// Nothing belongs to the root
		t.point(t.mapRow('root'));
		await t.rest();
		assert.deepStrictEqual(t.lit(), NOTHING);
		t.point(t.card('sub'));
		await t.rest();
		t.all('.wm-list')[0].dispatchEvent(new MouseEvent('mouseleave'));
		await t.rest();
		assert.deepStrictEqual(t.lit(), NOTHING);
		// Into the frame of a chat, which gives no event but the focus; back by the slightest move
		t.point(t.card('sub'));
		await t.rest();
		mainWindow.dispatchEvent(new FocusEvent('blur'));
		await t.rest();
		assert.deepStrictEqual(t.lit(), NOTHING);
		t.card('sub').dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
		await t.rest();
		assert.deepStrictEqual(t.lit().links, ['alone sub', 'far sub', 'own sub']);
	});

	test('a click holds the lines: they stay when the pointer leaves, until the same is clicked again, an empty place or Escape', async () => {
		const t = await laidOut();
		let x = 0;
		const point = (element: Element, moved = true) => element.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: moved ? ++x : x }));
		const leave = async () => { t.all('.wm-list')[0].dispatchEvent(new MouseEvent('mouseleave')); await t.rest(); };
		const held = () => t.all('.wm-held').map(el => el.dataset.key ?? el.dataset.row);
		const way = () => t.lines('.branch.on').length;
		const own = { links: ['own own-chat', 'own sub'], own: 0, dimmed: 0 }, sub = { links: ['alone sub', 'far sub', 'own sub'], own: 1, dimmed: 0 };

		point(t.mapRow('own'));
		t.click(t.mapRow('own').querySelector<HTMLElement>('.wm-t')!);
		await leave();
		assert.deepStrictEqual([t.lit(), held(), way()], [own, ['own'], 1]);
		// The chat in front is at another goal: its line is as the others meanwhile
		assert.ok(t.lines('.connector.on:not(.wm-lit)').every(el => mainWindow.getComputedStyle(el).strokeWidth === '1.5px'));
		t.onMap.fire();
		assert.deepStrictEqual([t.lit(), held()], [own, ['own']]);
		// Another is only looked at; not one that was scrolled under the pointer
		point(t.card('sub'));
		await t.rest();
		assert.deepStrictEqual([t.lit(), held(), way()], [sub, ['own'], 4]);
		point(t.mapRow('alone'), false);
		await t.rest();
		assert.deepStrictEqual(t.lit(), own);
		// Moves to another one
		t.click(t.card('sub').querySelector<HTMLElement>('.ss-name')!);
		await leave();
		assert.deepStrictEqual([t.lit(), held(), way()], [sub, ['sub'], 4]);
		t.click(t.card('sub'));
		await leave();
		assert.deepStrictEqual([t.lit(), held(), way()], [NOTHING, [], 1]);

		for (const release of [() => t.click(t.all('.wm-list')[0]), () => t.mapRow('alone').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))]) {
			t.click(t.mapRow('alone'));
			await leave();
			assert.deepStrictEqual([t.lit().links, held()], [['alone sub'], ['alone']]);
			release();
			await leave();
			assert.deepStrictEqual([t.lit(), held()], [NOTHING, []]);
		}
		// Nothing belongs to the project
		t.click(t.mapRow('root'));
		assert.deepStrictEqual(held(), []);
		// Its chat is closed: another card, of the same session
		t.click(t.card('sub'));
		await leave();
		const rows = t.data.rows;
		t.data.rows = rows.filter(r => r.key !== 'sub');
		t.onRows.fire();
		await settle();
		// A closed one may have one at several goals
		assert.deepStrictEqual([...new Set(held())], ['closed:s2']);
		t.data.rows = rows;
		t.onRows.fire();
		await settle();
		assert.deepStrictEqual([t.lit(), held()], [sub, ['sub']]);
	});

	test('what is lit stays lit over a redraw, and not when it is gone', async () => {
		const t = await laidOut();
		t.point(t.mapRow('alone'));
		await t.rest();
		const lit = { links: ['alone sub'], own: 0, dimmed: 0 };
		assert.deepStrictEqual(t.lit(), lit);
		const { map } = t.data.state!;
		const goals = (change: (g: IWorkMapGoal) => IWorkMapGoal[]) => { t.data.state = { ...t.data.state!, map: { ...map, goals: map.goals.flatMap(change) } }; t.onMap.fire(); };
		const card = t.card('sub');
		t.data.rows = t.data.rows.map(r => r.key === 'sub' ? { ...r, label: 'renamed' } : r);
		t.onRows.fire();
		goals(g => [g.id === 'alone' ? { ...g, status: 'doing', note: 'other' } : g]);
		assert.deepStrictEqual(t.lit(), lit);
		await t.rest();
		assert.notStrictEqual(t.card('sub'), card);
		assert.deepStrictEqual(t.lit(), lit);
		goals(g => g.id === 'alone' ? [] : [g]);
		assert.deepStrictEqual(t.lit(), NOTHING);
	});

	test('the keyboard lights as the pointer does; not where there is only one column', async () => {
		const t = await laidOut();
		t.mapRow('alone').focus();
		await t.rest();
		// A click does not leave it lit, moving there with the keys does
		assert.deepStrictEqual(t.lit().links, t.mapRow('alone').matches(':focus-visible') ? ['alone sub'] : []);
		t.mapRow('alone').blur();
		await t.rest();
		assert.deepStrictEqual(t.lit(), NOTHING);
		t.click(t.all('[data-column="sessions"]')[0]);
		t.point(t.mapRow('alone'));
		await t.rest();
		assert.deepStrictEqual([t.lit(), t.lines('.link').length], [NOTHING, 0]);
	});

	test('narrow: no lines; the cards are below their goals', async () => {
		const t = await laidOut(400);
		assert.strictEqual(t.lines('.connector').length, 0);
		assert.ok(t.card('main').getBoundingClientRect().top >= t.mapRow('home').querySelector('.wm-name')!.getBoundingClientRect().bottom);
	});

	test('neighbours that share a card, and approaches, are lit each on its own', async () => {
		const t = await laidOut();
		const approach = { id: 'way', title: 'way', status: 'chosen' as const, reason: '', quote: '', replacedBy: '', lines: [4] };
		t.data.rows = [row('main'), row('sub')];
		t.onRows.fire();
		await settle();
		t.data.state = { ...t.data.state!, map: { ...t.data.state!.map, goals: [goal('root', undefined, 'doing'), goal('x', 'root', 'doing', [1]), goal('x2', 'root', 'doing', [1]), { ...goal('y', 'root', 'todo', [3]), approaches: [approach, { ...approach, id: 'other', status: 'idea', lines: [3] }] }] } };
		t.onMap.fire();
		t.point(t.mapRow('x2'));
		await t.rest();
		assert.deepStrictEqual(t.lit(), { links: [], own: 1, dimmed: 0 });
		t.click(t.mapRow('y').querySelector<HTMLElement>('[data-action="approaches"]')!);
		t.point(t.mapRow('y/other'));
		await t.rest();
		assert.deepStrictEqual(t.lit(), { links: ['y/other sub'], own: 0, dimmed: 0 });
		t.point(t.card('main'));
		await t.rest();
		assert.deepStrictEqual(t.lit(), { links: [], own: 2, dimmed: 0 });
	});
});
