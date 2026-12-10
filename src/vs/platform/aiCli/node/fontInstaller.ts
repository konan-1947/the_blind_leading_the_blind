/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFile } from 'child_process';
import { promises as fs } from 'fs';
import type * as https from 'https';
import { homedir } from 'os';
import { promisify } from 'util';
import { basename, join } from '../../../base/common/path.js';
import { IAiCliFontInstallResult, IAiCliInstallableFont } from '../common/fonts.js';

const execFileP = promisify(execFile);

/**
 * Installs a font for the current user (ported from the extension's fontInstaller.ts; the list of
 * fonts is in the Settings popup's data, workbench/contrib/aiCli/common/agentSettingsData.ts).
 */
export async function installFont(font: IAiCliInstallableFont, onProgress: (message: string) => void): Promise<IAiCliFontInstallResult> {
	const targetDir = getFontDir();
	await fs.mkdir(targetDir, { recursive: true });

	for (const file of font.files) {
		if (basename(file.filename) !== file.filename) {
			throw new Error(`Bad font file name: ${file.filename}`);
		}
		onProgress(`Downloading ${file.filename}…`);
		const buf = await downloadBinary(file.url);
		const dest = join(targetDir, file.filename);
		await fs.writeFile(dest, buf);

		if (process.platform === 'win32') {
			onProgress(`Registering ${file.filename}…`);
			await registerWindowsFont(file.regName, dest);
		}
	}

	if (process.platform === 'linux') {
		try {
			onProgress('Refreshing font cache…');
			await execFileP('fc-cache', ['-f', targetDir]);
		} catch {
			// fc-cache may be missing; the user's font config picks the font up eventually
		}
	}

	return { targetDir, restartRecommended: process.platform === 'win32' };
}

function getFontDir(): string {
	const home = homedir();
	switch (process.platform) {
		case 'win32': {
			const local = process.env['LOCALAPPDATA'] || join(home, 'AppData', 'Local');
			return join(local, 'Microsoft', 'Windows', 'Fonts');
		}
		case 'darwin':
			return join(home, 'Library', 'Fonts');
		default:
			return join(home, '.local', 'share', 'fonts');
	}
}

async function registerWindowsFont(regName: string, filePath: string): Promise<void> {
	await execFileP('reg', [
		'add',
		'HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Fonts',
		'/v', regName,
		'/t', 'REG_SZ',
		'/d', filePath,
		'/f',
	]);
}

async function downloadBinary(url: string, redirectsLeft = 6): Promise<Buffer> {
	const { get } = await import('https') as typeof https;
	return new Promise((resolve, reject) => {
		let parsed: URL;
		try {
			parsed = new URL(url);
		} catch (e) {
			return reject(e);
		}
		if (parsed.protocol !== 'https:') {
			return reject(new Error(`Not an https URL: ${url}`));
		}
		const req = get(
			{
				hostname: parsed.hostname,
				path: parsed.pathname + parsed.search,
				port: parsed.port || 443,
				headers: { 'User-Agent': 'ai-cli-diff-view-vscode' },
			},
			res => {
				const status = res.statusCode || 0;
				if (status >= 300 && status < 400 && res.headers.location) {
					res.resume();
					if (redirectsLeft <= 0) {
						return reject(new Error('Too many redirects'));
					}
					const next = new URL(res.headers.location, url).toString();
					downloadBinary(next, redirectsLeft - 1).then(resolve, reject);
					return;
				}
				if (status !== 200) {
					res.resume();
					return reject(new Error(`HTTP ${status} for ${url}`));
				}
				const chunks: Buffer[] = [];
				res.on('data', (c: Buffer) => chunks.push(c));
				res.on('end', () => resolve(Buffer.concat(chunks)));
				res.on('error', reject);
			}
		);
		req.on('error', reject);
		req.setTimeout(45000, () => req.destroy(new Error('Download timeout')));
	});
}
