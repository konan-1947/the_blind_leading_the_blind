/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { isCancellationError } from '../../../../base/common/errors.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../base/test/common/utils.js';
import { runWithFakedTimers } from '../../../../base/test/common/timeTravelScheduler.js';
import { IAiCliRendererRequest, RendererRequests } from '../../common/rendererRequests.js';

suite('AiCli RendererRequests', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	function setup() {
		const requests = store.add(new RendererRequests());
		const seen: IAiCliRendererRequest[] = [];
		store.add(requests.onRequest(request => seen.push(request)));
		return { requests, seen };
	}

	test('resolves with the renderer result, matched by id', async () => {
		const { requests, seen } = setup();
		const a = requests.request<number>('a', [1]);
		const b = requests.request<number>('b', [2]);
		assert.deepStrictEqual(seen.map(r => [r.method, r.args]), [['a', [1]], ['b', [2]]]);
		requests.respond({ id: seen[1].id, result: 20 });
		requests.respond({ id: seen[0].id, result: 10 });
		assert.deepStrictEqual(await Promise.all([a, b]), [10, 20]);
	});

	test('rejects with the renderer error; a late or unknown response is ignored', async () => {
		const { requests, seen } = setup();
		const call = requests.request('fail', []);
		requests.respond({ id: seen[0].id, error: 'boom' });
		await assert.rejects(call, /boom/);
		requests.respond({ id: seen[0].id, result: 1 });
		requests.respond({ id: 999, result: 1 });
	});

	test('times out, naming the method', () => runWithFakedTimers({}, async () => {
		const { requests } = setup();
		await assert.rejects(requests.request('snapshotBefore', [], 5000), /snapshotBefore within 5000 ms/);
	}));

	test('cancelAll rejects open calls with a cancellation', async () => {
		const { requests } = setup();
		const call = requests.request('canUseTool', []);
		requests.cancelAll();
		await assert.rejects(call, error => isCancellationError(error));
	});
});
