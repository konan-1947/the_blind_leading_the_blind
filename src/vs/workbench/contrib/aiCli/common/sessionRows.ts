/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * The rows of the agent area's Sessions popup (the extension's `sessions/sessionRows.ts`); the
 * popup draws them as the extension's `renderSessionList` did (sessionsPopup.ts).
 */

/** A pending file's counters (the extension's `DiffPreviewMetadata`) */
export interface IPendingFileStats {
	readonly filePath: string;
	readonly additions: number;
	readonly deletions: number;
	readonly hunks: number;
}

/** A session as the monitor lists it */
export interface ISessionRowSource {
	readonly key: string;
	readonly tabId?: string;
	readonly kind: string;
	readonly label: string;
	readonly state: string;
	readonly since: number;
	readonly activity: string;
	readonly subagents: readonly string[];
	readonly history: readonly string[];
	readonly parentKey?: string;
}

/** A row of the menu (the extension's `SessionRow`) */
export interface IPageSessionRow {
	key: string;
	tabId?: string;
	kind: string;
	label: string;
	state: string;
	since: number;
	activity: string;
	subagents: string[];
	history: string[];
	parentKey?: string;
	/** Tabs this one waits for (their keys) */
	waitsFor?: string[];
	/** Titles of its running sub sessions */
	subSessions?: string[];
	/** Of these, the ones waiting for the user */
	subSessionsAsking?: string[];
	/** Line 3: the pending files the session wrote */
	files?: number;
	fileList?: IPendingFileStats[];
	additions?: number;
	deletions?: number;
}

/** The page's split layout (paneLayout.js) */
export type PageLayoutNode =
	| { readonly type: 'group'; readonly tabs: readonly string[] }
	| { readonly type: 'split'; readonly children: readonly PageLayoutNode[] };

function tabOrder(node: PageLayoutNode | undefined, out: string[] = []): string[] {
	if (!node) {
		return out;
	}
	if (node.type === 'group') {
		out.push(...node.tabs);
	} else {
		node.children.forEach(child => tabOrder(child, out));
	}
	return out;
}

/**
 * Sessions menu rows with line 3 filled in (pending files each session wrote), in tab-strip
 * order (the split layout's groups, left to right), sessions outside this window last.
 */
export function buildSessionRows(
	sessions: readonly ISessionRowSource[],
	sessionsOf: (filePath: string) => readonly string[],
	metadata: readonly IPendingFileStats[],
	layout: PageLayoutNode | undefined,
	/** Tabs waiting for others (Sessions list: "Wait for...") */
	waitsFor?: (tabId: string) => readonly string[],
): IPageSessionRow[] {
	const rows: IPageSessionRow[] = sessions.map(row => ({ ...row, subagents: [...row.subagents], history: [...row.history] }));
	const byKey = new Map<string, { files: number; additions: number; deletions: number; fileList: IPendingFileStats[] }>();
	for (const file of metadata) {
		for (const key of new Set(sessionsOf(file.filePath))) {
			const sum = byKey.get(key) ?? { files: 0, additions: 0, deletions: 0, fileList: [] };
			sum.files++;
			sum.additions += file.additions;
			sum.deletions += file.deletions;
			sum.fileList.push(file);
			byKey.set(key, sum);
		}
	}
	for (const row of rows) {
		Object.assign(row, byKey.get(row.key) ?? { files: 0, additions: 0, deletions: 0, fileList: [] });
		const waits = row.tabId && waitsFor ? waitsFor(row.tabId) : [];
		if (waits.length) {
			row.waitsFor = [...waits];
		}
	}
	const order = new Map(tabOrder(layout).map((id, i) => [id, i]));
	const pos = (row: IPageSessionRow): number => row.tabId !== undefined && order.has(row.tabId) ? order.get(row.tabId)! : Infinity;
	const sorted = rows
		.map((row, i) => ({ row, i }))
		.sort((a, b) => (pos(a.row) - pos(b.row)) || (a.i - b.i))
		.map(({ row }) => row);
	return nestSubSessions(sorted);
}

/**
 * Sub sessions right under their parent (in their own order), whatever their place in the tab
 * strip: the relation matters more than the position. A sub session whose parent is not listed
 * stays where it is, as a tab of its own. The parent gets the titles of the running ones.
 */
function nestSubSessions(rows: IPageSessionRow[]): IPageSessionRow[] {
	const keys = new Set(rows.map(row => row.key));
	const children = new Map<string, IPageSessionRow[]>();
	for (const row of rows) {
		if (row.parentKey && keys.has(row.parentKey)) {
			const list = children.get(row.parentKey) ?? [];
			list.push(row);
			children.set(row.parentKey, list);
		} else {
			row.parentKey = undefined;
		}
	}
	const out: IPageSessionRow[] = [];
	for (const row of rows) {
		if (row.parentKey) {
			continue;
		}
		out.push(row);
		const kids = children.get(row.key) ?? [];
		const names = (of: IPageSessionRow[]) => of.map(k => k.label.replace(/^\u21b3\s*/, ''));
		row.subSessions = names(kids.filter(k => k.state === 'working' || k.state === 'needs'));
		const asking = names(kids.filter(k => k.state === 'needs'));
		if (asking.length) {
			row.subSessionsAsking = asking;
		}
		out.push(...kids);
	}
	return out;
}
