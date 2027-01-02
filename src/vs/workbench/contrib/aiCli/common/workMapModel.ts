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
	/** Branches the user unfolded: also open where a folded one shows them because of an open session */
	readonly unfolded?: ReadonlySet<string>;
	/** Goals whose approaches are shown (true) or not, as the others */
	readonly approaches: ReadonlyMap<string, boolean>;
	/** Goals whose finished sub goals, older dropped approaches, further sessions are shown */
	readonly finished: ReadonlySet<string>;
	readonly dropped: ReadonlySet<string>;
	readonly sessions: ReadonlySet<string>;
	/** The goal or approach whose text is open */
	readonly expanded: string | undefined;
	/** The goals being worked on, in sight at every level and in folded branches, and the card of their session, shown beside them */
	readonly current?: ReadonlyMap<string, { readonly card: string }>;
	/** The cards of the sessions whose agent is in a turn: in the whole tree the branches they are in come last */
	readonly running?: ReadonlySet<string>;
	/**
	 * The short tree: only these goals and those with an open session, the others behind "n others", but for the `opened` ones.
	 * `front`: the card of the chat in front, whose goals these are, with those of its family (see `familyOf`). They are then drawn together, still under their branches.
	 */
	readonly only?: { readonly goals: ReadonlySet<string>; readonly opened: ReadonlySet<string>; readonly front?: string };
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
	/** Every session that worked on it, also those behind "n more" */
	readonly sessions: readonly string[];
	/** The cards beside the row: the open sessions that belong here, then the main session */
	readonly cards: readonly string[];
	/** Of `cards`: open sessions whose one card is at another row; from here a line goes to it */
	readonly elsewhere: readonly { readonly card: string; readonly row: string }[];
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
	/** In the sections of the short tree, where nothing folds */
	readonly short: IWorkMapShortRow | undefined;
}

export interface IWorkMapShortRow {
	/** Of the chat in front, or only named beside the card of another open session */
	readonly section: 'front' | 'others';
	/** The big goal it is under; undefined for one itself */
	readonly branch: IWorkMapNode | undefined;
	/** `others`: the chat in front works on it too, its own row is there */
	readonly again: boolean;
}

export interface IWorkMapApproachRow extends IRowBase, IWorkMapCardSlot {
	readonly type: 'approach';
	readonly approach: IWorkMapApproach;
}

export type WorkMapRow = IWorkMapGoalRow | IWorkMapApproachRow
	/** "n approaches dropped before" */
	| IRowBase & { readonly type: 'dropped'; readonly goal: string; readonly count: number; readonly open: boolean }
	/** "n done", finished sub goals behind one row */
	| IRowBase & { readonly type: 'finished'; readonly goal: string; readonly count: number; readonly open: boolean }
	/** The finished big goals, a branch of its own */
	| IRowBase & { readonly type: 'finishedGoals'; readonly count: number; readonly open: boolean }
	/** "n others", goals next to each other the short tree leaves out: these, and all under them */
	| IRowBase & { readonly type: 'others'; readonly goals: readonly string[]; readonly count: number; readonly branches: boolean }
	/** The title of a section of the short tree; that of the chat in front has the cards drawn once beside all its goals */
	| IRowBase & { readonly type: 'section'; readonly section: 'front' | 'others'; readonly cards: readonly string[] }
	/** The open text of the row above */
	| IRowBase & { readonly type: 'goalText'; readonly node: IWorkMapNode; readonly approach: IWorkMapApproach | undefined }
	| IRowBase & { readonly type: 'approachText'; readonly approach: IWorkMapApproach };

/** The branch of the finished big goals, in `folded` */
export const FINISHED_GOALS = '*finished';

/** The section of the short tree with the goals of the chat in front, and the place of its card */
export const FRONT_SECTION = '*front';
/** The key of the row that names a goal beside the card of another open session */
export const sessionRowKey = (goal: string) => `${goal}/*session`;

/** Most pressing first */
const ORDER: readonly WorkMapStatus[] = ['needs_user', 'doing', 'unchecked', 'todo', 'unknown', 'merged', 'confirmed', 'answered', 'dropped'];
const FIRST_FINISHED = ORDER.indexOf('merged');
/** Finished ones are equal */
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

