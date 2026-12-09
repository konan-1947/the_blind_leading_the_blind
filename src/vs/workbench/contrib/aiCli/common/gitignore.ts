/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * A `.gitignore` matcher with the semantics of git (and of the `ignore` npm
 * package the extension used): the last matching pattern wins, `!` re-includes,
 * a pattern with a `/` (other than a trailing one) is anchored to the base
 * folder, a trailing `/` matches folders only, and once a parent folder is
 * ignored nothing below it can be re-included.
 *
 * Paths are relative to the folder the patterns belong to, with `/` separators
 * and no leading `/`.
 */

interface IRule {
	readonly negative: boolean;
	readonly dirOnly: boolean;
	readonly regex: RegExp;
}

export interface IGitignoreTestResult {
	/** The last matching pattern ignores the path (or a parent folder is ignored). */
	readonly ignored: boolean;
	/** The last matching pattern is a `!` pattern. */
	readonly unignored: boolean;
}

const NONE: IGitignoreTestResult = { ignored: false, unignored: false };

export class Gitignore {

	private readonly rules: IRule[] = [];

	constructor(private readonly ignoreCase = false) { }

	/** Adds patterns: a `.gitignore` text, or a list with one pattern per entry. */
	add(patterns: string | readonly string[]): this {
		const lines = typeof patterns === 'string' ? patterns.split(/\r?\n/) : patterns;
		for (const line of lines) {
			const rule = parseLine(line, this.ignoreCase);
			if (rule) {
				this.rules.push(rule);
			}
		}
		return this;
	}

	get isEmpty(): boolean {
		return this.rules.length === 0;
	}

	ignores(path: string): boolean {
		return this.test(path).ignored;
	}

	test(path: string): IGitignoreTestResult {
		const segments = path.split('/').filter(s => s.length > 0);
		if (segments.length === 0) {
			return NONE;
		}
		for (let i = 1; i < segments.length; i++) {
			if (this.match(segments.slice(0, i).join('/'), true).ignored) {
				return { ignored: true, unignored: false };
			}
		}
		return this.match(segments.join('/'), path.endsWith('/'));
	}

	private match(path: string, isDir: boolean): IGitignoreTestResult {
		let result = NONE;
		for (const rule of this.rules) {
			if (rule.dirOnly && !isDir) {
				continue;
			}
			if (rule.regex.test(path)) {
				result = { ignored: !rule.negative, unignored: rule.negative };
			}
		}
		return result;
	}
}

function parseLine(raw: string, ignoreCase: boolean): IRule | undefined {
	// Trailing spaces are ignored unless escaped with a backslash.
	let line = raw.replace(/(?<!\\)\s+$/, '');
	if (!line || line.startsWith('#')) {
		return undefined;
	}
	let negative = false;
	if (line.startsWith('!')) {
		negative = true;
		line = line.slice(1);
	}
	let dirOnly = false;
	if (line.endsWith('/') && !line.endsWith('\\/')) {
		dirOnly = true;
		line = line.replace(/\/+$/, '');
	}
	if (!line) {
		return undefined;
	}
	const anchored = line.includes('/');
	if (line.startsWith('/')) {
		line = line.slice(1);
	}
	const body = globToRegex(line);
	const prefix = anchored ? '^' : '^(?:.*/)?';
	return { negative, dirOnly, regex: new RegExp(prefix + body + '$', ignoreCase ? 'i' : '') };
}

function globToRegex(glob: string): string {
	let out = '';
	let i = 0;
	while (i < glob.length) {
		const c = glob[i];
		if (c === '\\' && i + 1 < glob.length) {
			out += escapeRegex(glob[i + 1]);
			i += 2;
		} else if (c === '*' && glob[i + 1] === '*') {
			const atStart = i === 0 || glob[i - 1] === '/';
			const atEnd = i + 2 === glob.length || glob[i + 2] === '/';
			if (atStart && atEnd) {
				if (i + 2 === glob.length) {
					out += '.*'; // 'a/**' -> everything inside a
					i += 2;
				} else {
					out += '(?:.*/)?'; // '**/' -> zero or more folders
					i += 3;
				}
			} else {
				out += '[^/]*'; // '**' inside a segment is just '*'
				i += 2;
			}
		} else if (c === '*') {
			out += '[^/]*';
			i++;
		} else if (c === '?') {
			out += '[^/]';
			i++;
		} else if (c === '[') {
			const end = glob.indexOf(']', i + 2);
			if (end === -1) {
				out += '\\[';
				i++;
			} else {
				let cls = glob.slice(i + 1, end);
				if (cls.startsWith('!')) {
					cls = '^' + cls.slice(1);
				}
				out += '[' + cls + ']';
				i = end + 1;
			}
		} else {
			out += escapeRegex(c);
			i++;
		}
	}
	return out;
}

function escapeRegex(c: string): string {
	return /[.*+?^${}()|[\]\\/]/.test(c) ? '\\' + c : c;
}
