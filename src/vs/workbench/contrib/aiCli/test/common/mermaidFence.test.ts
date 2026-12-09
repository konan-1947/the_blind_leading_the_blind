/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { wrapMermaid } from '../../common/mermaidFence.js';

suite('AI CLI - wrapMermaid', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('wraps the source in a mermaid fence', () => {
		assert.strictEqual(wrapMermaid('graph TD\n  A-->B\n'), '```mermaid\ngraph TD\n  A-->B\n```\n');
	});

	test('adds the missing final newline', () => {
		assert.strictEqual(wrapMermaid('graph TD'), '```mermaid\ngraph TD\n```\n');
	});

	test('fence outgrows backtick runs in the source', () => {
		assert.strictEqual(wrapMermaid('A["````"]\n'), '`````mermaid\nA["````"]\n`````\n');
	});
});
