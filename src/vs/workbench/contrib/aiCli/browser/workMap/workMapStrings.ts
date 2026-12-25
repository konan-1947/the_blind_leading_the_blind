/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../../../nls.js';
import { IWorkMapApproach, WorkMapApproachStatus, WorkMapStatus } from '../../../../../platform/aiCli/common/workMap.js';
import { IWorkMapCounts, IWorkMapNode, WorkMapColumns, WorkMapDays, WorkMapLevel } from '../../common/workMapModel.js';

/** Every text of the work map view, in one place so that the wording is easy to change */

export const STATUS_WORD: Record<WorkMapStatus, string> = {
	needs_user: localize('aiCli.workMap.needsUser', "Needs your decision"),
	doing: localize('aiCli.workMap.doing', "In progress"),
	unchecked: localize('aiCli.workMap.unchecked', "Agent says done, not checked by you"),
	todo: localize('aiCli.workMap.todo', "Not started"),
	merged: localize('aiCli.workMap.merged', "Merged"),
	confirmed: localize('aiCli.workMap.confirmed', "Confirmed by you"),
	dropped: localize('aiCli.workMap.dropped', "Dropped"),
	unknown: localize('aiCli.workMap.unknown', "Unclassified"),
};

export const APPROACH_WORD: Record<WorkMapApproachStatus, string> = {
	chosen: localize('aiCli.workMap.chosen', "Chosen"),
	rejected: localize('aiCli.workMap.rejected', "Rejected by you"),
	agent_dropped: localize('aiCli.workMap.agentDropped', "Dropped by the agent, not decided by you"),
	replaced: localize('aiCli.workMap.replaced', "Was chosen, now replaced"),
	trying: localize('aiCli.workMap.trying', "Being tried"),
	idea: localize('aiCli.workMap.idea', "Not tried yet"),
};

export const LEVELS: readonly { readonly level: WorkMapLevel; readonly label: string; readonly title: string }[] = [
	{ level: 'goals', label: localize('aiCli.workMap.levelGoals', "Goals"), title: localize('aiCli.workMap.levelGoalsTitle', "Show only the main goals") },
	{ level: 'open', label: localize('aiCli.workMap.levelOpen', "Unfinished"), title: localize('aiCli.workMap.levelOpenTitle', "Show only unfinished work; finished work is under “All”") },
	{ level: 'all', label: localize('aiCli.workMap.levelAll', "All"), title: localize('aiCli.workMap.levelAllTitle', "Show all work and every approach tried") },
];

export const COLUMN_LABEL: Record<Exclude<WorkMapColumns, 'both'>, string> = {
	goals: localize('aiCli.workMap.goals', "Work"),
	sessions: localize('aiCli.workMap.sessions', "Sessions"),
};

export function columnTitle(column: Exclude<WorkMapColumns, 'both'>, columns: WorkMapColumns): string {
	return columns === column ? localize('aiCli.workMap.lastColumn', "At least one column has to stay visible")
		: columns === 'both' ? localize('aiCli.workMap.hideColumn', "Hide the {0} column", COLUMN_LABEL[column])
			: localize('aiCli.workMap.showColumn', "Show the {0} column", COLUMN_LABEL[column]);
}

export const TEXT = {
	title: localize('aiCli.workMap.title', "Project Progress"),
	more: localize('aiCli.workMap.more', "Filter by date, expand all approaches, legend"),
	newSession: localize('aiCli.workMap.newSession', "+ New session"),
	newSessionTitle: localize('aiCli.workMap.newSessionTitle', "Open a new Claude session"),
	finishedWithin: localize('aiCli.workMap.finishedWithin', "Finished within"),
	allApproaches: localize('aiCli.workMap.allApproaches', "Expand all approaches"),
	legend: localize('aiCli.workMap.legend', "Legend"),
	untitled: localize('aiCli.workMap.untitled', "(untitled)"),
	unsorted: localize('aiCli.workMap.unsorted', "Unsorted"),
	notOnTree: localize('aiCli.workMap.notOnTree', "Open chats with no work on the tree yet"),
	otherChats: localize('aiCli.workMap.otherChats', "Other chats"),
	otherChatsTitle: localize('aiCli.workMap.otherChatsTitle', "Closed chats that no work on the tree mentions"),
	chatAbove: localize('aiCli.workMap.chatAbove', "↑ Current chat"),
	chatBelow: localize('aiCli.workMap.chatBelow', "↓ Current chat"),
	chatOutOfSight: localize('aiCli.workMap.chatOutOfSight', "Scroll to the chat you are viewing"),
	openSessions: localize('aiCli.workMap.openSessions', "Open"),
	closedRecently: localize('aiCli.workMap.closedRecently', "Closed, last 7 days"),
	closedBefore: localize('aiCli.workMap.closedBefore', "Closed, older"),
	noSessions: localize('aiCli.workMap.noSessions', "No sessions yet. Click “+ New session” to start."),
	noFolder: localize('aiCli.workMap.noFolder', "No folder is open. Open your project folder to see its progress tree here."),
	loading: localize('aiCli.workMap.loading', "Reading the progress tree…"),
	notRead: localize('aiCli.workMap.notRead', "The progress tree could not be read. The app will try again when something changes. Sessions still work as usual."),
	noMap: localize('aiCli.workMap.noMap', "No progress tree yet. Just work with Claude as usual: the agent records the work and its results here, you do not have to enter anything."),
	allFinished: localize('aiCli.workMap.allFinished', "Nothing is unfinished. Click “All” to see the finished work."),
	fold: localize('aiCli.workMap.fold', "Collapse branch"),
	unfold: localize('aiCli.workMap.unfold', "Expand branch"),
	lessSessions: localize('aiCli.workMap.lessSessions', "▴ show less"),
	openSession: localize('aiCli.workMap.openSession', "● open"),
	shownSession: localize('aiCli.workMap.shownSession', "◀ viewing"),
	cannotOpen: localize('aiCli.workMap.cardCannotOpen', "Cannot be reopened here: the chat was deleted, or it belongs to another folder (worktree)."),
};

