/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * What the agent area's Settings popup offers and starts from: the extension's defaults, limits,
 * fonts and terminal colour presets (ai-cli-ui/agent/src/terminal/terminalTypes.ts,
 * terminalThemes.ts and terminalHtml.ts), kept here so core does not need the agentUi.js bundle.
 */

export type TerminalCursorStyle = 'block' | 'underline' | 'bar';

export interface ITerminalColors {
	readonly background: string;
	readonly foreground: string;
	readonly cursor: string;
}

/** The terminal look (storage `aiCli.agentTerminal.settings`) */
export interface ITerminalLookSettings {
	readonly fontFamily: string;
	readonly fontSize: number;
	/** `vscode`, `custom` or a `TERMINAL_THEMES` id */
	readonly themePreset: string;
	readonly customColors: ITerminalColors;
	readonly cursorStyle: TerminalCursorStyle;
	readonly cursorBlink: boolean;
}

export const DEFAULT_SETTINGS: ITerminalLookSettings = {
	fontFamily: 'Consolas, "Courier New", monospace',
	fontSize: 13,
	themePreset: 'vscode',
	customColors: { background: '#1e1e1e', foreground: '#cccccc', cursor: '#ffffff' },
	cursorStyle: 'block',
	cursorBlink: true,
};

export interface IClaudeUiColors {
	readonly background: string;
	readonly foreground: string;
	readonly accent: string;
}

/**
 * The look of the Claude UI and OMP editors (storage `aiCli.claudeUi.appearance`). `fontSize`
 * scales the whole chat (14 = 100%); the layout values are px at 100%.
 */
export interface IClaudeUiAppearance {
	readonly fontSize: number;
	/** '' = the workbench UI font */
	readonly fontFamily: string;
	/** Commands and code; '' = `editor.fontFamily` */
	readonly codeFontFamily: string;
	readonly themePreset: string;
	readonly customColors: IClaudeUiColors;
	readonly lineHeight: number;
	readonly rowGap: number;
	/** 0 = full width */
	readonly columnMaxWidth: number;
}

export type ClaudeUiLimitKey = 'fontSize' | 'lineHeight' | 'rowGap' | 'columnMaxWidth';

export const CLAUDE_UI_LIMITS: Readonly<Record<ClaudeUiLimitKey, { readonly min: number; readonly max: number }>> = {
	fontSize: { min: 10, max: 24 },
	lineHeight: { min: 14, max: 40 },
	rowGap: { min: 0, max: 40 },
	columnMaxWidth: { min: 480, max: 4000 },
};

export const DEFAULT_CLAUDE_UI_APPEARANCE: IClaudeUiAppearance = {
	fontSize: 14,
	fontFamily: '',
	codeFontFamily: '',
	themePreset: 'vscode',
	customColors: { background: '#1e1e1e', foreground: '#cccccc', accent: '#3b8eea' },
	lineHeight: 22,
	rowGap: 14,
	columnMaxWidth: 840,
};

export const DEFAULT_BURST_DETECTION_SETTINGS = {
	burstDetectionEnabled: true,
	burstDetectionWindowMs: 300,
	burstDetectionThreshold: 8,
	burstDetectionHoldMs: 2000,
} as const;

export const DEFAULT_FILE_LIMIT_SETTINGS = {
	maxFileLines: 5000,
	maxAutoOpenDiffs: 50,
} as const;

/** 0 = no limit; the ceilings only stop typos */
export const MAX_FILE_LINES_CEILING = 200000;
export const MAX_AUTO_OPEN_DIFFS_CEILING = 1000;

export interface IFontOption {
	readonly label: string;
	readonly value: string;
}

