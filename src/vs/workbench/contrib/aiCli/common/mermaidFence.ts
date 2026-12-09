/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Mermaid source as a Markdown document: one ```mermaid block, its fence longer than any backtick run inside. */
export function wrapMermaid(source: string): string {
	let longest = 0;
	for (const run of source.match(/`+/g) ?? []) {
		longest = Math.max(longest, run.length);
	}
	const fence = '`'.repeat(Math.max(3, longest + 1));
	const body = source.endsWith('\n') ? source : source + '\n';
	return `${fence}mermaid\n${body}${fence}\n`;
}
