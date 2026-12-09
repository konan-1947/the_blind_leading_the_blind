/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from 'child_process';
import * as path from '../../../base/common/path.js';
import { IProcessEnvironment, isLinux } from '../../../base/common/platform.js';
import { IAiCliCommittedFile } from '../common/aiCliHost.js';

const TIMEOUT_MS = 10_000;
const MAX_BUFFER = 64 * 1024 * 1024;

function git(env: IProcessEnvironment, cwd: string, args: string[]): Promise<string> {
	return new Promise((resolve, reject) => {
		execFile('git', ['-C', cwd, ...args], { env, timeout: TIMEOUT_MS, maxBuffer: MAX_BUFFER, encoding: 'utf8' },
			(error, stdout) => error ? reject(error) : resolve(stdout));
	});
}

/** Path key for comparing: case-insensitive file systems (macOS, Windows) ignore case. */
function key(file: string): string {
	const normalized = path.normalize(file);
	return isLinux ? normalized : normalized.toLowerCase();
}

/**
 * The files of `only` that commit `sha` (in the repository holding `folder`) changed, with their
 * content at that commit (null when the commit deleted the file). Throws when git fails.
 */
export async function readCommit(env: IProcessEnvironment, folder: string, sha: string, only: readonly string[]): Promise<IAiCliCommittedFile[]> {
	const root = (await git(env, folder, ['rev-parse', '--show-toplevel'])).trim();
	const out = await git(env, root, ['diff-tree', '--root', '--no-commit-id', '--name-only', '-r', '-z', sha]);
	const wanted = new Map(only.map(file => [key(file), file]));
	const changed = out.split('\0').filter(rel => rel.length > 0);
	const result: IAiCliCommittedFile[] = [];
	for (const rel of changed) {
		const file = wanted.get(key(path.join(root, rel)));
		if (file === undefined) {
			continue;
		}
		let content: string | null;
		try {
			content = await git(env, root, ['show', `${sha}:${rel}`]);
		} catch {
			content = null;
		}
		result.push({ path: file, content });
	}
	return result;
}
