/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { NarrowCrossing } from '../../common/narrowCrossing.js';

suite('AiCli NarrowCrossing', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('fires once when resized from wide to narrow', () => {
		const c = new NarrowCrossing();
		assert.strictEqual(c.update(500, 400), false);
		assert.strictEqual(c.update(390, 400), true);
		assert.strictEqual(c.update(300, 400), false);
	});

	test('does not fire when it starts narrow', () => {
		const c = new NarrowCrossing();
		assert.strictEqual(c.update(300, 400), false);
		assert.strictEqual(c.update(250, 400), false);
	});

	test('fires again after it was wide again', () => {
		const c = new NarrowCrossing();
		c.update(500, 400);
		assert.strictEqual(c.update(390, 400), true);
		assert.strictEqual(c.update(450, 400), false);
		assert.strictEqual(c.update(390, 400), true);
	});

	test('a hidden part (tiny width) or reset starts a new baseline', () => {
		const c = new NarrowCrossing();
		c.update(500, 400);
		assert.strictEqual(c.update(0, 400), false);
		assert.strictEqual(c.update(300, 400), false);
		c.update(500, 400);
		c.reset();
		assert.strictEqual(c.update(300, 400), false);
	});
});
