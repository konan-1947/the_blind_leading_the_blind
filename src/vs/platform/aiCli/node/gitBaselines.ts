/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from 'child_process';
import { promises as fs } from 'fs';
import * as path from '../../../base/common/path.js';
import { IProcessEnvironment } from '../../../base/common/platform.js';
import { IAiCliGitStatus } from '../common/aiCliHost.js';

const TIMEOUT_MS = 30_000;
const MAX_BUFFER = 64 * 1024 * 1024;
/** Nested repositories (submodules, untracked clones) followed below a folder */
const MAX_NESTED_REPOS = 64;

function git(env: IProcessEnvironment, cwd: string, args: string[]): Promise<string> {
	return new Promise((resolve, reject) => {
		execFile('git', ['-C', cwd, ...args], { env, timeout: TIMEOUT_MS, maxBuffer: MAX_BUFFER, encoding: 'utf8' },
			(error, stdout) => error ? reject(error) : resolve(stdout));
	});
}

async function isDirectory(file: string): Promise<boolean> {
	try {
		return (await fs.stat(file)).isDirectory();
	} catch {
		return false;
	}
}

/**
 * The files of the repository holding `folder` (and of the repositories nested in it) whose
 * working tree content differs from their index: modified, untracked (not ignored) and deleted
 * ones. Every other tracked file has its index content on disk, which `readGitIndex` gives.
 * Undefined when `folder` is not in a git repository or git cannot run.
 */
export async function gitStatus(env: IProcessEnvironment, folder: string): Promise<IAiCliGitStatus | undefined> {
	let root: string;
	try {
		root = path.normalize((await git(env, folder, ['rev-parse', '--show-toplevel'])).trim());
	} catch {
		return undefined;
	}
	const changed: string[] = [];
	const deleted: string[] = [];
	const repos = [root];
	for (let i = 0; i < repos.length && i < MAX_NESTED_REPOS; i++) {
		const repo = repos[i];
		let out: string;
		try {
			out = await git(env, repo, ['status', '--porcelain=v1', '-z', '-uall', '--no-renames', '--ignore-submodules=none']);
		} catch {
			if (i === 0) {
				return undefined;
			}
			continue; // a broken nested repository: its files are only as good as a read on first write
		}
		for (const entry of out.split('\0')) {
			if (entry.length < 4) {
				continue;
			}
			const xy = entry.slice(0, 2);
			const rel = entry.slice(3);
			const file = path.join(repo, rel);
			if (rel.endsWith('/') || await isDirectory(file)) {
				// An untracked repository or a submodule with changes: its own status lists its files
				repos.push(path.normalize(file));
				continue;
			}
			if (xy[1] === 'D' || (xy[0] === 'D' && xy[1] === ' ')) {
				deleted.push(file);
			} else {
				changed.push(file);
			}
		}
	}
	return { root, changed, deleted };
}

/**
 * The content each file has in the index of its repository, as git would check it out (eol and
 * smudge filters applied); null when the file is not in an index (untracked, unmerged, not in a
 * repository).
 */
export async function readGitIndex(env: IProcessEnvironment, files: readonly string[]): Promise<(string | null)[]> {
	return Promise.all(files.map(async file => {
		try {
			return await git(env, path.dirname(file), ['cat-file', '--filters', `:./${path.basename(file)}`]);
		} catch {
			return null;
		}
	}));
}