/** The way the goal is reached: the chosen approach, else the one being tried. Of a closed goal none: nothing is being done. */
export function wayOf(goal: IWorkMapGoal): IWorkMapApproach | undefined {
	const approach = goal.status === 'dropped' ? undefined : mainApproach(goal);
	return approach?.status === 'chosen' || approach?.status === 'trying' ? approach : undefined;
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

export function leaves(node: IWorkMapNode): IWorkMapNode[] {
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
	private readonly goalsAtLine = new Map<number, string[]>();
	private readonly startedAtLine = new Map<number, string[]>();
	private readonly parentOf: ReadonlyMap<string, string | undefined>;

	constructor(private readonly map: IWorkMapSnapshot, readonly cardOf: (sessionId: string) => string) {
		this.lines = new Map(map.journal.map(line => [line.line, line]));
		for (const line of [...map.journal].sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : a.line - b.line)) {
			const card = cardOf(line.sessionId);
			if (!this.first.has(card)) {
				this.first.set(card, this.first.size);
			}
		}
		this.parentOf = new Map(map.goals.map(goal => [goal.id, goal.parent]));
		for (const goal of map.goals) {
			goal.started?.forEach(line => this.startedAtLine.set(line, [...this.startedAtLine.get(line) ?? [], goal.id]));
			goal.lines.forEach(line => this.goalsOfLine.set(line, (this.goalsOfLine.get(line) ?? 0) + 1));
			goal.lines.forEach(line => this.goalsAtLine.set(line, [...this.goalsAtLine.get(line) ?? [], goal.id]));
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

	/**
	 * The one goal a card belongs to: what its session worked on last. A line at many goals (a session
	 * that tidied the map) counts only when there is no other.
	 * @param rank of a goal, the highest wins; undefined: not this one
	 */
	home(card: string, rank: (goal: string) => number | undefined): string | undefined {
		const lines = this.linesOf(card);
		const width = (line: number) => this.goalsOfLine.get(line) ?? 0;
		for (const line of [...lines.filter(l => width(l) <= FEW_GOALS), ...lines.filter(l => width(l) > FEW_GOALS).sort((a, b) => width(a) - width(b))]) {
			const best = (this.goalsAtLine.get(line) ?? []).map(goal => ({ goal, rank: rank(goal) })).filter(g => g.rank !== undefined).sort((a, b) => b.rank! - a.rank!)[0];
			if (best) {
				return best.goal;
			}
		}
		return undefined;
	}

	/** The goals a card's session worked on, the latest first; those it only touched when it tidied the map count only when there are no others */
	goalsOf(card: string): string[] {
		const lines = this.linesOf(card);
		const few = lines.filter(line => (this.goalsOfLine.get(line) ?? 0) <= FEW_GOALS && this.goalsAtLine.get(line)?.some(goal => goal !== WORK_MAP_ROOT));
		return [...new Set((few.length ? few : lines).flatMap(line => this.goalsAtLine.get(line) ?? []))].filter(goal => goal !== WORK_MAP_ROOT);
	}

	/**
	 * What a card's session works on: the goals of its latest line that has any under way, and that line.
	 * Not the root; of a branch and goals under it only the latter. As in `home`, a line at many goals counts
	 * only when there is no other. Goals only noted down for later (`todo`) never count.
	 */
	workOf(card: string, tree: IWorkMapNode): IWorkMapWorkLine | undefined {
		const lines = this.linesOf(card);
		for (const line of this.fewFirst(lines)) {
			const goals = new Set(this.goalsAtLine.get(line));
			const found: IWorkMapNode[] = [];
			/** Whether one was found in it */
			const visit = (node: IWorkMapNode): boolean => {
				const under = node.kids.map(visit).includes(true);
				if (under || node === tree || node.finished || node.status === 'todo' || !goals.has(node.goal.id)) {
					return under;
				}
				found.push(node);
				return true;
			};
			visit(tree);
			if (found.length) {
				return { goals: found.map(node => node.goal.id), line: this.lines.get(line)! };
			}
		}
		return undefined;
	}

	/** The goals a card's session took up after `since` (epoch ms), each with the record of the last time */
	startedSince(card: string, since: number, isWanted: (goal: string) => boolean): Map<string, IWorkMapLine> {
		return this.startedAt(this.linesOf(card).filter(line => Date.parse(this.lines.get(line)!.at) > since), isWanted);
	}

	/** Those it took up in its last turn with work: before the last records of what came of it, and after those of the turn before */
	startedLast(card: string, isWanted: (goal: string) => boolean): Map<string, IWorkMapLine> {
		const lines = this.linesOf(card);
		const isEnd = (line: number) => !!this.lines.get(line)!.result.trim();
		const first = lines.findIndex(line => !isEnd(line));
		const before = first < 0 ? -1 : lines.findIndex((line, i) => i > first && isEnd(line));
		return this.startedAt(before < 0 ? lines : lines.slice(0, before), isWanted);
	}

	/** @param lines the latest first. One at many goals (a session that tidied the map) takes none of them up. */
	private startedAt(lines: readonly number[], isWanted: (goal: string) => boolean): Map<string, IWorkMapLine> {
		const found = new Map<string, IWorkMapLine>();
		for (const line of lines.filter(line => (this.goalsOfLine.get(line) ?? 0) <= FEW_GOALS)) {
			const goals = this.startedAtLine.get(line) ?? [];
			for (const goal of goals) {
				// Of a branch and goals under it only the latter, also when they are done
				if (!found.has(goal) && isWanted(goal) && !goals.some(other => this.isUnder(other, goal))) {
					found.set(goal, this.lines.get(line)!);
				}
			}
		}
		return found;
	}

	isUnder(goal: string, branch: string): boolean {
		for (let at = this.parentOf.get(goal); at !== undefined; at = this.parentOf.get(at)) {
			if (at === branch) {
				return true;
			}
		}
		return false;
	}

	/** It is the last thing a card's session recorded */
	isLatest(card: string, line: IWorkMapLine): boolean {
		return this.linesOf(card)[0] === line.line;
	}

	/** The last line about a goal, of any session */
	lastLineOf(goal: IWorkMapGoal): IWorkMapLine | undefined {
		return this.lines.get(this.fewFirst(latestFirst(goal.lines.flatMap(line => this.lines.get(line) ?? [])))[0]);
	}

	/** The cards, the one that recorded something last first */
	get latest(): Iterable<string> {
		return new Set(latestFirst(this.map.journal).map(line => this.cardOf(this.lines.get(line)!.sessionId)));
	}

	private fewFirst(lines: readonly number[]): number[] {
		const isFew = (line: number) => (this.goalsOfLine.get(line) ?? 0) <= FEW_GOALS;
		return [...lines.filter(isFew), ...lines.filter(line => !isFew(line))];
	}

	/** The latest first */
	private linesOf(card: string): number[] {
		return latestFirst(this.map.journal.filter(line => this.cardOf(line.sessionId) === card));
	}

	private cardsAt(lines: readonly number[]): string[] {
		return lines.flatMap(line => this.lines.has(line) ? [this.cardOf(this.lines.get(line)!.sessionId)] : []);
	}
}

function latestFirst(lines: readonly IWorkMapLine[]): number[] {
	return [...lines].sort((a, b) => a.at < b.at ? 1 : a.at > b.at ? -1 : b.line - a.line).map(line => line.line);
}

export interface IWorkMapWorkLine {
	readonly goals: readonly string[];
	readonly line: IWorkMapLine;
}

/** A goal being worked on, and what the user wanted of it */
export interface IWorkMapCurrent {
	/** `running`: an agent is at it; `waiting`: it is, but waits for an answer; `latest`: no agent is at any, this is what was worked on last */
	readonly kind: 'running' | 'waiting' | 'latest';
	/** Of the session */
	readonly card: string;
	/** What the user wanted, in the agent's words */
	readonly intent: string;
	/** The user's own last words. `newer`: said after `intent` was recorded, so not the words behind it. */
	readonly said: { readonly text: string; readonly at: number; readonly newer: boolean } | undefined;
	/** What is left of it; '': nothing known */
	readonly left: string;
}

/**
 * The goals being worked on: of each running session what its agent took up since the user's last words.
 * Not what it only mentioned, finished or left behind. Until it recorded something, what it was at before.
 * @param running the cards of the sessions whose agent is in a turn, and whether it waits for an answer there
 * @param parents the card of the session that started it, by the card of each sub session
 */
export function currentWork(state: IWorkMapState, tree: IWorkMapNode, sessions: WorkMapSessions, running: ReadonlyMap<string, 'running' | 'waiting'>, parents: ReadonlyMap<string, string> = new Map()): Map<string, IWorkMapCurrent> {
	const nodes = new Map<string, IWorkMapNode>();
	visitGoals(tree, node => nodes.set(node.goal.id, node));
	const isOpen = (goal: string) => goal !== tree.goal.id && nodes.has(goal) && !nodes.get(goal)!.finished && nodes.get(goal)!.status !== 'todo';
	const isDoing = (goal: string) => isOpen(goal) && nodes.get(goal)!.goal.status === 'doing';
	const isBranch = (goal: string) => nodes.get(goal)!.kids.some(kid => kid.goal.kind !== 'question');
	const currentOf = (goal: string, kind: IWorkMapCurrent['kind'], card: string, line: IWorkMapLine): IWorkMapCurrent => {
		const said = state.conversations.get(line.sessionId)?.lastSaid, newer = !!said && said.at > Date.parse(line.at);
		return {
			kind, card, intent: line.goal,
			// A record since then says what they led to: about something else
			said: said?.text.trim() && (!newer || sessions.isLatest(card, line)) ? { text: said.text.trim(), at: said.at, newer } : undefined,
			left: sessions.lastLineOf(nodes.get(goal)!.goal)?.remaining.trim() ?? '',
		};
	};
	/** What its agent took up for the user's last words; when that is nothing, for those before */
	const takenUp = (card: string, isWanted: (goal: string) => boolean): Map<string, IWorkMapLine> => {
		const since = Math.max(...[...state.conversations.values()].map(({ sessionId, lastSaid }) => lastSaid && sessions.cardOf(sessionId) === card ? lastSaid.at : -Infinity));
		return since > -Infinity && sessions.startedSince(card, since, () => true).size ? sessions.startedSince(card, since, isWanted) : sessions.startedLast(card, isWanted);
	};
	/** What it worked on last, also when that is over */
	const latestOf = (card: string): Map<string, IWorkMapLine> => {
		const started = takenUp(card, isOpen), work = started.size ? undefined : sessions.workOf(card, tree);
		return work ? new Map(work.goals.map(goal => [goal, work.line])) : started;
	};

	const found = new Map<string, IWorkMapCurrent & { readonly since: string }>();
	const over: [string, Map<string, IWorkMapLine>][] = [];
	for (const [card, kind] of running) {
		const goals = takenUp(card, isDoing);
		if (!goals.size) {
			over.push([card, latestOf(card)]);
		}
		for (const [goal, line] of goals) {
			const other = found.get(goal);
			// The one that took it up last; but the chat that started a sub session only records that one's goal
			if (!other || parents.get(card) === other.card || parents.get(other.card) !== card && other.since < line.at) {
				found.set(goal, { ...currentOf(goal, kind, card, line), since: line.at });
			}
		}
	}
	// At the end of a turn the agent still writes its answer
	for (const [card, goals] of over) {
		for (const [goal, line] of goals) {
			if (!found.has(goal) && !isBranch(goal) && sessions.cardOf(sessions.lastLineOf(nodes.get(goal)!.goal)!.sessionId) === card) {
				found.set(goal, { ...currentOf(goal, running.get(card)!, card, line), since: line.at });
			}
		}
	}
	const result = new Map<string, IWorkMapCurrent>([...found].filter(([goal]) => ![...found.keys()].some(other => sessions.isUnder(other, goal))));
	if (result.size) {
		return result;
	}
	for (const card of sessions.latest) {
		const goals = latestOf(card);
		if (goals.size) {
			return new Map([...goals].map(([goal, line]) => [goal, currentOf(goal, 'latest', card, line)]));
		}
	}
	return result;
}

/** A journal line at more goals than this says little about each */
const FEW_GOALS = 5;

/** Older dropped approaches shown behind one row, beyond this many */
const MAX_PAST_APPROACHES = 3;

/**
 * Where the card of each open session is: at the goal it worked on last, if this level shows that one
 * @param together whether a sub session is beside the session that started it, not at its own goal (the short tree)
 */
function homes(tree: IWorkMapNode, level: WorkMapLevel, sessions: WorkMapSessions, isOpen: (card: string) => boolean, parents: ReadonlyMap<string, string>, together: boolean): Map<string, string> {
	const ranks = new Map<string, number>();
	const visit = (node: IWorkMapNode, depth: number) => {
		// What is left to do, then what was done, then what was dropped; of those the most specific
		if (node.goal.id !== WORK_MAP_ROOT && !(level === 'open' && node.finished)) {
			ranks.set(node.goal.id, (node.finished ? node.status === 'dropped' ? 0 : 10 : 20) + depth);
		}
		node.kids.forEach(kid => visit(kid, depth + 1));
	};
	visit(tree, 0);
	const result = new Map<string, string>();
	for (const card of sessions.all) {
		const home = isOpen(card) ? sessions.home(card, goal => ranks.get(goal)) : undefined;
		if (home !== undefined) {
			result.set(card, home);
		}
	}
	// The session that started sub sessions records their goals too, but belongs to the goal those are part of
	const own = new Map(result);
	const goalOf = new Map<string, IWorkMapGoal>();
	visitGoals(tree, node => goalOf.set(node.goal.id, node.goal));
	for (const [card, parent] of parents) {
		const home = card !== parent ? own.get(card) : undefined;
		const above = home !== undefined && home === own.get(parent) ? goalOf.get(goalOf.get(home)?.parent ?? '') : undefined;
		if (above && ranks.has(above.id) && sessions.of(above.lines).includes(parent)) {
			result.set(parent, above.id);
		}
	}
	// A sub session is at its own goal, which may be far below that of the session that started it. Before it worked on one, beside that session
	for (const [card, parent] of parents) {
		const home = isOpen(card) && card !== parent && (together || !own.has(card)) ? result.get(parent) : undefined;
		if (home !== undefined) {
			result.set(card, home);
		}
	}
	return result;
}

/**
 * The card of the session that started the others, then those in the order of their tabs, whichever of them
 * `card` is: going from one to the next must not move them.
 * @param parents the card of the session that started it, by the card of each sub session
 */
export function familyOf(card: string, parents: ReadonlyMap<string, string>): string[] {
	const first = parents.get(card) ?? card;
	return [...new Set([first, ...[...parents].flatMap(([kid, parent]) => parent === first ? [kid] : [])])];
}

/** Sub sessions right after the session that started them, where that one is among the cards */
function underParents(cards: readonly string[], parents: ReadonlyMap<string, string>): string[] {
	const isChild = (card: string) => parents.get(card) !== card && cards.includes(parents.get(card) ?? '');
	return cards.filter(card => !isChild(card)).flatMap(card => [card, ...cards.filter(kid => isChild(kid) && parents.get(kid) === card)]);
}

/**
 * The rows of the tree, top to bottom. An open session keeps the goal it belongs to in sight:
 * a folded branch still shows the way to it.
 * @param isOpen whether the card is of an open session
 * @param now for the filter by days
 * @param parents the card of the session that started it, by the card of each sub session
 */
export function workMapRows(tree: IWorkMapNode, folding: IWorkMapFolding, sessions: WorkMapSessions, isOpen: (card: string) => boolean, now: number, parents: ReadonlyMap<string, string> = new Map()): WorkMapRow[] {
	const rows: WorkMapRow[] = [];
	const since = folding.days === 0 ? '' : new Date(new Date(now).setHours(0, 0, 0, 0) - folding.days * 86_400_000).toISOString();
	/** The open text is in this branch: folding it away on an update would close it */
	const holdsExpanded = (node: IWorkMapNode): boolean => folding.expanded === node.goal.id || !!folding.expanded?.startsWith(`${node.goal.id}/`) || node.kids.some(holdsExpanded);
	const homeOf = homes(tree, folding.level, sessions, isOpen, parents, folding.only !== undefined);
	const { current } = folding;
	const withOpen = new Set([...homeOf.values(), ...current?.keys() ?? []]);
	const holdsOpen = (node: IWorkMapNode): boolean => withOpen.has(node.goal.id) || node.kids.some(holdsOpen);
	const { only } = folding;
	/** The goals at the end of the whole tree: those of the running sessions; while none runs, what was worked on last */
	const atEnd = new Set<string>();
	if (!only) {
		const goalsOfRunning = [...folding.running ?? []].flatMap(card => {
			const taken = [...current ?? []].flatMap(([goal, at]) => at.card === card ? [goal] : []);
			return taken.length ? taken : homeOf.get(card) ?? [];
		});
		(goalsOfRunning.length ? goalsOfRunning : [...current?.keys() ?? []]).forEach(goal => atEnd.add(goal));
	}
	const holdsEnd = (node: IWorkMapNode): boolean => atEnd.has(node.goal.id) || node.kids.some(holdsEnd);
	/** Never shown at this level */
	const left = (node: IWorkMapNode) => folding.level === 'open' && node.finished;
	/** The goals the short tree shows, with the way to them */
	const inShort = new Set<string>();
	/** The goals of the chat in front, when the short tree draws them together */
	const mine = new Set<string>();
	if (only?.front !== undefined) {
		visitGoals(tree, node => node !== tree && !left(node) && only.goals.has(node.goal.id) && mine.add(node.goal.id));
	}
	const findShort = (node: IWorkMapNode): boolean => {
		const under = node.kids.map(findShort).includes(true);
		const { id } = node.goal;
		// Drawn together, the goals of the other open sessions have a section of their own
		const here = under || !left(node) && (only!.goals.has(id) || only!.opened.has(id) || !mine.size && withOpen.has(id) || holdsExpanded(node));
		if (here) {
			inShort.add(id);
		}
		return here;
	};
	if (only) {
		findShort(tree);
	}
	const holdsShown = (node: IWorkMapNode) => holdsOpen(node) || inShort.has(node.goal.id);
	const recent = (node: IWorkMapNode) => !node.finished || node.lastAt >= since || holdsExpanded(node) || holdsShown(node);
	// The latest work last, as in a chat; what was worked on at the same time stays in the map's order
	const byTime = (kids: readonly IWorkMapNode[]) => kids.filter(recent).sort((a, b) => a.lastAt < b.lastAt ? -1 : a.lastAt > b.lastAt ? 1 : 0);
	const tabOrder = new Map([...parents.keys()].map((card, i) => [card, i]));
	/** The place of the sub session a goal is of, among the sub sessions */
	const subOrder = (node: IWorkMapNode) => tabOrder.get(sessions.of(node.goal.lines)[0]);
	// Those of sub sessions change places only among themselves, to be in the order of the cards: each of
	// them records its work now and then, which would shuffle them all the time
	const ordered = (kids: readonly IWorkMapNode[]) => {
		const sorted = byTime(kids);
		const subs = sorted.filter(kid => subOrder(kid) !== undefined).sort((a, b) => subOrder(a)! - subOrder(b)! || kids.indexOf(a) - kids.indexOf(b));
		const inOrder = sorted.map(kid => subOrder(kid) !== undefined ? subs.shift()! : kid);
		// Sub sessions go to the end together: one that starts or stops must not change their order
		const subsLast = inOrder.some(kid => subOrder(kid) !== undefined && holdsEnd(kid));
		const isLast = (kid: IWorkMapNode) => holdsEnd(kid) || subsLast && subOrder(kid) !== undefined;
		return [...inOrder.filter(kid => !isLast(kid)), ...inOrder.filter(isLast)];
	};
	const isFolded = (node: IWorkMapNode) => node.kids.length > 0 && node.goal.id !== WORK_MAP_ROOT && (folding.folded.get(node.goal.id) ?? foldedByLevel(node, folding.level));
	/** Set while the goals of the chat in front are added: the cards beside them, and the big goal */
	let front: { readonly cards: readonly string[]; readonly branch: IWorkMapNode } | undefined;
	/** Named in the section of the other open sessions: not hidden */
	const named = new Set<string>();
	const slot = (cards: readonly string[], goal?: string): IWorkMapCardSlot => {
		if (front) {
			const own = goal !== undefined && mine.has(goal);
			return { sessions: cards, cards: own ? front.cards : [], elsewhere: [], more: 0, moreOpen: false, sharedWith: own ? FRONT_SECTION : undefined };
		}
		const moreOpen = goal !== undefined && folding.sessions.has(goal);
		const started = [...parents.keys()].filter(card => !cards.includes(card));
		const here = goal === undefined ? [] : underParents([...cards, ...started].filter(card => homeOf.get(card) === goal), parents);
		// The session its text speaks of, before the one that worked on it most
		const at = goal === undefined ? undefined : current?.get(goal)?.card;
		const working = at !== undefined && !here.includes(at) ? [...here, at] : here;
		const all = [...working, ...cards.filter(card => !working.includes(card))];
		const first = Math.max(1, working.length);
		return { sessions: all, cards: moreOpen ? all : all.slice(0, first), elsewhere: [], more: goal === undefined ? 0 : Math.max(0, all.length - first), moreOpen, sharedWith: undefined };
	};

	const addApproaches = (goal: IWorkMapGoal, depth: number) => {
		const past = goal.approaches.filter(isPastApproach);
		const hidden = past.length > MAX_PAST_APPROACHES ? past.length - 2 : 0;
		const open = folding.dropped.has(goal.id);
		if (hidden) {
			rows.push({ type: 'dropped', key: `${goal.id}/*dropped`, depth, parent: goal.id, goal: goal.id, count: hidden, open });
		}
		for (const approach of [...open ? past : past.slice(hidden), ...goal.approaches.filter(a => !isPastApproach(a))]) {
			const key = `${goal.id}/${approach.id}`;
			rows.push({ type: 'approach', key, depth, parent: goal.id, approach, ...slot(sessions.of(approach.lines).slice(0, 1)) });
			if (folding.expanded === key) {
				rows.push({ type: 'approachText', key: `${key}#text`, depth, parent: undefined, approach });
			}
		}
	};

	/** Goals under one parent; in the short tree those left out are one row where they were */
	const addAll = (kids: readonly IWorkMapNode[], depth: number, parent: string, inFolded = false) => {
		let others: IWorkMapNode[] = [];
		const addOthers = () => {
			if (others.length) {
				const goals: string[] = [];
				others.forEach(other => visitGoals(other, node => goals.push(node.goal.id)));
				const count = others.flatMap(leaves).filter(leaf => !left(leaf) && !named.has(leaf.goal.id)).length;
				if (count) {
					rows.push({ type: 'others', key: `${parent}/*others:${goals[0]}`, depth, parent, goals, count, branches: mine.size > 0 && parent === WORK_MAP_ROOT });
				}
				others = [];
			}
		};
		for (const kid of kids) {
			if (only && !inShort.has(kid.goal.id)) {
				others.push(kid);
			} else {
				addOthers();
				add(kid, depth, parent, inFolded);
			}
		}
		addOthers();
	};

	/** The short tree of the chat in front: the other branches, the other open sessions, then its goals, all together beside its card */
	const addSections = (cardInFront: string) => {
		const open = [...new Set([cardInFront, ...sessions.all, ...parents.keys()])].filter(isOpen);
		const cards = familyOf(cardInFront, parents).filter(isOpen);
		cards.forEach(card => placed.set(card, FRONT_SECTION));

		const homesOfOthers: { node: IWorkMapNode; branch: IWorkMapNode | undefined; cards: string[] }[] = [];
		const findHomes = (node: IWorkMapNode, branch?: IWorkMapNode) => {
			const here = open.filter(card => !cards.includes(card) && homeOf.get(card) === node.goal.id);
			if (here.length) {
				homesOfOthers.push({ node, branch, cards: underParents(here, parents) });
				named.add(node.goal.id);
			}
			ordered(node.kids).forEach(kid => findHomes(kid, node === tree ? undefined : branch ?? node));
		};
		findHomes(tree);

		const isMine = (node: IWorkMapNode): boolean => mine.has(node.goal.id) || node.kids.some(isMine);
		const branches = ordered(tree.kids).filter(kid => !left(kid));
		addAll(branches.filter(branch => !isMine(branch)), 1, WORK_MAP_ROOT);
		const treeRows = shareCards(rows.splice(0));
		rows.push(...treeRows);

		if (homesOfOthers.length) {
			rows.push({ type: 'section', section: 'others', key: '*open', depth: 1, parent: undefined, cards: [] });
		}
		for (const { node, branch, cards } of homesOfOthers) {
			const key = sessionRowKey(node.goal.id);
			cards.forEach(card => placed.set(card, key));
			rows.push({
				type: 'goal', key, depth: 1, parent: undefined, node, folded: false, approaches: [], approachesOpen: false, approach: undefined, counts: undefined,
				sessions: sessions.of(node.goal.lines), cards, elsewhere: [], more: 0, moreOpen: false, sharedWith: undefined,
				short: { section: 'others', branch, again: mine.has(node.goal.id) },
			});
		}

		rows.push({ type: 'section', section: 'front', key: FRONT_SECTION, depth: 1, parent: undefined, cards });
		for (const branch of branches.filter(isMine)) {
			front = { cards, branch };
			add(branch, 1, undefined);
		}
		front = undefined;
	};
	/** The row each card is at, where the sections decide that */
	const placed = new Map<string, string>();

	/** @param inFolded shown by a folded branch, for the open session at it or under it */
	const add = (node: IWorkMapNode, depth: number, parent: string | undefined, inFolded = false) => {
		const goal = node.goal;
		const isRoot = goal.id === WORK_MAP_ROOT;
		const folded = !front && (isFolded(node) || inFolded && node.kids.length > 0 && !folding.unfolded?.has(goal.id));
		const several = goal.approaches.length > 1;
		const approachesOpen = several && !folded && (folding.approaches.get(goal.id) ?? false);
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
			short: front && { section: 'front', branch: front.branch === node ? undefined : front.branch, again: false },
			...slot(isRoot ? [] : sessions.of(goal.lines), goal.id),
		});
		if (folding.expanded === goal.id) {
			rows.push({ type: 'goalText', key: `${goal.id}#text`, depth, parent: undefined, node, approach: mainApproach(goal) });
		}
		if (approachesOpen) {
			addApproaches(goal, depth + 1);
		}
		if (folded) {
			ordered(node.kids).filter(holdsShown).forEach(kid => add(kid, depth + 1, goal.id, true));
			return;
		}
		if (front) {
			addAll(ordered(node.kids), depth + 1, goal.id);
			return;
		}
		if (isRoot && mine.size) {
			addSections(only!.front!);
			return;
		}
		if (isRoot) {
			const finished = node.kids.filter(kid => kid.finished);
			const open = !(folding.folded.get(FINISHED_GOALS) ?? folding.level !== 'all');
			// The goal being read stays when it is finished meanwhile
			// So does one a running session is at: among the finished ones it would be at the top
			const read = finished.filter(kid => holdsEnd(kid) || !open && holdsExpanded(kid));
			const rest = finished.filter(kid => !read.includes(kid));
			if (rest.length && folding.level !== 'open') {
				rows.push({ type: 'finishedGoals', key: FINISHED_GOALS, depth: depth + 1, parent: goal.id, count: rest.length, open });
				addAll(ordered(rest).filter(kid => open || holdsShown(kid)), depth + 2, FINISHED_GOALS, !open);
			}
			addAll(ordered(node.kids.filter(kid => !kid.finished || read.includes(kid))), depth + 1, goal.id);
			return;
		}
		const kids = ordered(node.kids);
		const open = folding.level !== 'open' && folding.finished.has(goal.id);
		const finished = kids.filter(kid => kid.finished && !holdsEnd(kid) && (open || !holdsExpanded(kid) && !holdsShown(kid)));
		const group = !node.finished && (folding.level === 'open' || folding.level === 'goals' && finished.length > 1);
		if (group && folding.level !== 'open') {
			rows.push({ type: 'finished', key: `${goal.id}/*finished`, depth: depth + 1, parent: goal.id, goal: goal.id, count: finished.length, open });
			if (open) {
				addAll(finished, depth + 1, goal.id);
			}
		}
		addAll(kids.filter(kid => !group || !finished.includes(kid)), depth + 1, goal.id);
	};
	add(tree, 0, undefined);
	return linkRepeated(mine.size ? rows : shareCards(rows), homeOf, isOpen, placed);
}

