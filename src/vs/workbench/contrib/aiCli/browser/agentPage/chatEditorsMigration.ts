/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { WebviewInput } from '../../../webviewPanel/browser/webviewEditorInput.js';
import { IAiCliAgentTabs } from './agentTabs.js';

/** View types of the Claude chat and OMP editors core had before the Agent page came back */
const CLAUDE_CHAT_VIEW_TYPE = 'aiCli.claudeChat';
const OMP_VIEW_TYPE = 'aiCli.omp';

interface IOldEditorState {
	readonly id?: unknown;
	readonly resume?: unknown;
	readonly title?: unknown;
	readonly userTitle?: unknown;
	readonly parentId?: unknown;
	readonly ompTitle?: unknown;
}

const str = (value: unknown): string | undefined => typeof value === 'string' && value ? value : undefined;

/**
 * Claude chat and OMP editors restored with the window (from before CP13) become tabs of the
 * Agent page, once: their conversations reopen there, and the editors close.
 */
export class AiCliChatEditorsMigration extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.chatEditorsMigration';

	constructor(
		@IEditorService private readonly editorService: IEditorService,
		@IAiCliAgentTabs private readonly agentTabs: IAiCliAgentTabs,
		@ILogService private readonly logService: ILogService,
	) {
		super();
		this.migrate();
	}

	private migrate(): void {
		const old = this.editorService.editors.filter((editor): editor is WebviewInput => editor instanceof WebviewInput && (editor.viewType === CLAUDE_CHAT_VIEW_TYPE || editor.viewType === OMP_VIEW_TYPE));
		if (!old.length) {
			return;
		}
		this.logService.info(`[aiCli] moving ${old.length} chat editors into the Agent page`);
		const chats = old.filter(editor => editor.viewType === CLAUDE_CHAT_VIEW_TYPE);
		// Parents before their sub sessions, so the link holds
		chats.sort((a, b) => Number(!!str(stateOf(a).parentId)) - Number(!!str(stateOf(b).parentId)));
		for (const editor of chats) {
			const state = stateOf(editor);
			const id = this.agentTabs.createClaude({ id: str(state.id), resume: str(state.resume), title: str(state.title), parentId: str(state.parentId) });
			if (state.userTitle === true && str(state.title)) {
				this.agentTabs.rename(id, str(state.title)!);
			}
		}
		for (const editor of old.filter(editor => editor.viewType === OMP_VIEW_TYPE)) {
			const state = stateOf(editor);
			const user = str(state.userTitle);
			this.agentTabs.createOmp({ resume: str(state.resume), title: user ?? str(state.ompTitle), userTitle: !!user });
		}
		for (const editor of old) {
			void this.editorService.closeEditors(this.editorService.findEditors(editor));
		}
	}
}

function stateOf(editor: WebviewInput): IOldEditorState {
	try {
		const raw = editor.webview.state ? JSON.parse(editor.webview.state) : undefined;
		return raw && typeof raw === 'object' ? raw : {};
	} catch {
		return {};
	}
}
