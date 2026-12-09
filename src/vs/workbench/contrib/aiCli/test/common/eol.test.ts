/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { detectEol, fromLf, toLf } from '../../common/eol.js';

suite('AiCli - eol', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('detects the majority line ending', () => {
		assert.strictEqual(detectEol('a\r\nb\r\nc'), '\r\n');
		assert.strictEqual(detectEol('a\nb\nc'), '\n');
		assert.strictEqual(detectEol('a\r\nb\nc\n'), '\n'); // mixed, LF wins
		assert.strictEqual(detectEol('a\r\nb\r\nc\n'), '\r\n'); // mixed, CRLF wins
		assert.strictEqual(detectEol('no line break'), '\n');
		assert.strictEqual(detectEol(''), '\n');
	});

	test('round-trips CRLF content', () => {
		const crlf = 'line1\r\nline2\r\nline3';
		const lf = toLf(crlf);
		assert.strictEqual(lf, 'line1\nline2\nline3');
		assert.strictEqual(fromLf(lf, '\r\n'), crlf);
		assert.strictEqual(fromLf(lf, '\n'), lf);
	});

	test('file without a final line break keeps it that way', () => {
		assert.strictEqual(fromLf(toLf('a\r\nb'), '\r\n'), 'a\r\nb');
		assert.strictEqual(fromLf(toLf('a\r\nb\r\n'), '\r\n'), 'a\r\nb\r\n');
	});

	test('a lone CR is not a line ending', () => {
		assert.strictEqual(toLf('a\rb\r\nc'), 'a\rb\nc');
	});
});
