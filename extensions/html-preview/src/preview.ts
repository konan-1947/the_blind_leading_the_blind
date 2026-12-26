/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomBytes } from 'crypto';
import * as vscode from 'vscode';
import { DependencyWatcher } from './dependencyWatcher';
import { DiskFileRoot, FileRoot, FileStat } from './fileRoot';
import { relativeSegments, toRequestPath } from './paths';
import { PreviewServer } from './previewServer';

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

	private readonly _onDidChangeState = new vscode.EventEmitter<void>();
	readonly onDidChangeState = this._onDidChangeState.event;

	private readonly _watcher = new DependencyWatcher(() => this.onDidChangeFiles());
	private readonly _disposables: vscode.Disposable[] = [this._onDidChangeState, this._watcher];

	private readonly _root: vscode.Uri;
	private _server: PreviewServer | undefined;
	private _updates: Promise<void> = Promise.resolve();
	private _isExternalAllowed = false;
	private _isDeleted = false;
	private _isAsking = false;
	private _isDisposed = false;

	constructor(
		readonly uri: vscode.Uri,
		private readonly panel: vscode.WebviewPanel,
		private readonly extensionUri: vscode.Uri,
	) {
		this._root = getRootFolder(uri);
		this._watcher.add(uri);

		this._disposables.push(
			panel.webview.onDidReceiveMessage(message => this.onMessage(message)),
			panel.onDidChangeViewState(() => this._onDidChangeState.fire()),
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

	get isExternalAllowed(): boolean {
		return this._isExternalAllowed;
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

	async allowExternal(): Promise<void> {
		if (this._isExternalAllowed || this._isAsking) {
			return;
		}
		const allow = vscode.l10n.t("Allow for This Tab");
		const choice = await this.ask(
			vscode.l10n.t("Allow this page to use the network?"),
			vscode.l10n.t("Its scripts can read every file in the folder below, and could then send them to any website. Only allow this for pages you trust.\n\n{0}\n\nThis applies until you close this tab or reload the window.", this._root.scheme === 'file' ? this._root.fsPath : this._root.toString(true)),
			allow,
		);
		if (choice === allow) {
			this.setExternalAllowed(true);
		}
	}

	setExternalAllowed(value: boolean): void {
		if (this._isDisposed || this._isExternalAllowed === value) {
			return;
		}
		this._isExternalAllowed = value;
		this.render();
		this._onDidChangeState.fire();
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
			case 'allowExternal':
				this.allowExternal();
				break;
			case 'blockExternal':
				this.setExternalAllowed(false);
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
			: this._isExternalAllowed ? vscode.l10n.t("Preview {0} (network allowed)", name)
				: vscode.l10n.t("Preview {0}", name);
		this.panel.iconPath = new vscode.ThemeIcon(this._isExternalAllowed ? 'warning' : 'open-preview');
	}

	/** Starts over on a new origin, so that nothing of the page before keeps running with the old policy. */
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

		const policy = { scripts: vscode.workspace.isTrusted, external: this._isExternalAllowed };
		const helperScript = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(this.extensionUri, 'media', 'pageHelper.js'));
		const server = await PreviewServer.start({
			root: this._root.scheme === 'file' ? new DiskFileRoot(this._root.fsPath) : new WorkspaceFileRoot(this._root),
			policy,
			helperScript: new TextDecoder().decode(helperScript),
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
		this.panel.webview.html = this.getHtml(server.origin, policy, media);
		this.updateTitle();
	}

	private getHtml(origin: string, policy: { readonly scripts: boolean; readonly external: boolean }, media: vscode.Uri): string {
		const { webview } = this.panel;
		const nonce = randomBytes(16).toString('hex');
		const settings = { origin, entry: toRequestPath(relativeSegments(this._root.path, this.uri.path) ?? []), ...policy };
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
	<div class="bar"${policy.scripts ? ' hidden' : ''}>
		<span aria-hidden="true">&#x26D4;</span>
		<span class="text">${t(vscode.l10n.t("Restricted Mode: scripts of this page are turned off, because this workspace is not trusted."))}</span>
	</div>
	<div class="bar warning"${policy.external ? '' : ' hidden'}>
		<span aria-hidden="true">&#x26A0;</span>
		<span class="text">${t(vscode.l10n.t("NETWORK ALLOWED: this page can load from, and send to, any website."))}</span>
		<button data-action="blockExternal">${t(vscode.l10n.t("Block"))}</button>
	</div>
	<div id="blocked" class="bar" role="status" hidden>
		<span aria-hidden="true">&#x26D4;</span>
		<span class="text">${t(vscode.l10n.t("NETWORK BLOCKED: this page tried to use content from the internet, so it may look incomplete."))}</span>
		<button data-action="allowExternal">${t(vscode.l10n.t("Allow…"))}</button>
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
