/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { execFileSync } from 'child_process';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from '../../../../base/common/path.js';
import { isWindows } from '../../../../base/common/platform.js';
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

	(isWindows ? test.skip : test)('index content of many files asked for one by one: few git processes, contents and filters kept apart', async () => {
		const names = Array.from({ length: 250 }, (_, i) => `src/f ${i}.ts`);
		await Promise.all(names.map((name, i) => fs.writeFile(join(root, name), i % 3 ? `é ${i}\n\nend` : '')));
		await fs.writeFile(join(root, '.gitattributes'), '*.txt text eol=crlf\n');
		await fs.writeFile(join(root, 'crlf.txt'), 'one\r\ntwo\r\n');
		git(root, 'add', '.');

		// Counts the processes: a `git` before the real one in PATH
		const bin = join(root, '.git', 'bin');
		const log = join(root, '.git', 'calls');
		const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
		await fs.mkdir(bin);
		await fs.writeFile(join(bin, 'git'), `#!/bin/sh\necho x >> '${log}'\nexec '${real}' "$@"\n`, { mode: 0o755 });
		const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };

		const [contents, [crlf, untracked]] = await Promise.all([
			Promise.all(names.map(name => readGitIndex(env, [join(root, name)]))),
			readGitIndex(env, [join(root, 'crlf.txt'), join(root, 'not there.ts')]),
		]);
		assert.deepStrictEqual(contents.map(([content]) => content), names.map((_, i) => i % 3 ? `é ${i}\n\nend` : ''));
		assert.strictEqual(crlf, 'one\r\ntwo\r\n');
		assert.strictEqual(untracked, null);
		assert.strictEqual((await fs.readFile(log, 'utf8')).trim().split('\n').length, 6);
	});

	(isWindows ? test.skip : test)('index content: a filter that fails for one file does not lose the others', async () => {
		git(root, 'config', 'filter.bad.smudge', 'false');
		git(root, 'config', 'filter.bad.required', 'true');
		await fs.writeFile(join(root, 'x.bad'), 'x\n');
		git(root, 'add', '.');
		await fs.writeFile(join(root, '.gitattributes'), '*.bad filter=bad\n');
		assert.deepStrictEqual(await readGitIndex(process.env, [join(root, 'a.ts'), join(root, 'x.bad'), join(root, 'src', 'b.ts')]), ['a1\n', null, 'b1\n']);
	});

	(isWindows ? test.skip : test)('index content in a repository inside another, a worktree, and through a linked folder', async () => {
		const nested = join(root, 'nested');
		await fs.mkdir(nested);
		git(nested, 'init', '-q');
		await fs.writeFile(join(nested, 'x.ts'), 'x1\n');
		git(nested, 'add', '.');
		git(root, 'worktree', 'add', '-q', join(root, 'tree'));
		await fs.symlink(join(root, 'src'), join(nested, 'link'));
		assert.deepStrictEqual(await readGitIndex(process.env, [join(nested, 'x.ts'), join(root, 'tree', 'src', 'b.ts'), join(nested, 'link', 'b.ts'), join(root, 'nowhere', 'b.ts')]), ['x1\n', 'b1\n', 'b1\n', null]);
	});
});