/** Where a row is in the box around a big goal and all under it */
export interface IWorkMapBlockPlace {
	/** The boxes its mark is further in for: 1 below the root, 2 for a finished big goal, whose box is in a branch of its own */
	readonly inset: number;
	/** Undefined: in no box */
	readonly block: { readonly first: boolean; readonly last: boolean; /** The last row of the big goal itself, with others below it */ readonly headEnd: boolean } | undefined;
}

const isText = (row: WorkMapRow) => row.type === 'goalText' || row.type === 'approachText';

/** A row with others under it, which stays at the top of the view while those are read */
export interface IWorkMapHolder {
	readonly row: WorkMapRow;
	/** The holder it is under itself */
	readonly under: string | undefined;
	/** The last row under it, an open text included */
	readonly last: string;
}

/** The goals with rows under them, in order, without the project itself: all is under that. And by row, how many of them it is under. */
export function workMapHolders(rows: readonly WorkMapRow[]): { readonly holders: readonly IWorkMapHolder[]; readonly above: ReadonlyMap<string, number> } {
	const parents = new Set(rows.map(row => row.parent));
	const holders: { row: WorkMapRow; under: string | undefined; last: string }[] = [], above = new Map<string, number>();
	let open: typeof holders = [];
	for (const row of rows) {
		if (!isText(row)) {
			open = open.filter(holder => holder.row.depth < row.depth);
		}
		above.set(row.key, open.length);
		open.forEach(holder => holder.last = row.key);
		if ((row.type === 'goal' || row.type === 'finishedGoals') && row.key !== WORK_MAP_ROOT && parents.has(row.key)) {
			const holder = { row, under: open.at(-1)?.row.key, last: row.key };
			holders.push(holder);
			open = [...open, holder];
		}
	}
	return { holders, above };
}

