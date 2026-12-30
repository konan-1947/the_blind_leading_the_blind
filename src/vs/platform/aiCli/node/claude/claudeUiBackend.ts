/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { RunOnceScheduler } from '../../../../base/common/async.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { IProcessEnvironment } from '../../../../base/common/platform.js';
import { IInstantiationService } from '../../../instantiation/common/instantiation.js';
import { IAiCliClaudeUiMessage, IAiCliClaudeUiState, IAiCliClaudeUiTabActivity, IAiCliClaudeUiTabRequest, IClaudeSubSessionMail } from '../../common/aiCliHost.js';
import { IClaudeAgentService } from './services/claude/ClaudeAgentService.js';
import { IClaudeSdkService } from './services/claude/ClaudeSdkService.js';
import { ClaudeChatTabs, ClaudeSubSessions, postTabResult } from './claudeSubSessions.js';
import { VSCodeTransport } from './services/claude/transport/VSCodeTransport.js';
import { ClaudeUiLogLevel, IClaudeUiHost, IClaudeUiWorkspaceFolder } from './services/claudeUiHost.js';
import { createClaudeUiServices } from './services/serviceRegistry.js';
import { IWebViewService } from './services/webViewService.js';

/** What the backend needs from the AI CLI host process. */
export interface IClaudeUiBackendSite {
	/** The environment for CLIs: the user's shell env once the renderer sent it. */
	getEnv(): IProcessEnvironment;
	/** The app's `out/` folder. */
	readonly appOut: string;
	/** Runs the renderer command `method` and answers its result. */
	callRenderer<T>(method: string, args: readonly unknown[]): Promise<T>;
	log(level: ClaudeUiLogLevel, message: string): void;
}

class ClaudeUiHost implements IClaudeUiHost {
	declare readonly _serviceBrand: undefined;

	private readonly _onDidChangeWorkspaceFolders = new Emitter<void>();
	readonly onDidChangeWorkspaceFolders: Event<void> = this._onDidChangeWorkspaceFolders.event;

	workspaceFolders: readonly IClaudeUiWorkspaceFolder[] = [];
	private settings: Readonly<Record<string, unknown>> = {};

	constructor(private readonly site: IClaudeUiBackendSite) { }

	get env(): IProcessEnvironment {
		return this.site.getEnv();
	}

	get appOut(): string {
		return this.site.appOut;
	}

	ui<T>(method: string, ...args: unknown[]): Promise<T> {
		return this.site.callRenderer<T>(`_aiCli.ui.${method}`, args);
	}

	log(level: ClaudeUiLogLevel, message: string): void {
		this.site.log(level, message);
	}

	getSetting<T>(key: string): T | undefined {
		return this.settings[key] as T | undefined;
	}

	setState(state: IAiCliClaudeUiState): void {
		this.settings = state.settings;
		const changed = JSON.stringify(state.workspaceFolders) !== JSON.stringify(this.workspaceFolders);
		this.workspaceFolders = state.workspaceFolders;
		if (changed) {
			this._onDidChangeWorkspaceFolders.fire();
		}
	}

	dispose(): void {
		this._onDidChangeWorkspaceFolders.dispose();
	}
}

/**
 * The Claude chat backend of one window: routes each chat's protocol messages between the
 * renderer and the agent service. The agent (and its configuration service, which creates files
 * under ~/.claude) starts on the first message from a chat, not before.
 */
export class ClaudeUiBackend extends Disposable {

	private readonly _onMessage = this._register(new Emitter<IAiCliClaudeUiMessage>());
	readonly onMessage: Event<IAiCliClaudeUiMessage> = this._onMessage.event;

	/** A chat asks for a new tab, or to rename or focus one; a sub session asks for its chat. */
	private readonly _onTabRequest = this._register(new Emitter<IAiCliClaudeUiTabRequest>());
	readonly onTabRequest: Event<IAiCliClaudeUiTabRequest> = this._onTabRequest.event;

