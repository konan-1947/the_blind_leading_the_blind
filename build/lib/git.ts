/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import path from 'path';
import fs from 'fs';

/**
 * The git directory of a repository: `<repo>/.git`, or the one its `.git` file points to (a
 * worktree or a submodule: `gitdir: <path>`), and the common directory holding the refs
 * shared by worktrees (`<gitdir>/commondir`).
 */
function resolveGitDirs(repo: string): { gitDir: string; commonDir: string } {
	let gitDir = path.join(repo, '.git');
	try {
		if (fs.statSync(gitDir).isFile()) {
			const match = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(gitDir, 'utf8'));
			if (match) {
				gitDir = path.resolve(repo, match[1].trim());
			}
		}
	} catch (e) {
		// no .git: reading HEAD fails below
	}
	let commonDir = gitDir;
	try {
		commonDir = path.resolve(gitDir, fs.readFileSync(path.join(gitDir, 'commondir'), 'utf8').trim());
	} catch (e) {
		// not a worktree
	}
	return { gitDir, commonDir };
}

/**
 * Returns the sha1 commit version of a repository (or a worktree of one) or undefined in case of failure.
 */
export function getVersion(repo: string): string | undefined {
	const { gitDir, commonDir } = resolveGitDirs(repo);
	const headPath = path.join(gitDir, 'HEAD');
	let head: string;

	try {
		head = fs.readFileSync(headPath, 'utf8').trim();
	} catch (e) {
		return undefined;
	}

	if (/^[0-9a-f]{40}$/i.test(head)) {
		return head;
	}

	const refMatch = /^ref: (.*)$/.exec(head);

	if (!refMatch) {
		return undefined;
	}

	const ref = refMatch[1];
	// A worktree's own refs (HEAD-like ones) are in its git dir, branches in the common dir
	for (const dir of new Set([gitDir, commonDir])) {
		try {
			return fs.readFileSync(path.join(dir, ref), 'utf8').trim();
		} catch (e) {
			// noop
		}
	}

	const packedRefsPath = path.join(commonDir, 'packed-refs');
	let refsRaw: string;

	try {
		refsRaw = fs.readFileSync(packedRefsPath, 'utf8').trim();
	} catch (e) {
		return undefined;
	}

	const refsRegex = /^([0-9a-f]{40})\s+(.+)$/gm;
	let refsMatch: RegExpExecArray | null;
	const refs: { [ref: string]: string } = {};

	while (refsMatch = refsRegex.exec(refsRaw)) {
		refs[refsMatch[2]] = refsMatch[1];
	}

	return refs[ref];
}
