/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { ACTIVE_GROUP, IEditorService } from '../../../../services/editor/common/editorService.js';
import { IHostService } from '../../../../services/host/browser/host.js';
import { WebviewInput } from '../../../webviewPanel/browser/webviewEditorInput.js';
import { IWebviewWorkbenchService } from '../../../webviewPanel/browser/webviewWorkbenchService.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { IAiCliDiffService } from '../diff/aiCliDiffService.js';
import { AgentPageController } from './agentPageController.js';
import { IAgentUiModule } from './agentUi.js';

/** View type of the Agent panel's editor (the extension's `ai-cli-diff-view.terminalPanel`) */
export const AGENT_PANEL_VIEW_TYPE = 'aiCli.agentPage';
/** The panel's title until its page names it after the active tab */
const AGENT_PANEL_TITLE = 'Agent Terminal';

type Msg = Record<string, unknown> & { type?: unknown };

const str = (v: unknown): string => typeof v === 'string' ? v : '';

/**
 * The Agent panel: the Agent page in an editor while Agent mode is on (the extension's
 * `TerminalPanelProvider.openWebviewPanel`). Besides its page controller, it puts files into the
 * page (`openFileInAgent`) and tells the PENDING FILES view which file the page's preview shows.
 * It is not restored with the window: Agent mode opens a new one at startup.
 */
export class AgentPanel extends Disposable {

	readonly input: WebviewInput;
	readonly controller: AgentPageController;

	private readonly _onDidChangePreviewActiveFile = this._register(new Emitter<string | undefined>());
	readonly onDidChangePreviewActiveFile = this._onDidChangePreviewActiveFile.event;
	private readonly _onDidChangePreviewVisibility = this._register(new Emitter<boolean>());
	readonly onDidChangePreviewVisibility = this._onDidChangePreviewVisibility.event;
	/** Files the user sent beside from the page's file preview */
	private readonly _onDidRequestOpenBeside = this._register(new Emitter<URI>());
	readonly onDidRequestOpenBeside = this._onDidRequestOpenBeside.event;

	/** The page has loaded and listens (`ready`); messages wait until then */
	private pageReady = false;
	private readonly queued: unknown[] = [];

	constructor(
		ui: IAgentUiModule,
		@IWebviewWorkbenchService private readonly webviewWorkbenchService: IWebviewWorkbenchService,
		@IInstantiationService instantiationService: IInstantiationService,
		@IEditorService private readonly editorService: IEditorService,
		@IHostService hostService: IHostService,
		@IAiCliDiffService private readonly diffService: IAiCliDiffService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
	) {
		super();
		this.input = this._register(webviewWorkbenchService.openWebview({
			title: AGENT_PANEL_TITLE,
			options: { retainContextWhenHidden: true },
			contentOptions: { allowScripts: true },
			extension: undefined,
		}, AGENT_PANEL_VIEW_TYPE, AGENT_PANEL_TITLE, undefined, { group: ACTIVE_GROUP, preserveFocus: false }));
		this.controller = this._register(instantiationService.createInstance(AgentPageController, {
			kind: 'panel',
			webview: this.input.webview,
			setTitle: title => this.input.setWebviewTitle(title),
		}, ui));
		this._register(this.input.webview.onMessage(e => this.onMessage(e.message)));
		// Back from another window: the cursor goes back to the terminal it was in
		this._register(hostService.onDidChangeFocus(focused => {
			if (focused && this.isFront() && this.controller.wasTerminalFocused()) {
				this.controller.restoreTerminalFocus();
			}
		}));
	}

	/** Fires when the panel's editor closed (the user closed it, or Agent mode ended) */
	get onDidClose(): Event<void> {
		return this.input.onWillDispose;
	}

	/** The panel is the active editor */
	isFront(): boolean {
		return this.editorService.activeEditor === this.input;
	}

	reveal(preserveFocus: boolean): void {
		this.webviewWorkbenchService.revealWebview(this.input, this.input.group ?? ACTIVE_GROUP, preserveFocus);
	}

	focusTerminal(): void {
		this.reveal(false);
		this.controller.focusTerminal();
	}

	private isWatch(): boolean {
		return this.configurationService.getValue<string>(AiCliSetting.AgentModeStyle) === 'watch';
	}

	/** See `IAiCliAgentModeService.openPendingFileInAgent` */
	openPendingFileInAgent(file: URI): boolean {
		if (!this.diffService.has(file)) {
			return false;
		}
		if (this.isWatch()) {
			return this.openFileTab(file);
		}
		this._onDidChangePreviewVisibility.fire(true);
		this._onDidChangePreviewActiveFile.fire(file.fsPath);
		this.post({ type: 'showDiffPreview', path: file.fsPath });
		return true;
	}

	/** See `IAiCliAgentModeService.openFileInAgent` */
	openFileInAgent(file: URI): boolean {
		if (this.isWatch()) {
			return this.openFileTab(file);
		}
		if (this.diffService.has(file)) {
			return this.openPendingFileInAgent(file);
		}
		this._onDidChangePreviewVisibility.fire(false);
		// Not a pending file: the pending list loses the highlight of the previous one
		this._onDidChangePreviewActiveFile.fire(undefined);
		this.post({ type: 'showFilePreview', path: file.fsPath });
		return true;
	}

	/** Watch: opens (or brings to front) the file's tab in the page's tab strip */
	private openFileTab(file: URI): boolean {
		this._onDidChangePreviewActiveFile.fire(this.diffService.has(file) ? file.fsPath : undefined);
		this.post({ type: 'openFileTab', path: file.fsPath });
		return true;
	}

	toggleDiffPreview(): void {
		this.controller.toggleDiffPreview();
	}

	showIntroduce(): void {
		this.controller.showIntroduce();
	}

	showSettings(): void {
		this.controller.showSettings();
	}

	private post(msg: unknown): void {
		if (!this.pageReady) {
			this.queued.push(msg);
			return;
		}
		void this.input.webview.postMessage(msg).catch(() => { /* the page went away */ });
	}

	/** The page's messages about its previews (the controller answers the rest) */
	private onMessage(raw: unknown): void {
		if (!raw || typeof raw !== 'object') {
			return;
		}
		const msg = raw as Msg;
		switch (msg.type) {
			case 'ready':
				this.pageReady = true;
				for (const queued of this.queued.splice(0)) {
					this.post(queued);
				}
				return;
			case 'requestDiffPreview':
			case 'requestFilePreview':
				this._onDidChangePreviewVisibility.fire(true);
				return;
			case 'closeDiffPreview':
				this._onDidChangePreviewVisibility.fire(false);
				this._onDidChangePreviewActiveFile.fire(undefined);
				return;
			case 'closeFilePreview':
				this._onDidChangePreviewVisibility.fire(false);
				return;
			case 'previewActiveFile':
				this._onDidChangePreviewActiveFile.fire(str(msg.path) || undefined);
				return;
			case 'filePreviewOpenBeside':
				if (str(msg.path)) {
					this._onDidRequestOpenBeside.fire(URI.file(str(msg.path)));
				}
				return;
		}
	}
}
