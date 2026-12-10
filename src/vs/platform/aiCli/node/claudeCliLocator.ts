/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { constants, promises as fs } from 'fs';
import * as path from '../../../base/common/path.js';
import { IProcessEnvironment } from '../../../base/common/platform.js';
import { IClaudeCliLocation } from '../common/aiCliHost.js';

export interface IClaudeCliSearch {
	/** `aiCli.claude.cliPath`, empty when not set. */
	readonly configured: string;
	/** Environment whose PATH is searched (the user's shell env). */
	readonly env: IProcessEnvironment;
	readonly home: string;
	/** Folder holding the SDK's per-platform packages (`node_modules`); a developer checkout has them. */
	readonly nodeModules?: string;
	readonly platform?: NodeJS.Platform;
	readonly arch?: string;
}

const SHIM_EXTENSIONS = new Set(['.cmd', '.bat', '.ps1']);
const RUNNABLE_EXTENSIONS = new Set(['.exe', '.js', '.mjs', '.cjs']);

/**
 * Finds the Claude Code CLI that backs the Agent SDK. Order: the `aiCli.claude.cliPath` setting,
 * then `claude` on PATH (the normal case), then well-known install locations, then the SDK's
 * per-platform binary (not shipped in the app, only in a developer checkout).
 */
export async function locateClaudeCli(search: IClaudeCliSearch): Promise<IClaudeCliLocation | undefined> {
	const platform = search.platform ?? process.platform;
	const configured = search.configured.trim();
	if (configured) {
		const target = await runnable(configured, platform);
		if (target) {
			return { path: target, source: 'setting' };
		}
	}

	const separator = platform === 'win32' ? ';' : ':';
	const names = platform === 'win32' ? ['claude.exe', 'claude.cmd', 'claude.bat', 'claude'] : ['claude'];
	for (const dir of (search.env.PATH ?? search.env.Path ?? '').split(separator)) {
		if (!dir) {
			continue;
		}
		for (const name of names) {
			const target = await runnable(path.join(dir, name), platform);
			if (target) {
				return { path: target, source: 'path' };
			}
		}
	}

	for (const candidate of knownLocations(search.home, search.env, platform)) {
		const target = await runnable(candidate, platform);
		if (target) {
			return { path: target, source: 'known-location' };
		}
	}

	if (search.nodeModules) {
		const binary = platform === 'win32' ? 'claude.exe' : 'claude';
		const arch = search.arch ?? process.arch;
		const variants = platform === 'linux' ? [`${platform}-${arch}`, `${platform}-${arch}-musl`] : [`${platform}-${arch}`];
		for (const variant of variants) {
			const candidate = path.join(search.nodeModules, '@anthropic-ai', `claude-agent-sdk-${variant}`, binary);
			if (await isExecutableFile(candidate, platform)) {
				return { path: candidate, source: 'bundled' };
			}
		}
	}
	return undefined;
}

async function runnable(candidate: string, platform: NodeJS.Platform): Promise<string | undefined> {
	return await isExecutableFile(candidate, platform) ? resolveCliTarget(candidate, platform) : undefined;
}

function knownLocations(home: string, env: IProcessEnvironment, platform: NodeJS.Platform): string[] {
	if (platform === 'win32') {
		const appData = env.APPDATA ?? path.join(home, 'AppData', 'Roaming');
		return [
			path.join(home, '.local', 'bin', 'claude.exe'),
			path.join(appData, 'npm', 'claude.cmd'),
			path.join(home, '.claude', 'local', 'claude.exe'),
		];
	}
	return [
		path.join(home, '.local', 'bin', 'claude'),
		path.join(home, '.claude', 'local', 'claude'),
		path.join(home, '.npm-global', 'bin', 'claude'),
		'/usr/local/bin/claude',
		'/opt/homebrew/bin/claude',
		'/usr/bin/claude',
	];
}

/**
 * Turns a found `claude` into something the SDK can spawn directly. The SDK spawns without a shell,
 * and Node on Windows refuses to spawn a `.cmd`/`.bat` that way (CVE-2024-27980). Those are
 * package-manager shims (npm, pnpm, yarn, bun, volta, scoop), so this runs what they launch: a
 * native `claude.exe`, or a `cli.js`. Undefined when a shim's target cannot be found.
 */
async function resolveCliTarget(candidate: string, platform: NodeJS.Platform): Promise<string | undefined> {
	if (!isShellShim(candidate, platform)) {
		// On Windows only real executables / JS entry points spawn without a shell
		// (npm also drops an extensionless sh script next to its .cmd shim).
		if (platform === 'win32' && !RUNNABLE_EXTENSIONS.has(path.extname(candidate).toLowerCase())) {
			return undefined;
		}
		// npm global / Homebrew installs are symlinks: spawn the real file.
		try {
			return await fs.realpath(candidate);
		} catch {
			return candidate;
		}
	}
	const dir = path.dirname(candidate);
	const fromShim = await readShimTarget(candidate, dir, platform);
	if (fromShim) {
		return fromShim;
	}
	// Layout of a global npm install next to its shim.
	const packageDir = path.join(dir, 'node_modules', '@anthropic-ai', 'claude-code');
	for (const file of [path.join(packageDir, 'bin', 'claude.exe'), path.join(packageDir, 'cli.js')]) {
		if (await isRunnableTarget(file, platform)) {
			return file;
		}
	}
	return undefined;
}

function isShellShim(candidate: string, platform: NodeJS.Platform): boolean {
	return platform === 'win32' && SHIM_EXTENSIONS.has(path.extname(candidate).toLowerCase());
}

/**
 * Shims quote the launched file relative to their own folder: `"%dp0%\node_modules\...\claude.exe"`
 * (npm cmd), `"%~dp0\..."` (bat), `"$basedir/node_modules/..."` (npm ps1). Absolute quoted paths
 * (volta, scoop) are taken as they are.
 */
async function readShimTarget(shim: string, dir: string, platform: NodeJS.Platform): Promise<string | undefined> {
	let text: string;
	try {
		if ((await fs.stat(shim)).size > 64 * 1024) {
			return undefined;
		}
		text = await fs.readFile(shim, 'utf8');
	} catch {
		return undefined;
	}
	for (const match of text.matchAll(/"([^"\r\n]+)"/g)) {
		const raw = match[1].replace(/%~?dp0%?/gi, `${dir}${path.sep}`).replace(/\$basedir/g, dir);
		if (!path.isAbsolute(raw)) {
			continue;
		}
		const target = path.normalize(raw);
		if (await isRunnableTarget(target, platform)) {
			return target;
		}
	}
	return undefined;
}

async function isRunnableTarget(candidate: string, platform: NodeJS.Platform): Promise<boolean> {
	return RUNNABLE_EXTENSIONS.has(path.extname(candidate).toLowerCase()) && await isExecutableFile(candidate, platform);
}

async function isExecutableFile(candidate: string, platform: NodeJS.Platform): Promise<boolean> {
	try {
		if (!(await fs.stat(candidate)).isFile()) {
			return false;
		}
		if (platform !== 'win32') {
			await fs.access(candidate, constants.X_OK);
		}
		return true;
	} catch {
		return false;
	}
}
