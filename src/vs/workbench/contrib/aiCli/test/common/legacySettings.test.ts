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

	test('the changed terminal font and chat look become core settings', () => {
		assert.deepStrictEqual(read({
			'ai-cli-diff-view.terminal.settings': { fontFamily: 'JetBrains Mono', fontSize: 15, themePreset: 'dracula' },
			'ai-cli-diff-view.claudeUi.appearance': { fontSize: 16, fontFamily: 'Inter', codeFontFamily: 'Fira Code', lineHeight: 22, rowGap: 10, columnMaxWidth: 0 },
		}), [
			{ key: 'terminal.integrated.fontFamily', value: 'JetBrains Mono' },
			{ key: 'terminal.integrated.fontSize', value: 15 },
			{ key: 'aiCli.claude.chat.fontFamily', value: 'Inter' },
			{ key: 'aiCli.claude.chat.codeFontFamily', value: 'Fira Code' },
			{ key: 'aiCli.claude.chat.fontSize', value: 16 },
			{ key: 'aiCli.claude.chat.rowGap', value: 10 },
			{ key: 'aiCli.claude.chat.columnMaxWidth', value: 0 },
		]);
	});

	test('values left at the extension defaults are not offered', () => {
		assert.deepStrictEqual(read({
			'ai-cli-diff-view.terminal.settings': { fontFamily: 'Consolas, "Courier New", monospace', fontSize: 13 },
			'ai-cli-diff-view.claudeUi.appearance': { fontSize: 14, fontFamily: '', codeFontFamily: '', lineHeight: 22, rowGap: 14, columnMaxWidth: 840 },
		}), []);
	});

	test('an old chat fontFamily (before codeFontFamily) was the code font', () => {
		assert.deepStrictEqual(read({ 'ai-cli-diff-view.claudeUi.appearance': { fontFamily: 'Hack' } }), [{ key: 'aiCli.claude.chat.codeFontFamily', value: 'Hack' }]);
	});

	test('bad values are dropped or clamped', () => {
		assert.deepStrictEqual(read({
			'ai-cli-diff-view.terminal.settings': { fontFamily: 'x;}body{', fontSize: 99 },
			'ai-cli-diff-view.claudeUi.appearance': { codeFontFamily: '', lineHeight: 'big', rowGap: -5 },
		}), [
			{ key: 'terminal.integrated.fontSize', value: 32 },
			{ key: 'aiCli.claude.chat.rowGap', value: 0 },
		]);
		assert.deepStrictEqual(readLegacySettings(undefined), []);
		assert.deepStrictEqual(readLegacySettings('{nope'), []);
		assert.deepStrictEqual(read([1]), []);
	});
});
