/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IWorkMapApproach, IWorkMapGoal, IWorkMapLine, IWorkMapSnapshot, WORK_MAP_ROOT, WORK_MAP_UNSORTED, WorkMapStatus } from '../../../../platform/aiCli/common/workMap.js';
import { IPageSessionRow } from './sessionRows.js';
import { IWorkMapState } from './workMapService.js';

/**
 * What the work map view shows: the rows of the tree for a map and the user's folding, and the
 * session cards beside them. Pure, no DOM (workMapWidget.ts draws it).
 */

/** Which columns are shown; at least one is */
export type WorkMapColumns = 'both' | 'goals' | 'sessions';
/** How much of the tree is shown: only the big goals, only what is not finished, everything */
export type WorkMapLevel = 'goals' | 'open' | 'all';
/** Finished work of the last days; 0: all of it */
export const WORK_MAP_DAYS = [3, 7, 0] as const;
export type WorkMapDays = typeof WORK_MAP_DAYS[number];

/** The kind of the card of a conversation that is not open */
export const CLOSED_SESSION_KIND = 'closed';

/** What the user folded and unfolded. Goals are given by id, approaches as `goal/approach`. */
export interface IWorkMapFolding {
	readonly level: WorkMapLevel;
	readonly days: WorkMapDays;
	/** Branches folded (true) or unfolded (false); the others follow `foldedByLevel` */
	readonly folded: ReadonlyMap<string, boolean>;
	/** Goals whose approaches are shown (true) or not; the others: only at level `all` */
	readonly approaches: ReadonlyMap<string, boolean>;
	/** Goals whose finished sub goals, older dropped approaches, further sessions are shown */
	readonly finished: ReadonlySet<string>;
	readonly dropped: ReadonlySet<string>;
	readonly sessions: ReadonlySet<string>;
	/** The goal or approach whose text is open */
	readonly expanded: string | undefined;
}

export interface IWorkMapNode {
	readonly goal: IWorkMapGoal;
	readonly kids: readonly IWorkMapNode[];
	/** Its own status, or that of the most pressing unfinished goal under it */
	readonly status: WorkMapStatus;
	readonly finished: boolean;
	/** ISO time of the last work on it or under it; '' without any */
	readonly lastAt: string;
}

/** The folded branch's "18/23 done · 2 need you · a session is open" */
export interface IWorkMapCounts {
	readonly done: number;
	readonly total: number;
	readonly needsUser: number;
	readonly open: boolean;
}

interface IRowBase {
	/** Stable over redraws */
	readonly key: string;
	readonly depth: number;
	/** The key of the row it hangs on; undefined: no branch is drawn to it */
	readonly parent: string | undefined;
}

export interface IWorkMapCardSlot {
	/** The cards beside the row, the main session first */
	readonly cards: readonly string[];
	/** Further sessions behind the "n more" button, and whether they are shown */
	readonly more: number;
	readonly moreOpen: boolean;
	/** The row above whose card this row shares (its own `cards` still names it) */
	readonly sharedWith: string | undefined;
}

export interface IWorkMapGoalRow extends IRowBase, IWorkMapCardSlot {
	readonly type: 'goal';
	readonly node: IWorkMapNode;
	readonly folded: boolean;
	/** The approaches' toggle: only for goals with several */
	readonly approaches: readonly IWorkMapApproach[];
	readonly approachesOpen: boolean;
	/** The approach told below the title */
	readonly approach: IWorkMapApproach | undefined;
	/** Of a folded branch */
	readonly counts: IWorkMapCounts | undefined;
}

export interface IWorkMapApproachRow extends IRowBase, IWorkMapCardSlot {
	readonly type: 'approach';
	readonly approach: IWorkMapApproach;
	/** 1-based, in the order they were tried */
	readonly number: number;
}

export type WorkMapRow = IWorkMapGoalRow | IWorkMapApproachRow
	/** "n approaches dropped before" */
	| IRowBase & { readonly type: 'dropped'; readonly goal: string; readonly count: number; readonly open: boolean }
	/** "n done", finished sub goals behind one row */
	| IRowBase & { readonly type: 'finished'; readonly goal: string; readonly count: number; readonly open: boolean }
	/** The finished big goals, a branch of its own */
	| IRowBase & { readonly type: 'finishedGoals'; readonly count: number; readonly open: boolean }
	/** The open text of the row above */
	| IRowBase & { readonly type: 'goalText'; readonly node: IWorkMapNode; readonly approach: IWorkMapApproach | undefined }
	| IRowBase & { readonly type: 'approachText'; readonly approach: IWorkMapApproach };

/** The branch of the finished big goals, in `folded` */
export const FINISHED_GOALS = '*finished';

