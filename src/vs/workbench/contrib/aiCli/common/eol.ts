/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Line endings are a property of the file, not of each line: everything in the
 * middle (comparison, hunks, baselines) works on LF-only text, and the real EOL
 * is put back only where content is written to a model or to disk.
 * (Splitting CRLF text on '\n' leaves '\r' on every line, so a small edit to a
 * CRLF file used to diff as a full rewrite.)
 */

export type Eol = '\r\n' | '\n';

/** The majority EOL of `text`; '\n' when it has no line break. */
export function detectEol(text: string): Eol {
	const total = (text.match(/\n/g) || []).length;
	if (total === 0) {
		return '\n';
	}
	const crlf = (text.match(/\r\n/g) || []).length;
	return crlf * 2 > total ? '\r\n' : '\n';
}

/** Normalizes to LF for comparing and diffing. */
export function toLf(text: string): string {
	return text.replace(/\r\n/g, '\n');
}

/**
 * Restores `eol` before writing. `text` must be LF-only (from {@link toLf}),
 * otherwise CRLF input would become '\r\r\n'.
 */
export function fromLf(text: string, eol: Eol): string {
	return eol === '\n' ? text : text.replace(/\n/g, '\r\n');
}
