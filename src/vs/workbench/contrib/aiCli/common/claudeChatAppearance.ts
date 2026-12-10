/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** The `aiCli.claude.chat.*` settings: how Claude chats look. Colours follow the theme. */
export interface IClaudeChatAppearance {
	readonly fontSize: number;
	/** Font of the chat text; '' = the workbench font */
	readonly fontFamily: string;
	/** Font of commands and code; '' = the editor font */
	readonly codeFontFamily: string;
	readonly lineHeight: number;
	readonly rowGap: number;
	/** Widest the chat column gets; 0 = full width */
	readonly columnMaxWidth: number;
}

export const CLAUDE_CHAT_APPEARANCE_DEFAULTS: IClaudeChatAppearance = {
	fontSize: 14,
	fontFamily: '',
	codeFontFamily: '',
	lineHeight: 22,
	rowGap: 14,
	columnMaxWidth: 840,
};

export const CLAUDE_CHAT_APPEARANCE_LIMITS = {
	fontSize: { min: 10, max: 24 },
	lineHeight: { min: 14, max: 40 },
	rowGap: { min: 0, max: 40 },
	columnMaxWidth: { min: 0, max: 4000 },
} as const;

function clamp(value: unknown, key: keyof typeof CLAUDE_CHAT_APPEARANCE_LIMITS): number {
	const { min, max } = CLAUDE_CHAT_APPEARANCE_LIMITS[key];
	const n = typeof value === 'number' && Number.isFinite(value) ? value : CLAUDE_CHAT_APPEARANCE_DEFAULTS[key];
	return Math.min(max, Math.max(min, Math.round(n)));
}

/** A font list safe to put in a style element ('' when it is not) */
function font(value: unknown): string {
	return typeof value === 'string' && !/[;{}<>\\]/.test(value) ? value.trim() : '';
}

/** Reads the settings, whatever their values (`get` returns the value of `aiCli.claude.chat.<key>`). */
export function readClaudeChatAppearance(get: (key: string) => unknown): IClaudeChatAppearance {
	return {
		fontSize: clamp(get('fontSize'), 'fontSize'),
		fontFamily: font(get('fontFamily')),
		codeFontFamily: font(get('codeFontFamily')),
		lineHeight: clamp(get('lineHeight'), 'lineHeight'),
		rowGap: clamp(get('rowGap'), 'rowGap'),
		columnMaxWidth: clamp(get('columnMaxWidth'), 'columnMaxWidth'),
	};
}

/** The style sheet a chat page applies after the app's own. */
export function claudeChatAppearanceCss(a: IClaudeChatAppearance): string {
	const vars: [string, string][] = [
		['--cs-line-height', `${a.lineHeight}px`],
		['--cs-row-gap', `${a.rowGap}px`],
		['--cs-column-max', a.columnMaxWidth > 0 ? `${a.columnMaxWidth}px` : '100000px'],
	];
	if (a.fontFamily) {
		vars.push(['--vscode-font-family', a.fontFamily]);
	}
	if (a.codeFontFamily) {
		vars.push(['--vscode-editor-font-family', a.codeFontFamily]);
	}
	const body = vars.map(([name, value]) => `\t${name}: ${value} !important;`).join('\n');
	// The app is laid out for 14px: other sizes zoom the whole page
	const zoom = a.fontSize === CLAUDE_CHAT_APPEARANCE_DEFAULTS.fontSize ? '' : `\nhtml { zoom: ${a.fontSize / CLAUDE_CHAT_APPEARANCE_DEFAULTS.fontSize}; }`;
	return `:root {\n${body}\n}${zoom}`;
}