	/** What the chats do (their protocol messages, stream events left out): the window's Sessions. */
	private readonly _onTabActivity = this._register(new Emitter<IAiCliClaudeUiTabActivity>());
	readonly onTabActivity: Event<IAiCliClaudeUiTabActivity> = this._onTabActivity.event;
	private readonly _onSubSessionMail = this._register(new Emitter<IClaudeSubSessionMail>());
	/** The sub sessions' mailboxes changed: all of them (coalesced) */
	readonly onSubSessionMail: Event<IClaudeSubSessionMail> = this._onSubSessionMail.event;
	private readonly mailSoon = this._register(new RunOnceScheduler(() => this._onSubSessionMail.fire(this.subSessions.mailboxes()), 300));

	private readonly tabs = new ClaudeChatTabs();
	private readonly subSessions: ClaudeSubSessions;

	private readonly host: ClaudeUiHost;
	private readonly instantiation: IInstantiationService;
	private readonly webViews: IWebViewService;
	private agent: IClaudeAgentService | undefined;

	constructor(private readonly site: IClaudeUiBackendSite) {
		super();
		this.host = new ClaudeUiHost(site);
		this._register({ dispose: () => this.host.dispose() });
		this.instantiation = createClaudeUiServices(this.host);
		this._register(this.instantiation);
		this.webViews = this.instantiation.invokeFunction(accessor => accessor.get(IWebViewService));
		this._register(this.webViews.onTabRequest(request => {
			// The chat names itself after its first message; a sub session keeps the name its parent knows it by
			if (request.kind === 'rename' && request.title && !this.tabs.get(request.tabId)?.parentId) {
				this.tabs.update(request.tabId, { title: request.title });
			}
			this._onTabRequest.fire(request);
		}));
		this._register(this.webViews.onTabActivity(({ tabId, dir, message }) => {
			const activity = sessionActivity(dir, message);
			if (activity) {
				this._onTabActivity.fire({ tabId, dir, message: activity });
			}
		}));
		this._register(this.webViews.onTabSession(({ tabId, sessionId }) => this.tabs.update(tabId, { sessionId })));
		this.subSessions = this._register(new ClaudeSubSessions(this.tabs, this.webViews, request => this._onTabRequest.fire(request), () => this.mailSoon.schedule()));
		this._register(this.webViews.registerSink({ post: (tabId, payload) => this._onMessage.fire({ tabId, payload }) }));
		this.webViews.setMessageHandler(message => {
			void this.ensureAgent().fromClient(message);
		});
		this.webViews.setChannelCloser(channelId => this.agent?.closeChannel(channelId, false));
	}

	setState(state: IAiCliClaudeUiState): void {
		this.host.setState(state);
	}

	/** A message from the chat `tabId`. */
	receive(tabId: string, message: unknown): void {
		this.webViews.receive(tabId, message);
	}

	/** The chat `tabId` closed: close the channels it launched. */
	releaseTab(tabId: string): void {
		this.webViews.releaseTab(tabId);
		this.tabs.close(tabId);
	}

	/** A `<tab-result>` block into a chat */
	sendTabResult(toTabId: string, fromTitle: string, reason: string, body: string): void {
		postTabResult(this.webViews, toTabId, fromTitle, reason, body);
	}

	/** Mailboxes saved by the window (added to the ones here) */
	restoreSubSessionMail(mail: IClaudeSubSessionMail): void {
		this.subSessions.restoreMail(mail);
	}

	/** What the backend knows of a chat: its conversation, parent */
	tabInfo(tabId: string): { readonly sessionId?: string; readonly parentId?: string } | undefined {
		return this.tabs.get(tabId);
	}

	/** What the window knows of a chat (title, parent). */
	updateTab(tabId: string, info: { readonly title?: string; readonly parentId?: string }): void {
		this.tabs.update(tabId, info);
	}

