/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { onUnexpectedError } from '../../../../../base/common/errors.js';
import { Emitter } from '../../../../../base/common/event.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { ITextModel } from '../../../../../editor/common/model.js';
import { ITextModelService } from '../../../../../editor/common/services/resolverService.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { ColorScheme } from '../../../../../platform/theme/common/theme.js';
import { IThemeService } from '../../../../../platform/theme/common/themeService.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { ITextFileService } from '../../../../services/textfile/common/textfiles.js';
import { IWebview } from '../../../webview/browser/webview.js';
import { fromLf, toLf } from '../../common/eol.js';
import { agentMediaRoot, agentUiWebview, IAgentUiModule, loadAgentUi } from '../agentPage/agentUi.js';
import { IAiCliDiffEditorService } from './aiCliDiffEditorService.js';
import { IAiCliDiffService } from './aiCliDiffService.js';

/** What the page (res/webview/diff.monaco.js) sends: the extension's `IncomingMsg`. */
type IncomingMsg =
	| { type: 'ready' }
	| { type: 'acceptHunk'; newOriginal: string; newCurrent: string }
	| { type: 'rejectHunk'; newOriginal: string; newCurrent: string }
	| { type: 'editModified'; newCurrent: string }
	| { type: 'acceptAll' }
	| { type: 'rejectAll' }
	| { type: 'nextFile' }
	| { type: 'prevFile' }
	| { type: 'save' }
	| { type: 'undo' }
	| { type: 'redo' }
	| { type: 'cursor'; line: number; column: number; topLine?: number };

/** Where the cursor was in the page: the text editor that replaces the diff opens there. */
export interface IAiCliDiffCursor {
	readonly line: number;
	readonly column: number;
	readonly topLine?: number;
}

/** The extension's `currentMonacoTheme`. */
function monacoTheme(themeService: IThemeService): string {
	switch (themeService.getColorTheme().type) {
		case ColorScheme.LIGHT: return 'vs';
		case ColorScheme.DARK: return 'vs-dark';
		case ColorScheme.HIGH_CONTRAST_DARK: return 'hc-black';
		case ColorScheme.HIGH_CONTRAST_LIGHT: return 'hc-light';
		default: return 'vs-dark';
	}
}

/** The extension's `readEditorConfig`: the `editor.*` settings the page's Monaco follows. */
function readEditorConfig(configurationService: IConfigurationService) {
	const get = <T>(key: string, defaultValue: T): T => configurationService.getValue<T>(`editor.${key}`) ?? defaultValue;
	return {
		fontFamily: get('fontFamily', 'Consolas, "Courier New", monospace'),
		fontSize: get('fontSize', 14),
		lineHeight: get('lineHeight', 0),
		tabSize: get('tabSize', 4),
		insertSpaces: get('insertSpaces', true),
		wordWrap: get('wordWrap', 'off'),
		renderWhitespace: get('renderWhitespace', 'selection'),
		minimapEnabled: get('minimap.enabled', true),
	};
}

/**
 * Drives the diff page of one pending file: the extension's `DiffEditorProvider.resolveCustomTextEditor`
 * (diffWebviewPanel.ts), with the file's text model as its `TextDocument` and core's services in
 * place of its DiffManager. The page itself (HTML, diff.monaco.js, hunks) is the extension's, unchanged.
 */
export class AiCliDiffWebview extends Disposable {

	private readonly _onDidRequestClose = this._register(new Emitter<void>());
	/** The file left pending (the extension disposed its panel then): its editor should close. */
	readonly onDidRequestClose = this._onDidRequestClose.event;

	/** Last cursor the page reported (the extension's `DiffManager.lastCursors`). */
	lastCursor: IAiCliDiffCursor | undefined;

	private ui: IAgentUiModule | undefined;
	private model: ITextModel | undefined;
	private webviewReady = false;
	private pendingSet = false;
	// What the page last received, so a change of the pending list alone sends 'nav' instead of a full 'set' (issue #37, HOT-3a)
	private sentSnapshot: string | undefined;
	private sentNav: { currentIdx: number; total: number } | undefined;
	// The page disabled its buttons after acceptHunk/rejectHunk and enables them again on the next 'set' only
	private awaitingSet = false;

