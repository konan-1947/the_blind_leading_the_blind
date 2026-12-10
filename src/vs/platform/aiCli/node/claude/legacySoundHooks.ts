/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { promises as fs } from 'fs';
import { join } from '../../../../base/common/path.js';

/** The sound files the AI CLI Diff View extension's hooks played */
const LEGACY_SOUNDS: Record<string, string> = {
	Notification: 'C:\\Windows\\Media\\Alarm10.wav',
	Stop: 'C:\\Windows\\Media\\tada.wav',
};

function isLegacySoundHook(event: string, entry: unknown): boolean {
	const hooks = (entry as { hooks?: unknown } | undefined)?.hooks;
	if (!Array.isArray(hooks) || hooks.length !== 1) {
		return false;
	}
	const hook = hooks[0] as { type?: unknown; shell?: unknown; command?: unknown };
	return hook.type === 'command' && hook.shell === 'powershell'
		&& hook.command === `(New-Object System.Media.SoundPlayer '${LEGACY_SOUNDS[event]}').PlaySync()`;
}

/**
 * Claude settings (`settings.json` parsed) without the Notification/Stop hooks the extension wrote
 * for its sounds (Windows); undefined when there are none. Other hooks, even on those events, stay.
 */
export function withoutLegacySoundHooks(settings: unknown): Record<string, unknown> | undefined {
	if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
		return undefined;
	}
	const hooks = (settings as { hooks?: unknown }).hooks;
	if (!hooks || typeof hooks !== 'object' || Array.isArray(hooks)) {
		return undefined;
	}
	const next: Record<string, unknown> = { ...hooks as Record<string, unknown> };
	let changed = false;
	for (const event of Object.keys(LEGACY_SOUNDS)) {
		const entries = next[event];
		if (!Array.isArray(entries)) {
			continue;
		}
		const kept = entries.filter(entry => !isLegacySoundHook(event, entry));
		if (kept.length !== entries.length) {
			changed = true;
			if (kept.length) {
				next[event] = kept;
			} else {
				delete next[event];
			}
		}
	}
	return changed ? { ...settings as Record<string, unknown>, hooks: next } : undefined;
}

/**
 * Removes the extension's sound hooks from `<configDir>/settings.json` (core plays the sounds now).
 * Returns whether the file changed; an unreadable or unparsable file is left alone.
 */
export async function removeLegacySoundHooks(configDir: string): Promise<boolean> {
	const file = join(configDir, 'settings.json');
	let settings: unknown;
	try {
		settings = JSON.parse(await fs.readFile(file, 'utf8'));
	} catch {
		return false;
	}
	const next = withoutLegacySoundHooks(settings);
	if (!next) {
		return false;
	}
	await fs.writeFile(file, JSON.stringify(next, null, 2), 'utf8');
	return true;
}
