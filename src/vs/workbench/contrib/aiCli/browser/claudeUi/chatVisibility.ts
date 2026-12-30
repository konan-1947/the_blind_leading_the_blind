/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../../common/contributions.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { WebviewInput } from '../../../webviewPanel/browser/webviewEditorInput.js';
import { OMP_VIEW_TYPE } from '../omp/ompTabs.js';
import { CLAUDE_CHAT_VIEW_TYPE } from './claudeChats.js';

/**
 * Tells the page of a Claude UI or OMP editor when it goes behind another tab and when it is back. The page keeps
 * running there (its document still counts as visible), so without this its clocks and animations would too.
 */
export class AiCliChatVisibility extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.chatVisibility';

	private visible = new Set<WebviewInput>();

	constructor(@IEditorService private readonly editorService: IEditorService) {
		super();
		this._register(this.editorService.onDidVisibleEditorsChange(() => this.update()));
		this.update();
	}

	private update(): void {
		const previous = this.visible;
		this.visible = new Set(this.editorService.visibleEditors.filter((editor): editor is WebviewInput =>
			editor instanceof WebviewInput && (editor.viewType === CLAUDE_CHAT_VIEW_TYPE || editor.viewType === OMP_VIEW_TYPE)));
		for (const input of previous) {
			if (!this.visible.has(input) && !input.isDisposed()) {
				void input.webview.postMessage({ type: 'visible', visible: false });
			}
		}
		for (const input of this.visible) {
			if (!previous.has(input)) {
				void input.webview.postMessage({ type: 'visible', visible: true });
			}
		}
	}
}

registerWorkbenchContribution2(AiCliChatVisibility.ID, AiCliChatVisibility, WorkbenchPhase.AfterRestored);
