/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { RunOnceScheduler } from '../../../../../base/common/async.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { Disposable, DisposableStore } from '../../../../../base/common/lifecycle.js';
import { FileAccess } from '../../../../../base/common/network.js';
import { basename, isEqual, joinPath } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { generateUuid } from '../../../../../base/common/uuid.js';
import { ITextModelService } from '../../../../../editor/common/services/resolverService.js';
import { localize, localize2 } from '../../../../../nls.js';
import { Action2, MenuId, registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { ContextKeyExpr } from '../../../../../platform/contextkey/common/contextkey.js';
import { createDecorator, IInstantiationService, ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { EditorResourceAccessor, SideBySideEditor } from '../../../../common/editor.js';
import { ACTIVE_GROUP, IEditorService } from '../../../../services/editor/common/editorService.js';
import { IWebviewService, WebviewContentOptions } from '../../../webview/browser/webview.js';
import { asWebviewUri, webviewGenericCspSource } from '../../../webview/common/webview.js';
import { WebviewInput } from '../../../webviewPanel/browser/webviewEditorInput.js';
import { IWebviewWorkbenchService } from '../../../webviewPanel/browser/webviewWorkbenchService.js';

const MERMAID_FILE = ContextKeyExpr.regex('resourceExtname', /^\.(mmd|mermaid)$/i);

export const MERMAID_PREVIEW_VIEW_TYPE = 'aiCli.mermaidPreview';

/** The Mermaid library the Claude UI ships (media/claude-ui, built from ai-cli-ui/) */
const MERMAID_DIST = 'vs/workbench/contrib/aiCli/browser/media/claude-ui/vendor/mermaid/dist';

/** `</script` in inlined JSON would end the element */
function json(value: unknown): string {
	return JSON.stringify(value ?? null).replace(/</g, '\\u003c');
}

/**
 * The page of a Mermaid preview: draws `source` with the bundled mermaid.min.js, in the colours
 * of the VS Code theme (light or dark, it follows changes). The window sends
 * `{ type: 'source', source }` when the file changes; the page sends `{ type: 'ready' }` when it
 * loads (again after it was hidden) to get the current text.
 */
export function mermaidPreviewHtml(source: string, mermaidScript: string, nonce: string = generateUuid()): string {
	const csp = [
		`default-src 'none'`,
		// mermaid puts a <style> in each diagram
		`style-src ${webviewGenericCspSource} 'unsafe-inline'`,
		`script-src 'nonce-${nonce}'`,
		`font-src ${webviewGenericCspSource} data:`,
		`img-src ${webviewGenericCspSource} data:`,
	].join('; ');
	const empty = localize('mermaidPreview.empty', "This Mermaid file is empty.");
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
	html, body { margin: 0; padding: 0; height: 100%; }
	body { overflow: auto; background: var(--vscode-editor-background); color: var(--vscode-editor-foreground); font-family: var(--vscode-font-family); }
	.mermaid-preview { box-sizing: border-box; min-height: 100%; display: flex; flex-direction: column; padding: 24px; }
	.mermaid-preview-diagram { margin: auto; }
	.mermaid-preview-diagram svg { display: block; height: auto; }
	.mermaid-preview-error {
		margin: 0 0 16px; padding: 8px 12px; white-space: pre-wrap; font-family: var(--vscode-editor-font-family); font-size: 12px;
		color: var(--vscode-errorForeground); background: var(--vscode-inputValidation-errorBackground);
		border: 1px solid var(--vscode-inputValidation-errorBorder);
	}
	.mermaid-preview-empty { margin: auto; color: var(--vscode-descriptionForeground); }
	[hidden] { display: none !important; }
</style>
<script nonce="${nonce}">window.__AI_CLI_MERMAID_PREVIEW__ = ${json({ source, empty })};</script>
<script nonce="${nonce}" src="${mermaidScript}"></script>
</head>
<body>
<div class="mermaid-preview">
	<pre class="mermaid-preview-error" hidden></pre>
	<div class="mermaid-preview-empty" hidden></div>
	<div class="mermaid-preview-diagram"></div>
</div>
<script nonce="${nonce}">
(function () {
	const vscode = acquireVsCodeApi();
	const boot = window.__AI_CLI_MERMAID_PREVIEW__;
	const errorEl = document.querySelector('.mermaid-preview-error');
	const emptyEl = document.querySelector('.mermaid-preview-empty');
	const diagramEl = document.querySelector('.mermaid-preview-diagram');
	emptyEl.textContent = boot.empty;
	let source = boot.source;
	let appliedTheme;
	let counter = 0;

	function theme() {
		const classes = document.body.classList;
		return classes.contains('vscode-light') || classes.contains('vscode-high-contrast-light') ? 'default' : 'dark';
	}

	function showError(message) {
		errorEl.textContent = message;
		errorEl.hidden = !message;
	}

	async function render() {
		const id = 'ai-cli-mermaid-preview-' + (counter += 1);
		if (!source.trim()) {
			diagramEl.replaceChildren();
			showError('');
			emptyEl.hidden = false;
			return;
		}
		emptyEl.hidden = true;
		if (typeof mermaid === 'undefined') {
			showError('Mermaid could not be loaded.');
			return;
		}
		const wanted = theme();
		if (wanted !== appliedTheme) {
			mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: wanted });
			appliedTheme = wanted;
		}
		// Off screen: mermaid measures the diagram in a temporary element
		const scratch = document.createElement('div');
		scratch.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden;';
		document.body.appendChild(scratch);
		try {
			const result = await mermaid.render(id, source, scratch);
			if (id === 'ai-cli-mermaid-preview-' + counter) {
				diagramEl.innerHTML = result.svg;
				showError('');
			}
		} catch (error) {
			if (id === 'ai-cli-mermaid-preview-' + counter) {
				// The last diagram that drew stays below the error
				showError(String((error && error.message) || error));
			}
		} finally {
			const leftover = document.getElementById('d' + id);
			if (leftover) {
				leftover.remove();
			}
			scratch.remove();
		}
	}

	window.addEventListener('message', e => {
		const data = e.data;
		if (data && data.type === 'source' && typeof data.source === 'string' && data.source !== source) {
			source = data.source;
			render();
		}
	});
	// The theme changed: the diagram's colours with it
	new MutationObserver(() => {
		if (theme() !== appliedTheme) {
			render();
		}
	}).observe(document.body, { attributes: true, attributeFilter: ['class'] });
	render();
	vscode.postMessage({ type: 'ready' });
})();
</script>
</body>
</html>`;
}

/** The file a preview shows, from its saved state (JSON in `webview.state`) */
export function mermaidPreviewFile(input: WebviewInput): URI | undefined {
	try {
		const state = input.webview.state ? JSON.parse(input.webview.state) : undefined;
		return state && typeof state.file === 'string' ? URI.parse(state.file) : undefined;
	} catch {
		return undefined;
	}
}

export const IAiCliMermaidPreviews = createDecorator<IAiCliMermaidPreviews>('aiCliMermaidPreviews');

export interface IAiCliMermaidPreviews {
	readonly _serviceBrand: undefined;
	/** Shows the preview of a Mermaid file (the one it has, if any) */
	open(file: URI): void;
}

/**
 * Mermaid previews: webview editors that draw a `.mmd`/`.mermaid` file with the Mermaid library
 * of the Claude UI, kept in step with the file's model (unsaved edits and agent writes alike).
 * They come back after a reload.
 */
export class AiCliMermaidPreviews extends Disposable implements IAiCliMermaidPreviews {

	declare readonly _serviceBrand: undefined;

	private readonly previews = new Map<WebviewInput, { readonly file: URI; readonly store: DisposableStore }>();

	constructor(
		@IWebviewWorkbenchService private readonly webviewWorkbench: IWebviewWorkbenchService,
		@IWebviewService private readonly webviewService: IWebviewService,
		@ITextModelService private readonly textModelService: ITextModelService,
		@IEditorService private readonly editorService: IEditorService,
		@ILogService private readonly logService: ILogService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
	) {
		super();
		this._register(this.webviewWorkbench.registerResolver({
			canResolve: input => input.viewType === MERMAID_PREVIEW_VIEW_TYPE,
			resolveWebview: async input => {
				const file = mermaidPreviewFile(input);
				if (file) {
					// The roots it saved may be another install's
					input.webview.contentOptions = contentOptions();
					await this.attach(input, file);
				}
			},
		}));
		this._register({
			dispose: () => {
				for (const preview of this.previews.values()) {
					preview.store.dispose();
				}
				this.previews.clear();
			}
		});
	}

	open(file: URI): void {
		for (const [input, preview] of this.previews) {
			if (isEqual(preview.file, file)) {
				this.webviewWorkbench.revealWebview(input, input.group ?? ACTIVE_GROUP, false);
				return;
			}
		}
		const title = localize('mermaidPreview.title', "Preview {0}", basename(file));
		const webview = this.webviewService.createWebviewOverlay({
			title,
			options: {},
			contentOptions: contentOptions(),
			extension: undefined,
		});
		const input = this.instantiationService.createInstance(WebviewInput, { viewType: MERMAID_PREVIEW_VIEW_TYPE, name: title, providedId: undefined, iconPath: undefined }, webview);
		void this.attach(input, file);
		void this.editorService.openEditor(input, { pinned: true }, ACTIVE_GROUP);
	}

	private async attach(input: WebviewInput, file: URI): Promise<void> {
		this.previews.get(input)?.store.dispose();
		const store = new DisposableStore();
		this.previews.set(input, { file, store });
		store.add(input.onWillDispose(() => {
			if (this.previews.get(input)?.store === store) {
				this.previews.delete(input);
			}
			store.dispose();
		}));
		input.webview.state = JSON.stringify({ file: file.toString() });
		const mermaidScript = asWebviewUri(joinPath(FileAccess.asFileUri(MERMAID_DIST), 'mermaid.min.js')).toString(true);
		try {
			const reference = await this.textModelService.createModelReference(file);
			if (store.isDisposed) {
				reference.dispose();
				return;
			}
			store.add(reference);
			const model = reference.object.textEditorModel;
			const post = () => void input.webview.postMessage({ type: 'source', source: model.getValue() });
			const update = store.add(new RunOnceScheduler(post, 100));
			store.add(model.onDidChangeContent(() => update.schedule()));
			store.add(input.webview.onMessage(({ message }) => {
				if ((message as { type?: unknown } | undefined)?.type === 'ready') {
					post();
				}
			}));
			input.webview.setHtml(mermaidPreviewHtml(model.getValue(), mermaidScript));
		} catch (error) {
			this.logService.error('[aiCli] Mermaid preview: cannot read', file.toString(), error);
			input.webview.setHtml(mermaidPreviewHtml('', mermaidScript));
		}
	}
}

function contentOptions(): WebviewContentOptions {
	return { allowScripts: true, localResourceRoots: [FileAccess.asFileUri(MERMAID_DIST)] };
}

/** Creates the previews (their resolver) before the editors are restored */
export class AiCliMermaidPreviewsStartup implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.mermaidPreview';
	constructor(@IAiCliMermaidPreviews _previews: IAiCliMermaidPreviews) { }
}

class PreviewMermaidAction extends Action2 {
	constructor() {
		super({
			id: 'aiCli.previewMermaid',
			title: localize2('aiCli.previewMermaid', "Open Mermaid Preview"),
			category: localize2('aiCli', "AI CLI"),
			icon: Codicon.openPreview,
			f1: true,
			precondition: MERMAID_FILE,
			menu: [
				{ id: MenuId.EditorTitle, when: MERMAID_FILE, group: 'navigation' },
				{ id: MenuId.ExplorerContext, when: MERMAID_FILE, group: 'navigation', order: 30 },
			],
		});
	}

	run(accessor: ServicesAccessor, arg?: unknown): void {
		const editorService = accessor.get(IEditorService);
		const file = URI.isUri(arg) ? arg : EditorResourceAccessor.getCanonicalUri(editorService.activeEditor, { supportSideBySide: SideBySideEditor.PRIMARY });
		if (file) {
			accessor.get(IAiCliMermaidPreviews).open(file);
		}
	}
}

export function registerMermaidPreview(): void {
	registerAction2(PreviewMermaidAction);
}
