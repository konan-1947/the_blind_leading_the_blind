/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { BurstMeter } from '../../common/burstMeter.js';

suite('AiCli - BurstMeter', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	function meter(threshold = 3, windowMs = 300, enabled = true) {
		let time = 0;
		const m = new BurstMeter({ enabled, windowMs, threshold }, () => time);
		return { m, advance: (ms: number) => { time += ms; } };
	}

	test('reports a burst once the threshold is reached inside the window', () => {
		const { m, advance } = meter();
		assert.strictEqual(m.record(), false);
		advance(100);
		assert.strictEqual(m.record(), false);
		advance(100);
		assert.strictEqual(m.record(), true);
		advance(10);
		assert.strictEqual(m.record(), true);
	});

	test('old events leave the window', () => {
		const { m, advance } = meter();
		m.record();
		m.record();
		advance(301);
		assert.strictEqual(m.record(), false);
	});

	test('slow writes are never a burst', () => {
		const { m, advance } = meter();
		for (let i = 0; i < 20; i++) {
			assert.strictEqual(m.record(), false);
			advance(200);
		}
	});

	test('disabled meter never reports and forgets history', () => {
		const { m } = meter(2);
		m.record();
		m.updateConfig({ enabled: false, windowMs: 300, threshold: 2 });
		assert.strictEqual(m.record(), false);
		m.updateConfig({ enabled: true, windowMs: 300, threshold: 2 });
		assert.strictEqual(m.record(), false);
		assert.strictEqual(m.record(), true);
	});
});
