/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomBytes } from 'crypto';
import * as vscode from 'vscode';
import { DependencyWatcher } from './dependencyWatcher';
import { DiskFileRoot, FileRoot, FileStat } from './fileRoot';
import { relativeSegments, toRequestPath } from './paths';
import { AllowedScripts, PreviewServer } from './previewServer';

/** The folder a preview of `file` may read from. */
function getRootFolder(file: vscode.Uri): vscode.Uri {
	const folder = vscode.workspace.getWorkspaceFolder(file)?.uri;
	return folder && relativeSegments(folder.path, file.path)?.length ? folder : vscode.Uri.joinPath(file, '..');
}

/** For folders that are not on this machine. */
class WorkspaceFileRoot implements FileRoot {

	constructor(private readonly root: vscode.Uri) { }

	async stat(segments: readonly string[]): Promise<FileStat | undefined> {
		try {
			const stat = await vscode.workspace.fs.stat(vscode.Uri.joinPath(this.root, ...segments));
			return { type: stat.type & vscode.FileType.Directory ? 'directory' : 'file', size: stat.size };
		} catch {
			return undefined;
		}
	}

	async read(segments: readonly string[], start: number, end: number): Promise<Uint8Array> {
		const content = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(this.root, ...segments));
		return content.subarray(start, end + 1);
	}
}

export class HtmlPreview {

	private readonly _watcher = new DependencyWatcher(() => this.onDidChangeFiles());
	private readonly _disposables: vscode.Disposable[] = [this._watcher];

	private readonly _root: vscode.Uri;
	private _server: PreviewServer | undefined;
	private _updates: Promise<void> = Promise.resolve();
	private _isDeleted = false;
	private _isAsking = false;
	private _isDisposed = false;

	constructor(
		readonly uri: vscode.Uri,
		private readonly panel: vscode.WebviewPanel,
		private readonly extensionUri: vscode.Uri,
		/** The files whose scripts the user let run. */
		private readonly filesWithScripts: Set<string>,
	) {
		this._root = getRootFolder(uri);
		this._watcher.add(uri);

		this._disposables.push(
			panel.webview.onDidReceiveMessage(message => this.onMessage(message)),
			vscode.workspace.onDidGrantWorkspaceTrust(() => this.render()),
		);
		this.render();
	}

	get isActive(): boolean {
		return this.panel.active;
	}

	get viewColumn(): vscode.ViewColumn | undefined {
		return this.panel.viewColumn;
	}

	dispose(): void {
		this._isDisposed = true;
		this._server?.dispose();
		for (const disposable of this._disposables) {
			disposable.dispose();
		}
	}

	reload(): void {
		this.checkDeleted().then(() => this.panel.webview.postMessage({ type: 'load' }));
	}

	private async ask(message: string, detail: string, action: string): Promise<string | undefined> {
		this._isAsking = true;
		try {
			return await vscode.window.showWarningMessage(message, { modal: true, detail }, action);
		} finally {
			this._isAsking = false;
		}
	}

	private onDidChangeFiles(): void {
		const wasDeleted = this._isDeleted;
		this.checkDeleted().then(() => {
			if (!this._isDisposed && !this._isDeleted) {
				this.panel.webview.postMessage({ type: wasDeleted ? 'load' : 'reload' });
			}
		});
	}

	private async checkDeleted(): Promise<void> {
		let isDeleted = false;
		try {
			await vscode.workspace.fs.stat(this.uri);
		} catch {
			isDeleted = true;
		}
		if (!this._isDisposed) {
			this._isDeleted = isDeleted;
			this.panel.webview.postMessage({ type: 'deleted', value: isDeleted });
			this.updateTitle();
		}
	}

	/** The messages come from previewFrame.ts. A `url` was chosen by the page. */
	private onMessage(message: { readonly type?: unknown; readonly url?: unknown } | undefined): void {
		switch (message?.type) {
			case 'ready':
				this.checkDeleted();
				break;
			case 'reload':
				this.reload();
				break;
			case 'runScripts':
				this.filesWithScripts.add(this.uri.toString());
				this.render();
				break;
			case 'openLink':
				if (typeof message.url === 'string') {
					this.openLink(message.url);
				}
				break;
		}
	}

	/** Always asks, since the page can call this by itself, and can put what it read in the address. */
	private async openLink(url: string): Promise<void> {
		if (!/^(https?|mailto):/i.test(url) || !this.panel.active || this._isAsking) {
			return;
		}
		const open = vscode.l10n.t("Open");
		const shown = url.length > 600 ? vscode.l10n.t("{0}… ({1} characters in total)", url.slice(0, 600), url.length) : url;
		if (await this.ask(vscode.l10n.t("Open this link outside of the preview?"), shown, open) === open) {
			await vscode.env.openExternal(vscode.Uri.parse(url, true));
		}
	}