/** Most pressing first */
const ORDER: readonly WorkMapStatus[] = ['needs_user', 'doing', 'unchecked', 'todo', 'unknown', 'merged', 'confirmed', 'dropped'];
const FIRST_FINISHED = ORDER.indexOf('merged');
/** Finished ones are equal: they stay in the map's order */
const pressing = (status: WorkMapStatus) => Math.min(ORDER.indexOf(status), FIRST_FINISHED);

export function isFinished(status: WorkMapStatus): boolean {
	return pressing(status) === FIRST_FINISHED;
}

/** The user rejected it, or it was chosen and replaced: shown before the others, dimmed */
export function isPastApproach(approach: IWorkMapApproach): boolean {
	return approach.status === 'rejected' || approach.status === 'replaced';
}

/** The approach that tells most about a goal: the chosen one, else the one being tried, else the only one */
export function mainApproach(goal: IWorkMapGoal): IWorkMapApproach | undefined {
	return goal.approaches.find(a => a.status === 'chosen') ?? goal.approaches.find(a => a.status === 'trying') ?? (goal.approaches.length === 1 ? goal.approaches[0] : undefined);
}

/** The goals as a tree; undefined when nothing was recorded yet */
export function workMapTree(map: IWorkMapSnapshot): IWorkMapNode | undefined {
	const at = new Map(map.journal.map(line => [line.line, line.at]));
	const goals = new Map(map.goals.map(goal => [goal.id, goal]));
	const root = goals.get(WORK_MAP_ROOT);
	const children = new Map<string, IWorkMapGoal[]>();
	for (const goal of map.goals) {
		if (goal !== root) {
			// A parent that is not there does not hide the goal
			const parent = goal.parent !== undefined && goal.parent !== goal.id && goals.has(goal.parent) ? goal.parent : WORK_MAP_ROOT;
			children.set(parent, [...children.get(parent) ?? [], goal]);
		}
	}
	const build = (goal: IWorkMapGoal): IWorkMapNode => {
		const kids = (children.get(goal.id) ?? []).map(build).filter(kid => kid.goal.id !== WORK_MAP_UNSORTED || kid.goal.lines.length > 0 || kid.kids.length > 0);
		const status = [...kids.map(kid => kid.status)].filter(s => !isFinished(s)).sort((a, b) => pressing(a) - pressing(b))[0] ?? goal.status;
		const lastAt = [...kids.map(kid => kid.lastAt), ...goal.lines.map(line => at.get(line) ?? '')].reduce((a, b) => a > b ? a : b, '');
		return { goal, kids, status, finished: isFinished(status), lastAt };
	};
	const tree = root && build(root);
	return tree?.kids.length ? tree : undefined;
}

export function visitGoals(node: IWorkMapNode, visit: (node: IWorkMapNode) => void): void {
	visit(node);
	node.kids.forEach(kid => visitGoals(kid, visit));
}

function leaves(node: IWorkMapNode): IWorkMapNode[] {
	return node.kids.length ? node.kids.flatMap(leaves) : [node];
}

/** Whether a branch is folded as long as the user does not say otherwise */
export function foldedByLevel(node: IWorkMapNode, level: WorkMapLevel): boolean {
	return node.goal.id !== WORK_MAP_ROOT && node.kids.length > 0 && (level === 'goals' || level === 'open' && node.finished);
}

/**
 * The cards of the sessions that worked on a goal or approach, the main one first. A journal line
 * at few goals is about those; one at many (a session that only committed) says little about each.
 * Then: the session that touched the fewest goals, then the earliest.
 */
export class WorkMapSessions {
	private readonly lines: ReadonlyMap<number, IWorkMapLine>;
	/** Goals per journal line, and per card */
	private readonly goalsOfLine = new Map<number, number>();
	private readonly goalsOfCard = new Map<string, number>();
	private readonly first = new Map<string, number>();

	constructor(map: IWorkMapSnapshot, private readonly cardOf: (sessionId: string) => string) {
		this.lines = new Map(map.journal.map(line => [line.line, line]));
		for (const line of [...map.journal].sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : a.line - b.line)) {
			const card = cardOf(line.sessionId);
			if (!this.first.has(card)) {
				this.first.set(card, this.first.size);
			}
		}
		for (const goal of map.goals) {
			goal.lines.forEach(line => this.goalsOfLine.set(line, (this.goalsOfLine.get(line) ?? 0) + 1));
			new Set(this.cardsAt(goal.lines)).forEach(card => this.goalsOfCard.set(card, (this.goalsOfCard.get(card) ?? 0) + 1));
		}
	}

	/** Every card the map names */
	get all(): Iterable<string> {
		return this.first.keys();
	}

	of(lines: readonly number[]): string[] {
		const weight = new Map<string, number>();
		for (const line of lines) {
			for (const card of this.cardsAt([line])) {
				weight.set(card, (weight.get(card) ?? 0) + 1 / (this.goalsOfLine.get(line) ?? 1));
			}
		}
		return [...weight.keys()].sort((a, b) => weight.get(b)! - weight.get(a)!
			|| (this.goalsOfCard.get(a) ?? 0) - (this.goalsOfCard.get(b) ?? 0)
			|| this.first.get(a)! - this.first.get(b)!);
	}

	private cardsAt(lines: readonly number[]): string[] {
		return lines.flatMap(line => this.lines.has(line) ? [this.cardOf(this.lines.get(line)!.sessionId)] : []);
	}
}