/** Terminal fonts (the extension's `FONT_OPTIONS`) */
export const FONT_OPTIONS: readonly (IFontOption & { readonly primary: string })[] = [
	{ label: 'Consolas', value: 'Consolas, "Courier New", monospace', primary: 'Consolas' },
	{ label: 'Cascadia Code', value: '"Cascadia Code", "Cascadia Mono", Consolas, monospace', primary: 'Cascadia Code' },
	{ label: 'Cascadia Mono', value: '"Cascadia Mono", Consolas, monospace', primary: 'Cascadia Mono' },
	{ label: 'Fira Code', value: '"Fira Code", Consolas, monospace', primary: 'Fira Code' },
	{ label: 'JetBrains Mono', value: '"JetBrains Mono", Consolas, monospace', primary: 'JetBrains Mono' },
	{ label: 'Source Code Pro', value: '"Source Code Pro", Consolas, monospace', primary: 'Source Code Pro' },
	{ label: 'Hack', value: 'Hack, Consolas, monospace', primary: 'Hack' },
	{ label: 'Menlo / Monaco', value: 'Menlo, Monaco, "Courier New", monospace', primary: 'Menlo' },
	{ label: 'Ubuntu Mono', value: '"Ubuntu Mono", Consolas, monospace', primary: 'Ubuntu Mono' },
	{ label: 'IBM Plex Mono', value: '"IBM Plex Mono", Consolas, monospace', primary: 'IBM Plex Mono' },
	{ label: 'Roboto Mono', value: '"Roboto Mono", Consolas, monospace', primary: 'Roboto Mono' },
	{ label: 'SF Mono', value: '"SF Mono", Menlo, Consolas, monospace', primary: 'SF Mono' },
	{ label: 'Courier New', value: '"Courier New", Courier, monospace', primary: 'Courier New' },
];

/** Claude UI chat font; '' follows the workbench UI font */
export const CLAUDE_FONT_OPTIONS: readonly IFontOption[] = [
	{ label: 'Follow VS Code', value: '' },
	{ label: 'System UI (sans-serif)', value: 'system-ui, -apple-system, "Segoe UI", Ubuntu, sans-serif' },
	{ label: 'Inter', value: 'Inter, system-ui, sans-serif' },
	{ label: 'Segoe UI', value: '"Segoe UI", system-ui, sans-serif' },
	{ label: 'SF Pro (macOS)', value: '-apple-system, "SF Pro Text", system-ui, sans-serif' },
	{ label: 'Roboto', value: 'Roboto, system-ui, sans-serif' },
	{ label: 'Noto Sans', value: '"Noto Sans", system-ui, sans-serif' },
	{ label: 'Open Sans', value: '"Open Sans", system-ui, sans-serif' },
	{ label: 'Ubuntu', value: '"Ubuntu Sans", Ubuntu, system-ui, sans-serif' },
	{ label: 'Helvetica / Arial', value: '"Helvetica Neue", Helvetica, Arial, sans-serif' },
	{ label: 'Verdana', value: 'Verdana, Geneva, sans-serif' },
	...FONT_OPTIONS.map(f => ({ label: f.label, value: f.value })),
];

/** Claude UI command font (commands, code); '' follows `editor.fontFamily` */
export const CLAUDE_CODE_FONT_OPTIONS: readonly IFontOption[] = [
	{ label: 'Follow VS Code', value: '' },
	...FONT_OPTIONS.map(f => ({ label: f.label, value: f.value })),
];

/** A preset's colours, named as the xterm theme's */
export interface IAnsiTheme {
	readonly background: string;
	readonly foreground: string;
	readonly cursor: string;
	readonly selectionBackground: string;
	readonly black: string;
	readonly red: string;
	readonly green: string;
	readonly yellow: string;
	readonly blue: string;
	readonly magenta: string;
	readonly cyan: string;
	readonly white: string;
	readonly brightBlack: string;
	readonly brightRed: string;
	readonly brightGreen: string;
	readonly brightYellow: string;
	readonly brightBlue: string;
	readonly brightMagenta: string;
	readonly brightCyan: string;
	readonly brightWhite: string;
}

export interface ITerminalThemeDefinition {
	readonly id: string;
	readonly label: string;
	readonly group: 'dark' | 'light';
	readonly colors: IAnsiTheme;
}