	private updateTitle(): void {
		const name = this.uri.path.slice(this.uri.path.lastIndexOf('/') + 1);
		this.panel.title = this._isDeleted ? vscode.l10n.t("Preview {0} (deleted)", name)
			: vscode.l10n.t("Preview {0}", name);
		this.panel.iconPath = new vscode.ThemeIcon('open-preview');
	}

	/** Starts over on a new origin, so that nothing of the page before stays. */
	private render(): void {
		this._updates = this._updates.then(() => this.doRender()).catch(error => {
			if (!this._isDisposed) {
				vscode.window.showErrorMessage(vscode.l10n.t("Could not open the HTML preview: {0}", String(error?.message ?? error)));
			}
		});
	}

	private async doRender(): Promise<void> {
		if (this._isDisposed) {
			return;
		}

		// Files open as a preview by default, so the scripts of a page wait until the user asks for them
		const scripts: AllowedScripts = !vscode.workspace.isTrusted ? 'none' : this.filesWithScripts.has(this.uri.toString()) ? 'all' : 'helper';
		const helperScript = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(this.extensionUri, 'media', 'pageHelper.js'));
		const server = await PreviewServer.start({
			root: this._root.scheme === 'file' ? new DiskFileRoot(this._root.fsPath) : new WorkspaceFileRoot(this._root),
			scripts,
			helperScript: new TextDecoder().decode(helperScript),
			onDidBlockScripts: () => {
				if (!this._isDisposed) {
					this.panel.webview.postMessage({ type: 'blockedScripts' });
				}
			},
			onDidRequestFile: segments => {
				if (!this._isDisposed) {
					this._watcher.add(vscode.Uri.joinPath(this._root, ...segments));
				}
			},
		});
		this._server?.dispose();
		this._server = server;
		if (this._isDisposed) {
			server.dispose();
			return;
		}

		const media = vscode.Uri.joinPath(this.extensionUri, 'media');
		this.panel.webview.options = {
			enableScripts: true,
			enableForms: true, // The sandbox of a frame also applies to the frames in it
			enableCommandUris: false,
			localResourceRoots: [media], // The page is not loaded through the webview
		};
		this.panel.webview.html = this.getHtml(server.origin, scripts, media);
		this.updateTitle();
	}

	private getHtml(origin: string, scripts: AllowedScripts, media: vscode.Uri): string {
		const { webview } = this.panel;
		const nonce = randomBytes(16).toString('hex');
		const settings = { origin, entry: toRequestPath(relativeSegments(this._root.path, this.uri.path) ?? []), scripts: scripts !== 'none' };
		const t = (message: string) => escapeHtml(message);

		return /* html */`<!DOCTYPE html>
<html lang="en">
<head>
	<meta charset="UTF-8">
	<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src ${webview.cspSource}; frame-src ${origin};">
	<meta id="settings" data-settings="${escapeHtml(JSON.stringify(settings))}">
	<link rel="stylesheet" href="${escapeHtml(webview.asWebviewUri(vscode.Uri.joinPath(media, 'previewFrame.css')).toString())}">
	<title>${t(vscode.l10n.t("HTML Preview"))}</title>
</head>
<body>
	<div id="blocked" class="bar" role="status" hidden>
		<span aria-hidden="true">&#x26D4;</span>
		<span class="text">${t(vscode.l10n.t("Scripts of this page are turned off. Run them only if you trust the page: they can read the files of this folder and use the internet."))}</span>
		<button data-action="runScripts">${t(vscode.l10n.t("Run Scripts"))}</button>
	</div>
	<div class="bar"${scripts === 'none' ? '' : ' hidden'}>
		<span aria-hidden="true">&#x26D4;</span>
		<span class="text">${t(vscode.l10n.t("Restricted Mode: scripts of this page are turned off, because this workspace is not trusted."))}</span>
	</div>
	<div id="deleted" role="alert" hidden>
		<h2><span aria-hidden="true">&#x2716;</span> ${t(vscode.l10n.t("This file no longer exists"))}</h2>
		<p>${t(this.uri.scheme === 'file' ? this.uri.fsPath : this.uri.toString(true))}</p>
		<p>${t(vscode.l10n.t("The preview comes back by itself when the file does."))}</p>
		<button data-action="reload">${t(vscode.l10n.t("Try Again"))}</button>
	</div>
	<div id="content"></div>
	<script nonce="${nonce}" src="${escapeHtml(webview.asWebviewUri(vscode.Uri.joinPath(media, 'previewFrame.js')).toString())}"></script>
</body>
</html>`;
	}
}

function escapeHtml(value: string): string {
	return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
