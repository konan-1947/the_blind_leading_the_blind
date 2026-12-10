/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** A file's pending change counters */
export interface ISessionFileStats {
	readonly additions: number;
	readonly deletions: number;
}

export interface ISessionTreeNode<R, F> {
	readonly row: R;
	/** Pending files this session wrote */
	readonly files: readonly F[];
	readonly additions: number;
	readonly deletions: number;
	/** Its sub sessions, in their order */
	readonly children: readonly ISessionTreeNode<R, F>[];
}

/**
 * The Sessions view's tree: sub sessions under the session that started them whatever their
 * place in the tab strip (a sub session whose parent is not listed stays at the top), each with
 * the pending files it wrote and their totals.
 */
export function sessionTree<R extends { readonly key: string; readonly parentKey?: string }, F extends ISessionFileStats>(
	rows: readonly R[],
	filesOf: (key: string) => readonly F[],
): ISessionTreeNode<R, F>[] {
	const keys = new Set(rows.map(row => row.key));
	const children = new Map<string, R[]>();
	const top: R[] = [];
	for (const row of rows) {
		if (row.parentKey && row.parentKey !== row.key && keys.has(row.parentKey)) {
			const list = children.get(row.parentKey) ?? [];
			list.push(row);
			children.set(row.parentKey, list);
		} else {
			top.push(row);
		}
	}
	const seen = new Set<string>();
	const node = (row: R): ISessionTreeNode<R, F> => {
		seen.add(row.key);
		const files = filesOf(row.key);
		return {
			row,
			files,
			additions: files.reduce((sum, file) => sum + file.additions, 0),
			deletions: files.reduce((sum, file) => sum + file.deletions, 0),
			// A parent loop (a sub session of its own sub session) stops at the first repeat
			children: (children.get(row.key) ?? []).filter(child => !seen.has(child.key)).map(node),
		};
	};
	return top.map(node);
}
