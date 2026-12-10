/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { acceptHunk, AiChangeKind, aiChangeViews, computeHunks, hunkAtLine, IHunkMapping, nextHunk, previousHunk, rejectHunk, resolveHunk } from '../../common/hunks.js';

function hunk(oStart: number, oEnd: number, mStart: number, mEnd: number): IHunkMapping {
	return {
		original: { startLineNumber: oStart, endLineNumberExclusive: oEnd },
		modified: { startLineNumber: mStart, endLineNumberExclusive: mEnd },
	};
}

suite('aiCli hunks', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const original = ['a', 'b', 'c', 'd'];
	// b -> B1, B2 ; d deleted ; x inserted at top
	const modified = ['x', 'a', 'B1', 'B2', 'c'];
	const insert = hunk(1, 1, 1, 2);
	const change = hunk(2, 3, 3, 5);
	const remove = hunk(4, 5, 6, 6);

	test('accepting a hunk moves it into the baseline', () => {
		assert.deepStrictEqual(acceptHunk(original, modified, change), ['a', 'B1', 'B2', 'c', 'd']);
		assert.deepStrictEqual(acceptHunk(original, modified, insert), ['x', 'a', 'b', 'c', 'd']);
		assert.deepStrictEqual(acceptHunk(original, modified, remove), ['a', 'b', 'c']);
	});

	test('rejecting a hunk restores it in the file', () => {
		assert.deepStrictEqual(rejectHunk(original, modified, change), ['x', 'a', 'b', 'c']);
		assert.deepStrictEqual(rejectHunk(original, modified, insert), ['a', 'B1', 'B2', 'c']);
		assert.deepStrictEqual(rejectHunk(original, modified, remove), ['x', 'a', 'B1', 'B2', 'c', 'd']);
	});

	test('accepting then rejecting every hunk ends with both sides equal', () => {
		let base = original;
		for (const h of [remove, change, insert]) { // bottom up keeps line numbers valid
			base = acceptHunk(base, modified, h);
		}
		assert.deepStrictEqual(base, modified);
		let current = modified;
		for (const h of [remove, change, insert]) {
			current = rejectHunk(original, current, h);
		}
		assert.deepStrictEqual(current, original);
	});

	test('hunkAtLine picks the hunk at, then below, then the last', () => {
		const hunks = [insert, change, remove];
		assert.strictEqual(hunkAtLine(hunks, 1), insert);
		assert.strictEqual(hunkAtLine(hunks, 2), change);
		assert.strictEqual(hunkAtLine(hunks, 4), change);
		assert.strictEqual(hunkAtLine(hunks, 5), remove);
		assert.strictEqual(hunkAtLine(hunks, 6), remove); // deletion: empty modified range
		assert.strictEqual(hunkAtLine(hunks, 99), remove);
		assert.strictEqual(hunkAtLine([], 1), undefined);
	});

	test('next / previous hunk wrap around', () => {
		const hunks = [insert, change, remove];
		assert.strictEqual(nextHunk(hunks, 1), change);
		assert.strictEqual(nextHunk(hunks, 3), remove);
		assert.strictEqual(nextHunk(hunks, 6), insert);
		assert.strictEqual(previousHunk(hunks, 6), change);
		assert.strictEqual(previousHunk(hunks, 3), insert);
		assert.strictEqual(previousHunk(hunks, 1), remove);
		assert.strictEqual(nextHunk([], 1), undefined);
	});

	test('computeHunks uses the core diff; resolveHunk gives both sides in LF', () => {
		const hunks = computeHunks([...original], [...modified]);
		assert.deepStrictEqual(hunks.map(h => [h.original.startLineNumber, h.original.endLineNumberExclusive, h.modified.startLineNumber, h.modified.endLineNumberExclusive]), [
			[1, 1, 1, 2],
			[2, 3, 3, 5],
			[4, 5, 6, 6],
		]);
		assert.deepStrictEqual(resolveHunk(original, modified, hunks[1], true), { newOriginal: 'a\nB1\nB2\nc\nd', newCurrent: 'x\na\nB1\nB2\nc' });
		assert.deepStrictEqual(resolveHunk(original, modified, hunks[1], false), { newOriginal: 'a\nb\nc\nd', newCurrent: 'x\na\nb\nc' });
		assert.deepStrictEqual(computeHunks(['a'], ['a']), []);
	});

	test('aiChangeViews: green lines, red zones above them, none for a file that was empty', () => {
		const views = aiChangeViews([insert, change, remove], original);
		assert.deepStrictEqual(views.map(v => [v.kind, v.afterLineNumber, v.showRemoved]), [
			[AiChangeKind.Added, 0, false],
			[AiChangeKind.Modified, 2, true],
			[AiChangeKind.Removed, 5, true],
		]);
		assert.deepStrictEqual(views[1].removed, change.original);
		assert.deepStrictEqual(views[1].added, change.modified);

		const created = aiChangeViews(computeHunks([''], ['x', 'y']), ['']);
		assert.deepStrictEqual(created.map(v => [v.kind, v.showRemoved, v.added.startLineNumber, v.added.endLineNumberExclusive]), [[AiChangeKind.Added, false, 1, 3]]);
	});
});
