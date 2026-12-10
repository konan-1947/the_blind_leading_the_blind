/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as cp from 'child_process';
import { IProcessEnvironment } from '../../../base/common/platform.js';
import { URI } from '../../../base/common/uri.js';

/**
 * Files copied in the OS file manager (absolute paths), read from the native clipboard: Windows
 * FileDropList, macOS file URLs, Linux text/uri-list (Wayland wl-paste, else X11 xclip). Empty when
 * there are none or the tool is missing.
 */
export async function readClipboardFiles(env: IProcessEnvironment): Promise<string[]> {
	const run = (cmd: string, args: string[]) => new Promise<string>(resolve => {
		cp.execFile(cmd, args, { timeout: 2000, windowsHide: true, env }, (err, out) => resolve(err ? '' : String(out)));
	});
	const lines = (text: string) => text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
	if (process.platform === 'win32') {
		return lines(await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
			'[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Clipboard -Format FileDropList | ForEach-Object { $_.FullName }']));
	}
	if (process.platform === 'darwin') {
		return lines(await run('osascript', ['-l', 'JavaScript', '-e',
			'ObjC.import("AppKit");var u=$.NSPasteboard.generalPasteboard.readObjectsForClassesOptions($([$.NSURL]),$());var r=[];for(var i=0;i<(u.js||[]).length;i++)r.push(u.js[i].path.js);r.join("\\n")']));
	}
	let out = env.WAYLAND_DISPLAY ? await run('wl-paste', ['--no-newline', '--type', 'text/uri-list']) : '';
	if (!out) {
		out = await run('xclip', ['-selection', 'clipboard', '-t', 'text/uri-list', '-o']);
	}
	return lines(out).filter(line => line.startsWith('file://')).map(line => {
		try {
			return URI.parse(line).fsPath;
		} catch {
			return '';
		}
	}).filter(Boolean);
}
