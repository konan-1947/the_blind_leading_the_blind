/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../base/browser/dom.js';
import { mainWindow } from '../../../../../base/browser/window.js';
import { IntervalTimer, RunOnceScheduler } from '../../../../../base/common/async.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { Emitter } from '../../../../../base/common/event.js';
import { Disposable, MutableDisposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { IWorkspaceContextService, WorkbenchState } from '../../../../../platform/workspace/common/workspace.js';
import { WORK_MAP_APPROACH_STATUSES, WORK_MAP_ROOT, WORK_MAP_UNSORTED, WorkMapStatus } from '../../../../../platform/aiCli/common/workMap.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { isFoldedCard, isWaitingForUser, shownState } from '../../common/sessionCardRules.js';
import { IPageSessionRow } from '../../common/sessionRows.js';
import { cardOfConversation, closedConversation, closedOffTheMap, closedSessionRows, currentWork, familyOf, FINISHED_GOALS, foldedByLevel, FRONT_SECTION, isPastApproach, isRecentlyClosed, IWorkMapBlockPlace, leaves, linkLanes, openSessionRows, sessionRowKey, IWorkMapApproachRow, IWorkMapCurrent, IWorkMapFolding, IWorkMapGoalRow, IWorkMapHolder, IWorkMapNode, visitGoals, wayOf, WORK_MAP_DAYS, workMapBlocks, WorkMapColumns, WorkMapDays, workMapHolders, WorkMapLevel, WorkMapRow, workMapRows, WorkMapSessions, workMapTree } from '../../common/workMapModel.js';
import { IAiCliWorkMapService, IWorkMapState } from '../../common/workMapService.js';
import { NEW_CLAUDE_UI_COMMAND_ID } from '../agentArea/agentTerminals.js';
import { SessionCards, sessionRowName } from '../agentArea/sessionCards.js';
import { childOf } from '../agentArea/sessionsPopup.js';
import { IAiCliSessionsService } from '../sessions/aiCliCoreSessions.js';
import { soundOf } from '../sessions/soundNotifications.js';
import { svg } from '../agentArea/popupParts.js';
import { approachMark, branchMark, columnIcon, goalMark, questionMark } from './workMapMarks.js';
import * as strings from './workMapStrings.js';

const { TEXT } = strings;

/** Columns, level and folding, per workspace */
const STATE_KEY = 'aiCli.workMap.view';
/** Below this width the cards go under their goals: two columns would leave nothing readable of either */
const NARROW_WIDTH = 440;

/** Heights of the name beside a card, so that its line meets the card's middle */
const OPEN_CARD_HEIGHT = 80;
const CLOSED_CARD_HEIGHT = 54;
const FOLDED_CARD_HEIGHT = 32;
const SHARED_CARD_HEIGHT = 32;
const NO_CARD_HEIGHT = 30;
const GOALS_ONLY_HEIGHT = 32;
const APPROACH_HEIGHT = 40;
const SMALL_ROW_HEIGHT = 28;
/** Of a goal that stays at the top of the view while what is under it scrolls by; also in workMap.css */
const STUCK_HEIGHT = 28;
/** Lines to cards at other rows run at the right of the cards: the first lane's distance from them, and that between lanes */
const LINK_FIRST_LANE = 20;
const LINK_LANE_WIDTH = 10;
/** What the cards leave free for them, beside the column's usual edge */
const linkRoom = (lanes: number) => lanes ? LINK_FIRST_LANE - 4 + (lanes - 1) * LINK_LANE_WIDTH : 0;
const LINK_BEND = 6;
/** Half of the gap in a line where it crosses another */
const LINK_GAP = 4;
/** From a row with cards of its own the line goes down before them, and to the right below them */
const LINK_BEFORE_CARDS = 19;
const LINK_BELOW_CARDS = 9;
const LINK_DOT_RADIUS = 3;
/** Before the card of the chat in front, where the lines of its goals come together in the short tree */
const FRONT_JOINT = 13;
/** Between the lines to different cards there */
const FRONT_LANE_GAP = 5;

/** The arrowhead at the card of the session that works on a goal */
const LIVE_ARROW = 11;
/** From the left edge of a card below its goal, where there is one column */
const LIVE_BELOW_X = 16;
/** "5 minutes ago" is written again this often */
const AGO_INTERVAL_MS = 30_000;

/** A card names this many goals of its session; the others are behind a button */
const CARD_GOALS = 3;

/** Resting this long on a goal or card shows what belongs to it: passing over the map does not make it flicker */
const RELATE_DELAY = 80;

/** The middle of a mark, and its radius */
const markX = (depth: number, inset: number) => 18 + depth * 18 + inset * BLOCK_INSET;
const MARK_RADIUS = 9;
/** What a box moves its content to the right, so that its edge is clear of the line its big goal hangs on; and from that edge to the middle of the goal's mark */
const BLOCK_INSET = 9;
const BLOCK_TO_MARK = 18;
/** Of the line that marks the row whose text is open; the style sheet draws it as wide */
const OPEN_MARK_WIDTH = 3;

const LEGEND_STATUSES: readonly WorkMapStatus[] = ['needs_user', 'doing', 'unchecked', 'todo', 'merged', 'confirmed', 'dropped', 'unknown'];
const LEGEND_APPROACHES = [...WORK_MAP_APPROACH_STATUSES].sort((a, b) => 'chosen rejected agent_dropped replaced trying idea'.indexOf(a) - 'chosen rejected agent_dropped replaced trying idea'.indexOf(b));

interface IStoredState {
	readonly columns?: WorkMapColumns;
	readonly level?: WorkMapLevel;
	readonly days?: WorkMapDays;
	readonly folded?: [string, boolean][];
	readonly approaches?: [string, boolean][];
	readonly finished?: string[];
	readonly dropped?: string[];
	readonly sessions?: string[];
	readonly foldedLists?: string[];
	readonly short?: boolean;
	/** The answer to "build the map from the old conversations?": no, or the chat that does it */
	readonly history?: { readonly declined?: boolean; readonly chat?: string };
	/** The folding at the other levels; `folded`, `approaches` and `finished` are of the current one */
	readonly levels?: [WorkMapLevel, IStoredFolding][];
}

interface IStoredFolding {
	readonly folded: [string, boolean][];
	readonly approaches: [string, boolean][];
	readonly finished: string[];
}

/** Of the buttons at the foot of the map: from the right edge, as in workMap.css, and between the two */
const JUMP_RIGHT = 18;
const JUMP_GAP = 8;

/** A card that calls the user flashes this long: three times, in workMap.css */
const CALL_MS = 1800;

/** So little of the element left in sight that it cannot be recognized */
const MIN_IN_SIGHT = 20;

function outOfSight(rect: DOMRect, view: DOMRect): 'above' | 'below' | undefined {
	return rect.bottom < view.top + MIN_IN_SIGHT ? 'above' : rect.top > view.bottom - MIN_IN_SIGHT ? 'below' : undefined;
}

/** How the line from its parent to a row is drawn */
const branchKind = (row: WorkMapRow) => row.type === 'approach' && row.approach.status === 'chosen' ? 'chosen'
	: row.type === 'goal' && !row.node.finished || row.type === 'approach' && !isPastApproach(row.approach) ? 'left' : 'past';

const isQuestion = (node: IWorkMapNode | undefined) => node?.goal.kind === 'question';
/** Of the hue of a goal; a question has none of its own */
const goalClass = (node: IWorkMapNode) => isQuestion(node) ? 'goal-question' : `goal-${node.status}`;
const markOf = (node: IWorkMapNode, size?: number) => (isQuestion(node) ? questionMark : goalMark)(node.status, size);

type CardRow = IWorkMapGoalRow | IWorkMapApproachRow;
const hasCards = (row: WorkMapRow): row is CardRow => row.type === 'goal' || row.type === 'approach';
/** The cards drawn beside the row itself */
const ownCards = (row: CardRow): readonly string[] => row.sharedWith ? [] : row.cards.filter(card => !row.elsewhere.some(link => link.card === card));

/** Where a row's lines to cards at other rows begin */
interface ILinkStart {
	readonly row: string;
	readonly dotX: number;
	readonly dotY: number;
	/** From the dot to where it runs level to the right, at `y` */
	readonly d: string;
	readonly y: number;
}

/** The lines to the one card of an open session, from the other rows that have it */
interface ILink {
	readonly key: string;
	readonly from: readonly ILinkStart[];
	/** Where they run up or down, from `top` to `bottom` */
	readonly laneX: number;
	readonly top: number;
	readonly bottom: number;
	/** The middle of the card's right edge */
	readonly x: number;
	readonly y: number;
}

/** From a goal being worked on to the card of its session */
interface ILive {
	readonly row: string;
	readonly d: string;
	/** The arrowhead, its tip at the card */
	readonly head: string;
	readonly dot?: { readonly x: number; readonly y: number };
}

/** What the pointer or the keyboard is at */
interface IPointed {
	readonly card?: string;
	readonly row?: string;
}

/** A line of the tree (or its open text), kept over redraws */
interface IDrawnRow {
	readonly element: HTMLElement;
	/** What `element` was built from, without its cards */
	drawn: string;
	/** The name and what is beside it */
	name?: HTMLElement;
	/** Holds the cards */
	cards?: HTMLElement;
}

/** Puts `wanted` in the container, leaving what is already in place untouched (its focus, scroll and animations) */
function place(container: HTMLElement, wanted: readonly Element[]): void {
	const keep = new Set(wanted);
	for (const child of [...container.children]) {
		if (!keep.has(child)) {
			child.remove();
		}
	}
	wanted.forEach((element, i) => {
		if (container.children[i] !== element) {
			container.insertBefore(element, container.children[i] ?? null);
		}
	});
}

function toggle<T>(set: Set<T>, value: T): boolean {
	if (set.delete(value)) {
		return false;
	}
	set.add(value);
	return true;
}

/**
 * The work map beside its sessions: goals and approaches as a tree on the left, the cards of the
 * sessions that worked on them on the right, joined by lines. Read-only: a click opens a goal's
 * text below it, or a session's chat. Every open session is on it: at the goal it belongs to, also
 * in a folded branch, or below the tree while it has none there.
 */
export class WorkMapWidget extends Disposable {
	readonly element: HTMLElement;
	private readonly bar: HTMLElement;
	private readonly menu: HTMLElement;
	private readonly scroller: HTMLElement;
	/** Everything with session cards in it: the tree and the list below it, or the lists of all sessions */
	private readonly list: HTMLElement;
	private readonly tree: HTMLElement;
	/** The goals above what is in sight, over the top of the tree. Without a height, and only for the pointer: their rows are in the tree. */
	private readonly stuck: HTMLElement;
	/** The button for a new chat, always in sight at the bottom of the column of the cards; not there where only goals are shown */
	private readonly newSession: HTMLElement;
	private readonly legend: HTMLElement;
	/** "↑ Current chat", while its card is scrolled out of sight; in a holder without a height, at the edge the card is behind */
	private readonly jump: HTMLElement;
	private readonly jumpPlace: HTMLElement;
	private readonly cards: SessionCards;
	/** "↑ 2 phiên đợi bạn", at the foot of the map: sessions that wait for the user, while none of their cards is in sight */
	private readonly waitingJump: HTMLElement;
	/** The sessions that wait for the user, and where they are on the map */
	private waiting: ReadonlyMap<string, readonly HTMLElement[]> = new Map();
	/** The one of them out of sight that is nearest */
	private nearestWaiting: string | undefined;
	/** The state of each open session at the last drawing; and since when a card flashes, by session */
	private lastStates: ReadonlyMap<string, string> | undefined;
	private readonly calls = new Map<string, number>();
	private readonly callsEnd = this._register(new RunOnceScheduler(() => this.showCalls(), CALL_MS + 50));

	private readonly _onDidChangeColumns = this._register(new Emitter<{ readonly from: WorkMapColumns; readonly to: WorkMapColumns }>());
	readonly onDidChangeColumns = this._onDidChangeColumns.event;
	private readonly _onDidChangeMenu = this._register(new Emitter<void>());
	/** The "⋯" menu was opened or closed, or its filter changed */
	readonly onDidChangeMenu = this._onDidChangeMenu.event;

	// What the user chose; all but `expanded` is stored
	private columns: WorkMapColumns = 'both';
	private level: WorkMapLevel = 'open';
	private days: WorkMapDays = 0;
	private folded = new Map<string, boolean>();
	private approaches = new Map<string, boolean>();
	private finished = new Set<string>();
	private dropped = new Set<string>();
	private moreSessions = new Set<string>();
	private foldedLists = new Set<string>(['before', 'others']);
	private otherLevels = new Map<WorkMapLevel, IStoredFolding>();
	private expanded: string | undefined;
	/** The short tree: the goals of the chat in front and of the open sessions */
	private short = false;
	/** Goals the user opened in it, until another chat comes to front */
	private shortOpened = new Set<string>();
	private shortFor: string | undefined;
	/** `shortFor`, the session that started it and the sub sessions of that one */
	private shortFamily: readonly string[] = [];
	/** The goals named on a card, by its key; the others: open on the card of the chat in front */
	private readonly cardGoals = new Map<string, 'closed' | 'open' | 'all'>();
	/** The goal gone to from a card, marked until the next click */
	private found: string | undefined;
	private history: NonNullable<IStoredState['history']> = {};

	/** How the level folded each branch when it was first drawn: work finished meanwhile does not fold what is being read */
	private readonly foldedAtFirst = new Map<string, boolean>();
	private node: IWorkMapNode | undefined;
	private sessions: WorkMapSessions | undefined;
	/** Each goal, with the big goal it is under */
	private readonly goals = new Map<string, { readonly node: IWorkMapNode; readonly branch: IWorkMapNode }>();
	private rows: readonly WorkMapRow[] = [];
	/** The boxes around the big goals, by row */
	private blocks: ReadonlyMap<string, IWorkMapBlockPlace> = new Map();
	/** The goals that stay at the top of the view while it is in what is under them */
	private holders: readonly IWorkMapHolder[] = [];
	private drawnStuck = '';
	/** The goals being worked on, framed */
	private now: ReadonlyMap<string, IWorkMapCurrent> = new Map();
	private readonly agoTimer = this._register(new IntervalTimer());
	private readonly drawnRows = new Map<string, IDrawnRow>();
	/** In the short tree: the goals of the chat in front, and over their right side the column of its card */
	private readonly frontRows = dom.$('.wm-front-rows', { role: 'none' });
	private readonly frontCards = dom.$('.wm-front-cards', { role: 'none' });
	private readonly front = dom.$('.wm-front', { role: 'none' }, this.frontRows, this.frontCards);
	/** Where that card was in the tree when the lines were drawn: it stays in sight while its goals scroll by */
	private frontCardAt: number | undefined;
	/** Where the lines to each card there run up or down */
	private frontJoints = new Map<string, number>();
	/** The lines between rows and cards, by what they join; one element can join several */
	private drawnLines: { readonly element: SVGElement; readonly row: string; readonly cards: readonly string[] }[] = [];
	/** The lines from the goals being worked on to the card of their session. Kept over redraws, over the other lines. */
	private readonly liveLines = svg('svg', { class: 'wm-live', 'aria-hidden': 'true' });
	private readonly drawnLive = new Map<string, SVGElement>();
	/** The lists of sessions, by id */
	private readonly drawnLists = new Map<string, HTMLElement>();
	private readonly drawnCards = new Map<string, { readonly drawn: string; readonly element: HTMLElement }>();
	/** What the bar and the menu were built from: a button replaced between press and release loses its click */
	private drawnBar = '';
	private drawnMenu = '';
	/** Cards placed by the drawing under way */
	private usedCards = new Set<string>();
	private cardRows = new Map<string, IPageSessionRow>();
	/** The row that takes the focus of the tab key */
	private current: string | undefined;
	private narrow = false;
	/** The chat in front at the last drawing */
	private lastActive: string | undefined;
	/** The view goes where the card of the chat in front goes: from when it came to front until the user touches the list */
	private following = true;
	/** The tree stays scrolled to its end, where the latest work is: from when it is opened until the user touches the list or another chat comes to front */
	private atEnd = true;
	/** What was at the top of the view when the tree was hidden. Put back until the user touches the list: the side bar's width, and with it the rows' heights, change after the drawing. */
	private kept: { readonly key: string; readonly offset: number } | undefined;
	/** What the pointer is over; and what the map was last lit for, kept over redraws */
	private hovered: IPointed | undefined;
	private pointed: IPointed | undefined;
	private readonly pointSoon = this._register(new RunOnceScheduler(() => {
		this.pointed = this.hovered ?? this.focusedByKeyboard();
		this.showRelated();
	}, RELATE_DELAY));
	/** Where the next drawing keeps the view: the clicked row, else the first one in sight */
	private anchor: string | undefined;

	constructor(
		@IInstantiationService instantiationService: IInstantiationService,
		@IAiCliWorkMapService private readonly workMapService: IAiCliWorkMapService,
		@IAiCliSessionsService private readonly sessionsService: IAiCliSessionsService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@IStorageService private readonly storageService: IStorageService,
		@ICommandService commandService: ICommandService,
	) {
		super();
		this.restore();
		this.element = dom.$('.aicli-work-map.show-file-icons', { role: 'region', 'aria-label': TEXT.title });
		this.bar = dom.append(this.element, dom.$('.wm-bar'));
		this.scroller = dom.append(this.element, dom.$('.wm-scroll'));
		this.stuck = dom.append(this.scroller, dom.$('.wm-stuck', { 'aria-hidden': 'true' }));
		this.list = dom.append(this.scroller, dom.$('.wm-list.ss-list'));
		this.tree = dom.$('.wm-tree', { role: 'tree', 'aria-label': TEXT.title });
		const newSession = dom.$('button.wm-new', { type: 'button', title: TEXT.newSessionTitle }, TEXT.newSession);
		this.newSession = dom.append(this.scroller, dom.$('.wm-new-place', undefined, newSession));
		this._register(dom.addDisposableListener(newSession, dom.EventType.CLICK, () => void commandService.executeCommand(NEW_CLAUDE_UI_COMMAND_ID)));
		this.legend = dom.append(this.element, dom.$('.wm-legend', { hidden: 'hidden' },
			...LEGEND_STATUSES.map(status => dom.$('span', undefined, goalMark(status, 14) as Element as HTMLElement, strings.STATUS_WORD[status])),
			...(['doing', 'answered'] as const).map(status => dom.$('span', undefined, questionMark(status, 14) as Element as HTMLElement, strings.statusWord({ kind: 'question' }, status))),
			...LEGEND_APPROACHES.map(status => dom.$('span', undefined, approachMark(status) as Element as HTMLElement, strings.approachLegend(status)))));
		this.menu = dom.append(this.element, dom.$('.wm-menu', { hidden: 'hidden' }));
		this.jump = dom.$('button.wm-jump', { type: 'button', hidden: 'hidden', title: TEXT.chatOutOfSight });
		this.jumpPlace = dom.$('.wm-jump-place', undefined, this.jump);
		this.scroller.after(this.jumpPlace);
		this._register(dom.addDisposableListener(this.jump, dom.EventType.CLICK, () => this.showActive()));
		this.waitingJump = dom.$('button.wm-jump.waiting', { type: 'button', hidden: 'hidden', title: strings.WAITING_TITLE });
		this.scroller.after(dom.$('.wm-jump-place', undefined, this.waitingJump));
		this._register(dom.addDisposableListener(this.waitingJump, dom.EventType.CLICK, () => this.showWaiting()));
		this._register(dom.addDisposableListener(this.scroller, 'scroll', () => {
			if (this.frontCardAt !== undefined && this.frontCardTop() !== this.frontCardAt) {
				this.drawLines();
				this.showRelated();
			}
			this.updateEdges();
		}));
		// The focus stays where it is until the click moves it
		this._register(dom.addDisposableListener(this.stuck, dom.EventType.MOUSE_DOWN, e => e.preventDefault()));
		this._register(dom.addDisposableListener(this.stuck, dom.EventType.CLICK, e => this.showStuck((e.target as Element).closest<HTMLElement>('[data-stuck]')?.dataset.stuck)));
		for (const touch of [dom.EventType.POINTER_DOWN, dom.EventType.WHEEL, dom.EventType.KEY_DOWN]) {
			this._register(dom.addDisposableListener(this.scroller, touch, () => {
				this.following = false;
				this.atEnd = false;
				this.kept = undefined;
			}, { capture: true, passive: true }));
		}

		// Before the cards' own listeners: the arrows also go between cards and goals
		this._register(dom.addDisposableListener(this.list, dom.EventType.KEY_DOWN, e => this.onKeyDown(e), true));
		this._register(dom.addDisposableListener(this.list, dom.EventType.FOCUS_IN, e => this.setCurrent((e.target as Element).closest<HTMLElement>('.wm-row')?.dataset.row)));
		for (const event of [dom.EventType.MOUSE_OVER, dom.EventType.MOUSE_MOVE]) {
			this._register(dom.addDisposableListener(this.list, event, (e: MouseEvent) => this.hover(this.pointedBy(e.target as Element))));
		}
		this._register(dom.addDisposableListener(this.list, dom.EventType.MOUSE_LEAVE, () => this.hover(undefined)));
		// A pointer that jumps into a chat's frame may leave without an event: not lit any more once that is used
		this._register(dom.addDisposableListener(mainWindow, dom.EventType.BLUR, () => this.hover(undefined)));
		this._register(dom.addDisposableListener(this.list, dom.EventType.FOCUS_IN, () => this.pointSoon.schedule()));
		this._register(dom.addDisposableListener(this.list, dom.EventType.FOCUS_OUT, () => this.pointSoon.schedule()));
		this.cards = this._register(instantiationService.createInstance(SessionCards, this.list, {
			role: 'button',
			scattered: true,
			text: strings.CARD_TEXT,
			draw: rows => this.draw(rows),
			openOther: key => this.openClosed(key),
		}));
		// On a card, whose own click opens the chat; after the cards' listener for the click that ends a drag
		this._register(dom.addDisposableListener(this.list, dom.EventType.CLICK, e => this.onCardGoalsClick(e), true));
		this._register(dom.addDisposableListener(this.list, dom.EventType.CLICK, e => this.onClick(e)));
		this._register(dom.addDisposableListener(this.bar, dom.EventType.CLICK, e => this.onBarClick(e)));
		this._register(dom.addDisposableListener(this.menu, dom.EventType.CLICK, e => this.onMenuClick(e)));
		this._register(dom.addDisposableListener(this.element, dom.EventType.KEY_DOWN, e => {
			if (e.key === 'Escape' && !this.menu.hidden) {
				e.stopPropagation();
				this.toggleMenu(false);
			}
		}));
		this._register(workMapService.onDidChange(() => this.cards.redraw()));
		this._register(workspaceService.onDidChangeWorkbenchState(() => this.cards.redraw()));
		this._register(configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(AiCliSetting.WorkMapEnabled)) {
				this.cards.redraw();
			}
			if (e.affectsConfiguration(AiCliSetting.WorkMapBlink)) {
				this.updateBlink();
			}
		}));
		this.updateBlink();
		// The lines follow the cards (a file list opened, the side bar resized)
		if (typeof ResizeObserver !== 'undefined') {
			// In the next frame: what this changes may resize what is observed, which the browser reports as an error
			const redraw = this._register(new MutableDisposable());
			const observer = new ResizeObserver(() => {
				redraw.value = dom.scheduleAtNextAnimationFrame(dom.getWindow(this.element), () => {
					this.drawLines();
					this.showRelated();
					this.follow();
				});
			});
			observer.observe(this.tree);
			observer.observe(this.list);
			observer.observe(this.scroller);
			this._register(toDisposable(() => observer.disconnect()));
		}
		this.cards.start();
	}

	/** The work map is kept for this window (else only the sessions are shown) */
	get enabled(): boolean {
		return this.configurationService.getValue<boolean>(AiCliSetting.WorkMapEnabled) !== false;
	}

	get shownColumns(): WorkMapColumns {
		return this.columns;
	}

	/** Not drawn while the view is hidden, but once when it is shown again */
	setVisible(visible: boolean): void {
		this.cards.setVisible(visible);
	}

	layout(width: number): void {
		const narrow = width < NARROW_WIDTH;
		if (narrow !== this.narrow) {
			this.narrow = narrow;
			this.cards.redraw();
		}
	}

	focus(): void {
		const row = this.current !== undefined ? this.drawnRows.get(this.current)?.element : undefined;
		// eslint-disable-next-line no-restricted-syntax
		(row ?? this.list.querySelector<HTMLElement>('.wm-row, .ss-row') ?? this.element).focus();
	}

	// ---- What the user chose

	private restore(): void {
		let stored: IStoredState = {};
		try {
			stored = JSON.parse(this.storageService.get(STATE_KEY, StorageScope.WORKSPACE, '{}'));
			this.folded = new Map(stored.folded);
			this.approaches = new Map(stored.approaches);
			this.finished = new Set(stored.finished);
			this.dropped = new Set(stored.dropped);
			this.moreSessions = new Set(stored.sessions);
			this.foldedLists = new Set(stored.foldedLists ?? this.foldedLists);
			this.otherLevels = new Map(stored.levels);
			this.history = stored.history ?? {};
			if (!stored.levels) {
				// Stored before there was this list
				this.foldedLists.add('others');
			}
		} catch {
			// Damaged: as if nothing was chosen
		}
		this.columns = stored.columns === 'goals' || stored.columns === 'sessions' ? stored.columns : 'both';
		this.level = stored.level === 'goals' || stored.level === 'all' ? stored.level : 'open';
		this.days = WORK_MAP_DAYS.find(days => days === stored.days) ?? 0;
		this.short = stored.short === true;
	}

	private changed(anchor?: string): void {
		this.anchor = anchor;
		const state: IStoredState = {
			columns: this.columns, level: this.level, days: this.days, folded: [...this.folded], approaches: [...this.approaches],
			levels: [...this.otherLevels], finished: [...this.finished], dropped: [...this.dropped], sessions: [...this.moreSessions], foldedLists: [...this.foldedLists], short: this.short, history: this.history,
		};
		this.storageService.store(STATE_KEY, JSON.stringify(state), StorageScope.WORKSPACE, StorageTarget.MACHINE);
		this.cards.redraw();
	}

	private folding(sessions: WorkMapSessions): IWorkMapFolding {
		return {
			only: this.short ? { goals: new Set(this.shortFamily.flatMap(card => sessions.goalsOf(card))), opened: this.shortOpened, front: this.shortFor } : undefined,
			level: this.level, days: this.days, folded: new Map([...this.foldedAtFirst, ...this.folded]),
			unfolded: new Set([...this.folded].flatMap(([goal, folded]) => folded ? [] : [goal])), approaches: this.approaches,
			finished: this.finished, dropped: this.dropped, sessions: this.moreSessions, expanded: this.expanded, current: this.now,
		};
	}

	private setLevel(level: WorkMapLevel): void {
		// Each level keeps its folding; the one already chosen goes back to how it starts
		if (level !== this.level) {
			this.otherLevels.set(this.level, { folded: [...this.folded], approaches: [...this.approaches], finished: [...this.finished] });
		}
		const kept = level !== this.level ? this.otherLevels.get(level) : undefined;
		this.otherLevels.delete(level);
		this.level = level;
		this.foldedAtFirst.clear();
		this.folded = new Map(kept?.folded);
		this.approaches = new Map(kept?.approaches);
		this.finished = new Set(kept?.finished);
		this.changed();
	}

	private setColumns(to: WorkMapColumns): void {
		const from = this.columns;
		this.columns = to;
		if (to === 'sessions') {
			const top = this.scroller.getBoundingClientRect().top;
			const first = this.rows.map(row => ({ key: row.key, rect: this.elementOf(row.key)?.getBoundingClientRect() })).find(({ rect }) => rect && rect.bottom > top);
			this.kept = first && { key: first.key, offset: first.rect!.top - top };
			this.scroller.scrollTop = 0;
		}
		this.changed();
		this._onDidChangeColumns.fire({ from, to });
	}

	// ---- The "⋯" menu

	get menuOpen(): boolean {
		return !this.menu.hidden;
	}

	/** A filter hides finished work */
	get filtered(): boolean {
		return this.days !== 0;
	}

	toggleMenu(open = !this.menuOpen): void {
		if (open === this.menuOpen) {
			return;
		}
		this.menu.hidden = !open;
		this.drawMenu();
		if (open) {
			// eslint-disable-next-line no-restricted-syntax
			this.menu.querySelector<HTMLElement>('button')?.focus();
		}
		this._onDidChangeMenu.fire();
	}

	/** A click outside the menu closes it */
	closeMenuFrom(target: EventTarget | null): void {
		if (this.menuOpen && !this.menu.contains(target as Node | null)) {
			this.toggleMenu(false);
		}
	}

	private withApproaches(): string[] {
		const goals: string[] = [];
		if (this.node) {
			visitGoals(this.node, node => node.goal.approaches.length > 1 && goals.push(node.goal.id));
		}
		return goals;
	}

	private allApproachesOpen(): boolean {
		const goals = this.withApproaches();
		return goals.length > 0 && goals.every(goal => this.approaches.get(goal) ?? this.level === 'all');
	}

	private drawMenu(): void {
		const drawn = JSON.stringify([this.days, this.allApproachesOpen(), this.legend.hidden, !!this.node?.kids.length]);
		if (drawn === this.drawnMenu) {
			return;
		}
		this.drawnMenu = drawn;
		const icon = (codicon: ThemeIcon) => dom.$(`span.icon${ThemeIcon.asCSSSelector(codicon)}`, { 'aria-hidden': 'true' });
		const toggle = (action: string, label: string, on: boolean) => dom.$('button.wm-item', { type: 'button', 'data-action': action, 'aria-pressed': String(on) }, icon(Codicon.check), label);
		const focused = this.menu.contains(dom.getActiveElement()) ? [...this.menu.getElementsByTagName('button')].indexOf(dom.getActiveElement() as HTMLButtonElement) : -1;
		// Choose one; switch on or off; do something
		dom.reset(this.menu,
			dom.$('.wm-group', undefined, dom.$('p', undefined, TEXT.finishedWithin), dom.$('.wm-levels', { role: 'group', 'aria-label': TEXT.finishedWithin }, ...WORK_MAP_DAYS.map(days =>
				dom.$('button', { type: 'button', 'data-action': 'days', 'data-value': String(days), 'aria-pressed': String(this.days === days) }, strings.days(days))))),
			dom.$('.wm-group', undefined, toggle('approaches', TEXT.allApproaches, this.allApproachesOpen()), toggle('legend', TEXT.legend, !this.legend.hidden)),
			...this.node?.kids.length ? [dom.$('.wm-group', undefined, dom.$('button.wm-item', { type: 'button', 'data-action': 'rebuild', title: TEXT.rebuildTitle }, icon(Codicon.refresh), dom.$('span', undefined, TEXT.rebuild, dom.$('small', undefined, TEXT.rebuildAbout))))] : []);
		this.menu.getElementsByTagName('button')[focused]?.focus();
	}

	private onMenuClick(e: MouseEvent): void {
		const button = (e.target as Element).closest<HTMLElement>('button');
		switch (button?.dataset.action) {
			case 'days':
				this.days = WORK_MAP_DAYS.find(days => String(days) === button.dataset.value) ?? 0;
				this.changed();
				this._onDidChangeMenu.fire();
				break;
			case 'approaches': {
				const open = !this.allApproachesOpen();
				this.withApproaches().forEach(goal => this.approaches.set(goal, open));
				this.changed();
				break;
			}
			case 'legend':
				this.legend.hidden = !this.legend.hidden;
				break;
			case 'rebuild':
				this.toggleMenu(false);
				this.workMapService.rebuild();
				break;
			default:
				return;
		}
		this.drawMenu();
	}

	// ---- The bar: which columns, how much of the tree

	private drawBar(): void {
		const drawn = JSON.stringify([this.columns, this.level, this.short]);
		if (drawn === this.drawnBar) {
			return;
		}
		this.drawnBar = drawn;
		const column = (which: 'goals' | 'sessions') => {
			const shown = this.columns === 'both' || this.columns === which;
			const button = dom.$<HTMLButtonElement>('button.wm-column', { type: 'button', 'data-column': which, 'aria-pressed': String(shown), title: strings.columnTitle(which, this.columns) });
			button.append(columnIcon(which), strings.COLUMN_LABEL[which]);
			// Not `disabled`: the reason in its title must be readable
			button.setAttribute('aria-disabled', String(this.columns === which));
			return button;
		};
		const focused = this.bar.contains(dom.getActiveElement()) ? [...this.bar.getElementsByTagName('button')].indexOf(dom.getActiveElement() as HTMLButtonElement) : -1;
		dom.reset(this.bar, column('goals'), column('sessions'),
			...this.columns === 'sessions' ? [] : [dom.$('button.wm-short', { type: 'button', 'data-short': '1', title: this.short ? TEXT.lengthenTitle : TEXT.shortenTitle }, this.short ? TEXT.lengthen : TEXT.shorten), dom.$('.wm-levels', { role: 'group' }, ...strings.LEVELS.map(({ level, label, title }) =>
				dom.$('button', { type: 'button', 'data-level': level, 'aria-pressed': String(this.level === level), title }, label)))]);
		this.bar.getElementsByTagName('button')[focused]?.focus();
	}

	private onBarClick(e: MouseEvent): void {
		const button = (e.target as Element).closest<HTMLElement>('button');
		const column = button?.dataset.column as 'goals' | 'sessions' | undefined;
		const level = strings.LEVELS.find(l => l.level === button?.dataset.level)?.level;
		if (button?.dataset.short) {
			this.short = !this.short;
			this.shortOpened.clear();
			this.following = true;
			this.changed();
		} else if (level) {
			this.setLevel(level);
		} else if (column && this.columns !== column) {
			this.setColumns(this.columns === 'both' ? (column === 'goals' ? 'sessions' : 'goals') : 'both');
		}
	}

	// ---- Drawing

	private draw(all: readonly IPageSessionRow[]): void {
		const state = this.enabled ? this.workMapService.state : undefined;
		const open = state ? this.oneOfEachConversation(state, all) : all;
		const openKeys = new Set(open.map(row => row.key));
		const closed = state ? closedSessionRows(state, openKeys, TEXT.untitled) : [];
		this.cardRows = new Map([...state ? openSessionRows(state, open) : open, ...closed].map(row => [row.key, row]));
		this.usedCards = new Set();
		this.node = state && workMapTree(state.map);

		const showTree = !!this.node && this.columns !== 'sessions';
		this.sessions = undefined;
		this.now = new Map();
		this.goals.clear();
		this.rows = [];
		if (state && this.node) {
			const sessions = this.sessions = new WorkMapSessions(state.map, cardOfConversation(state, openKeys));
			this.node.kids.forEach(branch => visitGoals(branch, node => this.goals.set(node.goal.id, { node, branch })));
			// A file in front for a while does not change the short tree
			const front = this.sessionsService.activeKey ?? this.lastActive;
			const shortFor = open.find(row => front !== undefined && (row.key === front || row.tabId === front))?.key;
			const parents = new Map(open.flatMap(row => row.parentKey && openKeys.has(row.parentKey) ? [[row.key, row.parentKey]] : []));
			const family = shortFor === undefined ? [] : familyOf(shortFor, parents);
			if (family[0] !== this.shortFamily[0]) {
				this.shortOpened.clear();
			}
			this.shortFor = shortFor;
			this.shortFamily = family;
			const running = new Map(open.flatMap(({ key, state }): [string, 'running' | 'waiting'][] => state === 'working' ? [[key, 'running']] : state === 'needs' ? [[key, 'waiting']] : []));
			this.now = currentWork(state, this.node, sessions, running, parents);
			visitGoals(this.node, node => {
				if (node.kids.length && !this.foldedAtFirst.has(node.goal.id)) {
					this.foldedAtFirst.set(node.goal.id, foldedByLevel(node, this.level));
				}
			});
			if (showTree) {
				this.rows = workMapRows(this.node, this.folding(sessions), sessions, card => openKeys.has(card), Date.now(), parents);
			}
		}

		const keep = this.rememberPlace();
		this.element.classList.toggle('goals-only', this.columns === 'goals');
		this.element.classList.toggle('narrow', this.narrow);
		this.bar.hidden = !this.node;
		this.drawBar();
		this.drawMenu();
		const lists = showTree ? [] : this.sessionLists(open, closed);
		if (showTree) {
			this.drawTree();
		}
		const linked = new Set(showTree && this.columns === 'both' && !this.narrow ? this.rows.flatMap(row => hasCards(row) ? row.elsewhere.map(link => link.card) : []) : []);
		this.scroller.style.setProperty('--wm-link-room', `${linkRoom(linked.size)}px`);
		const loose = showTree ? this.notOnTree(open) : [];
		const below = [
			...showTree && this.level === 'open' && this.node?.kids.every(kid => kid.finished) ? [this.note('all-finished', TEXT.allFinished)] : [],
			...state && showTree && this.columns === 'both' && this.level !== 'open' ? this.otherChats(closedOffTheMap(state, closed)) : [],
			...this.sessionList('loose', undefined, loose),
		];
		place(this.list, [...lists, ...showTree ? [this.tree] : [], ...below]);
		this.newSession.hidden = showTree && this.columns === 'goals';
		this.newSession.classList.toggle('beside', showTree && this.columns === 'both' && !this.narrow);
		this.element.classList.toggle('has-new', !this.newSession.hidden);
		this.forgetUnused([...lists, ...below]);
		this.setCurrent(this.current);
		this.findWaiting(open);
		this.drawLines();
		this.showRelated();
		this.updateAgo();
		keep();
		// Another chat in front (not: a file for a while, then the same chat)
		const active = this.sessionsService.activeKey;
		if (active !== undefined && active !== this.lastActive) {
			// The first one is only the chat that was there when the map was opened
			this.atEnd &&= this.lastActive === undefined;
			this.lastActive = active;
			this.following = true;
		}
		this.follow();
	}

	/** Below the tree, folded at first: without it a closed chat no goal names could not be found again */
	private otherChats(rows: readonly IPageSessionRow[]): HTMLElement[] {
		// The latest last, as in the tree
		const lists = this.sessionList('others', strings.groupTitle(TEXT.otherChats, rows.length), [...rows].reverse(), true);
		lists.forEach(list => list.title = TEXT.otherChatsTitle);
		return lists;
	}

	/** A conversation open in several tabs has one card: that of the tab the map knows it by */
	private oneOfEachConversation(state: IWorkMapState, open: readonly IPageSessionRow[]): readonly IPageSessionRow[] {
		const keys = new Set(open.map(row => row.key));
		return open.filter(row => {
			const sessionId = this.sessionsService.conversationOf(row.key);
			const shown = sessionId && state.conversations.get(sessionId)?.rowKey;
			return !shown || shown === row.key || !keys.has(shown);
		});
	}

	/**
	 * The open sessions without a card (or, without their column, a button) on the tree. Those at no goal
	 * shown are listed only at `all`: elsewhere a card nothing leads to looks like a missing link.
	 */
	private notOnTree(open: readonly IPageSessionRow[]): readonly IPageSessionRow[] {
		const atGoals = this.rows.flatMap(row => hasCards(row) ? [row.cards] : []);
		const shown = new Set(atGoals.flatMap(cards => this.columns === 'goals' ? cards.slice(0, 1) : cards));
		const listed = this.level === 'all' ? undefined : new Set(atGoals.flat());
		return open.filter(row => !shown.has(row.key) && (!listed || listed.has(row.key)));
	}

	/** Without the tree: every session, the open ones first */
	private sessionLists(open: readonly IPageSessionRow[], closed: readonly IPageSessionRow[]): HTMLElement[] {
		const now = Date.now();
		const recent = closed.filter(row => isRecentlyClosed(row, now));
		const before = closed.slice(recent.length);
		const noMap = this.enabled && !this.node && !!this.workMapService.state && this.workspaceService.getWorkbenchState() !== WorkbenchState.EMPTY;
		const note = noMap || !this.enabled || this.node ? undefined
			: this.workspaceService.getWorkbenchState() === WorkbenchState.EMPTY ? TEXT.noFolder
				: this.workMapService.failed ? TEXT.notRead : TEXT.loading;
		return [
			...note ? [this.note('note', note)] : [],
			...noMap ? [this.noMap(open, closed.length)] : [],
			...this.sessionList('open', strings.groupTitle(TEXT.openSessions, open.length), open, true),
			...this.sessionList('recent', strings.groupTitle(TEXT.closedRecently, recent.length), recent, true),
			...this.sessionList('before', strings.groupTitle(TEXT.closedBefore, before.length), before, true),
			...!open.length && !closed.length ? [this.note('none', TEXT.noSessions)] : [],
		];
	}

	private listElement(id: string): HTMLElement {
		let element = this.drawnLists.get(id);
		if (!element) {
			this.drawnLists.set(id, element = dom.$('.wm-sessions', { 'data-row': `list:${id}` }));
		}
		return element;
	}

	private note(id: string, text: string): HTMLElement {
		const element = this.listElement(id);
		dom.reset(element, dom.$('p.wm-note', undefined, text));
		return element;
	}

	/** Why there is no tree; with old conversations, whether to build it from them */
	private noMap(open: readonly IPageSessionRow[], closed: number): HTMLElement {
		const building = !!this.history.chat && open.some(row => row.key === this.history.chat);
		const ask = !building && closed > 0;
		const text = building ? TEXT.building : ask && !this.history.declined ? strings.askHistory(closed) : TEXT.noMap;
		const element = this.listElement('no-map');
		const drawn = JSON.stringify([text, ask]);
		// Not for each change of the sessions: a button replaced between press and release loses its click
		if (element.dataset.drawn !== drawn) {
			element.dataset.drawn = drawn;
			const button = (action: string, label: string) => dom.$('button', { type: 'button', 'data-history': action }, label);
			dom.reset(element, dom.$('p.wm-note', undefined, text), ...ask ? [dom.$('.wm-ask', undefined,
				button('build', TEXT.buildFromHistory), ...this.history.declined ? [] : [button('decline', TEXT.notNow)])] : []);
		}
		return element;
	}

	private onHistoryClick(action: string): void {
		this.history = action === 'build' ? { chat: this.workMapService.buildFromHistory() } : { declined: true };
		this.changed();
	}

	/** @param title none: the list says what it is only to a screen reader */
	private sessionList(id: string, title: string | undefined, rows: readonly IPageSessionRow[], foldable = false): HTMLElement[] {
		if (!rows.length) {
			return [];
		}
		const element = this.listElement(id);
		const folded = foldable && this.foldedLists.has(id);
		const drawn = JSON.stringify([title, folded]);
		if (title === undefined) {
			element.classList.add('loose');
			element.setAttribute('role', 'group');
			element.setAttribute('aria-label', TEXT.notOnTree);
		} else if (element.dataset.drawn !== drawn) {
			element.dataset.drawn = drawn;
			const focused = !!element.firstElementChild?.contains(dom.getActiveElement());
			const head = foldable
				? dom.$('button.wm-list-title', { type: 'button', 'data-list': id, 'aria-expanded': String(!folded) }, `${folded ? '▸' : '▾'} ${title}`)
				: dom.$('p.wm-list-title', undefined, title);
			element.firstElementChild?.remove();
			element.prepend(head);
			if (focused) {
				head.focus();
			}
		}
		const nested = this.nested(rows);
		place(element, [...title === undefined ? [] : [element.firstElementChild!], ...folded ? [] : rows.map((row, i) => this.card(row.key, `list:${id}`, childOf(nested, i)))]);
		return [element];
	}

	/** Sub sessions are drawn under their parents only when both are among the cards */
	private nested(rows: readonly IPageSessionRow[]): IPageSessionRow[] {
		const keys = new Set(rows.map(row => row.key));
		return rows.map(row => row.parentKey && !keys.has(row.parentKey) ? { ...row, parentKey: undefined } : row);
	}

	/** The card of a session at a place; the one drawn before when nothing changed on it */
	private card(key: string, where: string, child?: 'child' | 'last'): HTMLElement {
		const id = `${where}\n${key}`;
		const shown = this.cardRows.get(key)!, row = { ...shown, state: shownState(shown) };
		const folded = this.isFolded(key);
		const goals = this.goalsOnCard(key, where);
		// Its goals are beside it
		const count = where === FRONT_SECTION && this.isShown(key) ? this.rows.filter(other => other.type === 'goal' && other.sharedWith === FRONT_SECTION && other.sessions.includes(key)).length : 0;
		const waits = row.waitsFor?.map(other => this.cardRows.get(other)?.label);
		const drawn = JSON.stringify([row, folded, child, waits, this.canOpen(key), this.isShown(key), goals, count, this.configurationService.getValue(AiCliSetting.AgentModeStyle)]);
		let card = this.drawnCards.get(id);
		if (card?.drawn !== drawn) {
			card = { drawn, element: this.cards.card(row, { place: where, child }) };
			if (!this.canOpen(key)) {
				card.element.classList.add('cannot-open');
				card.element.title = `${sessionRowName(row)}\n${TEXT.cannotOpen}`;
			}
			card.element.classList.toggle('folded', folded);
			if (this.isOpenCard(key)) {
				const current = card.element.classList.contains('current');
				card.element.classList.add('open');
				card.element.classList.toggle('counted', count > 0);
				// One outside this window says so itself
				const place = count ? strings.shownSessionGoals(count) : current ? TEXT.shownSession : row.kind !== 'external' ? TEXT.openSession : undefined;
				const state = strings.CARD_TAG[row.state];
				const tag = state ? [state, ...current && place && row.state !== 'error' ? [place] : []].join(' · ') : place;
				if (tag) {
					// What it asks or said last is under the tag
					card.element.append(dom.$('span.wm-tag', { title: state && row.activity || '' }, tag));
				}
			}
			if (goals) {
				card.element.append(this.buildCardGoals(goals));
			}
			this.drawnCards.set(id, card);
		}
		this.usedCards.add(id);
		return card.element;
	}

	/** On the button that stands for an open session's card */
	private openWord(key: string | undefined): string | undefined {
		const row = key !== undefined && this.isOpenCard(key) ? this.cardRows.get(key) : undefined;
		return row && (strings.CARD_TAG[shownState(row)] ?? (this.isShown(row.key) ? TEXT.shownSession : TEXT.openSession));
	}

	/** All its work is finished and seen: one line */
	private isFolded(key: string): boolean {
		const goals = this.sessions?.goalsOf(key).flatMap(id => this.goals.get(id)?.node.finished ?? []) ?? [];
		return isFoldedCard(this.cardRows.get(key)!, goals, this.isShown(key));
	}

	/** What an open session's card says of its goals; undefined where the row beside it already says it all */
	private goalsOnCard(key: string, where: string) {
		const home = where.split('/')[0];
		if (!this.sessions || !this.isOpenCard(key) || !this.goals.has(home)) {
			return undefined;
		}
		const ids = this.sessions.goalsOf(key).filter(id => this.goals.has(id));
		if (!ids.some(id => id !== home)) {
			return undefined;
		}
		const here = this.rows.findIndex(row => row.key === where);
		const at = (id: string) => this.rows.findIndex(row => row.key === id || row.key === sessionRowKey(id));
		const goals = [...ids.filter(id => id === home), ...ids.filter(id => id !== home)].map(id => {
			const { node, branch } = this.goals.get(id)!;
			return {
				id, title: this.goalTitle(node), status: node.status,
				branch: branch !== node && branch !== this.goals.get(home)!.branch ? this.goalTitle(branch) : undefined,
				where: id === home ? TEXT.sameRow : at(id) < 0 ? TEXT.goalHidden : at(id) < here ? TEXT.goalAbove : TEXT.goalBelow,
			};
		});
		return { goals, shown: this.cardGoals.get(key) ?? (this.isShown(key) ? 'open' : 'closed') };
	}

	private buildCardGoals({ goals, shown }: NonNullable<ReturnType<WorkMapWidget['goalsOnCard']>>): HTMLElement {
		const open = shown !== 'closed';
		const listed = !open ? [] : shown === 'all' || goals.length <= CARD_GOALS ? goals : goals.slice(0, CARD_GOALS);
		return dom.$('.wm-card-goals', undefined,
			dom.$('button.head', { type: 'button', 'data-goals': open ? 'closed' : 'open', 'aria-expanded': String(open) }, strings.goalsOfSession(goals.length, open)),
			...listed.map(goal => {
				const { node } = this.goals.get(goal.id)!;
				const button = dom.$(`button.${goalClass(node)}`, { type: 'button', 'data-goal': goal.id, title: `${goal.title}\n${strings.statusWord(node.goal, goal.status)}\n${TEXT.showGoal}` });
				button.append(markOf(node, 14), dom.$('span.name', undefined, goal.title, ...goal.branch ? [dom.$('small', undefined, strings.inBranch(goal.branch))] : []), dom.$('span.where', undefined, goal.where));
				return button;
			}),
			...open && listed.length < goals.length ? [dom.$('button.head', { type: 'button', 'data-goals': 'all' }, strings.moreGoals(goals.length - listed.length))] : []);
	}

	private goalTitle(node: IWorkMapNode): string {
		return node.goal.id === WORK_MAP_UNSORTED ? TEXT.unsorted : node.goal.title;
	}

	/** A closed conversation without a transcript here cannot be resumed */
	private canOpen(card: string): boolean {
		const conversation = closedConversation(card);
		return conversation === undefined || !!this.workMapService.state?.conversations.get(conversation)?.canOpen;
	}

	private forgetUnused(lists: readonly HTMLElement[]): void {
		for (const id of [...this.drawnCards.keys()]) {
			if (!this.usedCards.has(id)) {
				this.drawnCards.delete(id);
			}
		}
		for (const [id, element] of [...this.drawnLists]) {
			if (!lists.includes(element)) {
				this.drawnLists.delete(id);
			}
		}
		const keys = new Set(this.rows.map(row => row.key));
		for (const key of [...this.drawnRows.keys()]) {
			if (!keys.has(key)) {
				this.drawnRows.delete(key);
			}
		}
	}

	private drawTree(): void {
		const from = this.rows.findIndex(row => row.key === FRONT_SECTION) + 1;
		this.blocks = workMapBlocks(this.rows);
		const { holders, above } = workMapHolders(this.rows);
		this.holders = holders;
		const drawn = this.rows.map(row => this.drawRow(row));
		this.drawBlocks();
		// Brought in sight by the keyboard: below the goals that stay at the top
		this.rows.forEach((row, i) => drawn[i].style.setProperty('--wm-stuck-above', `${above.get(row.key)! * STUCK_HEIGHT}px`));
		const section = from ? this.rows[from - 1] : undefined;
		if (section?.type === 'section') {
			const beside = this.columns === 'both' ? section.cards : [];
			const nested = this.nested(beside.map(card => this.cardRows.get(card)!));
			place(this.frontRows, drawn.slice(from));
			place(this.frontCards, beside.map((card, i) => this.card(card, FRONT_SECTION, childOf(nested, i))));
			// Beside its only goal, not in the middle of what is around that
			this.front.classList.toggle('single', this.rows.filter(row => row.type === 'goal' && row.sharedWith === FRONT_SECTION).length === 1);
		}
		place(this.tree, [...this.tree.getElementsByClassName('wm-lines'), this.liveLines, ...section ? [...drawn.slice(0, from), this.front] : drawn]);
	}

	private markX(row: WorkMapRow): number {
		return markX(row.depth, this.blocks.get(row.key)?.inset ?? 0);
	}

	/** Each row draws its part of the box it is in: an element around them would have to be moved, with the focus in it, when its rows change */
	private drawBlocks(): void {
		let left = '';
		for (const row of this.rows) {
			const { element } = this.drawnRows.get(row.key)!;
			const block = this.blocks.get(row.key)?.block;
			if (block?.first) {
				left = `${this.markX(row) - BLOCK_TO_MARK}px`;
			}
			element.classList.toggle('wm-block', !!block);
			element.classList.toggle('wm-block-first', !!block?.first);
			element.classList.toggle('wm-block-last', !!block?.last);
			element.classList.toggle('wm-block-head', !!block?.headEnd);
			element.style.setProperty('--wm-block-left', block ? left : null);
		}
	}

	private drawRow(row: WorkMapRow): HTMLElement {
		let entry = this.drawnRows.get(row.key);
		if (!entry) {
			entry = { element: dom.$('div', { 'data-row': row.key }), drawn: '' };
			this.drawnRows.set(row.key, entry);
		}
		if (row.type === 'goalText' || row.type === 'approachText') {
			this.drawText(row, entry);
			return entry.element;
		}
		if (row.type === 'section') {
			entry.element.className = 'wm-section';
			entry.element.setAttribute('role', 'none');
			entry.element.textContent = row.section === 'front' ? TEXT.sessionInFront : TEXT.otherOpenSessions;
			return entry.element;
		}
		// The goal's sub tree and texts not shown in the row are left out by naming what is
		const slot = hasCards(row) ? { main: row.cards[0], name: this.cardName(row.cards[0]), word: this.openWord(row.cards[0]), count: row.more + row.cards.length, open: this.isOpenCard(row.cards[0]), current: row.cards.length > 0 && this.isShown(row.cards[0]), shared: !!row.sharedWith, more: row.more, moreOpen: row.moreOpen, own: ownCards(row).map(card => this.isFolded(card) ? 'folded' : this.isOpenCard(card)) } : undefined;
		const shown = row.type === 'goal' ? [row.node.goal.title, row.node.status, row.node.finished, row.node.kids.length > 0, leaves(row.node).length, row.folded, row.node.goal.note, isQuestion(row.node), this.questionOf(row), strings.lastDay(row.node), row.approaches, row.approachesOpen, row.approach, wayOf(row.node.goal), row.counts, this.now.get(row.key), row.short && [row.short.section, row.short.again, row.short.branch?.goal.title]]
			: row.type === 'approach' ? [row.approach, this.reasonOf(row.approach)] : [row.count, row.type === 'others' ? row.branches : row.open];
		const isExpanded = this.expanded === row.key;
		const drawn = JSON.stringify([row.type, this.markX(row), shown, slot, isExpanded, this.columns, this.narrow]);
		if (entry.drawn !== drawn) {
			entry.drawn = drawn;
			this.buildRow(row, entry, isExpanded);
		}
		if (hasCards(row) && entry.cards) {
			const own = ownCards(row);
			const nested = this.nested(own.map(card => this.cardRows.get(card)!));
			const beside = this.columns === 'both' ? own.map((card, i) => this.card(card, row.key, childOf(nested, i))) : [];
			const more = entry.cards.getElementsByClassName('wm-more')[0];
			place(entry.cards, [...beside, ...more ? [more] : []]);
			// Room below them for its line to a card at another row
			entry.cards.classList.toggle('linked', !this.narrow && row.elsewhere.length > 0 && entry.cards.children.length > 0);
		}
		return entry.element;
	}

	private isNow(row: WorkMapRow): row is IWorkMapGoalRow {
		return row.type === 'goal' && this.now.has(row.key);
	}

	/** The question a goal came from, as told below its title */
	private questionOf(row: IWorkMapGoalRow): string | undefined {
		const question = row.node.goal.from !== undefined ? this.goals.get(row.node.goal.from)?.node : undefined;
		return question && strings.fromQuestion(question.goal.title);
	}

	private cardName(card: string | undefined): string {
		const row = card !== undefined ? this.cardRows.get(card) : undefined;
		return row ? sessionRowName(row) : '';
	}

	private isOpenCard(card: string | undefined): boolean {
		return card !== undefined && closedConversation(card) === undefined;
	}

	/** Its chat is the one in front */
	private isShown(card: string): boolean {
		const active = this.sessionsService.activeKey;
		return active !== undefined && (active === card || active === this.cardRows.get(card)?.tabId);
	}

	/** The least: a title that wraps makes its row higher */
	private rowHeight(row: WorkMapRow): number {
		if (!hasCards(row)) {
			return row.type === 'finishedGoals' ? NO_CARD_HEIGHT : SMALL_ROW_HEIGHT;
		}
		if (this.columns === 'goals' || this.narrow) {
			return row.type === 'approach' ? APPROACH_HEIGHT : GOALS_ONLY_HEIGHT;
		}
		const own = ownCards(row);
		return !row.cards.length ? (row.type === 'approach' ? APPROACH_HEIGHT : NO_CARD_HEIGHT)
			: !own.length ? SHARED_CARD_HEIGHT : this.isFolded(own[0]) ? FOLDED_CARD_HEIGHT : this.isOpenCard(own[0]) ? OPEN_CARD_HEIGHT : CLOSED_CARD_HEIGHT;
	}

	private buildRow(row: WorkMapRow, entry: IDrawnRow, isExpanded: boolean): void {
		const { element } = entry;
		const name = dom.$('.wm-name', { style: `min-height:${this.rowHeight(row)}px;padding-left:${this.markX(row) - MARK_RADIUS}px` });
		const attributes: Record<string, string> = { role: 'treeitem', 'aria-level': String(row.depth + 1), 'aria-selected': String(isExpanded) };
		const classes = ['wm-row', `depth-${row.depth}`];
		switch (row.type) {
			case 'goal': {
				const { goal, status, finished, kids } = row.node;
				const framed = this.now.get(row.key);
				const box = framed ? dom.append(name, dom.$('.wm-now')) : name;
				const title = this.goalTitle(row.node);
				const branch = kids.length > 0, question = isQuestion(row.node);
				classes.push('wm-goal', goalClass(row.node), ...finished ? ['past'] : [], ...framed ? ['wm-current', ...question ? ['wm-asking'] : [], framed.kind] : []);
				attributes['aria-label'] = this.goalLabel(row);
				const isAt = !!framed && framed.kind !== 'latest';
				if (isAt) {
					attributes['aria-current'] = 'true';
				}
				if (branch && !row.short) {
					attributes['aria-expanded'] = String(!row.folded);
				} else if (row.short?.section !== 'others') {
					// Nothing to fold: its text
					attributes['aria-expanded'] = String(isExpanded);
				}
				const beside = row.short?.section === 'others' ? row.short.again ? TEXT.againInFront : row.short.branch ? this.goalTitle(row.short.branch) : '' : undefined;
				const now = beside !== undefined ? beside : goal.id === WORK_MAP_ROOT || goal.id === WORK_MAP_UNSORTED ? '' : [strings.lastDay(row.node), strings.goalNow(row.node, row.approach, isAt)].filter(part => part).join(' · ');
				const way = goal.id === WORK_MAP_ROOT ? undefined : wayOf(goal);
				// Not where a goal is only named, in the short tree
				const conclusion = beside === undefined ? strings.conclusionOf(goal) : '', from = beside === undefined ? this.questionOf(row) : undefined;
				element.title = [title, ...way ? [`→ ${way.title}`] : [], now || strings.statusWord(goal, status), ...conclusion ? [conclusion] : [], ...from ? [from] : []].join('\n');
				if (!branch) {
					box.append(markOf(row.node));
				} else if (goal.id === WORK_MAP_ROOT || row.short) {
					box.append(branchMark(false, finished));
				} else {
					const twist = dom.$('span.wm-twist', { 'data-action': 'fold', title: row.folded ? TEXT.unfold : TEXT.fold });
					twist.append(branchMark(row.folded, finished));
					box.append(twist);
				}
				const head = framed && dom.$('.wm-now-head', undefined, dom.$('span.wm-badge', undefined, strings.currentLabel(framed.kind, question)));
				const state = head ?? dom.$('.wm-state');
				// Of a finished goal the result: how it was reached, else its note, which its open text has too
				const result = way?.title ?? (finished && status !== 'dropped' && !question && !isExpanded && beside === undefined ? goal.note : '');
				const wayLine = result ? dom.$('.wm-way', undefined, dom.$('i', undefined, '→'), dom.$('span', undefined, result)) : undefined;
				// The day and the note are in its open text
				box.append(dom.$('.wm-title', undefined, ...head ? [head] : [], dom.$('.wm-head', undefined, dom.$('span.wm-t', undefined, title), ...head ? [] : [state]),
					...wayLine ? [wayLine] : [],
					...beside ? [dom.$('small', undefined, beside)] : [], ...from && (!finished || isExpanded) ? [dom.$('small.wm-from', undefined, from)] : [], ...framed ? this.wanted(framed, question) : [],
					// Its open text has it in full
					...conclusion && !isExpanded ? [dom.$('.wm-answer', undefined, dom.$('b', undefined, TEXT.conclusion), ` ${goal.note}`)] : []));
				// Of a branch the number of goals; that one waits for the user is always said. The frame says itself that an agent is at it.
				if (goal.id !== WORK_MAP_ROOT && (!branch || status === 'needs_user') && !(isAt && status === 'doing')) {
					state.append(dom.$(`span.wm-status${status === 'needs_user' ? '.needs' : ''}`, undefined, strings.statusWord(goal, status, true)));
				}
				if (branch && !row.counts && goal.id !== WORK_MAP_ROOT) {
					state.append(dom.$('span.wm-counts', undefined, strings.goalCount(leaves(row.node).length)));
				}
				if (row.approaches.length) {
					(head ?? wayLine ?? state).append(this.approachStrip(row));
				}
				if (row.counts) {
					state.append(dom.$('span.wm-counts', { title: strings.countsTitle(row.counts) }, strings.doneOf(row.counts),
						...row.counts.needsUser ? [dom.$('b', undefined, goalMark('needs_user', 13) as Element as HTMLElement, String(row.counts.needsUser))] : [],
						...row.counts.open ? [dom.$('b', undefined, '●')] : []));
				}
				break;
			}
			case 'approach': {
				const { approach } = row;
				const reason = this.reasonOf(approach);
				classes.push('approach', `approach-${approach.status}`, ...isPastApproach(approach) ? ['past'] : []);
				attributes['aria-label'] = strings.approachName(approach);
				element.title = `${strings.approachName(approach)}${reason ? `\n${reason}` : ''}`;
				name.append(approachMark(approach.status, 18), dom.$('.wm-title', undefined,
					dom.$('span.wm-t', undefined, dom.$('em', undefined, `${strings.APPROACH_WORD[approach.status]}:`), approach.title),
					...reason ? [dom.$('small', undefined, reason)] : []));
				break;
			}
			case 'others':
				classes.push('past', 'group', 'others');
				attributes['aria-expanded'] = 'false';
				name.append(dom.$('.wm-title', undefined, dom.$('span.wm-t', undefined, (row.branches ? strings.othersInBranches : strings.others)(row.count))));
				break;
			case 'dropped':
			case 'finished':
			case 'finishedGoals': {
				classes.push('past', row.type === 'finishedGoals' ? 'finished-goals' : 'group');
				attributes['aria-expanded'] = String(row.open);
				const label = row.type === 'dropped' ? strings.droppedCount(row.count, row.open) : row.type === 'finished' ? strings.finishedCount(row.count, row.open) : strings.finishedGoals(row.count);
				name.append(row.type === 'dropped' ? approachMark('rejected', 18) : row.type === 'finished' ? goalMark('merged') : branchMark(!row.open, true),
					dom.$('.wm-title', undefined, dom.$('span.wm-t', undefined, row.type === 'finishedGoals' ? label : `${label} ${row.open ? '▾' : '▸'}`)));
				break;
			}
		}
		if (isExpanded) {
			classes.push('expanded');
			attributes['aria-describedby'] = this.textId(row.key);
		}
		element.className = classes.join(' ');
		for (const attribute of ['aria-expanded', 'aria-describedby', 'aria-current']) {
			element.removeAttribute(attribute);
		}
		Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value));

		entry.cards = undefined;
		const parts = [name];
		if (hasCards(row) && row.cards.length) {
			const own = ownCards(row);
			// No room for a line to a card at another row
			if (this.columns === 'goals' || this.narrow && !own.length) {
				const open = this.isOpenCard(row.cards[0]);
				name.append(dom.$(`button.wm-sessions-of${open && this.isShown(row.cards[0]) ? '.current' : ''}`, { type: 'button', 'data-action': 'open', 'data-value': row.cards[0], title: strings.openMainSession(this.cardName(row.cards[0])) },
					open ? this.openWord(row.cards[0]) ?? '' : strings.sessionCount(row.moreOpen ? row.cards.length : row.more + row.cards.length)));
			} else {
				name.append(dom.$('i.wm-line'));
			}
			if (this.columns !== 'goals' && (!this.narrow || own.length || row.more)) {
				const cards = entry.cards = dom.$('.wm-cards');
				if (row.more > 0 && row.type === 'goal') {
					cards.append(dom.$('.wm-more', undefined, dom.$('button', { type: 'button', 'data-action': 'sessions', 'aria-expanded': String(row.moreOpen) }, row.moreOpen ? TEXT.lessSessions : strings.moreSessions(row.more))));
				}
				if (this.narrow) {
					cards.style.paddingLeft = `${this.markX(row) + MARK_RADIUS}px`;
				}
				parts.push(cards);
			}
		} else if (!this.narrow && this.columns === 'both') {
			parts.push(dom.$('.wm-cards'));
		}
		entry.name = name;
		dom.reset(element, ...parts);
	}

	/** What a screen reader says of a goal: all that is written in its row */
	private goalLabel(row: IWorkMapGoalRow): string {
		const { goal, status } = row.node;
		const now = this.now.get(row.key);
		const way = goal.id === WORK_MAP_ROOT ? undefined : wayOf(goal);
		const question = isQuestion(row.node), named = row.short?.section === 'others', conclusion = named ? '' : strings.conclusionOf(goal), from = named ? undefined : this.questionOf(row);
		return [
			...now ? [strings.currentLabel(now.kind, question).replace(/^[▶?] /, '')] : [], this.goalTitle(row.node), ...way ? [strings.approachName(way)] : [], strings.statusWord(goal, status), ...from ? [from] : [],
			...row.counts ? [strings.countsTitle(row.counts)] : [], ...now ? [strings.currentText(now, question)] : [], ...conclusion ? [conclusion] : [],
		].join(', ');
	}

	/** What the user wanted of a goal being worked on, and what is left of it */
	private wanted({ intent, said, left }: IWorkMapCurrent, question: boolean): HTMLElement[] {
		const ago = said && dom.$('span.wm-ago', { title: new Date(said.at).toLocaleString() }, strings.timeAgo(said.at));
		return [
			// Said after the intent was recorded: they are not the words behind it, and come first
			said?.newer
				? dom.$('.wm-want', undefined, dom.$('small', undefined, `${TEXT.youWrote} · `, ago!), dom.$('b', { title: said.text }, strings.quoted(said.text)), dom.$('small', { title: intent }, `${TEXT.before} ${intent}`))
				: question ? dom.$('.wm-want', undefined, dom.$('small', undefined, TEXT.youAsked), dom.$('b', { title: said?.text ?? intent }, said ? strings.quoted(said.text) : intent), ...ago ? [dom.$('small', undefined, ago)] : [])
				: dom.$('.wm-want', undefined, dom.$('small', undefined, TEXT.youWant), dom.$('b', { title: intent }, intent),
					...said ? [dom.$('small', { title: said.text }, `${TEXT.youWrote}: ${strings.quoted(said.text)} · `, ago!)] : []),
			...left ? [dom.$('small.wm-left', { title: left }, dom.$('b', undefined, TEXT.left), ` ${left}`)] : [],
		];
	}

	/** The time since the user's last words goes on without a redraw */
	private updateAgo(): void {
		if (!this.rows.length || ![...this.now.values()].some(({ said }) => said)) {
			this.agoTimer.cancel();
			return;
		}
		for (const row of this.rows.filter(row => this.isNow(row))) {
			const element = this.drawnRows.get(row.key)!.element, { said } = this.now.get(row.key)!;
			const ago = element.getElementsByClassName('wm-ago')[0], text = said && strings.timeAgo(said.at);
			if (ago && text && ago.textContent !== text) {
				ago.textContent = text;
				element.setAttribute('aria-label', this.goalLabel(row));
			}
		}
		this.agoTimer.cancelAndSet(() => this.updateAgo(), AGO_INTERVAL_MS, dom.getWindow(this.element));
	}

	private updateBlink(): void {
		this.element.classList.toggle('still', this.configurationService.getValue<boolean>(AiCliSetting.WorkMapBlink) === false);
	}

	/** A redraw may replace or move what is animated, which starts it over: all of them run as if from the same moment */
	private keepInStep(): void {
		if (!this.now.size) {
			return;
		}
		const marks = this.rows.filter(row => this.isNow(row)).flatMap(row => [...this.drawnRows.get(row.key)?.name?.getElementsByClassName('wm-mark') ?? []].slice(0, 1));
		for (const animation of [...marks, ...this.drawnLive.values()].flatMap(element => element.getAnimations())) {
			if (animation.startTime !== 0) {
				animation.startTime = 0;
			}
		}
	}

	private approachStrip(row: IWorkMapGoalRow): HTMLElement {
		const past = row.approaches.filter(isPastApproach);
		const strip = dom.$('button.wm-strip', { type: 'button', 'data-action': 'approaches', 'aria-expanded': String(row.approachesOpen), title: strings.approachesTitle(row.approachesOpen, row.approaches) });
		if (past.length > 3) {
			strip.append(approachMark('rejected'), String(past.length));
		} else {
			strip.append(...past.map(a => approachMark(a.status)));
		}
		strip.append(...row.approaches.filter(a => !isPastApproach(a)).map(a => approachMark(a.status)), row.approachesOpen ? '▾' : '▸');
		return strip;
	}

	private drawText(row: WorkMapRow & { type: 'goalText' | 'approachText' }, entry: IDrawnRow): void {
		const title = row.type === 'goalText' ? this.goalTitle(row.node) : row.approach.title;
		const text = row.type === 'goalText'
			? strings.goalText(row.node, row.approach, row.approach ? this.reasonOf(row.approach) : '')
			: strings.approachText(row.approach, this.reasonOf(row.approach));
		const kind = row.type === 'goalText' ? goalClass(row.node) : `approach-${row.approach.status}`;
		const drawn = JSON.stringify([title, text, this.markX(row), kind]);
		if (entry.drawn !== drawn) {
			entry.drawn = drawn;
			entry.element.className = `wm-text ${kind}`;
			entry.element.id = this.textId(row.key.replace(/#text$/, ''));
			entry.element.setAttribute('role', 'none');
			entry.element.style.paddingLeft = `${this.markX(row) + 18}px`;
			// The row of a goal shows its whole name while this is open
			dom.reset(entry.element, dom.$('div', undefined, ...row.type === 'goalText' ? [text] : [dom.$('b', undefined, title), `\n${text}`]));
		}
	}

	private textId(key: string): string {
		return `aicli-work-map-text-${key.replace(/[^\w-]/g, '-')}`;
	}

	private reasonOf(approach: IWorkMapApproachRow['approach']): string {
		return strings.approachReason(approach, target => {
			const [goalId, approachId] = target.split('/');
			const goal = this.workMapService.state?.map.goals.find(g => g.id === goalId);
			return approachId ? goal?.approaches.find(a => a.id === approachId)?.title : goal?.title;
		});
	}

	// ---- Lines, each ONE path: separate segments break apart when the window is zoomed

	private drawLines(): void {
		const base = this.tree.getBoundingClientRect();
		// Not laid out (the view is hidden): drawn when it is
		if (!this.rows.length || base.width === 0) {
			return;
		}
		this.placeFrontCard();
		const middle = new Map<string, { x: number; y: number; lineX: number | undefined }>();
		for (const row of this.rows) {
			const name = this.drawnRows.get(row.key)?.name;
			if (name) {
				const rect = name.getBoundingClientRect();
				const line = name.lastElementChild?.classList.contains('wm-line') ? name.lastElementChild.getBoundingClientRect().left - base.left : undefined;
				// In a frame it is beside the first line, not in the middle
				const at = this.isNow(row) ? name.getElementsByClassName('wm-mark')[0].getBoundingClientRect() : rect;
				middle.set(row.key, { x: this.markX(row), y: at.top - base.top + at.height / 2, lineX: line });
			}
		}
		this.drawnLines = [];
		const lines = svg('svg', { class: 'wm-lines', width: base.width, height: base.height, 'aria-hidden': 'true' });

		// Branches; the finished ones first, so that those with work left lie on top
		/** By parent: where its line goes on, below the last goals left out; and the last row on it */
		const goesOn = new Map<string, number>(), last = new Map<string, number>();
		const branch = (row: WorkMapRow): [string, SVGElement][] => {
			const from = row.parent !== undefined ? middle.get(row.parent) : undefined, to = middle.get(row.key);
			if (!from || !to || row.parent === undefined) {
				return [];
			}
			const start = goesOn.get(row.parent) ?? from.y + MARK_RADIUS - 1;
			if (row.type === 'others') {
				// Dashed: the goals before and after it are not next to each other
				const top = last.get(row.parent) ?? start, bottom = to.y + MARK_RADIUS;
				goesOn.set(row.parent, bottom);
				return [['past', svg('path', { class: 'branch past gap', d: `M${from.x} ${top}V${bottom}` })]];
			}
			last.set(row.parent, to.y);
			const kind = branchKind(row);
			return [[kind, svg('path', { class: `branch ${kind}`, d: `M${from.x} ${start}V${to.y - 9}Q${from.x} ${to.y} ${from.x + 9} ${to.y}H${to.x - MARK_RADIUS + 1}` })]];
		};
		const branches = this.rows.flatMap(branch);
		for (const kind of ['past', 'left', 'chosen']) {
			lines.append(...branches.filter(([k]) => k === kind).map(([, path]) => path));
		}

		if (this.columns === 'both' && !this.narrow) {
			for (const row of this.rows) {
				if (hasCards(row) && row.cards.length && row.sharedWith !== FRONT_SECTION) {
					lines.append(...this.connectors(row, middle, base));
				}
			}
			lines.append(...this.frontLines(middle, base));
			const links = this.layoutLinks(middle, base);
			lines.append(...this.linkLines(links));
			this.drawLive(this.liveBeside(links, middle, base), base);
		} else {
			this.drawLive(this.columns === 'both' ? this.liveBelow(base) : [], base);
		}
		lines.append(...this.openMark(base));
		this.tree.getElementsByClassName('wm-lines')[0]?.remove();
		this.tree.prepend(lines);
		this.keepInStep();
	}

	// ---- The lines from the goals being worked on to the card of their session, always in sight

	/** The card in the place where the row has it; undefined: at another row, or not shown */
	private cardOfNow(row: IWorkMapGoalRow): { readonly card: HTMLElement; readonly first: Element } | undefined {
		const cards = row.sharedWith === FRONT_SECTION ? this.frontCards : this.drawnRows.get(row.sharedWith ?? row.key)?.cards;
		const card = [...cards?.getElementsByClassName('ss-row') ?? []].find(element => (element as HTMLElement).dataset.key === this.now.get(row.key)!.card) as HTMLElement | undefined;
		return card && { card, first: cards!.getElementsByClassName('ss-row')[0] };
	}

	private liveBeside(links: readonly ILink[], middle: Map<string, { y: number; lineX: number | undefined }>, base: DOMRect): ILive[] {
		const live: ILive[] = [];
		const beside = new Map<HTMLElement, { row: string; x: number; y: number; joint: number }[]>();
		for (const row of this.rows) {
			const { y, lineX } = this.isNow(row) && middle.get(row.key) || {};
			if (!this.isNow(row) || y === undefined || lineX === undefined) {
				continue;
			}
			const { card } = this.now.get(row.key)!, at = this.cardOfNow(row);
			if (at) {
				beside.set(at.card, [...beside.get(at.card) ?? [], { row: row.key, x: lineX, y, joint: row.sharedWith === FRONT_SECTION && this.frontJoints.get(card) || at.first.getBoundingClientRect().left - base.left - FRONT_JOINT }]);
				continue;
			}
			// Along the line that is there for when it is pointed at
			const link = links.find(other => other.key === card);
			const line = this.drawnLines.find(other => other.row === row.key && other.cards.includes(card) && other.element.classList.contains('link'));
			if (link && line) {
				line.element.classList.add('under-live');
				const tip = link.x + 1, dot = link.from.find(start => start.row === row.key)!;
				live.push({ row: row.key, d: line.element.getAttribute('d')!.replace(/H[-\d.]+$/, `H${tip + LIVE_ARROW - 2}`), head: `M${tip} ${link.y}l${LIVE_ARROW} -6v12z`, dot: { x: dot.dotX, y: dot.dotY } });
			}
		}
		for (const [card, goals] of beside) {
			const rect = card.getBoundingClientRect(), top = rect.top - base.top, tip = rect.left - base.left;
			// Straight from the goal beside it, the others join that line
			const y = goals.map(goal => goal.y).find(at => at > top + LINK_BEND && at < top + rect.height - LINK_BEND) ?? top + Math.min(rect.height / 2, OPEN_CARD_HEIGHT / 2);
			for (const goal of goals) {
				for (const line of this.drawnLines) {
					if (line.row === goal.row && line.cards[0] === card.dataset.key && line.element.classList.contains('connector')) {
						line.element.classList.add('under-live');
					}
				}
				const bend = Math.min(LINK_BEND, Math.abs(y - goal.y) / 2), down = goal.y < y ? bend : -bend;
				live.push({
					row: goal.row, head: `M${tip} ${y}l-${LIVE_ARROW} -6v12z`,
					d: `M${goal.x} ${goal.y}` + (bend < 1 ? '' : `H${goal.joint - bend}Q${goal.joint} ${goal.y} ${goal.joint} ${goal.y + down}V${y - down}Q${goal.joint} ${y} ${goal.joint + bend} ${y}`) + `H${tip - LIVE_ARROW + 2}`,
				});
			}
		}
		return live;
	}

	/** One column: down to the card, where that is right below the goal */
	private liveBelow(base: DOMRect): ILive[] {
		return this.rows.flatMap(row => {
			const at = this.isNow(row) ? this.cardOfNow(row) : undefined;
			const box = this.drawnRows.get(row.key)?.name?.getElementsByClassName('wm-now')[0]?.getBoundingClientRect(), card = at?.card.getBoundingClientRect();
			const gap = box && card ? card.top - box.bottom : 0;
			if (!box || !card || gap < LIVE_ARROW || gap > 2 * LIVE_ARROW) {
				return [];
			}
			const x = card.left - base.left + LIVE_BELOW_X, tip = card.top - base.top;
			return [{ row: row.key, d: `M${x} ${box.bottom - base.top}V${tip - LIVE_ARROW + 2}`, head: `M${x} ${tip}l-6 -${LIVE_ARROW}h12z` }];
		});
	}

	private drawLive(live: readonly ILive[], base: DOMRect): void {
		const used = new Set<string>();
		// The line to a question is dashed; below that of a goal where they come together
		const put = (key: string, tag: 'path' | 'circle', attributes: Record<string, string | number>, asking: boolean) => {
			used.add(key);
			let element = this.drawnLive.get(key);
			if (!element) {
				this.drawnLive.set(key, element = svg(tag, {}));
				this.liveLines[asking ? 'prepend' : 'append'](element);
			}
			for (const [name, value] of Object.entries(attributes)) {
				if (element.getAttribute(name) !== String(value)) {
					element.setAttribute(name, String(value));
				}
			}
			return element as SVGPathElement;
		};
		for (const { row, d, head, dot } of live) {
			const asking = isQuestion(this.goals.get(row)?.node), ask = asking ? ' asking' : '';
			const line = put(`line:${row}`, 'path', { class: `live${this.now.get(row)?.kind === 'running' ? ' moving' : ''}${ask}`, 'data-row': row, d }, asking);
			// The dashes are counted from the card, so that those of lines that come together lie on each other
			line.style.setProperty('--wm-length', String(line.getTotalLength()));
			put(`head${ask}:${head}`, 'path', { class: `live-end${ask}`, d: head }, asking);
			if (dot) {
				put(`dot:${row}`, 'circle', { class: `live-end${ask}`, cx: dot.x, cy: dot.y, r: LINK_DOT_RADIUS + 1 }, asking);
			}
		}
		for (const [key, element] of [...this.drawnLive]) {
			if (!used.has(key)) {
				element.remove();
				this.drawnLive.delete(key);
			}
		}
		this.liveLines.setAttribute('width', String(base.width));
		this.liveLines.setAttribute('height', String(base.height));
	}

	/** In the short tree the card is at the end of its only goal's rows; beside a frame, which is high, at its top */
	private placeFrontCard(): void {
		const row = this.front.classList.contains('single') && !this.narrow ? this.rows.find(row => this.isNow(row) && row.sharedWith === FRONT_SECTION) : undefined;
		const element = row && this.drawnRows.get(row.key)?.element;
		this.front.classList.toggle('framed', !!element);
		const top = element ? `${Math.round(element.getBoundingClientRect().top - this.frontRows.getBoundingClientRect().top)}px` : '';
		if (this.frontCards.style.paddingTop !== top) {
			this.frontCards.style.paddingTop = top;
		}
	}

	private frontCardTop(): number | undefined {
		const card = this.frontCards.isConnected ? this.frontCards.firstElementChild : undefined;
		return card ? Math.round(card.getBoundingClientRect().top - this.tree.getBoundingClientRect().top) : undefined;
	}

	/** In the short tree, from each goal of the chat in front and its family to the card of the session that worked on it most: they come together before it */
	private frontLines(middle: Map<string, { y: number; lineX: number | undefined }>, base: DOMRect): SVGElement[] {
		this.frontCardAt = this.frontCardTop();
		this.frontJoints.clear();
		const cards = new Map(this.frontCards.isConnected ? ([...this.frontCards.children] as HTMLElement[]).map(card => [card.dataset.key!, card]) : []);
		const [first] = cards.values();
		if (!first) {
			return [];
		}
		const goals = this.rows.flatMap(row => {
			const at = hasCards(row) && row.sharedWith === FRONT_SECTION ? middle.get(row.key) : undefined;
			return at?.lineX !== undefined && hasCards(row) ? [{ row: row.key, x: at.lineX, y: at.y, card: row.sessions.find(key => cards.has(key)) ?? first.dataset.key!, now: this.now.get(row.key)?.card }] : [];
		});
		const ends = [...cards].flatMap(([key, card]) => {
			const own = goals.filter(goal => goal.card === key);
			// Those being worked on go to the card of their session, also where another session did more
			const live = goals.filter(goal => goal.now === key);
			if (!own.length && !live.length) {
				return [];
			}
			const rect = card.getBoundingClientRect(), top = rect.top - base.top;
			const beside = goals.length === 1 && goals[0].y > top + LINK_BEND && goals[0].y < top + rect.height - LINK_BEND;
			return [{ key, own, x: rect.left - base.left, y: beside ? goals[0].y : top + Math.min(rect.height / 2, OPEN_CARD_HEIGHT / 2), from: [...own, ...live].map(goal => goal.y) }];
		});
		// A lane for each card, all left of the first one: sub sessions' cards are further in, behind it
		const lanes = linkLanes(ends.map(end => [...end.from, end.y]));
		const gap = Math.min(FRONT_LANE_GAP, 2 * (FRONT_JOINT - FRONT_LANE_GAP) / Math.max(1, ends.length - 1));
		const left = first.getBoundingClientRect().left - base.left - FRONT_JOINT;
		return ends.flatMap(({ key, own, x, y }, i) => {
			const joint = left - (lanes[i] - (ends.length - 1) / 2) * gap;
			this.frontJoints.set(key, joint);
			return own.map(goal => {
				const bend = Math.min(LINK_BEND, Math.abs(y - goal.y) / 2), down = goal.y < y ? bend : -bend;
				const path = svg('path', {
					class: 'connector front', 'data-row': goal.row, 'data-card': key,
					d: `M${goal.x} ${goal.y}` + (bend < 1 ? `H${joint}` : `H${joint - bend}Q${joint} ${goal.y} ${joint} ${goal.y + down}V${y - down}Q${joint} ${y} ${joint + bend} ${y}`) + `H${x}`,
				});
				// A sub session without a goal belongs to its parent's
				const without = key === first.dataset.key ? [...cards.keys()].filter(other => !goals.some(({ card }) => card === other)) : [];
				this.drawnLines.push({ element: path, row: goal.row, cards: [...new Set([key, ...without])] });
				return path;
			});
		});
	}

	/** Of the row whose text is open: along the row's left edge, over to the text and down along it, in the hue of its status */
	private openMark(base: DOMRect): SVGElement[] {
		const row = this.rows.find(other => other.key === this.expanded);
		const from = row && this.drawnRows.get(row.key)?.element, to = row && this.drawnRows.get(`${row.key}#text`)?.element.firstElementChild;
		if (!row || !hasCards(row) || !from || !to || !this.tree.contains(to)) {
			return [];
		}
		const a = from.getBoundingClientRect(), b = to.getBoundingClientRect(), half = OPEN_MARK_WIDTH / 2;
		const edge = this.blocks.get(row.key)?.block ? parseFloat(from.style.getPropertyValue('--wm-block-left')) : 0;
		const x = a.left - base.left + edge + half, textX = b.left - base.left + half, y = a.bottom - base.top;
		const bend = Math.min(10, (textX - x) / 2);
		const kind = row.type === 'goal' ? goalClass(row.node) : `approach-${row.approach.status}`;
		const path = svg('path', {
			class: `open-mark ${kind}`,
			d: `M${x} ${a.top - base.top}V${y - bend}Q${x} ${y} ${x + bend} ${y}H${textX - bend}Q${textX} ${y} ${textX} ${y + bend}V${b.bottom - base.top}`,
		});
		this.drawnLines.push({ element: path, row: row.key, cards: row.sessions });
		return [path];
	}

	/** From a row to each of its cards, or to the one it shares with a row above; a sub session's hangs on its parent's card */
	private connectors(row: CardRow, middle: Map<string, { y: number; lineX: number | undefined }>, base: DOMRect): SVGElement[] {
		const from = middle.get(row.key), at = middle.get(row.sharedWith ?? row.key);
		const cards = [...this.drawnRows.get(row.sharedWith ?? row.key)?.cards?.getElementsByClassName('ss-row') ?? []] as HTMLElement[];
		if (!cards.length || from?.lineX === undefined || !at) {
			return [];
		}
		const x = cards[0].getBoundingClientRect().left - base.left, joint = x - 12, bend = 6;
		const isShared = !!row.sharedWith || this.rows.some(other => hasCards(other) && other.sharedWith === row.key);
		const kind = isShared ? 'shared' : row.type === 'goal' ? goalClass(row.node) : `approach-${row.approach.status}`;
		const result: SVGElement[] = [];
		cards.forEach((card, i) => {
			if (i > 0 && card.classList.contains('child')) {
				return;
			}
			const rect = card.getBoundingClientRect();
			let d = `M${from.lineX} ${from.y}H${x}`;
			if (row.sharedWith) {
				d = `M${from.lineX} ${from.y}H${joint - bend}Q${joint} ${from.y} ${joint} ${from.y - bend}V${at.y + bend}Q${joint} ${at.y} ${joint + bend} ${at.y}H${x}`;
			} else if (i > 0) {
				const y = rect.top - base.top + Math.min(rect.height / 2, OPEN_CARD_HEIGHT / 2);
				d = `M${from.lineX} ${from.y}H${joint}V${y - bend}Q${joint} ${y} ${joint + bend} ${y}H${x}`;
			}
			const path = svg('path', { class: `connector ${kind}`, d });
			const next = cards.findIndex((other, j) => j > i && !other.classList.contains('child'));
			this.drawnLines.push({ element: path, row: row.key, cards: cards.slice(i, next < 0 ? undefined : next).map(other => other.dataset.key!) });
			result.push(path);
		});
		return result;
	}

	/** Where the lines of a row to cards at other rows begin: its name, or its own line before its cards */
	private linkStart(row: CardRow, middle: Map<string, { y: number; lineX: number | undefined }>, base: DOMRect): ILinkStart | undefined {
		const { y, lineX } = middle.get(row.key) ?? {};
		if (y === undefined || lineX === undefined) {
			return undefined;
		}
		const nameX = lineX + LINK_DOT_RADIUS;
		const content = this.drawnRows.get(row.key)?.cards?.children;
		if (!content?.length) {
			// Straight through the empty place of a card
			return { row: row.key, dotX: nameX, dotY: y, d: `M${nameX} ${y}`, y };
		}
		const x = content[0].getBoundingClientRect().left - base.left - LINK_BEFORE_CARDS;
		const below = content[content.length - 1].getBoundingClientRect().bottom - base.top + LINK_BELOW_CARDS;
		const down = `V${below - LINK_BEND}Q${x} ${below} ${x + LINK_BEND} ${below}`;
		return content[0].classList.contains('ss-row')
			? { row: row.key, dotX: x, dotY: y, d: `M${x} ${y}${down}`, y: below }
			: { row: row.key, dotX: nameX, dotY: y, d: `M${nameX} ${y}H${x - LINK_BEND}Q${x} ${y} ${x} ${y + LINK_BEND}${down}`, y: below };
	}

	/** The lines from the rows whose session has its card elsewhere, to that card; the nearest lane first */
	private layoutLinks(middle: Map<string, { y: number; lineX: number | undefined }>, base: DOMRect): ILink[] {
		const found = new Map<string, { key: string; x: number; y: number; from: ILinkStart[] }>();
		for (const row of this.rows) {
			if (!hasCards(row) || !row.elsewhere.length) {
				continue;
			}
			const start = this.linkStart(row, middle, base);
			for (const { card: key, row: target } of row.elsewhere) {
				const element = this.drawnCards.get(`${target}\n${key}`)?.element;
				if (!start || !element?.isConnected) {
					continue;
				}
				let link = found.get(key);
				if (!link) {
					const card = element.getBoundingClientRect();
					found.set(key, link = { key, x: card.right - base.left, y: card.top - base.top + Math.min(card.height / 2, OPEN_CARD_HEIGHT / 2), from: [] });
				}
				link.from.push(start);
			}
		}
		const links = [...found.values()].map(link => ({ ...link, ys: [link.y, ...link.from.map(start => start.y)] }));
		const lanes = linkLanes(links.map(link => link.ys));
		const right = Math.max(...links.map(link => link.x));
		return links.map(({ ys, ...link }, i) => ({ ...link, laneX: right + LINK_FIRST_LANE + lanes[i] * LINK_LANE_WIDTH, top: Math.min(...ys), bottom: Math.max(...ys) }))
			.sort((a, b) => a.laneX - b.laneX);
	}

	/** @param links the nearest lane first */
	private linkLines(links: readonly ILink[]): SVGElement[] {
		const paths: SVGElement[] = [], ends: SVGElement[] = [];
		const dots = new Map<ILinkStart, string[]>();
		links.forEach((link, lane) => {
			const { key, x, y, laneX, from } = link;
			// Of two that cross, the level one has a gap; not where both come from the same row
			const crossed = (at: number, row?: string) => links.slice(0, lane).filter(other => other.top < at && other.bottom > at && !other.from.some(start => start.row === row));
			const back = crossed(y).reverse().map(other => `H${other.laneX + LINK_GAP}M${other.laneX - LINK_GAP} ${y}`).join('');
			for (const start of from) {
				const there = crossed(start.y, start.row).map(other => `H${other.laneX - LINK_GAP}M${other.laneX + LINK_GAP} ${start.y}`).join('');
				const bend = Math.min(LINK_BEND, Math.abs(y - start.y) / 2), down = start.y < y ? bend : -bend;
				const path = svg('path', {
					class: 'connector link', 'data-card': key, 'data-row': start.row,
					d: `${start.d}${there}H${laneX - bend}Q${laneX} ${start.y} ${laneX} ${start.y + down}V${y - down}Q${laneX} ${y} ${laneX - bend} ${y}${back}H${x + 6}`,
				});
				this.drawnLines.push({ element: path, row: start.row, cards: [key] });
				paths.push(path);
				dots.set(start, [...dots.get(start) ?? [], key]);
			}
			const head = svg('path', { class: 'link-end', 'data-card': key, d: `M${x + 1} ${y}l7 -4v8z` });
			from.forEach(start => this.drawnLines.push({ element: head, row: start.row, cards: [key] }));
			ends.push(head);
		});
		for (const [{ row, dotX, dotY }, cards] of dots) {
			const dot = svg('circle', { class: 'link-end', 'data-row': row, cx: dotX, cy: dotY, r: LINK_DOT_RADIUS });
			this.drawnLines.push({ element: dot, row, cards });
			ends.push(dot);
		}
		return [...paths, ...ends];
	}

	// ---- What belongs to the goal or card pointed at

	private pointedBy(target: Element | null): IPointed | undefined {
		const card = target?.closest<HTMLElement>('.ss-row')?.dataset.key;
		const row = target?.closest<HTMLElement>('.wm-row, .wm-text')?.dataset.row;
		return card !== undefined ? { card } : row !== undefined ? { row: row.replace(/#text$/, '') } : undefined;
	}

	private hover(at: IPointed | undefined): void {
		if (at?.card !== this.hovered?.card || at?.row !== this.hovered?.row) {
			this.hovered = at;
			this.pointSoon.schedule();
		}
	}

	/** Not after a click: what it focused would stay lit when the pointer has left */
	private focusedByKeyboard(): IPointed | undefined {
		const active = dom.getActiveElement();
		return active && this.list.contains(active) && active.matches(':focus-visible') ? this.pointedBy(active) : undefined;
	}

	/** The rows and cards that belong to what is pointed at; undefined: nothing does */
	private related(): { readonly rows: ReadonlySet<string>; readonly cards: ReadonlySet<string> } | undefined {
		const at = this.columns === 'both' ? this.pointed : undefined;
		const rows = at ? this.rows.filter(hasCards).filter(row => at.card !== undefined ? row.sessions.includes(at.card) : row.key === at.row && row.sessions.length > 0) : [];
		return rows.length ? { rows: new Set(rows.map(row => row.key)), cards: new Set(at?.card !== undefined ? [at.card] : rows[0].sessions) } : undefined;
	}

	/** Lights the lines between them; also after a drawing, which may have replaced any of them */
	private showRelated(): void {
		const related = this.related();
		for (const [key, { element }] of this.drawnRows) {
			element.classList.toggle('wm-found', key === this.found);
		}
		const lit = new Set(related ? this.drawnLines.filter(line => related.rows.has(line.row) && line.cards.some(card => related.cards.has(card))).map(line => line.element) : []);
		for (const { element } of this.drawnLines) {
			element.classList.toggle('wm-lit', lit.has(element));
		}
		// Over the others
		lit.forEach(element => element.parentNode?.appendChild(element));
	}

	// ---- Scroll position and focus over a redraw

	/** Remembers what is in sight and focused; the result puts it back after the drawing */
	private rememberPlace(): () => void {
		const anchor = this.anchor;
		this.anchor = undefined;
		const top = this.scroller.scrollTop;
		const offsets = new Map<string, number>();
		const parents = new Map<string, string | undefined>();
		// eslint-disable-next-line no-restricted-syntax
		for (const element of this.list.querySelectorAll<HTMLElement>('[data-row]')) {
			offsets.set(element.dataset.row!, element.getBoundingClientRect().top);
			parents.set(element.dataset.row!, element.dataset.parent);
		}
		const view = this.scroller.getBoundingClientRect();
		const inSight = [...offsets].filter(([, y]) => y >= view.top && y < view.bottom).map(([key]) => key);
		const active = dom.getActiveElement() as HTMLElement | null;
		const focused = active && this.list.contains(active) ? active : undefined;
		const card = this.cards.focusedCard();
		const focusedRow = focused?.closest<HTMLElement>('.wm-row')?.dataset.row;
		const action = focused?.dataset.action;

		return () => {
			for (const row of this.rows) {
				const element = this.drawnRows.get(row.key)?.element;
				if (element && row.parent !== undefined) {
					element.dataset.parent = row.parent;
				}
			}
			if (anchor !== undefined || top > 0) {
				// The clicked row, else the first in sight that stayed with the others, else the branch it was in
				for (let key of [...anchor !== undefined ? [anchor] : [], ...this.stayedTogether(inSight, offsets), ...inSight]) {
					while (!this.elementOf(key)?.isConnected && parents.get(key) !== undefined) {
						key = parents.get(key)!;
					}
					const element = this.elementOf(key);
					if (element?.isConnected && offsets.has(key)) {
						this.scroller.scrollTop += element.getBoundingClientRect().top - Math.max(offsets.get(key)!, view.top);
						break;
					}
				}
			}
			// Also a row that was only moved has lost it
			if (focused?.isConnected && !this.list.contains(dom.getActiveElement())) {
				focused.focus({ preventScroll: true });
			} else if (focused && !focused.isConnected) {
				const element = focusedRow !== undefined ? this.elementOf(focusedRow) : undefined;
				if (card !== undefined) {
					this.cards.focusCard(card);
				}
				if (!this.list.contains(dom.getActiveElement())) {
					// eslint-disable-next-line no-restricted-syntax
					((action && element?.querySelector<HTMLElement>(`button[data-action="${action}"]`)) || element)?.focus({ preventScroll: true });
				}
			}
		};
	}

	/** Of the rows that were in sight, those still there that stayed together: the drawing shifted most of them by the same distance, a row sorted elsewhere by another */
	private stayedTogether(keys: readonly string[], offsets: ReadonlyMap<string, number>): string[] {
		const byShift = new Map<number, string[]>();
		for (const key of keys) {
			const element = this.elementOf(key);
			if (element?.isConnected) {
				const shift = Math.round(element.getBoundingClientRect().top - offsets.get(key)!);
				byShift.set(shift, [...byShift.get(shift) ?? [], key]);
			}
		}
		return [...byShift.values()].reduce((most, group) => group.length > most.length ? group : most, []);
	}

	private elementOf(key: string): HTMLElement | undefined {
		return key.startsWith('list:') ? this.drawnLists.get(key.slice(5)) : this.drawnRows.get(key)?.element;
	}

	// ---- The chat in front

	/** What is seen of the cards: without what is behind the button for a new chat, and in one column behind the goals at the top */
	private viewRect(): DOMRect {
		const { x, y, width, height } = this.scroller.getBoundingClientRect();
		const top = this.columns === 'goals' || this.narrow ? this.stuckHeight() : 0;
		return new DOMRect(x, y + top, width, Math.max(0, height - top - this.newSession.offsetHeight));
	}

	private stuckHeight(): number {
		const last = this.stuck.lastElementChild as HTMLElement | null;
		return last ? Math.max(0, last.offsetTop + STUCK_HEIGHT) : 0;
	}

	// ---- The goals above what is in sight

	/** After anything that moved the list */
	private updateEdges(): void {
		this.updateStuck();
		this.updateJump();
		this.updateWaiting();
	}

	/** Each goal whose own row went out at the top while rows under it are in sight, one below the other; the end of its branch pushes it out */
	private updateStuck(): void {
		const view = this.scroller.getBoundingClientRect();
		const middle = (row: WorkMapRow) => {
			const rect = this.drawnRows.get(row.key)?.name?.getElementsByClassName('wm-mark')[0]?.getBoundingClientRect();
			return rect ? rect.top + rect.height / 2 - view.top : 0;
		};
		const stuck: { readonly row: WorkMapRow; readonly top: number }[] = [];
		// Hidden, or only the sessions are shown: none. Half of the view at most.
		while (this.tree.isConnected && view.height > 0 && (stuck.length + 1) * STUCK_HEIGHT <= view.height / 2) {
			const at = stuck.length * STUCK_HEIGHT, under = stuck.at(-1)?.row.key;
			const bottom = (holder: IWorkMapHolder) => this.drawnRows.get(holder.last)!.element.getBoundingClientRect().bottom - view.top;
			// From where its mark is just where it is in its row
			const next = this.holders.find(holder => holder.under === under && middle(holder.row) < at + STUCK_HEIGHT / 2 && bottom(holder) > at);
			if (!next) {
				break;
			}
			const top = Math.min(at, bottom(next) - STUCK_HEIGHT);
			stuck.push({ row: next.row, top });
			if (top < at) {
				break;
			}
		}

		const end = stuck.length ? stuck.at(-1)!.top + STUCK_HEIGHT : 0;
		/** The line down from a goal, where it goes on below them */
		const goesOn = (parent: string | undefined) => {
			const kids = parent !== undefined ? this.rows.filter(row => row.parent === parent && middle(row) > end) : [];
			return kids.length ? kids.some(kid => branchKind(kid) !== 'past') ? 'left' : 'past' : undefined;
		};
		// The project is not among them, its line is
		const project = this.rows.find(row => row.key === stuck[0]?.row.parent);
		const chain = [...project ? [project] : [], ...stuck.map(({ row }) => row)].map(row => ({ row, x: this.markX(row), on: goesOn(row.key) }));
		const first = project ? 1 : 0;
		const parts = stuck.map(({ row }, i) => {
			const own = chain[first + i], parent = chain[first + i - 1], y = STUCK_HEIGHT / 2;
			const lines = chain.slice(0, first + i).flatMap(({ x, on }) => on ? [[on, `M${x} 0V${STUCK_HEIGHT}`]] : []);
			if (parent) {
				lines.push([branchKind(row) === 'past' ? 'past' : 'left', `M${parent.x} 0V${y - 9}Q${parent.x} ${y} ${parent.x + 9} ${y}H${own.x - MARK_RADIUS + 1}`]);
			}
			const down = i < stuck.length - 1 ? branchKind(stuck[i + 1].row) === 'past' ? own.on ?? 'past' : 'left' : own.on;
			if (down) {
				lines.push([down, `M${own.x} ${y + MARK_RADIUS - 1}V${STUCK_HEIGHT}`]);
			}
			// Those with work left lie on top
			lines.sort(([a], [b]) => a === b ? 0 : a === 'past' ? -1 : 1);
			const kids = row.type === 'goal' && row.node.kids.length > 0;
			return {
				key: row.key, x: own.x, lines, kids, finished: row.type === 'goal' ? row.node.finished : true,
				title: row.type === 'goal' ? this.goalTitle(row.node) : row.type === 'finishedGoals' ? strings.finishedGoals(row.count) : '',
				count: row.type === 'goal' && kids ? strings.goalCount(leaves(row.node).length) : '',
				status: row.type === 'goal' ? row.node.status : undefined,
			};
		});
		const drawn = JSON.stringify(parts);
		if (drawn !== this.drawnStuck) {
			this.drawnStuck = drawn;
			this.stuck.replaceChildren(...parts.map(({ key, x, lines, kids, finished, title, count }, i) => {
				const { row } = stuck[i];
				return dom.$(`.wm-stuck-goal${finished ? '.past' : ''}`, { 'data-stuck': key, title: `${title}\n${TEXT.toStuckGoal}`, style: `z-index:${stuck.length - i};padding-left:${x - MARK_RADIUS}px` },
					svg('svg', { class: 'wm-stuck-lines', width: x + MARK_RADIUS, height: STUCK_HEIGHT }, ...lines.map(([kind, d]) => svg('path', { class: `branch ${kind}`, d }))) as Element as HTMLElement,
					(row.type === 'goal' && !kids ? markOf(row.node) : branchMark(false, finished)) as Element as HTMLElement,
					dom.$('span.wm-t', undefined, title), dom.$('span.wm-counts', undefined, count));
			}));
		}
		stuck.forEach(({ top }, i) => (this.stuck.children[i] as HTMLElement).style.top = `${top}px`);
		// Only there: on an element with the tree in it, each step of scrolling would style all rows anew
		this.jumpPlace.style.setProperty('--wm-stuck-height', `${Math.max(0, end)}px`);
	}

	/** Goes to the row of a goal at the top, below those it is under */
	private showStuck(key: string | undefined): void {
		const element = key !== undefined ? this.elementOf(key) : undefined;
		if (key === undefined || !element) {
			return;
		}
		this.markFound(key);
		this.scroller.scrollTop += element.getBoundingClientRect().top - this.scroller.getBoundingClientRect().top - this.roomAbove(element);
		element.focus({ preventScroll: true });
		this.updateEdges();
	}

	/** Of the goals that stay at the top when it is the first row in sight */
	private roomAbove(row: HTMLElement): number {
		return parseFloat(row.style.getPropertyValue('--wm-stuck-above')) || 0;
	}

	/** Its card, or its button where only goals are shown */
	private activeElement(): HTMLElement | undefined {
		// eslint-disable-next-line no-restricted-syntax
		const all = [...this.list.querySelectorAll<HTMLElement>('.ss-row.current, .wm-sessions-of.current')];
		const view = this.viewRect();
		return all.find(element => outOfSight(element.getBoundingClientRect(), view) === undefined) ?? all[0];
	}

	/** The view was opened */
	showEnd(): void {
		this.atEnd = true;
		this.kept = undefined;
		this.follow();
	}

	/** After anything that may have moved it: keeps it in sight, or says where it went when the user is reading elsewhere */
	private follow(): void {
		if (this.atEnd && this.tree.isConnected) {
			this.scroller.scrollTop = this.scroller.scrollHeight;
			this.updateEdges();
			return;
		}
		this.updateStuck();
		const element = this.following ? this.activeElement() : undefined;
		const view = this.viewRect();
		const kept = this.kept && !element ? this.elementOf(this.kept.key) : undefined;
		if (kept?.isConnected && view.height > 0) {
			this.scroller.scrollTop += kept.getBoundingClientRect().top - this.scroller.getBoundingClientRect().top - this.kept!.offset;
		} else if (element && view.height > 0) {
			// With the whole frame of the goal beside it, where there is room for that
			const framed = element.closest('.wm-current')?.getBoundingClientRect();
			const rect = framed && framed.height <= view.height ? framed : element.getBoundingClientRect();
			if (rect.top < view.top || rect.bottom > view.bottom) {
				this.scroller.scrollTop += rect.top - view.top - Math.max(0, (view.height - rect.height) / 2);
			}
		}
		this.updateEdges();
	}

	private updateJump(): void {
		const element = this.activeElement();
		const view = this.viewRect();
		const where = element && view.height > 0 ? outOfSight(element.getBoundingClientRect(), view) : undefined;
		this.jump.hidden = !where;
		if (where && this.jump.dataset.where !== where) {
			this.jump.dataset.where = where;
			this.jump.textContent = where === 'above' ? TEXT.chatAbove : TEXT.chatBelow;
			if (where === 'above') {
				this.scroller.before(this.jumpPlace);
			} else {
				this.scroller.after(this.jumpPlace);
			}
		}
	}

	private showActive(): void {
		this.following = true;
		this.atEnd = false;
		this.follow();
		this.activeElement()?.focus({ preventScroll: true });
	}

	// ---- The sessions that wait for the user

	/** After a drawing: who waits and where, and who began to, which makes its card flash. The view stays where it is. */
	private findWaiting(open: readonly IPageSessionRow[]): void {
		const waiting = new Map<string, HTMLElement[]>(open.filter(isWaitingForUser).map(row => [row.key, []]));
		if (waiting.size) {
			// Where only goals are shown, and for a card at another row in one column: its button
			// eslint-disable-next-line no-restricted-syntax
			for (const element of this.list.querySelectorAll<HTMLElement>('.ss-row, .wm-sessions-of')) {
				waiting.get(element.dataset.key ?? element.dataset.value ?? '')?.push(element);
			}
		}
		this.waiting = waiting;

		const now = Date.now();
		// The moments of the sounds, but not of a turn that ended before the user's eyes
		const began = this.lastStates ? open.filter(row => (row.state === 'needs' || row.state === 'doneUnseen') && soundOf(this.lastStates!.get(row.key), row.state)) : [];
		this.lastStates = new Map(open.map(row => [row.key, row.state]));
		began.forEach(row => this.calls.set(row.key, now));
		if (began.length) {
			this.callsEnd.schedule();
		}
		this.showCalls();
	}

	/** Also on a card that was built anew meanwhile: it goes on where the one before it was */
	private showCalls(): void {
		const now = Date.now();
		for (const [key, since] of [...this.calls]) {
			if (now - since >= CALL_MS) {
				this.calls.delete(key);
			}
		}
		for (const { element } of this.drawnCards.values()) {
			const since = this.calls.get(element.dataset.key!);
			if (since === undefined) {
				element.classList.remove('calling');
			} else if (!element.classList.contains('calling')) {
				element.style.setProperty('--wm-call-delay', `${since - now}ms`);
				element.classList.add('calling');
			}
		}
	}

	private updateWaiting(): void {
		const view = this.waiting.size ? this.viewRect() : undefined;
		let count = 0, nearest: { readonly key: string; readonly where?: 'above' | 'below'; readonly distance: number } | undefined;
		for (const [key, elements] of view?.height ? this.waiting : []) {
			const rects = elements.filter(element => element.isConnected).map(element => element.getBoundingClientRect());
			if (rects.some(rect => outOfSight(rect, view!) === undefined)) {
				continue;
			}
			count++;
			const places = [...rects.map(rect => ({ key, where: outOfSight(rect, view!), distance: rect.top < view!.top ? view!.top - rect.bottom : rect.top - view!.bottom })),
			// Its goal is folded or left out
			...rects.length ? [] : [{ key, distance: Infinity }]];
			for (const place of places) {
				if (!nearest || place.distance < nearest.distance) {
					nearest = place;
				}
			}
		}
		this.nearestWaiting = nearest?.key;
		this.waitingJump.hidden = !nearest;
		const text = nearest ? strings.waitingOutOfSight(count, nearest.where) : '';
		if (this.waitingJump.textContent !== text) {
			this.waitingJump.textContent = text;
		}
		// Both at the foot: side by side over the cards, or only this one
		this.jump.style.right = '';
		if (nearest && !this.jump.hidden && this.jump.dataset.where === 'below') {
			const taken = JUMP_RIGHT + this.waitingJump.offsetWidth + JUMP_GAP;
			const room = this.columns === 'both' && !this.narrow ? this.newSession.offsetWidth : view!.width;
			this.jump.hidden = taken + this.jump.offsetWidth + JUMP_GAP > room;
			this.jump.style.right = `${taken}px`;
		}
	}

	private showWaiting(): void {
		const key = this.nearestWaiting;
		if (key === undefined) {
			return;
		}
		this.following = false;
		this.atEnd = false;
		this.kept = undefined;
		const elements = () => this.waiting.get(key)?.filter(element => element.isConnected) ?? [];
		if (!elements().length) {
			this.uncoverSession(key, () => elements().length > 0);
		}
		const view = this.viewRect(), middle = (view.top + view.bottom) / 2;
		const distance = (element: HTMLElement) => Math.abs(element.getBoundingClientRect().top - middle);
		const element = elements().sort((a, b) => distance(a) - distance(b))[0];
		if (!element) {
			// Nowhere on the map: to the chat itself
			this.cards.focusTab(key);
			return;
		}
		this.markFound(undefined);
		const rect = element.getBoundingClientRect();
		this.scroller.scrollTop += rect.top - view.top - Math.max(0, (view.height - rect.height) / 2);
		element.focus({ preventScroll: true });
		this.updateEdges();
	}

	/** Unfolds what hides the card of an open session */
	private uncoverSession(key: string, isShown: () => boolean): void {
		if (!this.sessions || this.columns === 'sessions') {
			this.foldedLists.delete('open');
			this.changed();
			return;
		}
		const goal = this.sessions.goalsOf(key).find(id => this.goals.has(id));
		if (goal !== undefined) {
			this.showGoal(goal);
		}
		if (!isShown() && this.level !== 'all') {
			// Without a goal it is listed only there
			this.setLevel('all');
		}
	}

	/** The text just opened, when it ends below the view */
	private revealText(key: string): void {
		const text = this.drawnRows.get(`${key}#text`)?.element;
		if (text) {
			const view = this.viewRect(), rect = text.getBoundingClientRect();
			const element = this.elementOf(key)!, top = element.getBoundingClientRect().top - this.scroller.getBoundingClientRect().top - this.roomAbove(element);
			// The row itself stays in sight
			this.scroller.scrollTop += Math.max(0, Math.min(rect.bottom + 8 - view.bottom, top));
		}
	}

	// ---- Clicks and keys

	private onClick(e: MouseEvent): void {
		const target = e.target as Element;
		this.markFound(undefined);
		// A card and its buttons: sessionCards.ts
		if (target.closest('.ss-row')) {
			return;
		}
		const history = target.closest<HTMLElement>('[data-history]')?.dataset.history;
		if (history) {
			this.onHistoryClick(history);
			return;
		}
		const list = target.closest<HTMLElement>('[data-list]')?.dataset.list;
		if (list !== undefined) {
			toggle(this.foldedLists, list);
			this.changed(`list:${list}`);
			return;
		}
		const row = this.rowOf(target);
		if (!row) {
			return;
		}
		const button = target.closest<HTMLElement>('[data-action]');
		switch (button?.dataset.action) {
			case 'fold': this.fold(row); break;
			case 'approaches': this.toggleApproaches(row); break;
			case 'sessions':
				toggle(this.moreSessions, row.key);
				this.changed(row.key);
				break;
			case 'open':
				this.cards.focusTab(button.dataset.value!);
				if (this.isShown(button.dataset.value!)) {
					// Its name beside another goal: to its card
					this.showActive();
				}
				break;
			default: this.activate(row);
		}
	}

	/** The goals named on a card: open or fold them, or go to one */
	private onCardGoalsClick(e: MouseEvent): void {
		const target = e.target as Element;
		const card = target.closest<HTMLElement>('.ss-row')?.dataset.key;
		if (card === undefined || !target.closest('.wm-card-goals')) {
			return;
		}
		e.stopPropagation();
		const button = target.closest<HTMLElement>('button');
		if (button?.dataset.goal !== undefined) {
			this.showGoal(button.dataset.goal);
		} else if (button?.dataset.goals) {
			this.cardGoals.set(card, button.dataset.goals as 'closed' | 'open' | 'all');
			this.changed(button.closest<HTMLElement>('.wm-row')?.dataset.row);
			// eslint-disable-next-line no-restricted-syntax
			[...this.list.querySelectorAll<HTMLElement>('.ss-row')].find(element => element.dataset.key === card)?.querySelector<HTMLElement>('.wm-card-goals button')?.focus({ preventScroll: true });
		}
	}

	/** Goes to a goal, also when the level, a folded branch, the days or the short tree hide it */
	private showGoal(id: string): void {
		const at = this.goals.get(id);
		if (!at) {
			return;
		}
		this.following = false;
		this.atEnd = false;
		this.kept = undefined;
		if (!this.rows.some(row => row.key === id)) {
			if (at.node.finished && this.level !== 'all') {
				this.setLevel('all');
			}
			for (let up = at.node.goal.parent; up !== undefined && this.goals.has(up); up = this.goals.get(up)!.node.goal.parent) {
				this.folded.set(up, false);
			}
			if (at.branch.finished) {
				this.folded.set(FINISHED_GOALS, false);
			}
			this.shortOpened.add(id);
			this.changed();
			if (this.days !== 0 && !this.rows.some(row => row.key === id)) {
				this.days = 0;
				this.changed();
				this.drawMenu();
				this._onDidChangeMenu.fire();
			}
		}
		const element = this.elementOf(id);
		if (element) {
			this.markFound(id);
			const view = this.viewRect(), rect = element.getBoundingClientRect();
			this.scroller.scrollTop += rect.top - view.top - Math.max(0, (view.height - rect.height) / 2);
			element.focus({ preventScroll: true });
			this.updateEdges();
		}
	}

	private markFound(id: string | undefined): void {
		this.found = id;
		for (const [key, { element }] of this.drawnRows) {
			element.classList.toggle('wm-found', key === id);
		}
	}

	private rowOf(target: Element | null): WorkMapRow | undefined {
		const key = target?.closest<HTMLElement>('.wm-row')?.dataset.row;
		return key === undefined ? undefined : this.rows.find(row => row.key === key);
	}

	/** A click on a row: its text, or what it holds */
	private activate(row: WorkMapRow): void {
		switch (row.type) {
			case 'goal':
				if (row.short?.section === 'others') {
					// Only named here: to its own row
					this.showGoal(row.node.goal.id);
					return;
				}
			// fallthrough
			case 'approach':
				this.expanded = this.expanded === row.key ? undefined : row.key;
				this.changed(row.key);
				this.revealText(row.key);
				break;
			default:
				this.fold(row);
		}
	}

	private fold(row: WorkMapRow): void {
		switch (row.type) {
			case 'goal':
				if (!row.node.kids.length || row.key === WORK_MAP_ROOT || row.short) {
					return;
				}
				this.folded.set(row.key, !row.folded);
				if (!row.folded) {
					this.foldUnder(row.node.kids);
				}
				break;
			case 'finishedGoals':
				this.folded.set(FINISHED_GOALS, row.open);
				if (row.open) {
					this.foldUnder(this.node?.kids.filter(kid => kid.finished) ?? []);
				}
				break;
			case 'finished': toggle(this.finished, row.goal); break;
			case 'dropped': toggle(this.dropped, row.goal); break;
			case 'others': row.goals.forEach(goal => this.shortOpened.add(goal)); break;
			default: return;
		}
		// What is being read in a group stays in sight when it is finished; not when the user closes the group
		if ((row.type === 'finished' || row.type === 'finishedGoals') && row.open) {
			this.expanded = undefined;
		}
		this.changed(row.key);
	}

	/** What a branch being folded still shows, the way to an open session, is folded as well */
	private foldUnder(kids: readonly IWorkMapNode[]): void {
		kids.forEach(kid => visitGoals(kid, node => {
			if (this.folded.get(node.goal.id) === false) {
				this.folded.delete(node.goal.id);
			}
		}));
	}

	private toggleApproaches(row: WorkMapRow): void {
		if (row.type === 'goal') {
			this.approaches.set(row.key, !row.approachesOpen);
			this.changed(row.key);
		}
	}

	private openClosed(card: string): void {
		const conversation = closedConversation(card);
		if (conversation !== undefined) {
			void this.workMapService.open(conversation);
		}
	}

	private setCurrent(key: string | undefined): void {
		const rows = this.rows.filter(row => row.type !== 'goalText' && row.type !== 'approachText' && row.type !== 'section');
		const current = rows.find(row => row.key === key) ?? rows.find(row => row.key === this.current) ?? rows[0];
		this.current = current?.key;
		for (const row of rows) {
			this.drawnRows.get(row.key)?.element.setAttribute('tabindex', row === current ? '0' : '-1');
		}
	}

	/** Up and down go along a column, right and left between a goal and its card, or unfold and fold */
	private onKeyDown(e: KeyboardEvent): void {
		const target = e.target as HTMLElement;
		const row = this.rowOf(target);
		if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || !target.classList.contains('wm-row') && !target.classList.contains('ss-row')) {
			return;
		}
		const onCard = target.classList.contains('ss-row');
		if (onCard ? !['ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(e.key) : !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Enter', ' '].includes(e.key)) {
			return;
		}
		e.preventDefault();
		// eslint-disable-next-line no-restricted-syntax
		const all = (selector: string) => [...this.list.querySelectorAll<HTMLElement>(selector)];
		const go = (elements: HTMLElement[], index: number) => elements[index]?.focus();
		switch (e.key) {
			case 'ArrowUp':
			case 'ArrowDown': {
				// The lists belong to both columns
				const column = all(onCard && (row || this.frontCards.contains(target)) ? '.ss-row' : '.wm-sessions .ss-row, .wm-row');
				go(column, column.indexOf(target) + (e.key === 'ArrowDown' ? 1 : -1));
				break;
			}
			case 'Home': go(all('.wm-row'), 0); break;
			case 'End': go(all('.wm-row'), all('.wm-row').length - 1); break;
			case 'Enter':
			case ' ':
				if (row) {
					this.activate(row);
				}
				break;
			case 'ArrowRight':
				if (row?.type === 'goal' && row.folded || (row?.type === 'finished' || row?.type === 'finishedGoals' || row?.type === 'dropped') && !row.open || row?.type === 'others') {
					this.fold(row);
				} else if (row?.type === 'goal' && row.approaches.length && !row.approachesOpen) {
					this.toggleApproaches(row);
				} else {
					// eslint-disable-next-line no-restricted-syntax
					const own = target.querySelector<HTMLElement>('.ss-row') ?? (row && hasCards(row) && row.sharedWith === FRONT_SECTION ? this.frontCards.querySelector<HTMLElement>('.ss-row') : null);
					const link = row && hasCards(row) ? row.elsewhere[0] : undefined;
					(own ?? (link && this.drawnCards.get(`${link.row}\n${link.card}`)?.element))?.focus();
				}
				break;
			case 'ArrowLeft':
				if (onCard) {
					(target.closest<HTMLElement>('.wm-row') ?? (this.frontCards.contains(target) ? this.elementOf(this.rows.find(other => hasCards(other) && other.sharedWith === FRONT_SECTION)!.key) : undefined))?.focus();
				} else if (row?.type === 'goal' && row.approachesOpen) {
					this.toggleApproaches(row);
				} else if (row && (row.type === 'goal' ? row.node.kids.length > 0 && !row.folded && !row.short && row.key !== WORK_MAP_ROOT : 'open' in row && row.open)) {
					this.fold(row);
				} else if (row?.parent !== undefined) {
					this.elementOf(row.parent)?.focus();
				}
				break;
		}
	}
}
