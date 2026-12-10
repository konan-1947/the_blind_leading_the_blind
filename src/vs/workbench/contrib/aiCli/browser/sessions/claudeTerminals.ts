/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, DisposableStore, IDisposable } from '../../../../../base/common/lifecycle.js';
import { Schemas } from '../../../../../base/common/network.js';
import { basename } from '../../../../../base/common/path.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { URI } from '../../../../../base/common/uri.js';
import { IAiCliHost, IClaudeProcessUpdate } from '../../../../../platform/aiCli/common/aiCliHost.js';
import { ITerminalInstance, ITerminalService } from '../../../terminal/browser/terminal.js';
import { IAiCliAgentTabs } from '../agentPage/agentTabs.js';
import { IAiCliDiffService } from '../diff/aiCliDiffService.js';
import { AiCliSessionMonitor, ITracked } from './sessionMonitor.js';

const WRITE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

/** The session key of a `claude` running outside the window (by its conversation) */
export function externalSessionKey(sessionId: string): string {
	return `ext:${sessionId}`;
}

/** The session key of a terminal (the Sessions list's row of the `claude` running in it) */
export function terminalSessionKey(instance: Pick<ITerminalInstance, 'instanceId'>): string {
	return `terminal:${instance.instanceId}`;
}

/**
 * `claude` in the window's terminals (core's, and the Agent page's terminal tabs): the host finds
 * the CLIs under the terminals' shells and reads their transcripts; each one becomes the session
 * of its terminal, and the files its transcript says it wrote are attributed to it. A page tab's
 * session key is the tab id, as in the extension.
 */
export class AiCliClaudeTerminals extends Disposable {
	private readonly startedAt = Date.now();
	private readonly keys = new Set<string>();
	/** Session key to the conversation of the CLI running there */
	private readonly sessionIds = new Map<string, string>();

	constructor(
		private readonly monitor: AiCliSessionMonitor,
		@ITerminalService private readonly terminalService: ITerminalService,
		@IAiCliDiffService private readonly diffService: IAiCliDiffService,
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@IAiCliAgentTabs private readonly agentTabs: IAiCliAgentTabs,
	) {
		super();
		this._register(this.terminalService.onDidDisposeInstance(instance => this.monitor.forget(terminalSessionKey(instance))));
		this._register(this.agentTabs.onClosed(id => {
			if (this.keys.delete(id)) {
				this.sessionIds.delete(id);
				this.monitor.forget(id);
			}
		}));
	}

	/** The conversation of the CLI running in the terminal of session `key` */
	sessionIdOf(key: string): string | undefined {
		return this.sessionIds.get(key);
	}

	/** Reports the terminals' shells to `host` and follows the CLIs it finds under them. */
	attach(host: IAiCliHost): IDisposable {
		const store = new DisposableStore();
		const sendRoots = () => {
			const pids = this.terminalService.instances.map(instance => instance.processId).filter((pid): pid is number => typeof pid === 'number');
			const folders = this.workspaceService.getWorkspace().folders.map(folder => folder.uri).filter(uri => uri.scheme === Schemas.file).map(uri => uri.fsPath);
			void host.setClaudeProcessRoots(pids, folders).catch(() => { /* host gone */ });
		};
		store.add(this.terminalService.onAnyInstanceProcessIdReady(sendRoots));
		store.add(this.workspaceService.onDidChangeWorkspaceFolders(sendRoots));
		store.add(this.terminalService.onDidDisposeInstance(sendRoots));
		store.add(host.onClaudeProcessUpdate(update => this.apply(update)));
		sendRoots();
		return store;
	}

	private apply(update: IClaudeProcessUpdate): void {
		const byPid = new Map(this.terminalService.instances.map(instance => [instance.processId, instance]));
		// The page's terminal tabs (their shells run in the host, which adds them to the roots)
		const pageTabByPid = new Map(this.agentTabs.tabs().filter(tab => tab.kind === 'terminal' && tab.pid !== undefined).map(tab => [tab.pid, tab.id]));
		const bySession = new Map<string, ITracked>();
		const seen = new Set<string>();
		for (const session of update.sessions) {
			let t: ITracked;
			if (session.rootPid === undefined) {
				// Elsewhere (another window, an outside terminal), in one of the window's folders.
				// Sessions of one folder share a derived name: the id's start tells them apart.
				const key = externalSessionKey(session.sessionId);
				seen.add(key);
				t = this.monitor.track(key, 'external', `${session.name || basename(session.cwd)} [${session.sessionId.slice(0, 6)}]`);
				this.sessionIds.set(key, session.sessionId);
			} else {
				const pageTab = pageTabByPid.get(session.rootPid);
				const instance = pageTab === undefined ? byPid.get(session.rootPid) : undefined;
				const key = pageTab ?? (instance && terminalSessionKey(instance));
				if (!key) {
					continue;
				}
				seen.add(key);
				t = this.monitor.track(key, 'terminal', '', key);
				this.sessionIds.set(key, session.sessionId);
			}
			bySession.set(session.sessionId, t);
			if (session.status === 'waiting' || session.status === 'blocked') {
				this.monitor.needs(t, 'Waiting for your answer');
			} else if (t.needs) {
				this.monitor.needs(t, undefined);
			}
		}
		for (const { sessionId, entries } of update.entries) {
			const t = bySession.get(sessionId);
			for (const entry of t ? entries : []) {
				this.applyEntry(t!, entry);
			}
		}
		// The registry's status is the last word on a turn (a transcript may stop mid-turn)
		for (const session of update.sessions) {
			const t = bySession.get(session.sessionId);
			if (t && session.status === 'idle' && t.busy) {
				this.monitor.turnEnd(t, undefined);
			} else if (t && session.status === 'busy' && !t.busy) {
				this.monitor.working(t);
			}
		}
		for (const key of this.keys) {
			if (!seen.has(key)) {
				this.sessionIds.delete(key);
				this.monitor.forget(key);
			}
		}
		this.keys.clear();
		seen.forEach(key => this.keys.add(key));
	}

	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	private applyEntry(t: ITracked, entry: any): void {
		const at = Date.parse(entry.timestamp ?? '') || Date.now();
		const live = at >= this.startedAt;
		const content = entry.message?.content;
		if (entry.type === 'user') {
			if (entry.isMeta === true || (Array.isArray(content) && content.some(block => block?.type === 'tool_result'))) {
				return;
			}
			const hasText = typeof content === 'string'
				? content.trim().length > 0
				: Array.isArray(content) && content.some(block => block?.type === 'text' && String(block.text ?? '').trim());
			if (hasText && live) {
				this.monitor.userMessage(t, at);
			}
		} else if (entry.type === 'assistant' && Array.isArray(content)) {
			this.monitor.assistantContent(t, content, live);
			for (const block of content) {
				const filePath = block?.input?.file_path ?? block?.input?.notebook_path;
				if (block?.type === 'tool_use' && WRITE_TOOLS.has(String(block.name ?? '')) && typeof filePath === 'string') {
					this.diffService.reattributeWrite(URI.file(filePath), t.key, at);
				}
			}
			if (live && entry.message?.stop_reason === 'end_turn') {
				this.monitor.turnEnd(t, undefined);
			}
		}
	}
}
