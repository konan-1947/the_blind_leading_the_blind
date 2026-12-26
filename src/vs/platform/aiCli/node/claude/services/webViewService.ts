/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * WebView service: routes the uic chat protocol between ClaudeAgentService and
 * the Claude UI tabs.
 *
 * Every Claude chat is a webview in the renderer; its messages cross the AI CLI host
 * channel, so:
 * - inbound messages arrive through `receive(tabId, message)` and are tagged
 *   with `webviewId = tabId` before reaching the agent service;
 * - outbound messages go to the tab named by `webviewId`, else to the tab that
 *   launched `channelId`, else to every tab (config broadcasts);
 * - a tab that goes away (closed, or its webview disposed) has its channels
 *   closed, because nothing is left to read their stream.
 */

import { Emitter, Event } from '../../../../../base/common/event.js';
import { IDisposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { createDecorator } from '../../../../instantiation/common/instantiation.js';
import { ILogService } from './logService.js';
import type { SessionSettings } from '../shared/messages.js';

export const IWebViewService = createDecorator<IWebViewService>('claudeUi.webViewService');

/** Where messages for the chats go (the renderer). */
export interface ClaudeUiSink {
	/** Deliver `payload` to the chat `tabId` (or to every chat when `tabId` is undefined). */
	post(tabId: string | undefined, payload: unknown): void;
}

export interface ClaudeUiTabRequest {
	/** `focus`: bring `tabId` to the front */
	kind: 'new' | 'rename' | 'focus' | 'load';
	tabId: string;
	title?: string;
	/** `new`: sent by the new tab as its first message */
	initialPrompt?: string;
	/** `new` (`/fork`): the new tab opens a copy of this conversation */
	forkOf?: string;
}

export interface IWebViewService {
	readonly _serviceBrand: undefined;

	/** Send one protocol message from the extension to the webview side. */
	postMessage(message: any): void;

	/** Handler that receives every message coming from a tab (the agent service). */
	setMessageHandler(handler: (message: any) => void): void;

	/** Called by ClaudeAgentService wiring to close a channel whose tab disappeared. */
	setChannelCloser(closer: (channelId: string) => void): void;

	registerSink(sink: ClaudeUiSink): IDisposable;

	/** A message from the iframe of `tabId`. */
	receive(tabId: string, message: any): void;

	/** The tab's iframe is gone; close the channels it launched. */
	releaseTab(tabId: string): void;

	/** `new_conversation_tab` / `rename_tab` requests, handled by the terminal panel. */
	readonly onTabRequest: Event<ClaudeUiTabRequest>;
	requestTab(request: ClaudeUiTabRequest): void;

	/** The Claude session id a tab is showing, so a rebuilt tab can resume it. */
	readonly onTabSession: Event<{ tabId: string; sessionId: string }>;

	/**
	 * Every protocol message of a tab, both ways (`in`: from the tab, `out`: to it), for the
	 * Sessions menu (src/sessions/claudeUiSource.ts). Listeners must stay cheap: this fires per
	 * stream event.
	 */
	readonly onTabActivity: Event<{ tabId: string; dir: 'in' | 'out'; message: any }>;

	/**
	 * Where tab ownership is looked up: the terminal tab store, which keeps each
	 * tab's session while its iframe is gone (a hidden view, Agent mode toggle).
	 */
	setSessionOwnerLookup(lookup: (sessionId: string, exceptTabId?: string) => { tabId: string; title: string } | undefined): void;
	/** Settings a tab reported for a running conversation (newer than its transcript) */
	noteSessionSettings(sessionId: string, settings: SessionSettings): void;
	liveSessionSettings(sessionId: string): SessionSettings | undefined;

	/** Another tab (not `exceptTabId`) holding `sessionId` */
	sessionOwner(sessionId: string, exceptTabId?: string): { tabId: string; title: string } | undefined;

	/** The tab that launched `channelId` */
	tabOfChannel(channelId: string): string | undefined;
}

export class WebViewService implements IWebViewService {
	readonly _serviceBrand: undefined;

	private readonly sinks = new Set<ClaudeUiSink>();
	private readonly channelOwner = new Map<string, string>();
	private messageHandler?: (message: any) => void;
	private channelCloser?: (channelId: string) => void;
	private readonly tabRequests = new Emitter<ClaudeUiTabRequest>();
	readonly onTabRequest = this.tabRequests.event;
	private readonly tabSessions = new Emitter<{ tabId: string; sessionId: string }>();
	readonly onTabSession = this.tabSessions.event;
	private readonly tabActivity = new Emitter<{ tabId: string; dir: 'in' | 'out'; message: any }>();
	readonly onTabActivity = this.tabActivity.event;
	private readonly lastSession = new Map<string, string>();
	private readonly liveSettings = new Map<string, SessionSettings>();
	private ownerLookup?: (sessionId: string, exceptTabId?: string) => { tabId: string; title: string } | undefined;

	constructor(@ILogService private readonly logService: ILogService) { }

	postMessage(message: any): void {
		const payload = { type: 'from-extension', message };
		const tabId = this.targetTab(message);
		for (const sink of this.sinks) {
			try {
				sink.post(tabId, payload);
			} catch (error) {
				this.logService.warn('[WebViewService] post failed', error as Error);
			}
		}
		if (message?.type === 'io_message' && tabId) {
			const sessionId = message.message?.session_id;
			if (typeof sessionId === 'string' && sessionId) {
				this.noteTabSession(tabId, sessionId);
			}
		}
		if (tabId) {
			this.tabActivity.fire({ tabId, dir: 'out', message });
		}
		if (message?.type === 'close_channel' && typeof message.channelId === 'string') {
			this.channelOwner.delete(message.channelId);
		}
	}

	setMessageHandler(handler: (message: any) => void): void {
		this.messageHandler = handler;
	}

	setChannelCloser(closer: (channelId: string) => void): void {
		this.channelCloser = closer;
	}

	registerSink(sink: ClaudeUiSink): IDisposable {
		this.sinks.add(sink);
		return toDisposable(() => {
			this.sinks.delete(sink);
		});
	}

	receive(tabId: string, message: any): void {
		if (!message || typeof message !== 'object') {
			return;
		}
		if (message.type === 'launch_claude' && typeof message.channelId === 'string') {
			this.channelOwner.set(message.channelId, tabId);
			// Resuming claims the conversation right away (a fork gets its own id
			// from system/init); waiting for the first io_message would leave a
			// window where a second tab could open it too.
			if (typeof message.resume === 'string' && message.resume && message.forkSession !== true) {
				this.noteTabSession(tabId, message.resume);
			}
		} else if (message.type === 'close_channel' && typeof message.channelId === 'string') {
			this.channelOwner.delete(message.channelId);
		}
		this.tabActivity.fire({ tabId, dir: 'in', message });
		this.messageHandler?.({ ...message, webviewId: tabId });
	}

	releaseTab(tabId: string): void {
		this.lastSession.delete(tabId);
		for (const [channelId, owner] of [...this.channelOwner]) {
			if (owner !== tabId) {
				continue;
			}
			this.channelOwner.delete(channelId);
			try {
				this.channelCloser?.(channelId);
			} catch (error) {
				this.logService.warn(`[WebViewService] closing ${channelId} failed`, error as Error);
			}
		}
	}

	requestTab(request: ClaudeUiTabRequest): void {
		this.tabRequests.fire(request);
	}

	tabOfChannel(channelId: string): string | undefined {
		return this.channelOwner.get(channelId);
	}

	setSessionOwnerLookup(lookup: (sessionId: string, exceptTabId?: string) => { tabId: string; title: string } | undefined): void {
		this.ownerLookup = lookup;
	}

	sessionOwner(sessionId: string, exceptTabId?: string): { tabId: string; title: string } | undefined {
		if (this.ownerLookup) {
			return this.ownerLookup(sessionId, exceptTabId);
		}
		for (const [tabId, id] of this.lastSession) {
			if (id === sessionId && tabId !== exceptTabId) {
				return { tabId, title: '' };
			}
		}
		return undefined;
	}

	noteSessionSettings(sessionId: string, settings: SessionSettings): void {
		// Bounded: one entry per conversation run in this window
		if (!this.liveSettings.has(sessionId) && this.liveSettings.size >= 200) {
			const oldest = this.liveSettings.keys().next().value;
			if (oldest !== undefined) { this.liveSettings.delete(oldest); }
		}
		this.liveSettings.set(sessionId, { ...this.liveSettings.get(sessionId), ...settings });
	}

	liveSessionSettings(sessionId: string): SessionSettings | undefined {
		return this.liveSettings.get(sessionId);
	}

	private noteTabSession(tabId: string, sessionId: string): void {
		if (this.lastSession.get(tabId) === sessionId) {
			return;
		}
		this.lastSession.set(tabId, sessionId);
		this.tabSessions.fire({ tabId, sessionId });
	}

	private targetTab(message: any): string | undefined {
		if (typeof message?.webviewId === 'string') {
			return message.webviewId;
		}
		if (typeof message?.channelId === 'string') {
			return this.channelOwner.get(message.channelId);
		}
		return undefined;
	}
}
