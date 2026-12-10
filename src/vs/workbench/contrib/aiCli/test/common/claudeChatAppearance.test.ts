/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { CLAUDE_CHAT_APPEARANCE_DEFAULTS, claudeChatAppearanceCss, readClaudeChatAppearance } from '../../common/claudeChatAppearance.js';

suite('aiCli claudeChatAppearance', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('missing or bad values fall back to the defaults or the limits', () => {
		assert.deepStrictEqual(readClaudeChatAppearance(() => undefined), CLAUDE_CHAT_APPEARANCE_DEFAULTS);
		const values: Record<string, unknown> = { fontSize: 99, lineHeight: 'x', rowGap: -3, columnMaxWidth: 1000.4, fontFamily: 'a; } body { x', codeFontFamily: ' Fira Code ' };
		assert.deepStrictEqual(readClaudeChatAppearance(key => values[key]), {
			fontSize: 24, fontFamily: '', codeFontFamily: 'Fira Code', lineHeight: 22, rowGap: 0, columnMaxWidth: 1000,
		});
	});

	test('the style sheet', () => {
		assert.strictEqual(claudeChatAppearanceCss(CLAUDE_CHAT_APPEARANCE_DEFAULTS), ':root {\n\t--cs-line-height: 22px !important;\n\t--cs-row-gap: 14px !important;\n\t--cs-column-max: 840px !important;\n}');
		const css = claudeChatAppearanceCss({ ...CLAUDE_CHAT_APPEARANCE_DEFAULTS, fontSize: 21, columnMaxWidth: 0, codeFontFamily: 'Fira Code' });
		assert.ok(css.includes('--cs-column-max: 100000px'));
		assert.ok(css.includes('--vscode-editor-font-family: Fira Code !important;'));
		assert.ok(css.endsWith('html { zoom: 1.5; }'));
		assert.ok(!css.includes('--vscode-font-family'));
	});
});
