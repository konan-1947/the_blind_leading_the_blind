/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { AttributionLedger, claudeSessionKey, IAttributionStore, ORPHAN_TTL_MS, UNKNOWN_SESSION } from '../../common/attributionLedger.js';

suite('AiCli - AttributionLedger', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	function create(initial?: string) {
		let stored = initial;
		let time = 1_000_000;
		const store: IAttributionStore = { get: () => stored, set: v => { stored = v; } };
		const ledger = new AttributionLedger(store, () => time);
		return { ledger, stored: () => stored, setTime: (t: number) => { time = t; } };
	}

	test('keeps one entry per session with its latest write', () => {
		const { ledger } = create();
		ledger.record('/a.ts', 'tab1', 1, 100);
		ledger.record('/a.ts', 'tab1', 2, 50);
		ledger.record('/a.ts', 'tab2', 1, 200);
		assert.deepStrictEqual(ledger.entries('/a.ts'), [
			{ sessionKey: 'tab1', turn: 2, at: 100 },
			{ sessionKey: 'tab2', turn: 1, at: 200 },
		]);
	});

	test('lastKnownWriteAt ignores unknown writers', () => {
		const { ledger } = create();
		ledger.record('/a.ts', UNKNOWN_SESSION, 0, 500);
		ledger.record('/a.ts', 'tab1', 1, 300);
		assert.strictEqual(ledger.lastKnownWriteAt('/a.ts'), 300);
		assert.strictEqual(ledger.lastKnownWriteAt('/b.ts'), 0);
	});

	test('reattribute moves a nearby unknown entry to the session', () => {
		const { ledger } = create();
		ledger.record('/a.ts', UNKNOWN_SESSION, 0, 10_000);
		ledger.reattribute('/a.ts', 'tab1', 3, 12_000, 5000);
		assert.deepStrictEqual(ledger.entries('/a.ts'), [{ sessionKey: 'tab1', turn: 3, at: 12_000 }]);
	});

	test('reattribute keeps an unknown entry outside the window', () => {
		const { ledger } = create();
		ledger.record('/a.ts', UNKNOWN_SESSION, 0, 10_000);
		ledger.reattribute('/a.ts', 'tab1', 3, 20_000, 5000);
		assert.deepStrictEqual(ledger.entries('/a.ts').map(e => e.sessionKey), [UNKNOWN_SESSION, 'tab1']);
	});

	test('renameKey moves claude-sid entries to the tab id', () => {
		const { ledger } = create();
		const temp = claudeSessionKey('abc');
		ledger.record('/a.ts', temp, 2, 100);
		ledger.record('/b.ts', temp, 3, 200);
		ledger.renameKey(temp, 'tab9');
		assert.deepStrictEqual(ledger.entries('/a.ts'), [{ sessionKey: 'tab9', turn: 2, at: 100 }]);
		assert.deepStrictEqual(ledger.entries('/b.ts'), [{ sessionKey: 'tab9', turn: 3, at: 200 }]);
	});

	test('pathsWrittenBefore', () => {
		const { ledger } = create();
		ledger.record('/a.ts', 'tab1', 1, 100);
		ledger.record('/b.ts', 'tab1', 1, 300);
		ledger.record('/c.ts', 'tab2', 1, 100);
		assert.deepStrictEqual(ledger.pathsWrittenBefore('tab1', 200), ['/a.ts']);
	});

	test('save keeps pending paths and drops old orphans; load restores pending only', () => {
		const { ledger, stored, setTime } = create();
		ledger.record('/pending.ts', 'tab1', 1, 0);
		ledger.record('/orphan-old.ts', 'tab1', 1, 0);
		ledger.record('/orphan-new.ts', 'tab1', 1, ORPHAN_TTL_MS);
		setTime(ORPHAN_TTL_MS + 10);
		const pending = new Set(['/pending.ts']);
		ledger.save(p => pending.has(p));
		assert.deepStrictEqual(Object.keys(JSON.parse(stored()!)), ['/pending.ts']);
		assert.strictEqual(ledger.entries('/orphan-old.ts').length, 0);
		assert.strictEqual(ledger.entries('/orphan-new.ts').length, 1);

		const restored = create(stored()).ledger;
		restored.load(p => pending.has(p));
		assert.deepStrictEqual(restored.entries('/pending.ts'), [{ sessionKey: 'tab1', turn: 1, at: 0 }]);
	});

	test('load ignores corrupt data', () => {
		const { ledger } = create('{"/a.ts":[{"sessionKey":1}],"/b.ts":"x"}');
		ledger.load(() => true);
		assert.strictEqual(ledger.entries('/a.ts').length, 0);
		const broken = create('not json').ledger;
		broken.load(() => true);
		assert.strictEqual(broken.entries('/a.ts').length, 0);
	});
});