/** Older dropped approaches shown behind one row, beyond this many */
const MAX_PAST_APPROACHES = 3;

/**
 * The rows of the tree, top to bottom.
 * @param isOpen whether the card is of an open session
 * @param now for the filter by days
 */
export function workMapRows(tree: IWorkMapNode, folding: IWorkMapFolding, sessions: WorkMapSessions, isOpen: (card: string) => boolean, now: number): WorkMapRow[] {
	const rows: WorkMapRow[] = [];
	const since = folding.days === 0 ? '' : new Date(new Date(now).setHours(0, 0, 0, 0) - folding.days * 86_400_000).toISOString();
	/** The open text is in this branch: folding it away on an update would close it */
	const holdsExpanded = (node: IWorkMapNode): boolean => folding.expanded === node.goal.id || !!folding.expanded?.startsWith(`${node.goal.id}/`) || node.kids.some(holdsExpanded);
	const recent = (node: IWorkMapNode) => !node.finished || node.lastAt >= since || holdsExpanded(node);
	const ordered = (kids: readonly IWorkMapNode[]) => kids.filter(recent).sort((a, b) => pressing(a.status) - pressing(b.status));
	const isFolded = (node: IWorkMapNode) => node.kids.length > 0 && node.goal.id !== WORK_MAP_ROOT && (folding.folded.get(node.goal.id) ?? foldedByLevel(node, folding.level));
	const slot = (cards: readonly string[], goal?: string): IWorkMapCardSlot => {
		const moreOpen = goal !== undefined && folding.sessions.has(goal);
		return { cards: moreOpen ? cards : cards.slice(0, 1), more: goal === undefined ? 0 : Math.max(0, cards.length - 1), moreOpen, sharedWith: undefined };
	};

	const addApproaches = (goal: IWorkMapGoal, depth: number) => {
		const numbered = goal.approaches.map((approach, i) => ({ approach, number: i + 1 }));
		const past = numbered.filter(a => isPastApproach(a.approach));
		const hidden = past.length > MAX_PAST_APPROACHES ? past.length - 2 : 0;
		const open = folding.dropped.has(goal.id);
		if (hidden) {
			rows.push({ type: 'dropped', key: `${goal.id}/*dropped`, depth, parent: goal.id, goal: goal.id, count: hidden, open });
		}
		for (const { approach, number } of [...open ? past : past.slice(hidden), ...numbered.filter(a => !isPastApproach(a.approach))]) {
			const key = `${goal.id}/${approach.id}`;
			rows.push({ type: 'approach', key, depth, parent: goal.id, approach, number, ...slot(sessions.of(approach.lines).slice(0, 1)) });
			if (folding.expanded === key) {
				rows.push({ type: 'approachText', key: `${key}#text`, depth, parent: undefined, approach });
			}
		}
	};

	const add = (node: IWorkMapNode, depth: number, parent: string | undefined) => {
		const goal = node.goal;
		const isRoot = goal.id === WORK_MAP_ROOT;
		const folded = isFolded(node);
		const several = goal.approaches.length > 1;
		const approachesOpen = several && !folded && (folding.approaches.get(goal.id) ?? folding.level === 'all');
		const all = leaves(node);
		rows.push({
			type: 'goal', key: goal.id, depth, parent, node, folded, approachesOpen,
			approaches: several && !folded ? goal.approaches : [],
			approach: approachesOpen ? undefined : mainApproach(goal),
			counts: folded ? {
				done: all.filter(leaf => leaf.finished).length,
				total: all.length,
				needsUser: all.filter(leaf => leaf.status === 'needs_user').length,
				open: all.some(leaf => sessions.of(leaf.goal.lines).some(isOpen)),
			} : undefined,
			...slot(isRoot ? [] : sessions.of(goal.lines), goal.id),
		});
		if (folding.expanded === goal.id) {
			rows.push({ type: 'goalText', key: `${goal.id}#text`, depth, parent: undefined, node, approach: mainApproach(goal) });
		}
		if (approachesOpen) {
			addApproaches(goal, depth + 1);
		}
		if (folded) {
			return;
		}
		if (isRoot) {
			const finished = node.kids.filter(kid => kid.finished);
			const open = !(folding.folded.get(FINISHED_GOALS) ?? folding.level !== 'all');
			// The goal being read stays when it is finished meanwhile
			const read = open ? [] : finished.filter(holdsExpanded);
			ordered(node.kids.filter(kid => !kid.finished || read.includes(kid))).forEach(kid => add(kid, depth + 1, goal.id));
			const rest = finished.filter(kid => !read.includes(kid));
			if (rest.length && folding.level !== 'open') {
				rows.push({ type: 'finishedGoals', key: FINISHED_GOALS, depth: depth + 1, parent: goal.id, count: rest.length, open });
				if (open) {
					ordered(rest).forEach(kid => add(kid, depth + 2, FINISHED_GOALS));
				}
			}
			return;
		}
		const kids = ordered(node.kids);
		const open = folding.level !== 'open' && folding.finished.has(goal.id);
		const finished = kids.filter(kid => kid.finished && (open || !holdsExpanded(kid)));
		const group = !node.finished && (folding.level === 'open' || folding.level === 'goals' && finished.length > 1);
		kids.filter(kid => !group || !finished.includes(kid)).forEach(kid => add(kid, depth + 1, goal.id));
		if (group && folding.level !== 'open') {
			rows.push({ type: 'finished', key: `${goal.id}/*finished`, depth: depth + 1, parent: goal.id, goal: goal.id, count: finished.length, open });
			if (open) {
				finished.forEach(kid => add(kid, depth + 1, goal.id));
			}
		}
	};
	add(tree, 0, undefined);
	return shareCards(rows);
}

