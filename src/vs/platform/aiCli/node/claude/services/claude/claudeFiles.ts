/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Files behind the UI-side commands `/memory`, `/hooks`, `/status`,
 * `/permissions` and `/add-dir`: the
 * CLAUDE.md memory files and the settings files the CLI reads, at the same
 * places the CLI looks (`CLAUDE_CONFIG_DIR` replaces `~/.claude`).
 * The webview only ever names a file by kind; paths are resolved here.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from '../../../../../../base/common/path.js';
import type {
	ClaudeFileInfo,
	ClaudeFileKind,
	HookEntry,
	PermissionListName,
	PermissionEntry,
	SettingsFileKind
} from '../../shared/messages.js';

function claudeConfigDir(): string {
	const fromEnv = process.env.CLAUDE_CONFIG_DIR;
	return fromEnv && fromEnv.trim() ? fromEnv : path.join(os.homedir(), '.claude');
}

async function exists(file: string): Promise<boolean> {
	try {
		return (await fs.promises.stat(file)).isFile();
	} catch {
		return false;
	}
}

/**
 * Path of a memory or settings file. Project memory is `./CLAUDE.md`, or
 * `./.claude/CLAUDE.md` when only that one exists (the CLI reads both).
 */
export async function resolveClaudeFile(kind: ClaudeFileKind, cwd: string): Promise<string> {
	switch (kind) {
		case 'user-memory':
			return path.join(claudeConfigDir(), 'CLAUDE.md');
		case 'project-memory': {
			const root = path.join(cwd, 'CLAUDE.md');
			const nested = path.join(cwd, '.claude', 'CLAUDE.md');
			return !(await exists(root)) && (await exists(nested)) ? nested : root;
		}
		case 'local-memory':
			return path.join(cwd, 'CLAUDE.local.md');
		case 'user-settings':
			return path.join(claudeConfigDir(), 'settings.json');
		case 'project-settings':
			return path.join(cwd, '.claude', 'settings.json');
		case 'local-settings':
			return path.join(cwd, '.claude', 'settings.local.json');
	}
}

async function info(kind: ClaudeFileKind, cwd: string): Promise<ClaudeFileInfo> {
	const file = await resolveClaudeFile(kind, cwd);
	return { kind, path: file, exists: await exists(file) };
}

export function memoryFiles(cwd: string): Promise<ClaudeFileInfo[]> {
	return Promise.all((['project-memory', 'local-memory', 'user-memory'] as const).map((kind) => info(kind, cwd)));
}

/** Lowest precedence first, as the CLI merges them */
export function settingsFiles(cwd: string): Promise<ClaudeFileInfo[]> {
	return Promise.all((['user-settings', 'project-settings', 'local-settings'] as const).map((kind) => info(kind, cwd)));
}

/** Make a missing memory file (and its folder) so it can be opened for editing */
export async function ensureClaudeFile(file: string): Promise<void> {
	if (await exists(file)) {
		return;
	}
	await fs.promises.mkdir(path.dirname(file), { recursive: true });
	await fs.promises.writeFile(file, '', { flag: 'wx' });
}

/**
 * Hooks of every settings file, in the shape the CLI stores them:
 * `hooks: { <Event>: [{ matcher?, hooks: [{ type, command | prompt }] }] }`.
 */
export async function readHooks(cwd: string): Promise<{
	hooks: HookEntry[];
	errors: { source: ClaudeFileKind; error: string }[];
}> {
	const hooks: HookEntry[] = [];
	const errors: { source: ClaudeFileKind; error: string }[] = [];

	for (const file of await settingsFiles(cwd)) {
		if (!file.exists) {
			continue;
		}
		let settings: any;
		try {
			settings = JSON.parse(await fs.promises.readFile(file.path, 'utf8'));
		} catch (error) {
			errors.push({ source: file.kind, error: error instanceof Error ? error.message : String(error) });
			continue;
		}
		const byEvent = settings?.hooks;
		if (!byEvent || typeof byEvent !== 'object') {
			continue;
		}
		for (const [event, matchers] of Object.entries(byEvent)) {
			if (!Array.isArray(matchers)) {
				continue;
			}
			for (const group of matchers as any[]) {
				const list = Array.isArray(group?.hooks) ? group.hooks : [];
				for (const hook of list) {
					const command = typeof hook?.command === 'string'
						? hook.command
						: typeof hook?.prompt === 'string' ? hook.prompt : '';
					hooks.push({
						event,
						matcher: typeof group?.matcher === 'string' && group.matcher ? group.matcher : undefined,
						command,
						hookType: typeof hook?.type === 'string' ? hook.type : 'command',
						source: file.kind
					});
				}
			}
		}
	}

	return { hooks, errors };
}

