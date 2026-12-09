/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { linesDiffComputers } from '../../../../../editor/common/diff/linesDiffComputers.js';
import { DetailedLineRangeMapping } from '../../../../../editor/common/diff/rangeMapping.js';
import { toLf } from '../../common/eol.js';
import { hunkFixtures } from './hunkFixtures.js';

/**
 * Hunks now come from the core diff (D5 in the port plan). Whatever the
 * grouping, accepting every hunk one by one must turn the baseline into the new
 * content, and rejecting every hunk must turn the new content back into the
 * baseline, with the diff recomputed after each step as the editor does.
 */
suite('AiCli - hunks from the core diff', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	function changes(original: string[], modified: string[]): readonly DetailedLineRangeMapping[] {
		return linesDiffComputers.getDefault().computeDiff(original, modified, {
			ignoreTrimWhitespace: false,
			maxComputationTimeMs: 0,
			computeMoves: false,
		}).changes;
	}

	/** Baseline after accepting `c`: its original lines become the modified ones. */
	function accept(original: string[], modified: string[], c: DetailedLineRangeMapping): string[] {
		return [
			...original.slice(0, c.original.startLineNumber - 1),
			...modified.slice(c.modified.startLineNumber - 1, c.modified.endLineNumberExclusive - 1),
			...original.slice(c.original.endLineNumberExclusive - 1),
		];
	}

	/** New content after rejecting `c`: its modified lines go back to the original ones. */
	function reject(original: string[], modified: string[], c: DetailedLineRangeMapping): string[] {
		return [
			...modified.slice(0, c.modified.startLineNumber - 1),
			...original.slice(c.original.startLineNumber - 1, c.original.endLineNumberExclusive - 1),
			...modified.slice(c.modified.endLineNumberExclusive - 1),
		];
	}

	const lines = (text: string) => toLf(text).split('\n');

	for (const fixture of hunkFixtures()) {
		test(fixture.name, () => {
			const before = lines(fixture.before);
			const after = lines(fixture.after);
			const initial = changes(before, after).length;
			if (fixture.before === fixture.after) {
				assert.strictEqual(initial, 0);
			}

			// Accept from the last hunk to the first, then from the first: both must converge.
			for (const fromEnd of [true, false]) {
				let baseline = before;
				let steps = 0;
				for (let c = changes(baseline, after); c.length > 0; c = changes(baseline, after)) {
					baseline = accept(baseline, after, fromEnd ? c[c.length - 1] : c[0]);
					assert.ok(++steps <= initial, 'accepting a hunk must not create new hunks');
				}
				assert.deepStrictEqual(baseline, after);
				assert.strictEqual(steps, initial);
			}

			let current = after;
			let steps = 0;
			for (let c = changes(before, current); c.length > 0; c = changes(before, current)) {
				current = reject(before, current, c[0]);
				assert.ok(++steps <= initial, 'rejecting a hunk must not create new hunks');
			}
			assert.deepStrictEqual(current, before);
		});
	}

	test('there are at least 30 fixtures', () => {
		assert.ok(hunkFixtures().length >= 30);
	});
});
