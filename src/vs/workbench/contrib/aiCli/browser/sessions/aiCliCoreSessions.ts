/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { combinedDisposable, Disposable, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { ITerminalEditorService, ITerminalService } from '../../../terminal/browser/terminal.js';
import { AiCliClaudeTerminals, terminalSessionKey } from './claudeTerminals.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IPathService } from '../../../../services/path/common/pathService.js';
import { IAiCliHostService } from '../../common/aiCliHostService.js';
import { IAiCliAgentModeService } from '../agentMode/agentModeService.js';
import { IAiCliClaudeChats } from '../claudeUi/claudeChats.js';
import { IAiCliDiffService } from '../diff/aiCliDiffService.js';
import { AiCliSessionMonitor } from './sessionMonitor.js';

/** `TerminalEditorInput.ID` */
const TERMINAL_EDITOR_TYPE_ID = 'workbench.editors.terminal';

/**
 * The sessions core runs (Claude chats, `claude` in terminals): what each one does, fed to the AI diff tracking (who
 * wrote a file, the sessions' names and turns) and to Watch (a message sent while a session was
 * idle marks the changes it wrote before as seen).
 */
export class AiCliCoreSessions extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.coreSessions';

	readonly monitor: AiCliSessionMonitor;
	private readonly hostListener = this._register(new MutableDisposable());
	private readonly terminals: AiCliClaudeTerminals;
	private knownChats = new Set<string>();

	constructor(
		@IAiCliHostService private readonly hostService: IAiCliHostService,
		@IAiCliClaudeChats private readonly claudeChats: IAiCliClaudeChats,
		@IAiCliDiffService private readonly diffService: IAiCliDiffService,
		@IAiCliAgentModeService private readonly agentModeService: IAiCliAgentModeService,
		@IWorkspaceContextService workspaceContextService: IWorkspaceContextService,
		@IPathService pathService: IPathService,
		@ILogService private readonly logService: ILogService,
		@ITerminalService terminalService: ITerminalService,
		@ITerminalEditorService terminalEditorService: ITerminalEditorService,
		@IEditorService editorService: IEditorService,
		@IInstantiationService instantiationService: IInstantiationService,
	) {
		super();
		this.monitor = this._register(new AiCliSessionMonitor({
			tabs: () => [
				...this.claudeChats.chats().map(chat => ({ ...chat, kind: 'claude' as const })),
				...terminalService.instances.map(instance => ({ id: terminalSessionKey(instance), title: instance.title, kind: 'terminal' as const })),
			],
			get activeId() {
				const terminal = editorService.activeEditor?.typeId === TERMINAL_EDITOR_TYPE_ID ? terminalEditorService.activeInstance : undefined;
				return claudeChats.activeChatId ?? (terminal && terminalSessionKey(terminal));
			},
			get roots() { return workspaceContextService.getWorkspace().folders.map(folder => folder.uri.fsPath); },
			get home() { return pathService.resolvedUserHome?.fsPath; },
		}));

		this._register(this.monitor.onDidChange(() => this.diffService.setSessions(this.monitor.sessionStates(), 'core')));
		// A terminal's session is named after its title
		this._register(terminalService.onAnyInstanceTitleChange(() => this.diffService.setSessions(this.monitor.sessionStates(), 'core')));
		this._register(this.monitor.onSeen(({ key, at }) => {
			if (this.agentModeService.active && this.agentModeService.style === 'watch') {
				this.diffService.markSeen(this.diffService.pendingFilesWrittenBefore(key, at));
			}
		}));
		this.terminals = this._register(instantiationService.createInstance(AiCliClaudeTerminals, this.monitor));
		this._register(this.claudeChats.onDidChangeChats(() => this.chatsChanged()));
		this._register(editorService.onDidActiveEditorChange(() => this.monitor.tabActivated(this.monitor.tabsActiveId())));
		this._register(this.hostService.onDidRestart(() => void this.listenToHost()));
		this.chatsChanged();
		void this.listenToHost();
	}

	private chatsChanged(): void {
		const open = new Set(this.claudeChats.chats().map(chat => chat.id));
		for (const id of this.knownChats) {
			if (!open.has(id)) {
				this.monitor.forget(id);
			}
		}
		this.knownChats = open;
		this.monitor.tabActivated(this.monitor.tabsActiveId());
		this.diffService.setSessions(this.monitor.sessionStates(), 'core');
	}

	private async listenToHost(): Promise<void> {
		try {
			const host = await this.hostService.host();
			this.hostListener.value = combinedDisposable(
				host.onClaudeUiTabActivity(({ tabId, dir, message }) => this.monitor.onClaudeUi(tabId, dir, message)),
				this.terminals.attach(host),
			);
		} catch (error) {
			this.logService.error('[aiCli] sessions: no AI CLI host', error);
		}
	}
}
