/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DeferredPromise, raceTimeout } from '../../../../../base/common/async.js';
import { CancellationToken } from '../../../../../base/common/cancellation.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable, DisposableStore, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { FileAccess } from '../../../../../base/common/network.js';
import { joinPath } from '../../../../../base/common/resources.js';
import { generateUuid } from '../../../../../base/common/uuid.js';
import { localize } from '../../../../../nls.js';
import { IAiCliClaudeUiMessage, IAiCliClaudeUiTabRequest, IAiCliHost } from '../../../../../platform/aiCli/common/aiCliHost.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { ACTIVE_GROUP, IEditorService } from '../../../../services/editor/common/editorService.js';
import { asWebviewUri, webviewGenericCspSource } from '../../../webview/common/webview.js';
import { WebviewInput } from '../../../webviewPanel/browser/webviewEditorInput.js';
import { IWebviewWorkbenchService } from '../../../webviewPanel/browser/webviewWorkbenchService.js';
import { CLAUDE_CHAT_APPEARANCE_SECTION } from '../../common/aiCliConfiguration.js';
import { IAiCliHostService } from '../../common/aiCliHostService.js';
import { IAiCliAgentModeService } from '../agentMode/agentModeService.js';
import { claudeChatAppearanceCss, readClaudeChatAppearance } from '../../common/claudeChatAppearance.js';

export const CLAUDE_CHAT_VIEW_TYPE = 'aiCli.claudeChat';
/** How long a chat may take to start before something sent to it is given up */
const LOAD_TIMEOUT_MS = 20_000;

/** Message key (and style element id) of the `aiCli.claude.chat.*` style sheet sent to a chat page */
const APPEARANCE_MESSAGE = 'aiCliAppearance';

export type ClaudeChatPage = 'chat' | 'sessions' | 'settings';

/** What a chat editor keeps across reloads (the webview's state). */
interface IClaudeChatState {
	readonly id: string;
	readonly page: ClaudeChatPage;
	/** The conversation shown: reopened when the editor is restored. */
	readonly resume?: string;
	readonly title?: string;
	/** The user named it: automatic titles leave it */
	readonly userTitle?: boolean;
	/** The chat this one is a sub session of */
	readonly parentId?: string;
}

export interface IClaudeChatOpenOptions {
	readonly page?: ClaudeChatPage;
	/** Conversation to open */
	readonly resume?: string;
	/** `resume` is a conversation to open a copy of */
	readonly fork?: boolean;
	/** First message to send */
	readonly prompt?: string;
	/** Id of the chat (one the backend already tracks: a sub session); new when undefined */
	readonly id?: string;
	readonly title?: string;
	/** The chat this one is a sub session of: it opens in the background */
	readonly parentId?: string;
}

export const IAiCliClaudeChats = createDecorator<IAiCliClaudeChats>('aiCliClaudeChats');

/** An open chat, as the Sessions list shows it. */
export interface IClaudeChatInfo {
	readonly id: string;
	readonly title: string;
	readonly parentId?: string;
	/** The user named it */
	readonly userTitle?: boolean;
}

export interface IAiCliClaudeChats {
	readonly _serviceBrand: undefined;
	/** Chats opened, closed or renamed, or another editor came to front */
	readonly onDidChangeChats: Event<void>;
	/** The open chats */
	chats(): readonly IClaudeChatInfo[];
	/** The chat in front, if one is */
	readonly activeChatId: string | undefined;
	open(options?: IClaudeChatOpenOptions): void;
	/** Brings an open chat to front */
	reveal(id: string): void;
	/** Gets a chat running (a restored one runs once shown: it is shown without the focus); false when it did not start */
	load(id: string): Promise<boolean>;
	close(id: string): void;
	/** `auto`: a title the chat or Haiku gave, which does not replace one the user gave */
	rename(id: string, title: string, auto?: boolean): void;
}

interface IChat {
	readonly input: WebviewInput;
	state: IClaudeChatState;
	/** Settled once the chat's page has sent its first message (it is running) */
	readonly ready?: DeferredPromise<void>;
}

