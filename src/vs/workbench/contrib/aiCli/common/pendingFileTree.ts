/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Pending files as a folder tree, as the extension's pending tree and Sessions rows drew them
 * (its views/pendingTree.ts and sessions/sessionRowsHtml.ts): folders first, then
 * files, each by name; with `compact`, a run of folders with one folder in each shows as one
 * `a/b/c` row.
 */

import { localize } from '../../../../nls.js';

export interface IPendingFolderNode<F> {
	readonly type: 'folder';
	/** Its path from the root (`a/b`), unique in the tree */
	readonly path: string;
	label: string;
	children: PendingTreeNode<F>[];
}

export interface IPendingFileNode<F> {
	readonly type: 'file';
	readonly name: string;
	readonly file: F;
}

export type PendingTreeNode<F> = IPendingFolderNode<F> | IPendingFileNode<F>;

const nameCollator = new Intl.Collator(undefined, { sensitivity: 'base' });

/** The tree's top level; `segmentsOf` gives a file's folders then its name */
export function pendingFileTree<F>(files: readonly F[], segmentsOf: (file: F) => readonly string[], compact: boolean): PendingTreeNode<F>[] {
	const root: IPendingFolderNode<F> = { type: 'folder', path: '', label: '', children: [] };
	const folders = new Map<string, IPendingFolderNode<F>>([['', root]]);
	for (const file of files) {
		const segments = segmentsOf(file);
		if (segments.length === 0) {
			continue;
		}
		let parent = root;
		let folderPath = '';
		for (const segment of segments.slice(0, -1)) {
			folderPath = folderPath ? `${folderPath}/${segment}` : segment;
			let folder = folders.get(folderPath);
			if (!folder) {
				folder = { type: 'folder', path: folderPath, label: segment, children: [] };
				parent.children.push(folder);
				folders.set(folderPath, folder);
			}
			parent = folder;
		}
		parent.children.push({ type: 'file', name: segments[segments.length - 1], file });
	}
	sortTree(root);
	if (compact) {
		for (const child of root.children) {
			if (child.type === 'folder') {
				compactFolder(child);
			}
		}
	}
	return root.children;
}

function sortTree<F>(folder: IPendingFolderNode<F>): void {
	folder.children.sort((left, right) => {
		if (left.type !== right.type) {
			return left.type === 'folder' ? -1 : 1;
		}
		return nameCollator.compare(left.type === 'folder' ? left.label : left.name, right.type === 'folder' ? right.label : right.name);
	});
	for (const child of folder.children) {
		if (child.type === 'folder') {
			sortTree(child);
		}
	}
}

function compactFolder<F>(folder: IPendingFolderNode<F>): void {
	for (const child of folder.children) {
		if (child.type === 'folder') {
			compactFolder(child);
		}
	}
	while (folder.children.length === 1 && folder.children[0].type === 'folder') {
		const only = folder.children[0];
		folder.label = `${folder.label}/${only.label}`;
		folder.children = only.children;
	}
}

/** The Sessions button's badge: how many sessions need the user, else how many finished unseen */
export function sessionsBadge(rows: readonly { readonly state: string }[]): { readonly needs: number; readonly unseen: number } {
	return {
		needs: rows.filter(row => row.state === 'needs').length,
		unseen: rows.filter(row => row.state === 'doneUnseen').length,
	};
}

/** The Sessions button's tooltip and accessible name, as the extension's (terminalHtml.ts) */
export function sessionsButtonLabel(needs: number, unseen: number): string {
	if (needs > 0) {
		return localize('aiCli.sessions.buttonNeeds', "Sessions: {0} need you", needs);
	}
	if (unseen > 0) {
		return localize('aiCli.sessions.buttonUnseen', "Sessions: {0} done, not seen", unseen);
	}
	return localize('aiCli.sessions.button', "Sessions");
}

/** The time in a state as the Sessions rows show it (`12s`, `5m`, `3h`, `2d`) */
export function ago(since: number, now: number): string {
	const s = Math.max(0, Math.round((now - since) / 1000));
	if (s < 60) {
		return `${s}s`;
	}
	const m = Math.round(s / 60);
	if (m < 60) {
		return `${m}m`;
	}
	const h = Math.round(m / 60);
	return h < 48 ? `${h}h` : `${Math.round(h / 24)}d`;
}

/** A Sessions row's tools list: the latest steps first, consecutive repeats folded (`×n`) */
export function toolSteps(history: readonly string[]): { text: string; n: number }[] {
	const out: { text: string; n: number }[] = [];
	for (const step of [...history].reverse()) {
		const last = out[out.length - 1];
		if (last && last.text === step) {
			last.n += 1;
		} else {
			out.push({ text: step, n: 1 });
		}
	}
	return out;
}
