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

	/** Until the window closes or reloads. */
	private readonly _filesWithScripts = new Set<string>();

	constructor(private readonly extensionUri: vscode.Uri) { }

	dispose(): void {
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
		const preview = new HtmlPreview(document.uri, panel, this.extensionUri, this._filesWithScripts);
		this._previews.get(key)?.dispose();
		this._previews.set(key, preview);
		panel.onDidDispose(() => {
			preview.dispose();
			if (this._previews.get(key) === preview) {
				this._previews.delete(key);
			}
		});
	}

	get activePreview(): HtmlPreview | undefined {
		return [...this._previews.values()].find(preview => preview.isActive);
	}

	/** The preview whose button was used, or else the active one. */
	getPreview(uri: unknown): HtmlPreview | undefined {
		return uri instanceof vscode.Uri ? this._previews.get(uri.toString()) : this.activePreview;
	}
}

/** The file a command is about: from the menu it was picked in, or else of the active editor. */
function getResource(uri: unknown): vscode.Uri | undefined {
	return uri instanceof vscode.Uri ? uri : vscode.window.activeTextEditor?.document.uri;
}

async function showSource(preview: HtmlPreview): Promise<void> {
	const visible = vscode.window.visibleTextEditors.find(editor => editor.document.uri.toString() === preview.uri.toString() && editor.viewColumn);
	if (!visible && preview.isActive) {
		await vscode.commands.executeCommand('reopenActiveEditorWith', 'default'); // In the same tab
		return;
	}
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
	);
}