/**
 * Claude chats: each one is a webview editor running the chat app (ai-cli-ui, built into
 * media/claude-ui) whose protocol messages go to the chat backend in the AI CLI host.
 */
export class AiCliClaudeChats extends Disposable implements IAiCliClaudeChats {

	declare readonly _serviceBrand: undefined;

	private readonly openChats = new Map<string, IChat>();
	/** Readiness of restored chats being loaded, before their editor attaches */
	private readonly pendingReady = new Map<string, DeferredPromise<void>>();
	private readonly _onDidChangeChats = this._register(new Emitter<void>());
	readonly onDidChangeChats: Event<void> = this._onDidChangeChats.event;
	private readonly hostListeners = this._register(new MutableDisposable<DisposableStore>());
	private readonly media = FileAccess.asFileUri('vs/workbench/contrib/aiCli/browser/media/claude-ui');

	constructor(
		@IWebviewWorkbenchService private readonly webviewWorkbenchService: IWebviewWorkbenchService,
		@IAiCliHostService private readonly hostService: IAiCliHostService,
		@ILogService private readonly logService: ILogService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IAiCliAgentModeService private readonly agentModeService: IAiCliAgentModeService,
		@IEditorService private readonly editorService: IEditorService,
	) {
		super();
		this._register(this.editorService.onDidActiveEditorChange(() => this._onDidChangeChats.fire()));
		// A restored chat not shown yet is listed from its editor: closing it changes the list
		this._register(this.editorService.onDidCloseEditor(() => this._onDidChangeChats.fire()));
		this._register(this.webviewWorkbenchService.registerResolver({
			canResolve: input => input.viewType === CLAUDE_CHAT_VIEW_TYPE,
			resolveWebview: async (input, token) => this.restore(input, token),
		}));
		this._register(this.configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(CLAUDE_CHAT_APPEARANCE_SECTION)) {
				const css = this.appearanceCss();
				for (const chat of this.openChats.values()) {
					void chat.input.webview.postMessage({ [APPEARANCE_MESSAGE]: css });
				}
			}
		}));
		// A restarted host has a new backend: listen to it (open chats start over)
		this._register(this.hostService.onDidRestart(() => {
			if (this.openChats.size) {
				void this.listenToHost();
			}
		}));
	}

	chats(): readonly IClaudeChatInfo[] {
		return this.allChats().map(({ input, state }) => ({ id: state.id, title: state.title ?? input.getName(), parentId: state.parentId, userTitle: state.userTitle }));
	}

	get activeChatId(): string | undefined {
		const active = this.editorService.activeEditor;
		return this.allChats().find(chat => chat.input === active)?.state.id;
	}

	/** The open chats, and the restored ones whose editor has not been shown yet (their saved state) */
	private allChats(): IChat[] {
		const chats = [...this.openChats.values()];
		const attached = new Set(chats.map(chat => chat.input));
		for (const editor of this.editorService.editors) {
			if (editor instanceof WebviewInput && editor.viewType === CLAUDE_CHAT_VIEW_TYPE && !attached.has(editor)) {
				const state = savedState(editor);
				if (state && !this.openChats.has(state.id)) {
					attached.add(editor);
					chats.push({ input: editor, state });
				}
			}
		}
		return chats;
	}

	open(options: IClaudeChatOpenOptions = {}): void {
		const page = options.page ?? 'chat';
		const title = options.title ?? (page === 'sessions' ? localize('claudeSessions', "Claude Sessions") : page === 'settings' ? localize('claudeSettings', "Claude Settings") : localize('claudeChat', "Claude"));
		const input = this.webviewWorkbenchService.openWebview({
			title,
			options: { retainContextWhenHidden: true, enableFindWidget: true },
			contentOptions: { allowScripts: true, localResourceRoots: [this.media] },
			extension: undefined,
		}, CLAUDE_CHAT_VIEW_TYPE, title, undefined, {
			// In Agent mode, beside the other agents
			group: (this.agentModeService.active ? this.agentModeService.agentGroup : undefined) ?? ACTIVE_GROUP,
			preserveFocus: !!options.parentId,
		});
		this.attach(input, { id: options.id ?? generateUuid(), page, resume: options.fork ? undefined : options.resume, title: options.title, parentId: options.parentId }, options);
	}

	private async restore(input: WebviewInput, _token: CancellationToken): Promise<void> {
		// A damaged state: start a new chat in this editor
		const state = savedState(input);
		this.attach(input, state ?? { id: generateUuid(), page: 'chat' }, { resume: state?.resume });
	}

	private attach(input: WebviewInput, state: IClaudeChatState, options: IClaudeChatOpenOptions): void {
		const chat: IChat = { input, state, ready: this.pendingReady.get(state.id) ?? new DeferredPromise<void>() };
		this.pendingReady.delete(state.id);
		this.openChats.set(state.id, chat);
		this._onDidChangeChats.fire();
		this.saveState(chat);
		if (state.title) {
			input.setWebviewTitle(state.title);
		}
		if (state.title || state.parentId) {
			// The backend needs them for sub sessions (a restored chat's backend starts empty)
			void this.hostService.host().then(host => host.updateClaudeUiTab(state.id, { title: state.title, parentId: state.parentId })).catch(() => { /* host gone */ });
		}

		const store = new DisposableStore();
		store.add(input.webview.onMessage(({ message }) => {
			void chat.ready?.complete();
			void this.hostService.host().then(host => host.sendClaudeUiMessage(state.id, message)).catch(error => this.logService.error('[aiCli] Claude chat message not delivered', error));
		}));
		store.add(input.onWillDispose(() => {
			store.dispose();
			this.openChats.delete(chat.state.id);
			this._onDidChangeChats.fire();
			void this.hostService.host().then(host => host.releaseClaudeUiTab(chat.state.id)).catch(() => { /* host gone */ });
		}));

		input.webview.setHtml(this.html({
			host: 'editor',
			id: state.id,
			page: state.page,
			resume: options.resume ?? state.resume,
			fork: options.fork,
			prompt: options.prompt,
		}));
		if (!this.hostListeners.value) {
			void this.listenToHost();
		}
	}

	private async listenToHost(): Promise<void> {
		let host: IAiCliHost;
		try {
			host = await this.hostService.host();
		} catch (error) {
			this.logService.error('[aiCli] Claude chats: no AI CLI host', error);
			return;
		}
		const store = new DisposableStore();
		store.add(host.onClaudeUiMessage(message => this.deliver(message)));
		store.add(host.onClaudeUiTabRequest(request => this.onTabRequest(request)));
		this.hostListeners.value = store;
	}

	private deliver({ tabId, payload }: IAiCliClaudeUiMessage): void {
		if (tabId === undefined) {
			for (const chat of this.openChats.values()) {
				void chat.input.webview.postMessage(payload);
			}
			return;
		}
		const chat = this.openChats.get(tabId);
		if (!chat) {
			return;
		}
		void chat.input.webview.postMessage(payload);
		// Remember the conversation shown, so a reload reopens it
		const message = (payload as { message?: { type?: string; message?: { session_id?: unknown } } }).message;
		const sessionId = message?.type === 'io_message' ? message.message?.session_id : undefined;
		if (typeof sessionId === 'string' && sessionId && sessionId !== chat.state.resume) {
			chat.state = { ...chat.state, resume: sessionId };
			this.saveState(chat);
		}
	}

	private onTabRequest(request: IAiCliClaudeUiTabRequest): void {
		const chat = this.openChats.get(request.tabId);
		switch (request.kind) {
			case 'new':
				this.open({
					resume: request.forkOf,
					fork: !!request.forkOf,
					prompt: request.initialPrompt,
					id: request.newTabId,
					title: request.parentId && request.title ? `\u21b3 ${request.title}` : request.title,
					parentId: request.parentId,
				});
				break;
			case 'rename':
				if (chat && request.title) {
					this.rename(chat.state.id, request.title, true);
				}
				break;
			case 'focus':
				if (chat) {
					this.reveal(chat.state.id);
				}
				break;
		}
	}

	async load(id: string): Promise<boolean> {
		const open = this.openChats.get(id);
		if (open) {
			return raceTimeout(open.ready!.p.then(() => true), LOAD_TIMEOUT_MS, () => false).then(ready => !!ready);
		}
		const restored = this.allChats().find(chat => chat.state.id === id);
		if (!restored) {
			return false;
		}
		// A restored chat runs once its editor is shown: show it, without taking the focus
		const ready = this.pendingReady.get(id) ?? new DeferredPromise<void>();
		this.pendingReady.set(id, ready);
		this.webviewWorkbenchService.revealWebview(restored.input, restored.input.group ?? ACTIVE_GROUP, true);
		return !!(await raceTimeout(ready.p.then(() => true), LOAD_TIMEOUT_MS));
	}

	reveal(id: string): void {
		const chat = this.allChats().find(chat => chat.state.id === id);
		if (chat) {
			this.webviewWorkbenchService.revealWebview(chat.input, chat.input.group ?? ACTIVE_GROUP, false);
		}
	}

	close(id: string): void {
		const chat = this.allChats().find(chat => chat.state.id === id);
		if (chat) {
			void this.editorService.closeEditors(this.editorService.findEditors(chat.input));
		}
	}

	rename(id: string, title: string, auto = false): void {
		const chat = this.openChats.get(id);
		if (chat && title && !(auto && chat.state.userTitle)) {
			chat.state = { ...chat.state, title, userTitle: chat.state.userTitle || !auto };
			chat.input.setWebviewTitle(title);
			this.saveState(chat);
			this._onDidChangeChats.fire();
		}
	}

	private saveState(chat: IChat): void {
		chat.input.webview.state = JSON.stringify(chat.state);
	}

	private appearanceCss(): string {
		return claudeChatAppearanceCss(readClaudeChatAppearance(key => this.configurationService.getValue(`${CLAUDE_CHAT_APPEARANCE_SECTION}.${key}`)));
	}

	private html(bootstrap: object): string {
		const nonce = generateUuid();
		const resource = (name: string) => asWebviewUri(joinPath(this.media, name)).toString(true);
		// `<` escaped so the JSON cannot end the script element
		const boot = JSON.stringify(bootstrap).replace(/</g, '\\u003c');
		const csp = [
			`default-src 'none'`,
			`script-src 'nonce-${nonce}' ${webviewGenericCspSource}`,
			`style-src 'unsafe-inline' ${webviewGenericCspSource}`,
			`font-src data: ${webviewGenericCspSource}`,
			`img-src data: blob: ${webviewGenericCspSource}`,
		].join('; ');
		return `<!DOCTYPE html>
<html lang="en">
<head>
	<meta charset="UTF-8">
	<meta http-equiv="Content-Security-Policy" content="${csp}">
	<meta name="viewport" content="width=device-width, initial-scale=1.0">
	<link rel="stylesheet" href="${resource('style.css')}">
	<style id="${APPEARANCE_MESSAGE}">${this.appearanceCss()}</style>
	<script nonce="${nonce}">window.UIC_BOOTSTRAP = ${boot};
	window.addEventListener('message', e => { const css = e.data && e.data.${APPEARANCE_MESSAGE}; if (typeof css === 'string') { document.getElementById('${APPEARANCE_MESSAGE}').textContent = css; } });</script>
</head>
<body>
	<div id="app"></div>
	<script type="module" nonce="${nonce}" src="${resource('main.js')}"></script>
</body>
</html>`;
	}
}

/** The state a chat editor saved (undefined when it has none or it is damaged) */
function savedState(input: WebviewInput): IClaudeChatState | undefined {
	try {
		const raw = input.webview.state ? JSON.parse(input.webview.state) : undefined;
		return raw && typeof raw.id === 'string' ? raw : undefined;
	} catch {
		return undefined;
	}
}
