/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DeferredPromise, raceTimeout } from '../../../../../base/common/async.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable, DisposableStore, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { generateUuid } from '../../../../../base/common/uuid.js';
import { localize } from '../../../../../nls.js';
import { IAiCliClaudeUiMessage, IAiCliClaudeUiTabRequest } from '../../../../../platform/aiCli/common/aiCliHost.js';
import { createDecorator, IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { ACTIVE_GROUP, IEditorService } from '../../../../services/editor/common/editorService.js';
import { IWebviewService } from '../../../webview/browser/webview.js';
import { WebviewInput } from '../../../webviewPanel/browser/webviewEditorInput.js';
import { IWebviewWorkbenchService } from '../../../webviewPanel/browser/webviewWorkbenchService.js';
import { IAiCliHostService } from '../../common/aiCliHostService.js';
import { AiCliChatAppearance, chatEditorHtml, chatEditorIcon, chatEditorMediaRoots, chatEditorUp, IChatAppearance, readWebviewState } from './chatWebview.js';

/** View type of the Claude UI editors */
export const CLAUDE_CHAT_VIEW_TYPE = 'aiCli.claudeChat';
/** Opens a Claude UI tab; argument `{ groupId?: number }` */
export const AI_CLI_NEW_CLAUDE_UI_COMMAND = 'aiCli.claudeUi.new';
/** How long a chat may take to start before something sent to it is given up */
const LOAD_TIMEOUT_MS = 20_000;

/** An open chat, as the Sessions list shows it. */
export interface IClaudeChatInfo {
	readonly id: string;
	readonly title: string;
	readonly parentId?: string;
	/** The user named it */
	readonly userTitle?: boolean;
}

export interface IClaudeChatStart {
	/** Conversation to open */
	readonly resume?: string;
	/** `resume` is a conversation to open a copy of */
	readonly fork?: boolean;
	/** First message to send */
	readonly prompt?: string;
	/** Id to give the chat (one the chat backend already tracks: a sub session) */
	readonly id?: string;
	readonly title?: string;
	/** `title` is one the user gave */
	readonly userTitle?: boolean;
	/** The chat this one is a sub session of: it opens in the background, in its parent's group */
	readonly parentId?: string;
	/** Editor group to open in (default: the active one) */
	readonly groupId?: number;
	/** Opened without being shown (it starts once shown) */
	readonly inactive?: boolean;
}

export const IAiCliClaudeChats = createDecorator<IAiCliClaudeChats>('aiCliClaudeChats');

/** The Claude UI tabs: webview editors in the editor area */
export interface IAiCliClaudeChats {
	readonly _serviceBrand: undefined;
	/** Chats opened, closed or renamed, or another tab came to front */
	readonly onDidChangeChats: Event<void>;
	chats(): readonly IClaudeChatInfo[];
	/** The chat in front, if one is */
	readonly activeChatId: string | undefined;
	/** The conversation (session id) an open chat shows; undefined before a new chat's first message */
	conversationOf(id: string): string | undefined;
	open(options?: IClaudeChatStart): void;
	/** Brings an open chat to front */
	reveal(id: string): void;
	/** The editor of an open chat */
	editorOf(id: string): WebviewInput | undefined;
	/** Gets a chat running (its editor shown, without the focus); false when it did not start */
	load(id: string): Promise<boolean>;
	close(id: string): void;
	/** `auto`: a title the chat or Haiku gave, which does not replace one the user gave */
	rename(id: string, title: string, auto?: boolean): void;
}

/** What a Claude UI editor keeps across reloads (its webview's state) */
export interface IClaudeChatState {
	readonly id: string;
	/** The conversation shown: reopened when the editor is restored */
	readonly resume?: string;
	/** The conversation a new chat opens a copy of, until it has its own */
	readonly forkOf?: string;
	readonly title?: string;
	/** The user named it: automatic titles leave it */
	readonly userTitle?: boolean;
	/** The chat this one is a sub session of */
	readonly parentId?: string;
}

const optional = (value: unknown): string | undefined => typeof value === 'string' && value ? value : undefined;

/** A chat editor's saved state (undefined when it has none or it is damaged) */
export function claudeChatState(input: WebviewInput): IClaudeChatState | undefined {
	const raw = readWebviewState(input);
	if (!raw) {
		return undefined;
	}
	const resume = optional(raw.resume);
	return {
		id: raw.id as string,
		resume,
		forkOf: resume ? undefined : optional(raw.forkOf),
		title: optional(raw.title),
		userTitle: raw.userTitle === true && !!optional(raw.title) ? true : undefined,
		parentId: optional(raw.parentId),
	};
}

export function claudeChatTitle(state: IClaudeChatState): string {
	return state.title ?? localize('aiCli.claudeUi.title', "Claude Code");
}

interface IChat {
	readonly input: WebviewInput;
	state: IClaudeChatState;
	readonly store: DisposableStore;
}

/**
 * Claude UI tabs: each is a webview editor running the chat app (see chatWebview.ts) whose
 * protocol messages go to the chat backend in the AI CLI host. Restored with the window from
 * their webview state (title, the conversation shown).
 */
export class AiCliClaudeChats extends Disposable implements IAiCliClaudeChats {

	declare readonly _serviceBrand: undefined;

	/** The chats whose editor runs (attached); restored ones not shown yet are only in `editorService.editors` */
	private readonly attached = new Map<string, IChat>();
	/** Chats whose page sent a message since it loaded */
	private readonly ready = new Set<string>();
	private readonly readyWaiters = new Map<string, DeferredPromise<void>>();
	private readonly _onDidChangeChats = this._register(new Emitter<void>());
	readonly onDidChangeChats: Event<void> = this._onDidChangeChats.event;
	private readonly hostListener = this._register(new MutableDisposable<DisposableStore>());
	private readonly appearance: AiCliChatAppearance;

	constructor(
		@IWebviewWorkbenchService private readonly webviewWorkbench: IWebviewWorkbenchService,
		@IWebviewService private readonly webviewService: IWebviewService,
		@IAiCliHostService private readonly hostService: IAiCliHostService,
		@ILogService private readonly logService: ILogService,
		@IEditorService private readonly editorService: IEditorService,
		@IEditorGroupsService private readonly editorGroupsService: IEditorGroupsService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
	) {
		super();
		this.appearance = this._register(instantiationService.createInstance(AiCliChatAppearance));
		this._register(this.appearance.onDidChange(() => void this.appearance.current().then(appearance => {
			for (const chat of this.attached.values()) {
				void chat.input.webview.postMessage({ type: 'appearance', appearance: appearance ?? null });
			}
		})));
		this._register(this.editorService.onDidActiveEditorChange(() => this._onDidChangeChats.fire()));
		// A restored chat not shown yet is listed from its editor: closing it changes the list
		this._register(this.editorService.onDidCloseEditor(() => this._onDidChangeChats.fire()));
		this._register(this.webviewWorkbench.registerResolver({
			canResolve: input => input.viewType === CLAUDE_CHAT_VIEW_TYPE,
			resolveWebview: async input => {
				// A damaged state: a new chat in this editor
				const state = claudeChatState(input) ?? { id: generateUuid() };
				this.attach(input, state, { resume: state.resume ?? state.forkOf, fork: !state.resume && !!state.forkOf });
			},
		}));
		// A restarted host has a new backend: listen to it (open chats start over)
		this._register(this.hostService.onDidRestart(() => {
			this.hostListener.clear();
			if (this.attached.size) {
				this.listenToHost().catch(error => this.logService.error('[aiCli] Claude UI: no AI CLI host', error));
			}
		}));
		this._register({
			dispose: () => {
				for (const chat of this.attached.values()) {
					chat.store.dispose();
				}
				this.attached.clear();
			}
		});
	}

	chats(): readonly IClaudeChatInfo[] {
		return this.allChats().map(({ state }) => ({ id: state.id, title: claudeChatTitle(state), parentId: state.parentId, userTitle: !!state.userTitle }));
	}

	get activeChatId(): string | undefined {
		const active = this.editorService.activeEditor;
		return active instanceof WebviewInput ? this.allChats().find(chat => chat.input === active)?.state.id : undefined;
	}

	/** The attached chats, and the restored ones whose editor was not shown yet (their saved state) */
	private allChats(): { readonly input: WebviewInput; readonly state: IClaudeChatState }[] {
		const chats: { input: WebviewInput; state: IClaudeChatState }[] = [...this.attached.values()];
		const known = new Set(chats.map(chat => chat.input));
		for (const editor of this.editorService.editors) {
			if (editor instanceof WebviewInput && editor.viewType === CLAUDE_CHAT_VIEW_TYPE && !known.has(editor)) {
				const state = claudeChatState(editor);
				if (state && !chats.some(chat => chat.state.id === state.id)) {
					known.add(editor);
					chats.push({ input: editor, state });
				}
			}
		}
		return chats;
	}

	conversationOf(id: string): string | undefined {
		return this.find(id)?.state.resume;
	}

	private find(id: string) {
		return this.allChats().find(chat => chat.state.id === id);
	}

	/** Settles when the sub sessions opened so far have started */
	private subSessionStarts: Promise<void> = Promise.resolve();

	open(options: IClaudeChatStart = {}): void {
		const id = options.id && !this.find(options.id) ? options.id : generateUuid();
		const parent = options.parentId ? this.find(options.parentId) : undefined;
		const state: IClaudeChatState = {
			id,
			resume: options.fork ? undefined : options.resume,
			forkOf: options.fork ? options.resume : undefined,
			title: options.title || undefined,
			userTitle: options.userTitle && options.title ? true : undefined,
			parentId: parent?.state.id,
		};
		const title = claudeChatTitle(state);
		const webview = this.webviewService.createWebviewOverlay({
			title,
			options: { retainContextWhenHidden: true, enableFindWidget: true },
			// claudeFrame.js re-dispatches the inner iframe's shortcuts (Ctrl+-, Ctrl+P…) as synthetic, untrusted keydowns
			contentOptions: { allowScripts: true, localResourceRoots: chatEditorMediaRoots(), forwardUntrustedKeypressEvents: true },
			extension: undefined,
		});
		const input = this.instantiationService.createInstance(WebviewInput, { viewType: CLAUDE_CHAT_VIEW_TYPE, name: title, providedId: undefined, iconPath: chatEditorIcon('chat') }, webview);
		this.attach(input, state, { resume: options.resume, fork: options.fork, prompt: options.prompt });
		const show = () => {
			const group = this.groupFor(options.groupId) ?? parent?.input.group ?? ACTIVE_GROUP;
			return this.editorService.openEditor(input, { pinned: true, preserveFocus: !!parent || !!options.inactive, inactive: !!options.inactive }, group);
		};
		if (!parent || options.inactive) {
			void show();
			return;
		}
		// A sub session must be shown to start (its first message): then its parent comes back to front.
		// One after the other: of several shown at once only the last would start.
		this.subSessionStarts = this.subSessionStarts.then(async () => {
			if (this._store.isDisposed || input.isDisposed()) {
				return;
			}
			await show();
			await this.whenReady(id);
			const editorGroup = input.group !== undefined ? this.editorGroupsService.getGroup(input.group) : undefined;
			if (editorGroup?.activeEditor === input && editorGroup.contains(parent.input)) {
				await editorGroup.openEditor(parent.input, { preserveFocus: true });
			}
		}).catch(error => this.logService.error('[aiCli] Claude UI: sub session not shown', error));
	}

	private groupFor(groupId: number | undefined): number | undefined {
		return groupId !== undefined && this.editorGroupsService.getGroup(groupId) ? groupId : undefined;
	}

	private attach(input: WebviewInput, state: IClaudeChatState, start: { readonly resume?: string; readonly fork?: boolean; readonly prompt?: string }): void {
		this.attached.get(state.id)?.store.dispose();
		const store = new DisposableStore();
		const chat: IChat = { input, state, store };
		this.attached.set(state.id, chat);
		this.ready.delete(state.id);
		input.iconPath = chatEditorIcon('chat');
		this.update(chat, state);
		if (state.title || state.parentId) {
			// The backend needs them for sub sessions (a restored chat's backend starts empty)
			void this.hostService.host().then(host => host.updateClaudeUiTab(state.id, { title: state.title, parentId: state.parentId })).catch(() => { /* host gone */ });
		}
		store.add(input.webview.onMessage(({ message }) => {
			const up = chatEditorUp(message);
			if (up?.type !== 'frame') {
				return;
			}
			this.markReady(chat.state.id);
			// `/resume` in the chat: messages carry the conversation's id only once something is sent
			const launch = up.message as { readonly type?: string; readonly resume?: unknown; readonly forkSession?: boolean } | undefined;
			const resume = launch?.type === 'launch_claude' && !launch.forkSession ? optional(launch.resume) : undefined;
			if (resume && resume !== chat.state.resume) {
				this.update(chat, { ...chat.state, resume, forkOf: undefined });
			}
			void this.hostService.host().then(async host => {
				await this.listenToHost();
				await host.sendClaudeUiMessage(chat.state.id, up.message);
			}).catch(error => this.logService.error('[aiCli] Claude UI message not delivered', error));
		}));
		store.add(input.onWillDispose(() => this.detach(chat)));
		input.webview.setHtml(chatEditorHtml({ id: state.id, page: 'chat', resume: start.resume, resumeTitle: start.resume && !start.fork ? state.title : undefined, fork: start.fork || undefined, prompt: start.prompt || undefined }, undefined));
		void this.appearance.current().then(appearance => this.postAppearance(chat, appearance));
		this.listenToHost().catch(error => this.logService.error('[aiCli] Claude UI: no AI CLI host', error));
	}

	private postAppearance(chat: IChat, appearance: IChatAppearance | undefined): void {
		if (appearance && this.attached.get(chat.state.id) === chat) {
			void chat.input.webview.postMessage({ type: 'appearance', appearance });
		}
	}

	private detach(chat: IChat): void {
		const id = chat.state.id;
		if (this.attached.get(id) !== chat) {
			return;
		}
		chat.store.dispose();
		this.attached.delete(id);
		this.ready.delete(id);
		this.readyWaiters.get(id)?.cancel();
		this.readyWaiters.delete(id);
		// Sub sessions of a closed chat become chats of their own
		for (const other of this.attached.values()) {
			if (other.state.parentId === id) {
				this.update(other, { ...other.state, parentId: undefined });
			}
		}
		this._onDidChangeChats.fire();
		void this.hostService.host().then(host => host.releaseClaudeUiTab(id)).catch(() => { /* host gone */ });
	}

	private markReady(id: string): void {
		if (!this.ready.has(id)) {
			this.ready.add(id);
			void this.readyWaiters.get(id)?.complete();
			this.readyWaiters.delete(id);
		}
	}

	private whenReady(id: string): Promise<boolean> {
		if (this.ready.has(id)) {
			return Promise.resolve(true);
		}
		let waiter = this.readyWaiters.get(id);
		if (!waiter) {
			waiter = new DeferredPromise<void>();
			this.readyWaiters.set(id, waiter);
		}
		return raceTimeout(waiter.p.then(() => true, () => false), LOAD_TIMEOUT_MS).then(ready => !!ready);
	}

	private async listenToHost(): Promise<void> {
		if (this.hostListener.value) {
			return;
		}
		const host = await this.hostService.host();
		if (this.hostListener.value || this._store.isDisposed) {
			return;
		}
		const store = new DisposableStore();
		store.add(host.onClaudeUiMessage(message => this.deliver(message)));
		store.add(host.onClaudeUiTabRequest(request => this.onTabRequest(request)));
		this.hostListener.value = store;
	}

	private deliver({ tabId, payload }: IAiCliClaudeUiMessage): void {
		if (tabId === undefined) {
			for (const chat of this.attached.values()) {
				void chat.input.webview.postMessage({ type: 'post', payload });
			}
			return;
		}
		const chat = this.attached.get(tabId);
		if (!chat) {
			return;
		}
		void chat.input.webview.postMessage({ type: 'post', payload });
		// Remember the conversation shown, so a reload reopens it
		const message = (payload as { message?: { type?: string; message?: { type?: string; session_id?: unknown } } } | undefined)?.message;
		const sessionId = message?.type === 'io_message' ? message.message?.session_id : undefined;
		// A copy is only on disk once something was said in it: until then a reload copies again
		const saved = !chat.state.forkOf || message?.message?.type === 'user' || message?.message?.type === 'assistant';
		if (saved && typeof sessionId === 'string' && sessionId && sessionId !== chat.state.resume) {
			this.update(chat, { ...chat.state, resume: sessionId, forkOf: undefined });
		}
	}

	/** Requests of this window's chats (the Agent page answers its own) */
	private onTabRequest(request: IAiCliClaudeUiTabRequest): void {
		if (!this.find(request.tabId)) {
			return;
		}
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
				if (request.title) {
					this.rename(request.tabId, request.title, true);
				}
				break;
			case 'focus':
				this.reveal(request.tabId);
				break;
			case 'load':
				void this.load(request.tabId);
				break;
		}
	}

	async load(id: string): Promise<boolean> {
		const chat = this.find(id);
		if (!chat) {
			return false;
		}
		if (this.ready.has(id)) {
			return true;
		}
		const ready = this.whenReady(id);
		// A chat runs once its editor is shown: show it, without taking the focus
		this.webviewWorkbench.revealWebview(chat.input, chat.input.group ?? ACTIVE_GROUP, true);
		return ready;
	}

	editorOf(id: string): WebviewInput | undefined {
		return this.find(id)?.input;
	}

	reveal(id: string): void {
		const chat = this.find(id);
		if (chat) {
			this.webviewWorkbench.revealWebview(chat.input, chat.input.group ?? ACTIVE_GROUP, false);
		}
	}

	close(id: string): void {
		const chat = this.find(id);
		if (chat) {
			void this.editorService.closeEditors(this.editorService.findEditors(chat.input));
		}
	}

	rename(id: string, title: string, auto = false): void {
		const chat = this.find(id);
		const next = title.trim();
		const attached = this.attached.get(id);
		// A sub session was named by its parent, which knows it by that name
		if (!chat || !next || (auto && (chat.state.userTitle || chat.state.parentId && chat.state.title))) {
			if (attached) {
				// A page that (re)loaded reports its own title: it gets the one kept
				this.postTitle(attached);
			}
			return;
		}
		const state: IClaudeChatState = { ...chat.state, title: next, userTitle: chat.state.userTitle || !auto || undefined };
		if (attached) {
			this.update(attached, state);
		} else {
			// Restored, not shown yet: its saved state changes
			chat.input.webview.state = JSON.stringify(state);
			chat.input.setWebviewTitle(claudeChatTitle(state));
		}
		this._onDidChangeChats.fire();
	}

	private update(chat: IChat, state: IClaudeChatState): void {
		chat.state = state;
		chat.input.webview.state = JSON.stringify(state);
		const title = claudeChatTitle(state);
		if (chat.input.getName() !== title) {
			chat.input.setWebviewTitle(title);
		}
		this.postTitle(chat);
		this._onDidChangeChats.fire();
	}

	/** The page shows the chat's title in its top row */
	private postTitle(chat: IChat): void {
		void chat.input.webview.postMessage({ type: 'post', payload: { type: 'tab_title', title: claudeChatTitle(chat.state) } });
	}
}
