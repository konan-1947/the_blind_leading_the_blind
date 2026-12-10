/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { readLegacySettings } from '../../common/legacySettings.js';

suite('AiCli legacy settings', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const read = (state: unknown) => readLegacySettings(JSON.stringify(state));

	test('the changed terminal font becomes core settings, the chat look is not offered', () => {
		assert.deepStrictEqual(read({
			'ai-cli-diff-view.terminal.settings': { fontFamily: 'JetBrains Mono', fontSize: 15, themePreset: 'dracula' },
			'ai-cli-diff-view.claudeUi.appearance': { fontSize: 16, fontFamily: 'Inter', codeFontFamily: 'Fira Code', lineHeight: 22, rowGap: 10, columnMaxWidth: 0 },
		}), [
			{ key: 'terminal.integrated.fontFamily', value: 'JetBrains Mono' },
			{ key: 'terminal.integrated.fontSize', value: 15 },
		]);
	});

	test('values left at the extension defaults are not offered', () => {
		assert.deepStrictEqual(read({
			'ai-cli-diff-view.terminal.settings': { fontFamily: 'Consolas, "Courier New", monospace', fontSize: 13 },
			'ai-cli-diff-view.claudeUi.appearance': { fontSize: 14, fontFamily: '', codeFontFamily: '', lineHeight: 22, rowGap: 14, columnMaxWidth: 840 },
		}), []);
	});

	test('bad values are dropped or clamped', () => {
		assert.deepStrictEqual(read({
			'ai-cli-diff-view.terminal.settings': { fontFamily: 'x;}body{', fontSize: 99 },
		}), [
			{ key: 'terminal.integrated.fontSize', value: 32 },
		]);
		assert.deepStrictEqual(readLegacySettings(undefined), []);
		assert.deepStrictEqual(readLegacySettings('{nope'), []);
		assert.deepStrictEqual(read([1]), []);
	});
});
