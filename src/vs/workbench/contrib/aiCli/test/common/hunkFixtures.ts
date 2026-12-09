/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * (before, after) pairs of typical AI edits, shared by hunkParity.test.ts and
 * scripts/ai-cli/hunk-differences.mts (which compares the old extension's hunk
 * grouping with the core diff and writes docs/ai-cli/hunk-differences.md).
 */

export interface IHunkFixture {
	readonly name: string;
	readonly before: string;
	readonly after: string;
}

function baseLines(): string[] {
	const lines: string[] = ['\'use strict\';', '', 'const DEFAULT_TIMEOUT_MS = 12000;', 'const MAX_RETRIES = 8;', ''];
	for (let f = 0; f < 12; f++) {
		lines.push(
			'/**',
			` * Handles step ${f} of the pipeline.`,
			' */',
			`function step${f}(input, options = {}) {`,
			'\tconst result = [];',
			`\tfor (let i = 0; i < input.length; i += ${f + 1}) {`,
			'\t\tif (!input[i]) {',
			'\t\t\tcontinue;',
			'\t\t}',
			`\t\tresult.push(transform${f}(input[i], options));`,
			'\t}',
			'\treturn result;',
			'}',
			'',
		);
	}
	lines.push('module.exports = { step0, step1, step2 };', '');
	return lines;
}

function edit(lines: string[], fn: (l: string[]) => void): string {
	const copy = [...lines];
	fn(copy);
	return copy.join('\n');
}

export function hunkFixtures(): IHunkFixture[] {
	const base = baseLines();
	const before = base.join('\n');
	const fixtures: IHunkFixture[] = [];
	const add = (name: string, after: string, from = before) => fixtures.push({ name, before: from, after });

	add('replace one line', edit(base, l => { l[3] = 'const MAX_RETRIES = 10;'; }));
	add('replace two separate lines', edit(base, l => { l[3] = 'const MAX_RETRIES = 10;'; l[60] = l[60] + ' // checked'; }));
	add('insert a block', edit(base, l => { l.splice(20, 0, '\t// guard', '\tif (!input) {', '\t\treturn [];', '\t}'); }));
	add('delete a block', edit(base, l => { l.splice(30, 6); }));
	add('delete a whole function', edit(base, l => { l.splice(19, 14); }));
	add('add a function at the end', edit(base, l => { l.splice(l.length - 2, 0, 'function extra() {', '\treturn 42;', '}', ''); }));
	add('rename across the file', edit(base, l => { for (let i = 0; i < l.length; i++) { l[i] = l[i].replace(/options/g, 'opts'); } }));
	add('reindent a function', edit(base, l => { for (let i = 8; i < 18; i++) { l[i] = '  ' + l[i]; } }));
	add('change and insert in one region', edit(base, l => { l[11] = '\tconst result = new Array();'; l.splice(12, 0, '\tconst seen = new Set();'); }));
	add('replace a region with a longer one', edit(base, l => { l.splice(40, 3, 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'); }));
	add('replace a region with a shorter one', edit(base, l => { l.splice(40, 7, 'B1'); }));
	add('move a function down', edit(base, l => { const moved = l.splice(5, 14); l.splice(40, 0, ...moved); }));
	add('swap two adjacent lines', edit(base, l => { [l[2], l[3]] = [l[3], l[2]]; }));
	add('edit blank lines only', edit(base, l => { l.splice(4, 1); l.splice(30, 0, ''); }));
	add('duplicate a line', edit(base, l => { l.splice(10, 0, l[10]); }));
	add('many small edits', edit(base, l => { for (let i = 10; i < l.length - 5; i += 9) { l[i] = l[i] + ' // ' + i; } }));
	add('rewrite a whole function', edit(base, l => { for (let i = 33; i < 47; i++) { l[i] = l[i].toUpperCase(); } }));
	add('add final newline', before + '\n', before.replace(/\n$/, ''));
	add('remove final newline', before.replace(/\n$/, ''));
	add('new file', before, '');
	add('emptied file', '');
	add('single line file changed', 'b', 'a');
	add('insert at top', edit(base, l => { l.unshift('// header', '// license', ''); }));
	add('delete at top', edit(base, l => { l.splice(0, 2); }));
	add('trailing whitespace changes', edit(base, l => { l[20] = l[20] + '   '; l[21] = l[21] + '\t'; }));
	add('comment out a block', edit(base, l => { for (let i = 25; i < 32; i++) { l[i] = '// ' + l[i]; } }));
	add('wrap in try/catch', edit(base, l => { l.splice(12, 0, '\ttry {'); l.splice(20, 0, '\t} catch (e) {', '\t\tthrow e;', '\t}'); }));
	add('identical content', before);
	add('CRLF before, LF after with one edit (L01)', edit(base, l => { l[3] = 'const MAX_RETRIES = 9;'; }), before.replace(/\n/g, '\r\n'));
	add('CRLF both sides (L02)', edit(base, l => { l[3] = 'const MAX_RETRIES = 9;'; }).replace(/\n/g, '\r\n'), before.replace(/\n/g, '\r\n'));
	add('multiple regions (E02)', edit(base, l => { l[7] = ' * Handles the first step.'; l[100] = '\treturn result.filter(Boolean);'; }));
	return fixtures;
}
