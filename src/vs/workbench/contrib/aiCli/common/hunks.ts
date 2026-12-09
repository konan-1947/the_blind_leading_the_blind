/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Accepting or rejecting one hunk of an AI CLI diff, on arrays of lines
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