export const days = (count: WorkMapDays) => count ? localize('aiCli.workMap.days', "{0} days", count) : localize('aiCli.workMap.allDays', "All");
export const finishedGoals = (count: number) => localize('aiCli.workMap.finishedGoals', "Finished epics ({0})", count);
export const finishedCount = (count: number, open: boolean) => open ? localize('aiCli.workMap.hideFinished', "Hide finished ({0})", count) : localize('aiCli.workMap.finished', "{0} finished", count);
export const droppedCount = (count: number, open: boolean) => open ? localize('aiCli.workMap.hideDropped', "Hide dropped approaches") : localize('aiCli.workMap.droppedBefore', "Dropped approaches ({0})", count);
export const moreSessions = (count: number) => localize('aiCli.workMap.moreSessions', "▾ {0} more", count);
export const goToSession = (name: string) => localize('aiCli.workMap.goToSession', "Open this chat: {0}", name);
export const sessionCount = (count: number) => count === 1 ? localize('aiCli.workMap.oneSession', "1 session") : localize('aiCli.workMap.sessionCount', "{0} sessions", count);
export const openMainSession = (name: string) => localize('aiCli.workMap.openMainSession', "Open the main session of this work: {0}", name);
export const groupTitle = (title: string, count: number) => `${title} (${count})`;
export const approachNumber = (number: number) => localize('aiCli.workMap.approachNumber', "Approach {0}", number);
export const approachLegend = (status: WorkMapApproachStatus) => localize('aiCli.workMap.approachLegend', "Approach: {0}", APPROACH_WORD[status]);
export const approachesTitle = (open: boolean, approaches: readonly IWorkMapApproach[]) =>
	[open ? localize('aiCli.workMap.closeApproaches', "Collapse approaches") : localize('aiCli.workMap.openApproaches', "Expand approaches"), ...approaches.map(a => `${APPROACH_WORD[a.status]}: ${a.title}`)].join('\n');

export const doneOf = (counts: IWorkMapCounts) => localize('aiCli.workMap.doneOf', "{0}/{1} done", counts.done, counts.total);
export function countsTitle(counts: IWorkMapCounts): string {
	return [
		localize('aiCli.workMap.countsDone', "{0} of {1} done", counts.done, counts.total),
		...counts.needsUser ? [localize('aiCli.workMap.countsNeedsUser', "{0} waiting for your decision", counts.needsUser)] : [],
		...counts.open ? [localize('aiCli.workMap.countsOpen', "has an open session")] : [],
	].join(', ');
}

/** The line below a goal's title: "chosen: …" */
export function approachInShort(approach: IWorkMapApproach): string {
	const word = approach.status === 'chosen' ? localize('aiCli.workMap.chosenShort', "chosen") : approach.status === 'trying' ? localize('aiCli.workMap.tryingShort', "trying") : APPROACH_WORD[approach.status];
	return `${word}: ${approach.title}`;
}

/** Why the approach stands where it does; `nameOf` names what replaced it */
export function approachReason(approach: IWorkMapApproach, nameOf: (goalOrApproach: string) => string | undefined): string {
	const by = approach.replacedBy && nameOf(approach.replacedBy);
	return `${by ? localize('aiCli.workMap.replacedBy', "replaced by “{0}”. ", by) : ''}${approach.reason}`;
}

function approachLines(approach: IWorkMapApproach, reason: string): string[] {
	return [
		`${APPROACH_WORD[approach.status]}.${reason ? ` ${localize('aiCli.workMap.why', "Why: {0}", withStop(reason))}` : ''}`,
		...approach.quote ? [localize('aiCli.workMap.youSaid', "You said: “{0}”", approach.quote)] : [],
	];
}

const withStop = (text: string) => /[.!?…]$/.test(text) ? text : `${text}.`;

/** The open text of a goal, below its title */
export function goalText(node: IWorkMapNode, approach: IWorkMapApproach | undefined, reason: string): string {
	const note = node.goal.note;
	const lines = approach ? approachLines(approach, reason) : [];
	return [
		`${STATUS_WORD[node.status]}.${note ? ` ${note}` : ''}`,
		...approach ? [localize('aiCli.workMap.approachIs', "Approach “{0}”: {1}", approach.title, lines[0]), ...lines.slice(1)] : [],
	].join('\n');
}

export function approachText(approach: IWorkMapApproach, reason: string): string {
	return approachLines(approach, reason).join('\n');
}
