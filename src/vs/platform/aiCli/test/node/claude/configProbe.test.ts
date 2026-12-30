/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from '../../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { getRandomTestPath } from '../../../../../base/test/node/testUtils.js';
import { ConfigProbe } from '../../../node/claude/services/claude/configProbe.js';

suite('AiCli Claude config probe', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('asks once until a file, the folder or the time changes, or it is told to forget', async () => {
		const root = getRandomTestPath(await fs.realpath(tmpdir()), 'vsctests', 'aicli-config-probe');
		await fs.mkdir(root, { recursive: true });
		const file = join(root, 'settings.json');
		let now = 0;
		let reads = 0;
		let fail = false;
		const probe = new ConfigProbe(async () => {
			reads++;
			if (fail) {
				throw new Error('no CLI');
			}
			return reads;
		}, () => now);
		try {
			assert.deepStrictEqual(await Promise.all([probe.get('/a', [file]), probe.get('/a', [file])]), [1, 1]);
			await fs.writeFile(file, '{}');
			assert.strictEqual(await probe.get('/a', [file]), 2);
			assert.strictEqual(await probe.get('/a', [file]), 2);
			assert.strictEqual(await probe.get('/b', [file]), 3);
			probe.forget();
			assert.strictEqual(await probe.get('/b', [file]), 4);
			now += 60 * 60_000;
			fail = true;
			await assert.rejects(probe.get('/b', [file]), /no CLI/);
			fail = false;
			assert.strictEqual(await probe.get('/b', [file]), 6);
		} finally {
			await fs.rm(root, { recursive: true, force: true });
		}
	});
});
