/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { linesDiffComputers } from '../../../../editor/common/diff/linesDiffComputers.js';
import { DetailedLineRangeMapping } from '../../../../editor/common/diff/rangeMapping.js';

/**
 * Accepting or rejecting one hunk of an AI change, on arrays of lines
 * (without line endings). Line numbers are 1-based, end exclusive, as in the
 * core diff's `LineRangeMapping`.
 */

export interface ILineRange {
	readonly startLineNumber: number;
	readonly endLineNumberExclusive: number;
}

export interface IHunkMapping {
	readonly original: ILineRange;
	readonly modified: ILineRange;
}

/** The baseline after accepting `hunk`: its original lines become the modified ones. */
export function acceptHunk(original: readonly string[], modified: readonly string[], hunk: IHunkMapping): string[] {
	return [
		...original.slice(0, hunk.original.startLineNumber - 1),
		...modified.slice(hunk.modified.startLineNumber - 1, hunk.modified.endLineNumberExclusive - 1),
		...original.slice(hunk.original.endLineNumberExclusive - 1),
	];
}

/** The new content after rejecting `hunk`: its modified lines go back to the original ones. */
export function rejectHunk(original: readonly string[], modified: readonly string[], hunk: IHunkMapping): string[] {
	return [
		...modified.slice(0, hunk.modified.startLineNumber - 1),
		...original.slice(hunk.original.startLineNumber - 1, hunk.original.endLineNumberExclusive - 1),
		...modified.slice(hunk.modified.endLineNumberExclusive - 1),
	];
}

/**
 * The hunk at `lineNumber` of the modified side, else the next one below it,
 * else the last one (the keyboard acts on "the current hunk").
 */
export function hunkAtLine<T extends IHunkMapping>(hunks: readonly T[], lineNumber: number): T | undefined {
	for (const hunk of hunks) {
		const { startLineNumber, endLineNumberExclusive } = hunk.modified;
		const end = Math.max(endLineNumberExclusive, startLineNumber + 1); // deletions have an empty modified range
		if (lineNumber < end) {
			return hunk;
		}
	}
	return hunks[hunks.length - 1];
}

/** The hunk below `lineNumber` (wrapping to the first), for "next change". */
export function nextHunk<T extends IHunkMapping>(hunks: readonly T[], lineNumber: number): T | undefined {
	return hunks.find(hunk => hunk.modified.startLineNumber > lineNumber) ?? hunks[0];
}

/** The hunk above `lineNumber` (wrapping to the last), for "previous change". */
export function previousHunk<T extends IHunkMapping>(hunks: readonly T[], lineNumber: number): T | undefined {
	for (let i = hunks.length - 1; i >= 0; i--) {
		if (hunks[i].modified.startLineNumber < lineNumber) {
			return hunks[i];
		}
	}
	return hunks[hunks.length - 1];
}

/** The hunks between a baseline and the current lines (LF, no line endings), from the core diff. */
export function computeHunks(original: string[], modified: string[], maxComputationTimeMs = 1000): readonly DetailedLineRangeMapping[] {
	return linesDiffComputers.getDefault().computeDiff(original, modified, {
		ignoreTrimWhitespace: false,
		maxComputationTimeMs,
		computeMoves: false,
	}).changes;
}

/** Both sides (LF) after accepting or rejecting one hunk, as `IAiCliDiffService.acceptHunk` / `rejectHunk` take them. */
export interface IHunkResolution {
	readonly newOriginal: string;
	readonly newCurrent: string;
}

export function resolveHunk(original: readonly string[], modified: readonly string[], hunk: IHunkMapping, accept: boolean): IHunkResolution {
	return accept
		? { newOriginal: acceptHunk(original, modified, hunk).join('\n'), newCurrent: modified.join('\n') }
		: { newOriginal: original.join('\n'), newCurrent: rejectHunk(original, modified, hunk).join('\n') };
}

export const enum AiChangeKind {
	Added = 'added',
	Modified = 'modified',
	Removed = 'removed',
}

/** How a hunk shows in the editor of the current content (the inline diff editor's look). */
export interface IAiChangeView {
	readonly kind: AiChangeKind;
	/** Lines of the current content the AI added or changed (green); empty for a pure removal. */
	readonly added: ILineRange;
	/** Baseline lines the AI removed or replaced: red lines in a view zone after `afterLineNumber`. */
	readonly removed: ILineRange;
	readonly afterLineNumber: number;
	/** Whether the red lines show: not for the one empty line of a file that was empty (or did not exist). */
	readonly showRemoved: boolean;
}

/** What the editor of the current content shows for each hunk of `original` (the baseline's lines). */
export function aiChangeViews(hunks: readonly IHunkMapping[], original: readonly string[]): IAiChangeView[] {
	const emptyBefore = original.length === 1 && original[0] === '';
	return hunks.map(hunk => {
		const removedCount = hunk.original.endLineNumberExclusive - hunk.original.startLineNumber;
		const addedCount = hunk.modified.endLineNumberExclusive - hunk.modified.startLineNumber;
		const showRemoved = removedCount > 0 && !emptyBefore;
		const kind = !showRemoved ? AiChangeKind.Added : addedCount === 0 ? AiChangeKind.Removed : AiChangeKind.Modified;
		return {
			kind,
			added: hunk.modified,
			removed: hunk.original,
			afterLineNumber: hunk.modified.startLineNumber - 1,
			showRemoved,
		};
	});
}