	private ensureAgent(): IClaudeAgentService {
		if (!this.agent) {
			// Every file Claude edits goes through the window's AI diff tracking: the content before the
			// write is kept (the review baseline) and attributed to the conversation that wrote it.
			const sdk = this.instantiation.invokeFunction(accessor => accessor.get(IClaudeSdkService));
			// Writes are the chat's (its tab id: what the Sessions list shows), else the conversation's
			sdk.setBeforeFileWrite((filePath, { sessionId }) => {
				const key = sessionId ? this.tabs.tabOfSession(sessionId) ?? `claude-sid:${sessionId}` : 'unknown';
				return this.site.callRenderer<void>('_aiCli.snapshotBefore', [filePath, key, false]);
			});
			sdk.setAfterFileWrite(filePath => {
				this.site.callRenderer<void>('_aiCli.notifyContentChanged', [filePath]).catch(() => { /* the window went away */ });
			});
			sdk.setSubSessions(this.subSessions);
			const agent = this.instantiation.invokeFunction(accessor => accessor.get(IClaudeAgentService));
			agent.setTransport(this.instantiation.createInstance(VSCodeTransport));
			agent.start();
			this.agent = agent;
		}
		return this.agent;
	}

	override dispose(): void {
		void this.agent?.shutdown();
		super.dispose();
	}
}

const MAX_INPUT_CHARS = 2000;

/** A tool's input with its long texts (a written file) cut: only a label is made of it */
function cutTexts(value: unknown): unknown {
	if (typeof value === 'string') {
		return value.length > MAX_INPUT_CHARS ? value.slice(0, MAX_INPUT_CHARS) : value;
	}
	if (Array.isArray(value)) {
		return value.map(cutTexts);
	}
	return value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, v]) => [key, cutTexts(v)])) : value;
}

const textBlocks = (content: unknown) => Array.isArray(content) ? content.filter(block => block?.type === 'text') : content;

/**
 * What the sessions list (`AiCliSessionMonitor.onClaudeUi`) reads of a chat's protocol message, or
 * undefined when that is nothing. The chat itself gets the whole message; sending the window all of
 * it again would double the traffic (tool results, images, written files).
 */
export function sessionActivity(dir: 'in' | 'out', message: any): unknown {
	const type = message?.type;
	const m = message?.message;
	if (dir === 'in') {
		if (type === 'response') {
			return { type };
		}
		return type === 'io_message' && m?.type === 'user' ? { type, message: { type: 'user', message: { content: textBlocks(m.message?.content) } } } : undefined;
	}
	switch (type) {
		case 'request': {
			const request = message.request;
			return request?.type === 'tool_permission_request'
				? { type, request: { type: request.type, toolName: request.toolName, inputs: cutTexts(request.inputs) } }
				: undefined;
		}
		case 'cancel_request':
		case 'cancel_permission_request':
			return { type };
		case 'close_channel':
			return { type, error: message.error };
		case 'io_message':
			break;
		default:
			return undefined;
	}
	switch (m?.type) {
		case 'assistant': {
			const content = m.message?.content;
			return m.parent_tool_use_id ? undefined : {
				type, message: {
					type: 'assistant', message: {
						content: Array.isArray(content)
							? content.filter(block => block?.type === 'text' || block?.type === 'tool_use')
								.map(block => block.type === 'tool_use' ? { ...block, input: cutTexts(block.input) } : block)
							: content
					}
				}
			};
		}
		case 'result':
			return { type, message: { type: 'result', subtype: m.subtype, is_error: m.is_error, result: m.result } };
		case 'system':
			return typeof m.task_id === 'string' ? {
				type, message: {
					type: 'system', subtype: m.subtype, task_id: m.task_id, description: m.description, subagent_type: m.subagent_type,
					patch: { status: m.patch?.status }
				}
			} : undefined;
		default:
			return undefined;
	}
}
