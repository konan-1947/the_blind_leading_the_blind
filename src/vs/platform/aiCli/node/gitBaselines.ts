/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from 'child_process';
import { promises as fs } from 'fs';
import { Limiter } from '../../../base/common/async.js';
import * as path from '../../../base/common/path.js';
import { IProcessEnvironment } from '../../../base/common/platform.js';
import { generateUuid } from '../../../base/common/uuid.js';
import { IAiCliGitStatus } from '../common/aiCliHost.js';

const TIMEOUT_MS = 30_000;
const MAX_BUFFER = 64 * 1024 * 1024;
/** Nested repositories (submodules, untracked clones) followed below a folder */
const MAX_NESTED_REPOS = 64;

function git(env: IProcessEnvironment, cwd: string, args: string[], input?: string): Promise<string> {
	return new Promise((resolve, reject) => {
		const child = execFile('git', ['-C', cwd, ...args], { env, timeout: TIMEOUT_MS, maxBuffer: MAX_BUFFER, encoding: 'utf8' },
			(error, stdout) => error ? reject(error) : resolve(stdout));
		if (input !== undefined) {
			// git may exit before it read everything: its exit code tells
			child.stdin?.on('error', () => { });
			child.stdin?.end(input);
		}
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

/** Files read by one `git cat-file` */
const INDEX_BATCH_FILES = 100;
/** Requests that come this close together are read together (each changed file is asked for alone) */
const INDEX_COLLECT_MS = 10;
/** Single reads at once, where a batch failed */
const INDEX_FALLBACK_READS = 4;

interface IIndexRead {
	readonly env: IProcessEnvironment;
	readonly file: string;
	readonly done: (content: string | null) => void;
}

let indexReads: IIndexRead[] = [];
let readingIndex = false;

/**
 * The content each file has in the index of its repository, as git would check it out (eol and
 * smudge filters applied); null when the file is not in an index (untracked, unmerged, not in a
 * repository).
 *
 * Requests are collected and read by a few git processes one after another: a formatter that
 * rewrites thousands of files asks for each of them on its own.
 */
export function readGitIndex(env: IProcessEnvironment, files: readonly string[]): Promise<(string | null)[]> {
	const contents = files.map(file => new Promise<string | null>(done => indexReads.push({ env, file, done })));
	if (!readingIndex && indexReads.length) {
		readingIndex = true;
		setTimeout(() => void readQueuedIndex(), INDEX_COLLECT_MS);
	}
	return Promise.all(contents);
}

async function readQueuedIndex(): Promise<void> {
	try {
		while (indexReads.length) {
			const reads = indexReads;
			indexReads = [];
			for (const batch of await indexBatches(reads)) {
				await readIndexBatch(batch);
			}
		}
	} finally {
		readingIndex = false;
	}
}

interface IIndexBatch {
	readonly env: IProcessEnvironment;
	readonly root: string;
	readonly reads: { readonly rel: string; readonly read: IIndexRead }[];
}

/** The reads by repository, a limited number of files each; those outside a repository are answered */
async function indexBatches(reads: readonly IIndexRead[]): Promise<IIndexBatch[]> {
	const folders = new Map<string, Promise<{ readonly real: string; readonly root: string } | undefined>>();
	const open = new Map<IProcessEnvironment, Map<string, IIndexBatch>>();
	const batches: IIndexBatch[] = [];
	for (const read of reads) {
		const folder = path.dirname(read.file);
		let found = folders.get(folder);
		if (!found) {
			folders.set(folder, found = repositoryOf(folder));
		}
		const repo = await found;
		if (!repo) {
			read.done(null);
			continue;
		}
		let byRoot = open.get(read.env);
		if (!byRoot) {
			open.set(read.env, byRoot = new Map());
		}
		let batch = byRoot.get(repo.root);
		if (!batch || batch.reads.length >= INDEX_BATCH_FILES) {
			batches.push(batch = { env: read.env, root: repo.root, reads: [] });
			byRoot.set(repo.root, batch);
		}
		const rel = path.relative(repo.root, path.join(repo.real, path.basename(read.file)));
		batch.reads.push({ rel: path.sep === '/' ? rel : rel.split(path.sep).join('/'), read });
	}
	return batches;
}

/** The repository a folder is in: the nearest parent with a `.git` (a folder, or a worktree's file) */
async function repositoryOf(folder: string): Promise<{ readonly real: string; readonly root: string } | undefined> {
	let real: string;
	try {
		real = await fs.realpath(folder);
	} catch {
		return undefined;
	}
	for (let dir = real; ; dir = path.dirname(dir)) {
		try {
			await fs.stat(path.join(dir, '.git'));
			return { real, root: dir };
		} catch {
			// not here
		}
		if (path.dirname(dir) === dir) {
			return undefined;
		}
	}
}

async function readIndexBatch({ env, root, reads }: IIndexBatch): Promise<void> {
	let contents: Map<string, string>;
	try {
		contents = await catIndex(env, root, [...new Set(reads.map(({ rel }) => rel))]);
	} catch {
		// Too large together, or a filter failed for one of them: each on its own
		const limiter = new Limiter<void>(INDEX_FALLBACK_READS);
		await Promise.all(reads.map(({ rel, read }) => limiter.queue(async () => {
			try {
				read.done(await git(env, root, ['cat-file', '--filters', `:./${rel}`]));
			} catch {
				read.done(null);
			}
		})));
		limiter.dispose();
		return;
	}
	for (const { rel, read } of reads) {
		read.done(contents.get(rel) ?? null);
	}
}

/** The index content of paths of one repository, by path; those not in the index are left out */
async function catIndex(env: IProcessEnvironment, root: string, files: readonly string[]): Promise<Map<string, string>> {
	const contents = new Map<string, string>();
	// The blobs by path: `cat-file --batch` cannot take a path with spaces as an object name
	const blobs: { readonly file: string; readonly id: string }[] = [];
	for (const entry of (await git(env, root, ['--literal-pathspecs', 'ls-files', '--stage', '-z', '--', ...files])).split('\0')) {
		// <mode> <id> <stage>\t<path>; other stages: unmerged, mode 160000: a submodule
		const match = /^(\d+) ([0-9a-f]+) 0\t([^\n]+)$/.exec(entry);
		if (match && match[1] !== '160000') {
			blobs.push({ id: match[2], file: match[3] });
		}
	}
	if (!blobs.length) {
		return contents;
	}
	// The size git prints is that of the content before the filters, so it does not tell where the
	// content ends: after each file an object that does not exist is asked for, whose answer does.
	const end = `end-${generateUuid()}`;
	const out = await git(env, root, ['cat-file', '--batch', '--filters'], blobs.map(({ id, file }) => `${id} ${file}\n${end} ${file}\n`).join(''));
	const parts = out.split(`\n${end} missing\n`);
	if (parts.length !== blobs.length + 1) {
		throw new Error(`git cat-file answered ${parts.length - 1} of ${blobs.length} files`);
	}
	blobs.forEach(({ file, id }, i) => {
		const header = parts[i].indexOf('\n');
		if (header < 0 || !parts[i].startsWith(`${id} blob `)) {
			throw new Error(`git cat-file could not read ${file}`);
		}
		contents.set(file, parts[i].slice(header + 1));
	});
	return contents;
}
