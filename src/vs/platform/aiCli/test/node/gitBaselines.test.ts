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
import { gitStatus, readGitIndex } from '../../node/gitBaselines.js';

suite('AiCli gitBaselines', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	let root: string;

	function git(cwd: string, ...args: string[]): string {
		return execFileSync('git', ['-C', cwd, ...args], {
			encoding: 'utf8',
			env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' },
		});
	}

	setup(async () => {
		// git reports real paths
		root = getRandomTestPath(await fs.realpath(tmpdir()), 'vsctests', 'aicli-gitbase');
		await fs.mkdir(join(root, 'src'), { recursive: true });
		git(root, 'init', '-q');
		await fs.writeFile(join(root, 'a.ts'), 'a1\n');
		await fs.writeFile(join(root, 'src', 'b.ts'), 'b1\n');
		await fs.writeFile(join(root, 'gone.ts'), 'g\n');
		git(root, 'add', '.');
		git(root, 'commit', '-q', '-m', 'initial');
	});

	teardown(() => fs.rm(root, { recursive: true, force: true }));

	test('status: changed, untracked (also in an untracked repository) and deleted files; nothing for a clean one', async () => {
		await fs.writeFile(join(root, 'a.ts'), 'a2\n');
		await fs.writeFile(join(root, 'src', 'new.ts'), 'n\n');
		await fs.rm(join(root, 'gone.ts'));
		const nested = join(root, 'nested');
		await fs.mkdir(nested);
		git(nested, 'init', '-q');
		await fs.writeFile(join(nested, 'x.ts'), 'x\n');

		const status = await gitStatus(process.env, join(root, 'src'));
		assert.ok(status);
		assert.strictEqual(status.root, root);
		assert.deepStrictEqual([...status.changed].sort(), [join(root, 'a.ts'), join(root, 'src', 'new.ts'), join(nested, 'x.ts')].sort());
		assert.deepStrictEqual(status.deleted, [join(root, 'gone.ts')]);
	});

	test('status: undefined outside a repository', async () => {
		const outside = getRandomTestPath(tmpdir(), 'vsctests', 'aicli-nogit');
		await fs.mkdir(outside, { recursive: true });
		try {
			assert.strictEqual(await gitStatus({ ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() }, outside), undefined);
		} finally {
			await fs.rm(outside, { recursive: true, force: true });
		}
	});

	test('index content, also of a file changed on disk; null for an untracked one', async () => {
		await fs.writeFile(join(root, 'src', 'b.ts'), 'b2\n');
		await fs.writeFile(join(root, 'untracked.ts'), 'u\n');
		assert.deepStrictEqual(await readGitIndex(process.env, [join(root, 'src', 'b.ts'), join(root, 'untracked.ts'), join(root, 'a.ts')]), ['b1\n', null, 'a1\n']);
	});
});