/** The colour presets of the terminals and the Claude UI (`vscode` and `custom` are not listed) */
export const TERMINAL_THEMES: readonly ITerminalThemeDefinition[] = [
	// ---- Dark ----
	{
		id: 'default-dark', label: 'Default Dark', group: 'dark',
		colors: {
			background: '#1e1e1e', foreground: '#cccccc', cursor: '#ffffff', selectionBackground: '#264f78',
			black: '#000000', red: '#cd3131', green: '#0dbc79', yellow: '#e5e510',
			blue: '#2472c8', magenta: '#bc3fbc', cyan: '#11a8cd', white: '#e5e5e5',
			brightBlack: '#666666', brightRed: '#f14c4c', brightGreen: '#23d18b', brightYellow: '#f5f543',
			brightBlue: '#3b8eea', brightMagenta: '#d670d6', brightCyan: '#29b8db', brightWhite: '#ffffff',
		},
	},
	{
		id: 'solarized-dark', label: 'Solarized Dark', group: 'dark',
		colors: {
			background: '#002b36', foreground: '#93a1a1', cursor: '#93a1a1', selectionBackground: '#073642',
			black: '#073642', red: '#dc322f', green: '#859900', yellow: '#b58900',
			blue: '#268bd2', magenta: '#d33682', cyan: '#2aa198', white: '#eee8d5',
			brightBlack: '#586e75', brightRed: '#cb4b16', brightGreen: '#586e75', brightYellow: '#657b83',
			brightBlue: '#839496', brightMagenta: '#6c71c4', brightCyan: '#93a1a1', brightWhite: '#fdf6e3',
		},
	},
	{
		id: 'dracula', label: 'Dracula', group: 'dark',
		colors: {
			background: '#282a36', foreground: '#f8f8f2', cursor: '#f8f8f2', selectionBackground: '#44475a',
			black: '#21222c', red: '#ff5555', green: '#50fa7b', yellow: '#f1fa8c',
			blue: '#bd93f9', magenta: '#ff79c6', cyan: '#8be9fd', white: '#f8f8f2',
			brightBlack: '#6272a4', brightRed: '#ff6e6e', brightGreen: '#69ff94', brightYellow: '#ffffa5',
			brightBlue: '#d6acff', brightMagenta: '#ff92df', brightCyan: '#a4ffff', brightWhite: '#ffffff',
		},
	},
	{
		id: 'monokai', label: 'Monokai', group: 'dark',
		colors: {
			background: '#272822', foreground: '#f8f8f2', cursor: '#f8f8f0', selectionBackground: '#49483e',
			black: '#272822', red: '#f92672', green: '#a6e22e', yellow: '#f4bf75',
			blue: '#66d9ef', magenta: '#ae81ff', cyan: '#a1efe4', white: '#f8f8f2',
			brightBlack: '#75715e', brightRed: '#f92672', brightGreen: '#a6e22e', brightYellow: '#f4bf75',
			brightBlue: '#66d9ef', brightMagenta: '#ae81ff', brightCyan: '#a1efe4', brightWhite: '#f9f8f5',
		},
	},
	{
		id: 'one-dark', label: 'One Dark', group: 'dark',
		colors: {
			background: '#282c34', foreground: '#abb2bf', cursor: '#528bff', selectionBackground: '#3e4451',
			black: '#282c34', red: '#e06c75', green: '#98c379', yellow: '#e5c07b',
			blue: '#61afef', magenta: '#c678dd', cyan: '#56b6c2', white: '#abb2bf',
			brightBlack: '#5c6370', brightRed: '#e06c75', brightGreen: '#98c379', brightYellow: '#e5c07b',
			brightBlue: '#61afef', brightMagenta: '#c678dd', brightCyan: '#56b6c2', brightWhite: '#ffffff',
		},
	},
	{
		id: 'nord', label: 'Nord', group: 'dark',
		colors: {
			background: '#2e3440', foreground: '#d8dee9', cursor: '#d8dee9', selectionBackground: '#434c5e',
			black: '#3b4252', red: '#bf616a', green: '#a3be8c', yellow: '#ebcb8b',
			blue: '#81a1c1', magenta: '#b48ead', cyan: '#88c0d0', white: '#e5e9f0',
			brightBlack: '#4c566a', brightRed: '#bf616a', brightGreen: '#a3be8c', brightYellow: '#ebcb8b',
			brightBlue: '#81a1c1', brightMagenta: '#b48ead', brightCyan: '#8fbcbb', brightWhite: '#eceff4',
		},
	},
	{
		id: 'tokyo-night', label: 'Tokyo Night', group: 'dark',
		colors: {
			background: '#1a1b26', foreground: '#c0caf5', cursor: '#c0caf5', selectionBackground: '#283457',
			black: '#15161e', red: '#f7768e', green: '#9ece6a', yellow: '#e0af68',
			blue: '#7aa2f7', magenta: '#bb9af7', cyan: '#7dcfff', white: '#a9b1d6',
			brightBlack: '#414868', brightRed: '#f7768e', brightGreen: '#9ece6a', brightYellow: '#e0af68',
			brightBlue: '#7aa2f7', brightMagenta: '#bb9af7', brightCyan: '#7dcfff', brightWhite: '#c0caf5',
		},
	},
	{
		id: 'gruvbox-dark', label: 'Gruvbox Dark', group: 'dark',
		colors: {
			background: '#282828', foreground: '#ebdbb2', cursor: '#ebdbb2', selectionBackground: '#504945',
			black: '#282828', red: '#cc241d', green: '#98971a', yellow: '#d79921',
			blue: '#458588', magenta: '#b16286', cyan: '#689d6a', white: '#a89984',
			brightBlack: '#928374', brightRed: '#fb4934', brightGreen: '#b8bb26', brightYellow: '#fabd2f',
			brightBlue: '#83a598', brightMagenta: '#d3869b', brightCyan: '#8ec07c', brightWhite: '#ebdbb2',
		},
	},
	{
		id: 'catppuccin-mocha', label: 'Catppuccin Mocha', group: 'dark',
		colors: {
			background: '#1e1e2e', foreground: '#cdd6f4', cursor: '#f5e0dc', selectionBackground: '#45475a',
			black: '#45475a', red: '#f38ba8', green: '#a6e3a1', yellow: '#f9e2af',
			blue: '#89b4fa', magenta: '#f5c2e7', cyan: '#94e2d5', white: '#bac2de',
			brightBlack: '#585b70', brightRed: '#f38ba8', brightGreen: '#a6e3a1', brightYellow: '#f9e2af',
			brightBlue: '#89b4fa', brightMagenta: '#f5c2e7', brightCyan: '#94e2d5', brightWhite: '#a6adc8',
		},
	},
	{
		id: 'github-dark', label: 'GitHub Dark', group: 'dark',
		colors: {
			background: '#0d1117', foreground: '#c9d1d9', cursor: '#58a6ff', selectionBackground: '#264f78',
			black: '#484f58', red: '#ff7b72', green: '#3fb950', yellow: '#d29922',
			blue: '#58a6ff', magenta: '#bc8cff', cyan: '#39c5cf', white: '#b1bac4',
			brightBlack: '#6e7681', brightRed: '#ffa198', brightGreen: '#56d364', brightYellow: '#e3b341',
			brightBlue: '#79c0ff', brightMagenta: '#d2a8ff', brightCyan: '#56d4dd', brightWhite: '#f0f6fc',
		},
	},
	// ---- Light ----
	{
		id: 'solarized-light', label: 'Solarized Light', group: 'light',
		colors: {
			background: '#fdf6e3', foreground: '#657b83', cursor: '#657b83', selectionBackground: '#eee8d5',
			black: '#073642', red: '#dc322f', green: '#859900', yellow: '#b58900',
			blue: '#268bd2', magenta: '#d33682', cyan: '#2aa198', white: '#eee8d5',
			brightBlack: '#002b36', brightRed: '#cb4b16', brightGreen: '#586e75', brightYellow: '#657b83',
			brightBlue: '#839496', brightMagenta: '#6c71c4', brightCyan: '#93a1a1', brightWhite: '#fdf6e3',
		},
	},
	{
		id: 'github-light', label: 'GitHub Light', group: 'light',
		colors: {
			background: '#ffffff', foreground: '#24292f', cursor: '#0969da', selectionBackground: '#b6d6fb',
			black: '#24292f', red: '#cf222e', green: '#116329', yellow: '#4d2d00',
			blue: '#0969da', magenta: '#8250df', cyan: '#1b7c83', white: '#6e7781',
			brightBlack: '#57606a', brightRed: '#a40e26', brightGreen: '#1a7f37', brightYellow: '#633c01',
			brightBlue: '#218bff', brightMagenta: '#a475f9', brightCyan: '#3192aa', brightWhite: '#8c959f',
		},
	},
	{
		id: 'one-light', label: 'One Light', group: 'light',
		colors: {
			background: '#fafafa', foreground: '#383a42', cursor: '#526fff', selectionBackground: '#e5e5e6',
			black: '#383a42', red: '#e45649', green: '#50a14f', yellow: '#c18401',
			blue: '#4078f2', magenta: '#a626a4', cyan: '#0184bc', white: '#a0a1a7',
			brightBlack: '#4f525e', brightRed: '#e06c75', brightGreen: '#98c379', brightYellow: '#e5c07b',
			brightBlue: '#61afef', brightMagenta: '#c678dd', brightCyan: '#56b6c2', brightWhite: '#ffffff',
		},
	},
	{
		id: 'gruvbox-light', label: 'Gruvbox Light', group: 'light',
		colors: {
			background: '#fbf1c7', foreground: '#3c3836', cursor: '#3c3836', selectionBackground: '#d5c4a1',
			black: '#fbf1c7', red: '#cc241d', green: '#98971a', yellow: '#d79921',
			blue: '#458588', magenta: '#b16286', cyan: '#689d6a', white: '#7c6f64',
			brightBlack: '#928374', brightRed: '#9d0006', brightGreen: '#79740e', brightYellow: '#b57614',
			brightBlue: '#076678', brightMagenta: '#8f3f71', brightCyan: '#427b58', brightWhite: '#3c3836',
		},
	},
	{
		id: 'catppuccin-latte', label: 'Catppuccin Latte', group: 'light',
		colors: {
			background: '#eff1f5', foreground: '#4c4f69', cursor: '#dc8a78', selectionBackground: '#ccd0da',
			black: '#5c5f77', red: '#d20f39', green: '#40a02b', yellow: '#df8e1d',
			blue: '#1e66f5', magenta: '#ea76cb', cyan: '#179299', white: '#acb0be',
			brightBlack: '#6c6f85', brightRed: '#d20f39', brightGreen: '#40a02b', brightYellow: '#df8e1d',
			brightBlue: '#1e66f5', brightMagenta: '#ea76cb', brightCyan: '#179299', brightWhite: '#bcc0cc',
		},
	},
];

