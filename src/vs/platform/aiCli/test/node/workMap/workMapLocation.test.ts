/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { execFileSync } from 'child_process';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { basename, join } from '../../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { getRandomTestPath } from '../../../../../base/test/node/testUtils.js';
import { resolveWorkMapLocation, workMapOpener, workMapsRoot } from '../../../node/workMap/workMapLocation.js';

suite('AiCli work map location', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	let tmp: string;
	let root: string;
	const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { stdio: 'pipe' });
	const locate = (folder: string) => resolveWorkMapLocation(folder, process.env, root);
	const makeRepo = async (dir: string) => {
		await fs.mkdir(join(dir, 'src', 'deep'), { recursive: true });
		git(dir, 'init', '-q');
		git(dir, 'commit', '-q', '--allow-empty', '-m', 'first');
	};

	setup(async () => {
		tmp = getRandomTestPath(await fs.realpath(tmpdir()), 'vsctests', 'aicli-workmap');
		root = join(tmp, 'maps');
		await fs.mkdir(tmp, { recursive: true });
	});
	teardown(() => fs.rm(tmp, { recursive: true, force: true }));

	test('worktrees, subfolders and links of a repository share its tree', async () => {
		const main = join(tmp, 'my app');
		await makeRepo(main);
		git(main, 'worktree', 'add', '-q', join(tmp, 'wt'), '-b', 'other');
		await fs.symlink(main, join(tmp, 'link'));

		const location = await locate(main);
		assert.strictEqual(location.projectName, 'my app');
		assert.strictEqual(location.repo, main);
		assert.match(location.dir.slice(root.length + 1), /^my-app-[0-9a-f]{10}$/);
		for (const folder of [join(main, 'src', 'deep'), join(tmp, 'wt'), join(tmp, 'link')]) {
			assert.deepStrictEqual(await locate(folder), location, folder);
		}
	});

	test('a folder without git has its own tree, and so has each project of the same name', async () => {
		const one = join(tmp, 'a', 'app');
		const two = join(tmp, 'b', 'app');
		await makeRepo(one);
		await fs.mkdir(join(two, 'sub'), { recursive: true });

		const [first, second, sub] = await Promise.all([one, two, join(two, 'sub')].map(locate));
		assert.deepStrictEqual([first.projectName, second.projectName, sub.projectName], ['app', 'app', 'sub']);
		assert.strictEqual(second.repo, two);
		assert.strictEqual(new Set([first.dir, second.dir, sub.dir]).size, 3);
	});

	test('a project keeps its tree when git init is run in it later', async () => {
		const folder = join(tmp, 'late');
		await fs.mkdir(folder);
		const before = await locate(folder);
		await makeRepo(folder);
		assert.deepStrictEqual(await locate(folder), before);
	});

	test('an open chat follows its project into a new repository, and keeps its tree when its folder is removed', async () => {
		const folder = join(tmp, 'project');
		const sub = join(folder, 'src');
		await fs.mkdir(sub, { recursive: true });
		const open = workMapOpener(sub, process.env, root);
		const first = await open();
		assert.strictEqual(await open(), first);
		await makeRepo(folder);
		const second = await open();
		assert.notStrictEqual(second, first);
		assert.match(await second.view(), /^- project /);
		await fs.rm(sub, { recursive: true });
		assert.strictEqual(await open(), second);
	});

	test('a bare repository gives the project its name', async () => {
		await makeRepo(join(tmp, 'src'));
		git(tmp, 'clone', '-q', '--bare', join(tmp, 'src'), join(tmp, 'tool.git'));
		assert.strictEqual((await locate(join(tmp, 'tool.git'))).projectName, 'tool');
	});

	test('trees are kept in the app\'s data folder', () => {
		assert.strictEqual(basename(workMapsRoot()), 'workMaps');
		assert.match(workMapsRoot(), /[\\/]\.tbltb(-dev)?[\\/]workMaps$/);
	});
});
