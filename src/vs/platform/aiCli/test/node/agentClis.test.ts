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
import { AiCliHost } from '../../node/aiCliHost.js';

(isWindows ? suite.skip : suite)('AiCli agent CLIs', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	let root: string;
	// setEnvironment also writes process.env (the Claude UI backend reads it)
	const saved = { ...process.env };

	setup(async () => {
		root = getRandomTestPath(await fs.realpath(tmpdir()), 'vsctests', 'aicli-agents');
		await fs.mkdir(root, { recursive: true });
	});

	teardown(async () => {
		for (const key of Object.keys(process.env)) {
			if (saved[key] === undefined) {
				delete process.env[key];
			}
		}
		Object.assign(process.env, saved);
		await fs.rm(root, { recursive: true, force: true });
	});

	test('finds the CLIs on the PATH of the environment set', async () => {
		for (const name of ['claude', 'codex']) {
			await fs.writeFile(join(root, name), '#!/bin/sh\n');
			await fs.chmod(join(root, name), 0o755);
		}
		const host = store.add(new AiCliHost());
		await host.setEnvironment({ PATH: root });
		assert.deepStrictEqual(await host.findAgentClis(), [
			{ id: 'claude', path: join(root, 'claude') },
			{ id: 'codex', path: join(root, 'codex') },
		]);
	});
});