	constructor(
		private readonly file: URI,
		private readonly webview: IWebview,
		ui: Promise<IAgentUiModule> | undefined,
		@IAiCliDiffService private readonly diffService: IAiCliDiffService,
		@IAiCliDiffEditorService private readonly diffEditorService: IAiCliDiffEditorService,
		@ITextModelService textModelService: ITextModelService,
		@ITextFileService private readonly textFileService: ITextFileService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IThemeService private readonly themeService: IThemeService,
		@IWorkspaceContextService workspaceService: IWorkspaceContextService,
		@ILogService private readonly logService: ILogService,
	) {
		super();

		webview.contentOptions = {
			allowScripts: true,
			// Monaco (vendor/monaco-editor/min) and res/webview/diff.monaco.*
			localResourceRoots: [agentMediaRoot()],
		};
		this._register(webview.onMessage(e => this.onMessage(e.message as IncomingMsg).catch(onUnexpectedError)));

		(ui ?? loadAgentUi(workspaceService, configurationService)).then(module => {
			if (this._store.isDisposed) {
				return;
			}
			this.ui = module;
			webview.setHtml(module.buildDiffEditorHtml({ webview: agentUiWebview, extensionUri: agentMediaRoot() }));
			this.flushPendingSet();
		}, error => this.logService.error('[aiCli] diff editor: could not load its UI (run `npm run compile-ai-cli-ui`)', error));

		textModelService.createModelReference(file).then(reference => {
			if (this._store.isDisposed) {
				reference.dispose();
				return;
			}
			this._register(reference);
			this.model = reference.object.textEditorModel;
			// When the file changes (the AI writes it, the user edits it, a hunk is rejected), send it again
			this._register(this.model.onDidChangeContent(() => {
				if (!this.diffService.has(file)) {
					return; // it left pending: the diff editor service closes this editor
				}
				if (this.webviewReady) {
					this.postSet();
				} else {
					this.pendingSet = true;
				}
			}));
			this.flushPendingSet();
		}, error => {
			this.logService.error(`[aiCli] diff editor: could not open ${file.toString()}`, error);
			this._onDidRequestClose.fire();
		});

		// Baseline changed (a hunk accepted): everything again; only the pending list changed: the "n / N" counter
		const onDiffsChanged = () => {
			if (!diffService.has(file)) {
				// It left pending: the diff editor service closes this editor, or puts the text editor in its place
				return;
			}
			if (!this.webviewReady || !this.model) {
				this.pendingSet = true;
			} else if (this.awaitingSet || this.diffService.get(file)?.content !== this.sentSnapshot) {
				this.postSet();
			} else {
				this.postNav();
			}
		};
		this._register(diffService.onDidChange(onDiffsChanged));
		this._register(diffService.onDidChangeDiffs(onDiffsChanged));

		this._register(themeService.onDidColorThemeChange(() => {
			void webview.postMessage({ type: 'theme-change', theme: monacoTheme(themeService) });
		}));
		this._register(configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration('editor')) {
				void webview.postMessage({ type: 'config-change', editorConfig: readEditorConfig(configurationService) });
			}
		}));
	}

	private flushPendingSet(): void {
		if (this.pendingSet && this.webviewReady) {
			this.pendingSet = false;
			this.postSet();
		}
	}

	private computeNav(): { currentIdx: number; total: number } {
		const index = this.diffService.indexOf(this.file);
		return { currentIdx: index === -1 ? 0 : index + 1, total: this.diffService.files().length };
	}

	private postNav(): void {
		const nav = this.computeNav();
		if (this.sentNav && this.sentNav.currentIdx === nav.currentIdx && this.sentNav.total === nav.total) {
			return;
		}
		this.sentNav = nav;
		void this.webview.postMessage({ type: 'nav', nav });
	}

	private postSet(): void {
		const ui = this.ui;
		const model = this.model;
		if (!ui || !model) {
			this.pendingSet = true;
			return;
		}
		const snapshot = this.diffService.get(this.file)?.content;
		if (snapshot === undefined) {
			// No baseline when the page loads (a restored tab of a file that is no longer pending): close it
			this._onDidRequestClose.fire();
			return;
		}
		// The page works in LF only: it splits and joins the content on '\n' (diff.monaco.js) and sends it
		// back, so both sides must be LF. The real line endings come back in applyModifiedEdit / the diff service.
		const originalContent = toLf(snapshot);
		const currentContent = toLf(model.getValue());
		const nav = this.computeNav();
		this.sentSnapshot = snapshot;
		this.sentNav = nav;
		this.awaitingSet = false;
		void this.webview.postMessage({
			type: 'set',
			filePath: this.file.fsPath,
			language: ui.detectLanguageId(this.file.fsPath),
			originalContent,
			currentContent,
			hunks: ui.calculateHunks(originalContent, currentContent),
			theme: monacoTheme(this.themeService),
			editorConfig: readEditorConfig(this.configurationService),
			nav,
		});
	}

	private async onMessage(msg: IncomingMsg): Promise<void> {
		if (!msg || typeof msg !== 'object') {
			return;
		}
		switch (msg.type) {
			case 'ready':
				this.webviewReady = true;
				this.pendingSet = false;
				this.postSet();
				return;
			case 'acceptHunk':
				this.awaitingSet = true;
				await this.diffEditorService.acceptHunk(this.file, msg.newOriginal, msg.newCurrent);
				return;
			case 'rejectHunk':
				this.awaitingSet = true;
				await this.diffEditorService.rejectHunk(this.file, msg.newOriginal, msg.newCurrent);
				return;
			case 'editModified':
				this.applyModifiedEdit(msg.newCurrent);
				return;
			case 'acceptAll':
				await this.diffEditorService.acceptFile(this.file);
				return;
			case 'rejectAll':
				await this.diffEditorService.revertFile(this.file);
				return;
			case 'nextFile':
				await this.gotoSibling(1);
				return;
			case 'prevFile':
				await this.gotoSibling(-1);
				return;
			case 'save':
				await this.textFileService.save(this.file);
				return;
			case 'undo':
				await this.model?.undo();
				return;
			case 'redo':
				await this.model?.redo();
				return;
			case 'cursor':
				this.lastCursor = { line: msg.line, column: msg.column, topLine: msg.topLine };
				return;
		}
	}

	/** An edit typed in the page: `newCurrent` is LF, the file keeps its own line endings. */
	private applyModifiedEdit(newCurrent: string): void {
		const model = this.model;
		if (typeof newCurrent !== 'string' || !model) {
			return;
		}
		const expanded = fromLf(newCurrent, model.getEOL() === '\r\n' ? '\r\n' : '\n');
		if (model.getValue() === expanded) {
			return;
		}
		model.pushStackElement();
		model.pushEditOperations([], [{ range: model.getFullModelRange(), text: expanded }], () => null);
		model.pushStackElement();
	}

	/** The page's file buttons and Alt+H / Alt+L: the previous / next pending file, wrapping around. */
	private async gotoSibling(direction: 1 | -1): Promise<void> {
		const files = this.diffService.files();
		if (files.length <= 1) {
			return;
		}
		const index = this.diffService.indexOf(this.file);
		if (index === -1) {
			return;
		}
		await this.diffEditorService.openDiff(files[(index + direction + files.length) % files.length]);
	}
}