/** Neighbouring rows with the same single session share the card of the first */
function shareCards(rows: readonly WorkMapRow[]): WorkMapRow[] {
	let first: IWorkMapGoalRow | IWorkMapApproachRow | undefined;
	return rows.map(row => {
		if (row.type === 'goalText' || row.type === 'approachText') {
			return row;
		}
		const single = (row.type === 'goal' || row.type === 'approach') && row.cards.length === 1 && row.more === 0 ? row : undefined;
		if (single && first && first.cards[0] === single.cards[0]) {
			return { ...single, sharedWith: first.key };
		}
		first = single;
		return row;
	});
}

const CLOSED_PREFIX = 'closed:';
/** Conversations closed for less than this are listed unfolded */
const RECENTLY_CLOSED_MS = 7 * 86_400_000;

/** The session id of a closed conversation's card */
export function closedConversation(card: string): string | undefined {
	return card.startsWith(CLOSED_PREFIX) ? card.slice(CLOSED_PREFIX.length) : undefined;
}

/** The card of a conversation: its open session's row, else a closed one */
export function cardOfConversation(state: IWorkMapState, openKeys: ReadonlySet<string>): (sessionId: string) => string {
	return sessionId => {
		const rowKey = state.conversations.get(sessionId)?.rowKey;
		return rowKey !== undefined && openKeys.has(rowKey) ? rowKey : `${CLOSED_PREFIX}${sessionId}`;
	};
}

/**
 * The open sessions with what the map knows of them: the goal it worked for last while a session
 * just reopened says nothing itself, the title uncut (a chat reports the first 25 characters).
 */
export function openSessionRows(state: IWorkMapState, open: readonly IPageSessionRow[]): IPageSessionRow[] {
	const conversations = new Map([...state.conversations.values()].map(conversation => [conversation.rowKey, conversation]));
	const last = new Map(state.map.journal.map(line => [line.sessionId, line.goal]));
	return open.map(row => {
		const conversation = conversations.get(row.key);
		if (!conversation) {
			return row;
		}
		const cut = row.label.endsWith('…') && conversation.title?.startsWith(row.label.slice(0, -1));
		return { ...row, label: cut ? conversation.title! : row.label, activity: row.activity || (last.get(conversation.sessionId) ?? '') };
	});
}

/** A card for each closed conversation: its title, and the goal it worked for last. The latest first. */
export function closedSessionRows(state: IWorkMapState, openKeys: ReadonlySet<string>, untitled: string): IPageSessionRow[] {
	const cardOf = cardOfConversation(state, openKeys);
	const last = new Map(state.map.journal.map(line => [line.sessionId, line]));
	const ids = new Set([...last.keys(), ...state.conversations.keys()]);
	return [...ids].filter(id => closedConversation(cardOf(id)) !== undefined).map((id): IPageSessionRow => ({
		key: cardOf(id),
		kind: CLOSED_SESSION_KIND,
		label: state.conversations.get(id)?.title || untitled,
		state: 'ended',
		since: state.conversations.get(id)?.lastActivityAt ?? (Date.parse(last.get(id)?.at ?? '') || 0),
		activity: last.get(id)?.goal ?? '',
		subagents: [],
		history: [],
	})).sort((a, b) => b.since - a.since);
}

export function isRecentlyClosed(row: IPageSessionRow, now: number): boolean {
	return now - row.since <= RECENTLY_CLOSED_MS;
}
