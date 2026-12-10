/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { WebviewInput } from '../../../webviewPanel/browser/webviewEditorInput.js';
import { IAiCliSessionsService } from '../sessions/aiCliCoreSessions.js';
import { ISessionRow } from '../sessions/sessionMonitor.js';
import { OMP_VIEW_TYPE } from '../omp/ompTabs.js';
import { CLAUDE_CHAT_VIEW_TYPE } from './claudeChats.js';
import { readWebviewState } from './chatWebview.js';

/** Classes of a tab whose session is in `state` (the same as the Agent area's other tabs) */
export function chatTabStatusClasses(state: ISessionRow['state'] | undefined): readonly string[] {
	return state ? ['aicli-tab-status', `aicli-tab-status-${state}`] : [];
}

/** Tab id → its session's state, for the Claude UI and OMP tabs */
export function chatTabStates(rows: readonly ISessionRow[]): Map<string, ISessionRow['state']> {
	const states = new Map<string, ISessionRow['state']>();
	for (const row of rows) {
		if (row.kind === 'claude' || row.kind === 'omp') {
			states.set(row.tabId ?? row.key, row.state);
		}
	}
	return states;
}

/** The Claude UI and OMP editors' tab labels carry their session's state (working, needs…) as classes */
export class AiCliChatTabStatus extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.chatTabStatus';

	private states = new Map<string, ISessionRow['state']>();

	constructor(
		@IAiCliSessionsService private readonly sessions: IAiCliSessionsService,
		@IEditorService private readonly editorService: IEditorService,
	) {
		super();
		this._register(WebviewInput.registerLabelClassesProvider(input => chatTabStatusClasses(this.stateOf(input))));
		this._register(this.sessions.onDidChange(() => this.refresh()));
		this.refresh();
	}

	private idOf(input: WebviewInput): string | undefined {
		if (input.viewType !== CLAUDE_CHAT_VIEW_TYPE && input.viewType !== OMP_VIEW_TYPE) {
			return undefined;
		}
		return readWebviewState(input)?.id as string | undefined;
	}

	private stateOf(input: WebviewInput): ISessionRow['state'] | undefined {
		const id = this.idOf(input);
		return id ? this.states.get(id) : undefined;
	}

	private refresh(): void {
		const previous = this.states;
		this.states = chatTabStates(this.sessions.rows());
		for (const editor of this.editorService.editors) {
			if (editor instanceof WebviewInput) {
				const id = this.idOf(editor);
				if (id && previous.get(id) !== this.states.get(id)) {
					editor.refreshLabel();
				}
			}
		}
	}
}
