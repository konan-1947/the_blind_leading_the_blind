/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Files over `aiCli.maxFileLines` are not tracked at all (no baseline, no
 * diff): they are almost always generated code, bundles or lock files, and
 * they cost the most everywhere (memory, diffing, rendering).
 */

export const DEFAULT_MAX_FILE_LINES = 5000;

/**
 * Bytes per line for the rough check before reading a file. Measured on real
 * sources: median 43 characters per line, p90 55; 200 is ~4x p90, so normal
 * code is never dropped by it. What it catches are minified bundles: one line,
 * megabytes.
 */
const BYTES_PER_LINE_HEADROOM = 200;

/** The setting value as a limit: 0 (or anything invalid) = no limit. */
export function toMaxLines(value: unknown): number {
	return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/** Rough check on the byte size, before reading: true only when the file cannot be under the limit. */
export function exceedsSizeLimitByBytes(byteSize: number, maxLines: number): boolean {
	return maxLines > 0 && byteSize > maxLines * BYTES_PER_LINE_HEADROOM;
}

/** Exact check on the content. A final newline does not start another line (as the editor counts). */
export function exceedsLineLimit(content: string, maxLines: number): boolean {
	if (maxLines <= 0) {
		return false;
	}
	let newlines = 0;
	let index = content.indexOf('\n');
	while (index !== -1) {
		if (++newlines > maxLines) {
			return true;
		}
		index = content.indexOf('\n', index + 1);
	}
	const lines = content.endsWith('\n') ? newlines : newlines + 1;
	return lines > maxLines;
}