// ============================================================================
// `/permissions`, `/add-dir`: lists under `permissions` in the settings files
// ============================================================================

const PERMISSION_LISTS: readonly PermissionListName[] = ['allow', 'ask', 'deny', 'additionalDirectories'];

/**
 * Every entry of `permissions.allow / ask / deny / additionalDirectories` in
 * the user, project and local settings, lowest precedence first.
 */
export async function readPermissions(cwd: string): Promise<{
	entries: PermissionEntry[];
	errors: { source: ClaudeFileKind; error: string }[];
}> {
	const entries: PermissionEntry[] = [];
	const errors: { source: ClaudeFileKind; error: string }[] = [];

	for (const file of await settingsFiles(cwd)) {
		if (!file.exists) {
			continue;
		}
		let settings: any;
		try {
			settings = JSON.parse(await fs.promises.readFile(file.path, 'utf8'));
		} catch (error) {
			errors.push({ source: file.kind, error: error instanceof Error ? error.message : String(error) });
			continue;
		}
		const permissions = settings?.permissions;
		if (!permissions || typeof permissions !== 'object') {
			continue;
		}
		for (const list of PERMISSION_LISTS) {
			const values = permissions[list];
			if (!Array.isArray(values)) {
				continue;
			}
			for (const value of values) {
				if (typeof value === 'string' && value.trim()) {
					entries.push({ list, value, source: file.kind as SettingsFileKind });
				}
			}
		}
	}

	return { entries, errors };
}

/**
 * Add a value to (or remove it from) one `permissions` list of a settings
 * file, keeping every other key. A missing file is created; one that is not
 * valid JSON is left alone (the error is thrown, the user fixes it by hand).
 */
export async function updatePermissionList(
	cwd: string,
	source: SettingsFileKind,
	list: PermissionListName,
	action: 'add' | 'remove',
	value: string
): Promise<void> {
	if (!PERMISSION_LISTS.includes(list)) {
		throw new Error(`Unknown permission list: ${list}`);
	}
	const file = await resolveClaudeFile(source, cwd);
	let settings: any = {};
	if (await exists(file)) {
		const text = await fs.promises.readFile(file, 'utf8');
		if (text.trim()) {
			settings = JSON.parse(text);
		}
		if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
			throw new Error(`${file} does not hold a JSON object`);
		}
	} else if (action === 'remove') {
		return;
	}

	const permissions = settings.permissions && typeof settings.permissions === 'object' && !Array.isArray(settings.permissions)
		? settings.permissions
		: (settings.permissions = {});
	const current: unknown[] = Array.isArray(permissions[list]) ? permissions[list] : [];

	if (action === 'add') {
		if (current.includes(value)) {
			return;
		}
		permissions[list] = [...current, value];
	} else {
		const next = current.filter((item) => item !== value);
		if (next.length === current.length) {
			return;
		}
		if (next.length) {
			permissions[list] = next;
		} else {
			delete permissions[list];
		}
	}

	await fs.promises.mkdir(path.dirname(file), { recursive: true });
	await fs.promises.writeFile(file, `${JSON.stringify(settings, null, 2)}\n`, 'utf8');
}

/** CLAUDE_CONFIG_DIR/cache/changelog.md, which the CLI keeps for `/release-notes` */
export function changelogFile(): string {
	return path.join(claudeConfigDir(), 'cache', 'changelog.md');
}
