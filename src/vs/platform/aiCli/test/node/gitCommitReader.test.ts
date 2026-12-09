/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { execFileSync } from 'child_process';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from '../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { getRandomTestPath } from '../../../../base/test/node/testUtils.js';
import { readCommit } from '../../node/gitCommitReader.js';

suite('AiCli gitCommitReader', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	let root: string;

	function git(...args: string[]): string {
		return execFileSync('git', ['-C', root, ...args], {
			encoding: 'utf8',
			env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' },
		});
	}

	setup(async () => {
		root = getRandomTestPath(tmpdir(), 'vsctests', 'aicli-git');
		await fs.mkdir(join(root, 'src'), { recursive: true });
		git('init', '-q');
		await fs.writeFile(join(root, 'a.ts'), 'a1\n');
		await fs.writeFile(join(root, 'src', 'b.ts'), 'b1\n');
		git('add', '.');
		git('commit', '-q', '-m', 'initial');
	});

	teardown(() => fs.rm(root, { recursive: true, force: true }));

	test('the initial commit: content of the asked files only', async () => {
		const sha = git('rev-parse', 'HEAD').trim();
		const files = await readCommit(process.env, join(root, 'src'), sha, [join(root, 'a.ts')]);
		assert.deepStrictEqual(files, [{ path: join(root, 'a.ts'), content: 'a1\n' }]);
	});

	test('a later commit: changed and deleted files, unchanged ones left out', async () => {
		await fs.writeFile(join(root, 'a.ts'), 'a2\n');
		git('rm', '-q', 'src/b.ts');
		git('commit', '-q', '-am', 'change');
		const sha = git('rev-parse', 'HEAD').trim();
		await fs.writeFile(join(root, 'c.ts'), 'c\n');
		const files = await readCommit(process.env, root, sha, [join(root, 'a.ts'), join(root, 'src', 'b.ts'), join(root, 'c.ts')]);
		assert.deepStrictEqual(files.sort((x, y) => x.path.localeCompare(y.path)), [
			{ path: join(root, 'a.ts'), content: 'a2\n' },
			{ path: join(root, 'src', 'b.ts'), content: null },
		]);
	});

	test('not a repository: rejects', async () => {
		await assert.rejects(readCommit(process.env, tmpdir(), 'HEAD', []));
	});
});