/** The boxes, by row: each big goal with all that is under it */
export function workMapBlocks(rows: readonly WorkMapRow[]): Map<string, IWorkMapBlockPlace> {
	const places = new Map<string, IWorkMapBlockPlace>();
	let block: WorkMapRow[] = [], inFinished = false;
	const blocks: WorkMapRow[][] = [];
	for (const row of rows) {
		if (!isText(row) && row.depth <= 1) {
			inFinished = row.key === FINISHED_GOALS;
		}
		places.set(row.key, { inset: row.depth === 0 ? 0 : inFinished && row.key !== FINISHED_GOALS ? 2 : 1, block: undefined });
		if (row.type === 'goal' && (row.parent === WORK_MAP_ROOT || row.parent === FINISHED_GOALS || row.short?.section === 'front' && !row.short.branch)) {
			blocks.push(block = [row]);
		} else if (block.length && (isText(row) || row.depth > block[0].depth)) {
			block.push(row);
		} else {
			block = [];
		}
	}
	for (const block of blocks) {
		const headEnd = block[1]?.type === 'goalText' ? 1 : 0;
		block.forEach((row, i) => places.set(row.key, { ...places.get(row.key)!, block: { first: i === 0, last: i === block.length - 1, headEnd: i === headEnd && i < block.length - 1 } }));
	}
	return places;
}

