/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { RestartBudget } from '../../common/restartBudget.js';

suite('AiCli RestartBudget', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	test('allows max restarts per window, then refuses', () => {
		const budget = new RestartBudget(5, 60_000);
		for (let i = 0; i < 5; i++) {
			assert.strictEqual(budget.take(i * 1000), true);
		}
		assert.strictEqual(budget.take(10_000), false);
	});

	test('restarts older than the window no longer count', () => {
		const budget = new RestartBudget(2, 60_000);
		assert.strictEqual(budget.take(0), true);
		assert.strictEqual(budget.take(1000), true);
		assert.strictEqual(budget.take(59_000), false);
		assert.strictEqual(budget.take(60_000), true);
		assert.strictEqual(budget.take(61_000), true);
		assert.strictEqual(budget.take(61_500), false);
	});
});
