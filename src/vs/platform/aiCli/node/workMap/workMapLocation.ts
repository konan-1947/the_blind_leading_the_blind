/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from 'child_process';
import { createHash } from 'crypto';
import { promises as fs } from 'fs';
import { homedir } from 'os';
import * as path from '../../../../base/common/path.js';
import { IProcessEnvironment } from '../../../../base/common/platform.js';
import product from '../../../product/common/product.js';
import { WorkMapStore } from './workMapStore.js';

export interface IWorkMapLocation {
	/** Where the tree is kept (may not exist yet) */
	readonly dir: string;
	/** Folder to run git in */
	readonly repo: string;
	readonly projectName: string;
}

/** All projects' trees: outside the repositories, as a tree quotes the user. Dev builds have their own (`-dev`). */
export function workMapsRoot(): string {
	return path.join(homedir(), product.dataFolderName, 'workMaps');
}

/**
 * The tree of the project `folder` belongs to. All worktrees and subfolders of one repository
 * share a tree (they share git's common dir); a folder without git has its own, which it keeps after `git init`.
 */
export async function resolveWorkMapLocation(folder: string, env: IProcessEnvironment, root = workMapsRoot()): Promise<IWorkMapLocation> {
	const real = await fs.realpath(folder);
	const commonDir = await gitCommonDir(real, env);
	let repo = real;
	let key = real;
	let projectName = path.basename(real);
	if (commonDir) {
		const name = path.basename(commonDir);
		if (name === '.git') {
			// The main checkout, which outlives a chat's worktree
			repo = key = path.dirname(commonDir);
			projectName = path.basename(repo);
		} else {
			key = commonDir;
			// A bare repository (`app.git`, `app/.bare`) or a submodule (`.git/modules/lib`)
			projectName = name.startsWith('.') ? path.basename(path.dirname(commonDir)) : name.replace(/\.git$/, '');
		}
	}
	projectName = projectName || 'project';
	const readable = projectName.replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[.-]+/, '').slice(0, 40) || 'project';
	const hash = createHash('sha256').update(key).digest('hex').slice(0, 10);
	return { dir: path.join(root, `${readable}-${hash}`), repo, projectName };
}

/**
 * Gives the store of the project `folder` belongs to. Looked up at each call: after a `git init`
 * an open chat must use the same tree as a new one.
 */
export function workMapOpener(folder: string, env: IProcessEnvironment, root = workMapsRoot()): () => Promise<WorkMapStore> {
	let opened: { readonly dir: string; readonly store: WorkMapStore } | undefined;
	return async () => {
		try {
			const { dir, repo, projectName } = await resolveWorkMapLocation(folder, env, root);
			if (opened?.dir !== dir) {
				// Owner only: the trees quote the user
				await fs.mkdir(root, { recursive: true, mode: 0o700 });
				opened = { dir, store: new WorkMapStore(dir, repo, projectName) };
			}
		} catch (error) {
			if (!opened) {
				throw error;
			}
			// The folder is gone, e.g. the chat's worktree was removed after the merge
		}
		return opened.store;
	};
}

function gitCommonDir(folder: string, env: IProcessEnvironment): Promise<string | undefined> {
	return new Promise((resolve, reject) => {
		execFile('git', ['-C', folder, 'rev-parse', '--git-common-dir'], { env, timeout: 10_000, encoding: 'utf8' }, (error, stdout) => {
			if (!error) {
				// Relative to `folder` in the main checkout
				fs.realpath(path.resolve(folder, stdout.replace(/\r?\n$/, ''))).then(resolve, reject);
			} else if (error.code === 128 || error.code === 'ENOENT') {
				resolve(undefined); // not a repository, or no git
			} else {
				reject(error); // e.g. timed out: a guess here would start a second tree
			}
		});
	});
}