/**
 * The colours the terminals get over the VS Code theme's for a terminal look: none for `vscode`,
 * background, text and cursor for `custom`, the whole palette for a preset.
 */
export function terminalThemeOverride(settings: Pick<ITerminalLookSettings, 'themePreset' | 'customColors'>): Partial<IAnsiTheme> | undefined {
	if (settings.themePreset === 'custom') {
		const { background, foreground, cursor } = settings.customColors;
		return { background, foreground, cursor };
	}
	return TERMINAL_THEMES.find(theme => theme.id === settings.themePreset)?.colors;
}

/** A font Settings can download and install (the AI CLI host's `installFont`) */
export interface IInstallableFont {
	readonly displayName: string;
	readonly primary: string;
	readonly files: readonly { readonly url: string; readonly filename: string; readonly regName: string }[];
}

function githubFont(displayName: string, base: string, stem: string): IInstallableFont {
	return {
		displayName,
		primary: displayName,
		files: ['Regular', 'Bold'].map(weight => ({ url: `${base}/${stem}-${weight}.ttf`, filename: `${stem}-${weight}.ttf`, regName: `${displayName} ${weight} (TrueType)` })),
	};
}

/** The fonts with stable direct .ttf links (the extension's `INSTALLABLE_FONTS`) */
export const INSTALLABLE_FONTS: readonly IInstallableFont[] = [
	githubFont('Fira Code', 'https://github.com/tonsky/FiraCode/raw/master/distr/ttf', 'FiraCode'),
	githubFont('JetBrains Mono', 'https://github.com/JetBrains/JetBrainsMono/raw/master/fonts/ttf', 'JetBrainsMono'),
	githubFont('Source Code Pro', 'https://github.com/adobe-fonts/source-code-pro/raw/release/TTF', 'SourceCodePro'),
	githubFont('Hack', 'https://github.com/source-foundry/Hack/raw/master/build/ttf', 'Hack'),
	githubFont('IBM Plex Mono', 'https://github.com/IBM/plex/raw/master/IBM-Plex-Mono/fonts/complete/ttf', 'IBMPlexMono'),
];

export function findInstallableFont(primary: string): IInstallableFont | undefined {
	const key = primary.trim().toLowerCase();
	return INSTALLABLE_FONTS.find(font => font.primary.toLowerCase() === key);
}
