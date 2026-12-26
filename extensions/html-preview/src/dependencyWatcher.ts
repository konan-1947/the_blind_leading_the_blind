/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';

const debounceMs = 250;
const maxDelayMs = 2000;
const maxFolders = 500;

/** Tells when one of the files that a preview uses changes on disk, whoever changes it. */
export class DependencyWatcher {

	private readonly _files = new Set<string>();
	private readonly _folders = new Map<string, vscode.Disposable>();
	private _timer: ReturnType<typeof setTimeout> | undefined;
	private _firstChange: number | undefined;

	constructor(private readonly onDidChange: () => void) { }

	add(file: vscode.Uri): void {
		this._files.add(file.toString());

		// One watcher per folder, not a recursive one: a file outside of the workspace can be in a huge folder
		const folder = vscode.Uri.joinPath(file, '..');
		const key = folder.toString();
		if (this._folders.has(key) || this._folders.size >= maxFolders) {
			return;
		}
		const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder, '*'));
		const listener = (uri: vscode.Uri) => {
			if (this._files.has(uri.toString())) {
				this.schedule();
			}
		};
		watcher.onDidChange(listener);
		watcher.onDidCreate(listener);
		watcher.onDidDelete(listener);
		this._folders.set(key, watcher);
	}

	dispose(): void {
		clearTimeout(this._timer);
		for (const watcher of this._folders.values()) {
			watcher.dispose();
		}
		this._folders.clear();
		this._files.clear();
	}

	private schedule(): void {
		const now = Date.now();
		this._firstChange ??= now;
		clearTimeout(this._timer);
		this._timer = setTimeout(() => {
			this._firstChange = undefined;
			this.onDidChange();
		}, Math.max(0, Math.min(debounceMs, this._firstChange + maxDelayMs - now)));
	}
}
