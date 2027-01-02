/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IPageSessionRow } from './sessionRows.js';

/** Which session cards of the work map stand out, and which fold to one line */

/**
 * The state as the map shows it. No tab of this window shows a session that runs outside it, so a turn
 * it finished would count as not seen until its next one: it is told when it happens, not for hours.
 */
export function shownState(row: Pick<IPageSessionRow, 'kind' | 'state'>): string {
	return row.kind === 'external' && row.state === 'doneUnseen' ? 'idle' : row.state;
}

/** It is up to the user: the session asks, or finished and was not looked at yet */
export function isWaitingForUser(row: Pick<IPageSessionRow, 'kind' | 'state'>): boolean {
	const state = shownState(row);
	return state === 'needs' || state === 'doneUnseen';
}

/**
 * Nothing is left to do with the session: all it worked on is finished, and the user has seen its last turn.
 * @param goals whether each goal of the session on the map is finished; without any nothing is known of its work
 * @param inFront its chat is the one in view
 */
export function isFoldedCard(row: Pick<IPageSessionRow, 'state' | 'waitsFor' | 'subSessions'>, goals: readonly boolean[], inFront: boolean): boolean {
	return !inFront && goals.length > 0 && goals.every(finished => finished)
		&& (row.state === 'idle' || row.state === 'ended') && !row.waitsFor?.length && !row.subSessions?.length;
}
