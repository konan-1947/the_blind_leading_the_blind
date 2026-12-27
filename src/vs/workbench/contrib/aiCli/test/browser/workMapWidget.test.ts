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
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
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
import { askHistory, sessionCount, STATUS_WORD, TEXT } from '../../browser/workMap/workMapStrings.js';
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
		instantiation.stub(IAiCliWorkMapService, { onDidChange: onMap.event, get state() { return data.state; }, failed: !!options.failed, load: async () => { }, open: async (id: string) => { calls.push(`open ${id}`); }, buildFromHistory: () => { calls.push('build'); return 'builder'; } } as unknown as IAiCliWorkMapService);
		instantiation.stub(IAiCliDiffService, { onDidChangeDiffs: Event.None, onDidChangeAttribution: Event.None, getStats: async () => [], sessionsOf: () => [], pendingFilesOf: () => [] } as unknown as IAiCliDiffService);
		instantiation.stub(IAiCliDiffEditorService, {} as IAiCliDiffEditorService);
		instantiation.stub(IEditorService, {} as IEditorService);
		instantiation.stub(IConfigurationService, new TestConfigurationService({ aiCli: { workMap: { enabled: options.enabled ?? true } } }));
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
		style.textContent = '.wm-lines { position: absolute; } .ss-icon svg { width: 20px; height: 20px; }';
		host.append(style);
		mainWindow.document.body.append(host);
		store.add(toDisposable(() => host.remove()));
		const widget = store.add(instantiation.createInstance(WorkMapWidget));
		widget.element.classList.add('aicli-popup');
		host.append(widget.element);
		const all = (selector: string) => [...widget.element.querySelectorAll<HTMLElement>(selector)];
		const mapRow = (key: string) => all('.wm-row').find(el => el.dataset.row === key)!;
		const card = (key: string) => all('.ss-row').find(el => el.dataset.key === key)!;
		return { widget, calls, data, onRows, onMap, storage, menu: () => menu, all, mapRow, card, click: (el: HTMLElement) => el.click(), listed: (id: string) => all(`.wm-sessions[data-row="list:${id}"] .ss-row`).map(el => el.dataset.key) };
	}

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
		// With the columns side by side it passes the line of "two" on its way: that one goes over it in a bow
		const columns = mainWindow.document.createElement('style');
		columns.textContent = '.wm-row, .wm-name { display: flex; } .wm-name, .wm-line { flex: 1 1 0; } .wm-cards { flex: none; width: 200px; padding-left: 24px; }';
		t.widget.element.before(columns);
		t.onMap.fire();
		await settle();
		assert.strictEqual(t.all('.wm-lines .link')[0].getAttribute('d')!.includes('A'), false);
		assert.deepStrictEqual(t.all('.wm-lines .connector').filter(el => el.getAttribute('d')!.includes('A')).map(el => el.getAttribute('class')), ['connector goal-doing']);
		// Folded away: still there
		t.click(t.mapRow('big').querySelector<HTMLElement>('.wm-twist')!);
		assert.deepStrictEqual(t.all('.wm-row').map(el => el.dataset.row), ['root', 'big', 'one']);
		// Neighbours with the same single session share its card
		assert.ok(t.mapRow('big').contains(t.card('chat-1')));
		assert.ok(t.all('.wm-list > *').at(-1)!.classList.contains('wm-new'));
		t.click(t.all('.wm-new')[0]);
		assert.strictEqual(t.calls.at(-1), 'command aiCli.claudeUi.new');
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
		assert.strictEqual(t.mapRow('one').nextElementSibling?.textContent, `one\n${STATUS_WORD.todo}. note of one`);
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
		const fromEnd = () => Math.round(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop);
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
});