/** The cells inside the boxes: each goal under a big one with its text and approaches, not the goals under it. By row, its goal. */
export function workMapCells(rows: readonly WorkMapRow[], blocks: ReadonlyMap<string, IWorkMapBlockPlace>): Map<string, { readonly goal: WorkMapRow; readonly first: boolean; readonly last: boolean }> {
	const cells = new Map<string, { goal: WorkMapRow; first: boolean; last: boolean }>();
	let goal: WorkMapRow | undefined, last: { last: boolean } | undefined;
	for (const row of rows) {
		const block = blocks.get(row.key)?.block;
		const first = row.type === 'goal' && !!block && !block.first;
		if (first) {
			goal = row;
		} else if (!block || row.type !== 'goalText' && row.type !== 'approachText' && row.type !== 'approach' && row.type !== 'dropped' || block.first) {
			goal = undefined;
		}
		if (goal) {
			if (!first && last) {
				last.last = false;
			}
			const cell = { goal, first, last: true };
			cells.set(row.key, cell);
			last = cell;
		}
	}
	return cells;
}

/** An open session has one card, where it belongs (else at the first row that has it); the other rows link to it */
function linkRepeated(rows: readonly WorkMapRow[], homeOf: ReadonlyMap<string, string>, isOpen: (card: string) => boolean, placed: ReadonlyMap<string, string>): WorkMapRow[] {
	const cardAt = new Map(placed);
	const slots = rows.filter(row => row.type === 'goal' || row.type === 'approach');
	for (const row of slots) {
		for (const card of row.cards.filter(isOpen)) {
			const home = homeOf.get(card);
			if (!cardAt.has(card) || home === row.key && !placed.has(card)) {
				cardAt.set(card, row.sharedWith ?? row.key);
			}
		}
	}
	return rows.map(row => {
		if (row.type !== 'goal' && row.type !== 'approach') {
			return row;
		}
		const elsewhere = row.cards.filter(isOpen).map(card => ({ card, row: cardAt.get(card)! })).filter(link => link.row !== (row.sharedWith ?? row.key));
		// The row above it has no card to share either
		return { ...row, elsewhere, sharedWith: elsewhere.length ? undefined : row.sharedWith };
	});
}

