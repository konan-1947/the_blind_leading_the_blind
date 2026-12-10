/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Terminals of the Agent page (the old extension's terminal tabs): a shell in a pty run by the AI
 * CLI host, mirrored into a headless xterm so a page built later can redraw the screen exactly.
 */

export interface IAiCliPtyStart {
	/** The page's tab id (`s1`, `s2`, ...) */
	readonly id: string;
	readonly cwd: string;
	readonly cols: number;
	readonly rows: number;
	/** The user's default shell; the host falls back to $SHELL / %ComSpec% */
	readonly shell?: string;
}

export interface IAiCliPtySnapshot {
	readonly id: string;
	/** The screen and scrollback as escape sequences (xterm's serialize addon) */
	readonly serialized: string;
	readonly cols: number;
	readonly rows: number;
	readonly exited: boolean;
	readonly exitCode: number;
	/** Title the shell last set (OSC 0/2) */
	readonly title: string;
	readonly pid: number | undefined;
}

export type IAiCliPtyEvent =
	| { readonly type: 'data'; readonly id: string; readonly data: string }
	| { readonly type: 'exit'; readonly id: string; readonly code: number }
	| { readonly type: 'title'; readonly id: string; readonly title: string }
	| { readonly type: 'error'; readonly id: string; readonly message: string };

/** A font the Settings popover can install (the extension's `INSTALLABLE_FONTS` entry). */
export interface IAiCliInstallableFont {
	readonly displayName: string;
	readonly files: readonly { readonly url: string; readonly filename: string; readonly regName: string }[];
}

export interface IAiCliFontInstallResult {
	readonly targetDir: string;
	/** Windows: Electron reads the system font list at start, so the font shows after a restart */
	readonly restartRecommended: boolean;
}
