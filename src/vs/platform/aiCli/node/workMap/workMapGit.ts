/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from 'child_process';

const TIMEOUT_MS = 10_000;
const MAX_BUFFER = 4 * 1024 * 1024;

export interface IWorkMapGitCheck {
	readonly found: boolean;
	/** In the main branch, here or on origin as last fetched */
	readonly merged: boolean;
	/** What was found, or why nothing was; the agent reads it */
	readonly description: string;
}

class GitUnavailableError extends Error { }

/** Whether a PR or a commit an agent names exists, and is in the main branch. Never fetches. */
export class WorkMapGit {

	constructor(private readonly repo: string) { }

	async check(ref: string): Promise<IWorkMapGitCheck> {
		try {
			return await this.doCheck(ref.trim());
		} catch (error) {
			if (error instanceof GitUnavailableError) {
				return missing(error.message);
			}
			throw error;
		}
	}

	private async doCheck(ref: string): Promise<IWorkMapGitCheck> {
		// Only digits or hex get to git, so a ref can never be taken for an option
		const pr = /^(?:PR\s*)?#?(\d{1,6})$/i.exec(ref)?.[1];
		if (!pr && !/^[0-9a-f]{7,40}$/i.test(ref)) {
			return missing(`"${ref}" is neither a PR number nor a commit hash`);
		}
		if (await this.git('rev-parse', '--git-dir') === undefined) {
			return missing('the project folder is not a git repository, so git evidence cannot be used');
		}
		const main = await this.mainBranch();
		if (!main) {
			return missing('the repository has no main branch');
		}
		if (pr) {
			// --grep also finds commits that only mention the PR in their body
			const pattern = `^Merge pull request #${pr} |\\(#${pr}\\)$`;
			const candidates = await this.git('log', ...main.refs, '--format=%h %cs%x09%s', '-E', `--grep=${pattern}`, '--');
			const commit = candidates?.split('\n').map(line => line.split('\t')).find(([, ...subject]) => new RegExp(pattern).test(subject.join('\t')))?.join(' ');
			return commit
				? { found: true, merged: true, description: commit }
				: missing(`PR #${pr} is not merged into ${main.name} as far as this clone knows (it may need a git fetch)`);
		}
		const commit = await this.git('log', '-1', '--format=%h %cs %s', ref, '--');
		if (!commit) {
			return missing(`there is no commit ${ref} in the repository`);
		}
		for (const branch of main.refs) {
			if (await this.git('merge-base', '--is-ancestor', ref, branch) !== undefined) {
				return { found: true, merged: true, description: commit };
			}
		}
		return { found: true, merged: false, description: commit };
	}

	/** Both the local branch and origin's: the local one is often behind. */
	private async mainBranch(): Promise<{ name: string; refs: string[] } | undefined> {
		const prefix = 'refs/remotes/origin/';
		const originHead = await this.git('symbolic-ref', '-q', `${prefix}HEAD`);
		const names = [...(originHead?.startsWith(prefix) ? [originHead.slice(prefix.length)] : []), 'main', 'master'];
		for (const name of names) {
			const refs: string[] = [];
			for (const ref of [`refs/heads/${name}`, `${prefix}${name}`]) {
				if (await this.git('rev-parse', '--verify', '-q', ref) !== undefined) {
					refs.push(ref);
				}
			}
			if (refs.length) {
				return { name, refs };
			}
		}
		return undefined;
	}

	/** The output, or undefined when git answers with an error code. */
	private git(...args: string[]): Promise<string | undefined> {
		return new Promise((resolve, reject) => {
			// A partial clone would otherwise fetch missing commits
			const env = { ...process.env, GIT_NO_LAZY_FETCH: '1' };
			execFile('git', ['-C', this.repo, ...args], { env, timeout: TIMEOUT_MS, maxBuffer: MAX_BUFFER, encoding: 'utf8' }, (error, stdout) => {
				if (!error) {
					resolve(stdout.trim());
				} else if (typeof error.code === 'number') {
					resolve(undefined);
				} else {
					reject(new GitUnavailableError(error.killed ? 'git did not answer in time' : `git could not be run (${error.code ?? error.signal})`));
				}
			});
		});
	}
}

function missing(description: string): IWorkMapGitCheck {
	return { found: false, merged: false, description };
}