/**
 * The lanes of the lines that run up or down beside the cards, 0 the nearest to them. Each line has its
 * own. A line's level parts cross the lanes nearer than its own, so the order is the one with few crossings:
 * a short line inside the span of a long one is nearer.
 * @param links the heights of the level parts of each
 */
export function linkLanes(links: readonly (readonly number[])[]): number[] {
	const spans = links.map(ys => ({ top: Math.min(...ys), bottom: Math.max(...ys) }));
	/** Level parts of `outer` that cross `inner` where that one is nearer to the cards */
	const crossings = (inner: number, outer: number) => links[outer].filter(y => y > spans[inner].top && y < spans[inner].bottom).length;
	const lanes = new Map<number, number>();
	const left = new Set(links.keys());
	const cost = (i: number) => [...left].reduce((sum, other) => other === i ? sum : sum + crossings(i, other) - crossings(other, i), 0);
	const length = (i: number) => spans[i].bottom - spans[i].top;
	while (left.size) {
		const [next] = [...left].sort((a, b) => cost(a) - cost(b) || length(a) - length(b));
		lanes.set(next, lanes.size);
		left.delete(next);
	}
	return links.map((_, i) => lanes.get(i)!);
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
		label: state.conversations.get(id)?.title || state.conversations.get(id)?.prompt || untitled,
		state: 'ended',
		since: state.conversations.get(id)?.lastActivityAt ?? (Date.parse(last.get(id)?.at ?? '') || 0),
		activity: last.get(id)?.goal ?? '',
		subagents: [],
		history: [],
	})).sort((a, b) => b.since - a.since);
}

/** Of the closed conversations, those no journal line names: the tree has no place for them */
export function closedOffTheMap(state: IWorkMapState, closed: readonly IPageSessionRow[]): IPageSessionRow[] {
	const named = new Set(state.map.journal.map(line => line.sessionId));
	return closed.filter(row => !named.has(closedConversation(row.key)!));
}

export function isRecentlyClosed(row: IPageSessionRow, now: number): boolean {
	return now - row.since <= RECENTLY_CLOSED_MS;
}
