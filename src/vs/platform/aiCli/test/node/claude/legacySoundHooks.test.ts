/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from '../../../../../base/common/path.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { removeLegacySoundHooks, withoutLegacySoundHooks } from '../../../node/claude/legacySoundHooks.js';

const sound = (wav: string) => ({ hooks: [{ type: 'command', shell: 'powershell', command: `(New-Object System.Media.SoundPlayer '${wav}').PlaySync()`, async: true }] });
const mine = { hooks: [{ type: 'command', command: 'notify-send done' }] };

suite('AiCli legacy sound hooks', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('only the extension\'s two sound hooks go', () => {
		assert.deepStrictEqual(withoutLegacySoundHooks({
			model: 'opus',
			hooks: {
				Notification: [sound('C:\\Windows\\Media\\Alarm10.wav')],
				Stop: [sound('C:\\Windows\\Media\\tada.wav'), mine],
				PreToolUse: [mine],
			},
		}), {
			model: 'opus',
			hooks: { Stop: [mine], PreToolUse: [mine] },
		});
	});

	test('nothing to remove: undefined', () => {
		assert.strictEqual(withoutLegacySoundHooks({ hooks: { Stop: [mine], Notification: [sound('C:\\other.wav')] } }), undefined);
		assert.strictEqual(withoutLegacySoundHooks({}), undefined);
		assert.strictEqual(withoutLegacySoundHooks([]), undefined);
		assert.strictEqual(withoutLegacySoundHooks(null), undefined);
	});

	test('rewrites settings.json only when it held them', async () => {
		const dir = await fs.mkdtemp(join(tmpdir(), 'aicli-sound-'));
		try {
			assert.strictEqual(await removeLegacySoundHooks(dir), false);
			await fs.writeFile(join(dir, 'settings.json'), JSON.stringify({ hooks: { Stop: [sound('C:\\Windows\\Media\\tada.wav')] } }));
			assert.strictEqual(await removeLegacySoundHooks(dir), true);
			assert.deepStrictEqual(JSON.parse(await fs.readFile(join(dir, 'settings.json'), 'utf8')), { hooks: {} });
			assert.strictEqual(await removeLegacySoundHooks(dir), false);
		} finally {
			await fs.rm(dir, { recursive: true, force: true });
		}
	});
});
