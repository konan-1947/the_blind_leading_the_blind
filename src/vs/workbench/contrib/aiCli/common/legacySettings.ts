/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** The extension's key (in its global state) for the font of its terminal panel */
const TERMINAL_KEY = 'ai-cli-diff-view.terminal.settings';
/** The font of its terminal panel when the user did not change it */
const TERMINAL_DEFAULTS = { fontFamily: 'Consolas, "Courier New", monospace', fontSize: 13 };

/** A setting to give the value the user chose in the extension */
export interface ILegacySetting {
	readonly key: string;
	readonly value: string | number;
}

function record(value: unknown): Record<string, unknown> | undefined {
	return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function fontList(value: unknown): string | undefined {
	return typeof value === 'string' && value.trim() && !/[;{}<>\\]/.test(value) ? value.trim() : undefined;
}

function inLimits(value: unknown, min: number, max: number): number | undefined {
	return typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.min(max, Math.max(min, value))) : undefined;
}

/**
 * The settings the user changed in the extension (its global state: one JSON object under its
 * id), as core settings: the terminal panel's font becomes `terminal.integrated.font*`. Values
 * left at the extension's defaults are not listed.
 */
export function readLegacySettings(raw: string | undefined): ILegacySetting[] {
	let state: Record<string, unknown> | undefined;
	try {
		state = record(raw ? JSON.parse(raw) : undefined);
	} catch {
		return [];
	}
	if (!state) {
		return [];
	}
	const settings: ILegacySetting[] = [];
	const terminal = record(state[TERMINAL_KEY]);
	if (terminal) {
		const fontFamily = fontList(terminal.fontFamily);
		if (fontFamily && fontFamily !== TERMINAL_DEFAULTS.fontFamily) {
			settings.push({ key: 'terminal.integrated.fontFamily', value: fontFamily });
		}
		const fontSize = inLimits(terminal.fontSize, 6, 32);
		if (fontSize !== undefined && fontSize !== TERMINAL_DEFAULTS.fontSize) {
			settings.push({ key: 'terminal.integrated.fontSize', value: fontSize });
		}
	}
	return settings;
}
