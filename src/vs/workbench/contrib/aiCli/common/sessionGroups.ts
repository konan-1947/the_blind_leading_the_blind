/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { SessionKey, UNKNOWN_SESSION } from './attributionLedger.js';

export interface ISessionGroup<T> {
	readonly key: SessionKey;
	readonly label: string;
	readonly items: T[];
}

/**
 * Pending files grouped by the session that wrote them (Agent mode "Watch"),
 * in the order of `sessions`, with the files no known session wrote last under
 * `unknownLabel`. A file several sessions wrote is in each of their groups.
 * Groups without files are left out. A session without a label has an empty name (as the extension).
 */
export function groupBySession<T>(
	items: readonly T[],
	sessionsOf: (item: T) => readonly SessionKey[],
	sessions: readonly { readonly key: SessionKey; readonly label?: string }[],
	unknownLabel: string,
): ISessionGroup<T>[] {
	const groups = new Map<SessionKey, ISessionGroup<T>>();
	for (const session of sessions) {
		if (session.key !== UNKNOWN_SESSION && !groups.has(session.key)) {
			groups.set(session.key, { key: session.key, label: session.label ?? '', items: [] });
		}
	}
	const unknown: ISessionGroup<T> = { key: UNKNOWN_SESSION, label: unknownLabel, items: [] };
	for (const item of items) {
		let placed = false;
		for (const key of new Set(sessionsOf(item))) {
			const group = groups.get(key);
			if (group) {
				group.items.push(item);
				placed = true;
			}
		}
		if (!placed) {
			unknown.items.push(item);
		}
	}
	return [...groups.values(), unknown].filter(group => group.items.length > 0);
}
