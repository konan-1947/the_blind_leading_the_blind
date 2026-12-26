/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as vscode from 'vscode';
import { HtmlPreview } from './preview';

const viewType = 'htmlPreview.editor';

class HtmlPreviewManager implements vscode.CustomReadonlyEditorProvider {

	/** At most one for each file, as the editor does not support more of them. */
	private readonly _previews = new Map<string, HtmlPreview>();

	private readonly _statusBarItem = vscode.window.createStatusBarItem('htmlPreview.network', vscode.StatusBarAlignment.Right, 100);

	constructor(private readonly extensionUri: vscode.Uri) {
		this._statusBarItem.name = vscode.l10n.t("HTML Preview Network Access");
	}

	dispose(): void {
		this._statusBarItem.dispose();
		for (const preview of this._previews.values()) {
			preview.dispose();
		}
		this._previews.clear();
	}

	openCustomDocument(uri: vscode.Uri): vscode.CustomDocument {
		return { uri, dispose: () => { } };
	}

	resolveCustomEditor(document: vscode.CustomDocument, panel: vscode.WebviewPanel): void {
		const key = document.uri.toString();
		const preview = new HtmlPreview(document.uri, panel, this.extensionUri);
		this._previews.get(key)?.dispose();
		this._previews.set(key, preview);
		preview.onDidChangeState(() => this.updateState());
		panel.onDidDispose(() => {
			preview.dispose();
			if (this._previews.get(key) === preview) {
				this._previews.delete(key);
			}
			this.updateState();
		});
		this.updateState();
	}

	get activePreview(): HtmlPreview | undefined {
		return [...this._previews.values()].find(preview => preview.isActive);
	}

	/** The preview whose button was used, or else the active one. */
	getPreview(uri: unknown): HtmlPreview | undefined {
		return uri instanceof vscode.Uri ? this._previews.get(uri.toString()) : this.activePreview;
	}

	private updateState(): void {
		const allowed = [...this._previews.values()].filter(preview => preview.isExternalAllowed).map(preview => preview.uri.toString());
		vscode.commands.executeCommand('setContext', 'htmlPreview.externalUris', allowed);

		const active = this.activePreview;
		if (!active) {
			this._statusBarItem.hide();
			return;
		}
		if (active.isExternalAllowed) {
			this._statusBarItem.text = `$(warning) ${vscode.l10n.t("Network: Allowed")}`;
			this._statusBarItem.tooltip = vscode.l10n.t("The page in the HTML preview can use the internet. Click to block it.");
			this._statusBarItem.command = 'htmlPreview.blockExternal';
		} else {
			this._statusBarItem.text = `$(shield) ${vscode.l10n.t("Network: Blocked")}`;
			this._statusBarItem.tooltip = vscode.l10n.t("The page in the HTML preview can only use files of its folder. Click to allow the internet for this tab.");
			this._statusBarItem.command = 'htmlPreview.allowExternal';
		}
		this._statusBarItem.show();
	}
}

/** The file a command is about: from the menu it was picked in, or else of the active editor. */
function getResource(uri: unknown): vscode.Uri | undefined {
	return uri instanceof vscode.Uri ? uri : vscode.window.activeTextEditor?.document.uri;
}

async function showSource(preview: HtmlPreview): Promise<void> {
	const visible = vscode.window.visibleTextEditors.find(editor => editor.document.uri.toString() === preview.uri.toString() && editor.viewColumn);
	await vscode.commands.executeCommand('vscode.openWith', preview.uri, 'default', visible?.viewColumn ?? preview.viewColumn);
}

export function activate(context: vscode.ExtensionContext): void {
	const manager = new HtmlPreviewManager(context.extensionUri);

	context.subscriptions.push(
		manager,
		vscode.window.registerCustomEditorProvider(viewType, manager),

		vscode.commands.registerCommand('htmlPreview.openToSide', async (uri?: unknown) => {
			const resource = getResource(uri);
			if (resource) {
				await vscode.commands.executeCommand('vscode.openWith', resource, viewType, vscode.ViewColumn.Beside);
			}
		}),
		vscode.commands.registerCommand('htmlPreview.open', async (uri?: unknown) => {
			const resource = getResource(uri);
			if (!resource) {
				return;
			}
			if (vscode.window.activeTextEditor?.document.uri.toString() === resource.toString()) {
				await vscode.commands.executeCommand('reopenActiveEditorWith', viewType);
			} else {
				await vscode.commands.executeCommand('vscode.openWith', resource, viewType, vscode.ViewColumn.Active);
			}
		}),
		vscode.commands.registerCommand('htmlPreview.reload', (uri?: unknown) => manager.getPreview(uri)?.reload()),
		vscode.commands.registerCommand('htmlPreview.showSource', async (uri?: unknown) => {
			const preview = manager.getPreview(uri);
			if (preview) {
				await showSource(preview);
			}
		}),
		vscode.commands.registerCommand('htmlPreview.allowExternal', (uri?: unknown) => manager.getPreview(uri)?.allowExternal()),
		vscode.commands.registerCommand('htmlPreview.blockExternal', (uri?: unknown) => manager.getPreview(uri)?.setExternalAllowed(false)),
	);
}
