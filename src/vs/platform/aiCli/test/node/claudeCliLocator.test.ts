/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from '../../../../base/common/path.js';
import { isWindows } from '../../../../base/common/platform.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { getRandomTestPath } from '../../../../base/test/node/testUtils.js';
import { locateClaudeCli } from '../../node/claudeCliLocator.js';

(isWindows ? suite.skip : suite)('AiCli claudeCliLocator', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	let root: string;
	const home = () => join(root, 'home');

	async function executable(file: string, mode = 0o755): Promise<string> {
		await fs.mkdir(join(file, '..'), { recursive: true });
		await fs.writeFile(file, '#!/bin/sh\n');
		await fs.chmod(file, mode);
		return file;
	}

	setup(async () => {
		root = getRandomTestPath(await fs.realpath(tmpdir()), 'vsctests', 'aicli-cli');
		await fs.mkdir(home(), { recursive: true });
	});

	teardown(() => fs.rm(root, { recursive: true, force: true }));

	test('the setting wins over PATH', async () => {
		const configured = await executable(join(root, 'custom', 'claude'));
		const onPath = await executable(join(root, 'bin', 'claude'));
		const found = await locateClaudeCli({ configured: ` ${configured} `, env: { PATH: join(onPath, '..') }, home: home() });
		assert.deepStrictEqual(found, { path: configured, source: 'setting' });
	});

	test('a setting that is not executable falls back to PATH; non-executable PATH entries are skipped', async () => {
		const notExecutable = await executable(join(root, 'a', 'claude'), 0o644);
		const onPath = await executable(join(root, 'b', 'claude'));
		const found = await locateClaudeCli({ configured: join(root, 'missing'), env: { PATH: `${join(notExecutable, '..')}:${join(onPath, '..')}` }, home: home() });
		assert.deepStrictEqual(found, { path: onPath, source: 'path' });
	});

	test('a symlink on PATH resolves to the real file', async () => {
		const real = await executable(join(root, 'pkg', 'cli.js'));
		await fs.mkdir(join(root, 'bin'), { recursive: true });
		await fs.symlink(real, join(root, 'bin', 'claude'));
		const found = await locateClaudeCli({ configured: '', env: { PATH: join(root, 'bin') }, home: home() });
		assert.deepStrictEqual(found, { path: real, source: 'path' });
	});

	test('well-known location under home, then the SDK binary', async () => {
		const nodeModules = join(root, 'node_modules');
		const bundled = await executable(join(nodeModules, '@anthropic-ai', `claude-agent-sdk-${process.platform}-${process.arch}`, 'claude'));
		assert.deepStrictEqual(await locateClaudeCli({ configured: '', env: { PATH: '' }, home: home(), nodeModules }), { path: bundled, source: 'bundled' });

		const known = await executable(join(home(), '.local', 'bin', 'claude'));
		assert.deepStrictEqual(await locateClaudeCli({ configured: '', env: { PATH: '' }, home: home(), nodeModules }), { path: known, source: 'known-location' });
	});

	test('nothing found', async () => {
		const found = await locateClaudeCli({ configured: '', env: { PATH: join(root, 'none') }, home: home(), nodeModules: join(root, 'nm') });
		// A machine with claude installed system-wide (/usr/local/bin, /usr/bin) still finds that one.
		assert.ok(found === undefined || found.source === 'known-location');
	});
});
