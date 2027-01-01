/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * The work map: a tree of a project's goals, kept by the coding agents themselves through the
 * `workmap` MCP tools, so the user reads progress there instead of in the chats. Read-only for the user.
 */

/**
 * Where a goal stands. `merged` needs merged code, `confirmed` needs the user's own words. A question
 * (see `IWorkMapGoal.kind`) is only `doing` (being asked), `answered` (needs a conclusion) or `dropped`.
 */
export const WORK_MAP_STATUSES = ['todo', 'doing', 'needs_user', 'unchecked', 'merged', 'confirmed', 'answered', 'dropped', 'unknown'] as const;
export type WorkMapStatus = typeof WORK_MAP_STATUSES[number];

/**
 * Where an approach (one way to reach a goal) stands. `rejected` needs the user's own words;
 * `agent_dropped`: the agent gave it up and the user has not decided; `replaced`: was chosen, no longer.
 */
export const WORK_MAP_APPROACH_STATUSES = ['idea', 'trying', 'chosen', 'rejected', 'agent_dropped', 'replaced'] as const;
export type WorkMapApproachStatus = typeof WORK_MAP_APPROACH_STATUSES[number];

/** What came out of the work an agent reports. */
export const WORK_MAP_OUTCOMES = ['done', 'agent_says_done', 'unfinished', 'waiting_user', 'dropped'] as const;
export type WorkMapOutcome = typeof WORK_MAP_OUTCOMES[number];

export const WORK_MAP_OPS = ['add', 'attach', 'status', 'note', 'approach', 'reword'] as const;
export type WorkMapOpKind = typeof WORK_MAP_OPS[number];

/** The root goal (the project) and the place for work that fits no goal yet: always there. */
export const WORK_MAP_ROOT = 'root';
export const WORK_MAP_UNSORTED = 'unsorted';

export const WORK_MAP_NOTE_MAX_CHARS = 220;
export const WORK_MAP_TITLE_MAX_WORDS = 14;
/** Levels of goals under the root */
export const WORK_MAP_MAX_DEPTH = 3;

export interface IWorkMapEvidence {
	/** `user`: words the user wrote in this conversation; `git`: a PR number or a commit */
	readonly kind: 'user' | 'git';
	/** kind=user: verbatim */
	readonly quote?: string;
	/** kind=git: `#83` or a commit hash */
	readonly ref?: string;
}

/** What an agent did, with its evidence. Kept as one journal line. */
export interface IWorkMapWork {
	/** What the user wants at that moment, told in full: not the title of a goal of the tree */
	readonly goal: string;
	readonly result: string;
	readonly outcome: WorkMapOutcome;
	readonly evidence?: readonly IWorkMapEvidence[];
	/** What is still open, a short phrase for the user; empty when nothing is */
	readonly remaining: string;
	/** What the user changed their mind about, and why */
	readonly changedMind?: string;
}

/** One change of the tree, based on the work reported with it. */
export interface IWorkMapOp {
	readonly op: WorkMapOpKind;
	/** The goal, `lower-case-with-dashes` */
	readonly id: string;
	/** add: the parent goal */
	readonly parent?: string;
	/** add: something the user wants to know, not a problem to solve; its title is the question, its note the conclusion */
	readonly kind?: 'question';
	/** add, attach: the question this goal came from */
	readonly from?: string;
	/** attach: this conversation only splits the goal's work among sub sessions, so it may be at a big goal */
	readonly coordinating?: boolean;
	/** add: the goal's title; approach: the approach's name; reword: the new wording of either */
	readonly title?: string;
	readonly status?: WorkMapStatus;
	readonly note?: string;
	/** Needed for status=dropped and approachStatus=chosen/rejected/agent_dropped/replaced */
	readonly reason?: string;
	/** Marking done while `remaining` is not empty: the goal that holds it, or `skip: <why>` */
	readonly remainingGoal?: string;
	/** approach: its id within the goal */
	readonly approach?: string;
	readonly approachStatus?: WorkMapApproachStatus;
	/** approach: the user's words that decided it, verbatim */
	readonly quote?: string;
	/** approachStatus=replaced: `goal` or `goal/approach` */
	readonly replacedBy?: string;
}

export interface IWorkMapUpdate {
	readonly work: IWorkMapWork;
	readonly ops: readonly IWorkMapOp[];
}

/** What a sub session is started for: a goal of its own, so the user can follow it on the tree. */
export interface IWorkMapSubGoal {
	/** A new goal, or one that is there already */
	readonly id: string;
	readonly parent: string;
	readonly title: string;
	/** What the user wants from the sub session */
	readonly intent: string;
}

/** The conversation an update comes from. */
export interface IWorkMapSession {
	readonly sessionId: string;
	/** The CLI's transcript (.jsonl); quotes are looked up in it */
	readonly transcriptPath: string;
	/** A sub session: its first message was written by the parent agent, not by the user */
	readonly startedByAgent: boolean;
	/** ISO time of the work, when it was not done now: an old conversation recorded afterwards */
	readonly at?: string;
}

/** The tree as the UI reads it. */
export interface IWorkMapApproach {
	readonly id: string;
	readonly title: string;
	readonly status: WorkMapApproachStatus;
	readonly reason: string;
	readonly quote: string;
	readonly replacedBy: string;
	/** Journal lines */
	readonly lines: readonly number[];
}

export interface IWorkMapGoal {
	readonly id: string;
	readonly parent: string | undefined;
	readonly title: string;
	/** A question: `note` is its conclusion, '' before there is one. Nothing is under it. */
	readonly kind?: 'question';
	/** The question it came from */
	readonly from?: string;
	readonly status: WorkMapStatus;
	readonly note: string;
	readonly approaches: readonly IWorkMapApproach[];
	readonly lines: readonly number[];
	/** Those of `lines` at which an agent took it up, not only mentioned it; absent: none */
	readonly started?: readonly number[];
}

export interface IWorkMapLine extends IWorkMapWork {
	/** 1-based */
	readonly line: number;
	/** ISO time */
	readonly at: string;
	readonly sessionId: string;
}

export interface IWorkMapSnapshot {
	readonly goals: readonly IWorkMapGoal[];
	readonly journal: readonly IWorkMapLine[];
}

/** The part of the store the MCP server uses. Both throw an Error whose message the agent reads. */
export interface IWorkMapStore {
	/** The tree as text: all of it in short, or one goal in detail */
	view(goal?: string): Promise<string>;
	/** Checks everything first; writes all of it or nothing. Answers with what to look at next. */
	update(update: IWorkMapUpdate, session: IWorkMapSession): Promise<string>;
	snapshot(): Promise<IWorkMapSnapshot>;
}

/** What the transcript of a conversation says. */
export interface IWorkMapTranscript {
	readonly sessionId: string;
	readonly title?: string;
	/** The start of its first message, when it has no title */
	readonly prompt?: string;
	/** Epoch ms; undefined when there is no transcript (any more) */
	readonly startedAt?: number;
	readonly lastActivityAt?: number;
	/** The user's last message in it, as typed (the start of it), and when (epoch ms) */
	readonly lastSaid?: { readonly text: string; readonly at: number };
	/** A chat of the folder can resume it: Claude Code only looks in the folder's own transcripts */
	readonly canResume: boolean;
}

/** The work map of the project a folder belongs to. */
export interface IWorkMapOfFolder {
	readonly projectName: string;
	readonly map: IWorkMapSnapshot;
	/** The conversations of the journal and those asked for, then the folder's others in which something was said */
	readonly conversations: readonly IWorkMapTranscript[];
}
