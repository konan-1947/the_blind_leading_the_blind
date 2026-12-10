/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { raceTimeout } from '../../../../../base/common/async.js';
import { Event } from '../../../../../base/common/event.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { IAiCliOmpEvent } from '../../../../../platform/aiCli/common/omp.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { IViewsService } from '../../../../services/views/common/viewsService.js';
import { IAiCliAgentModeService } from '../agentMode/agentModeService.js';
import { IAgentClaudeStart, IAgentOmpStart, IAiCliAgentTabs } from './agentTabs.js';

/** The view the Agent page is shown in outside Agent mode (in Agent mode it is the Agent panel) */
export const AI_CLI_TERMINAL_VIEW_ID = 'aiCli.terminal';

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

export const IAiCliClaudeChats = createDecorator<IAiCliClaudeChats>('aiCliClaudeChats');

/** The Claude UI tabs of the Agent page */
export interface IAiCliClaudeChats {
	readonly _serviceBrand: undefined;
	/** Chats opened, closed or renamed, or another tab came to front */
	readonly onDidChangeChats: Event<void>;
	chats(): readonly IClaudeChatInfo[];
	/** The chat in front, if one is */
	readonly activeChatId: string | undefined;
	open(options?: IAgentClaudeStart): void;
	/** Brings an open chat to front */
	reveal(id: string): void;
	/** Gets a chat running (its page shown, without the focus); false when it did not start */
	load(id: string): Promise<boolean>;
	close(id: string): void;
	/** `auto`: a title the chat or Haiku gave, which does not replace one the user gave */
	rename(id: string, title: string, auto?: boolean): void;
}

export interface IOmpTabInfo {
	readonly id: string;
	readonly title: string;
	readonly userTitle?: boolean;
}

export const IAiCliOmpTabs = createDecorator<IAiCliOmpTabs>('aiCliOmpTabs');

/** The OMP tabs of the Agent page */
export interface IAiCliOmpTabs {
	readonly _serviceBrand: undefined;
	/** Tabs opened, closed or renamed, or another tab came to front */
	readonly onDidChange: Event<void>;
	/** What the tabs' omp did (activity, state, exit) */
	readonly onDidOmpEvent: Event<IAiCliOmpEvent>;
	tabs(): readonly IOmpTabInfo[];
	readonly activeId: string | undefined;
	open(options?: IAgentOmpStart): void;
	reveal(id: string): void;
	close(id: string): void;
	/** An empty title goes back to omp's */
	rename(id: string, title: string): void;
}

/** Shows the Agent page (the Agent panel in Agent mode, else the "AI CLI" view); `focus`: it takes the keyboard */
async function showPage(viewsService: IViewsService, agentModeService: IAiCliAgentModeService, focus: boolean): Promise<void> {
	if (agentModeService.active) {
		agentModeService.revealPanel(!focus);
		return;
	}
	await viewsService.openView(AI_CLI_TERMINAL_VIEW_ID, focus);
}

export class AiCliAgentClaudeChats extends Disposable implements IAiCliClaudeChats {
	declare readonly _serviceBrand: undefined;

	readonly onDidChangeChats: Event<void>;

	constructor(
		@IAiCliAgentTabs private readonly agentTabs: IAiCliAgentTabs,
		@IViewsService private readonly viewsService: IViewsService,
		@IAiCliAgentModeService private readonly agentModeService: IAiCliAgentModeService,
	) {
		super();
		this.onDidChangeChats = Event.any(agentTabs.onDidChange, Event.map(agentTabs.onActiveChanged, () => undefined));
	}

	chats(): readonly IClaudeChatInfo[] {
		return this.agentTabs.tabs().filter(tab => tab.kind === 'claude').map(tab => ({ id: tab.id, title: tab.title, parentId: tab.parentId, userTitle: tab.userTitle }));
	}

	get activeChatId(): string | undefined {
		const id = this.agentTabs.activeId;
		return id && this.agentTabs.kindOf(id) === 'claude' ? id : undefined;
	}

	open(options: IAgentClaudeStart = {}): void {
		this.agentTabs.createClaude(options);
		void showPage(this.viewsService, this.agentModeService, !options.parentId);
	}

	reveal(id: string): void {
		if (this.agentTabs.kindOf(id) === 'claude') {
			this.agentTabs.activate(id);
			void showPage(this.viewsService, this.agentModeService, true);
		}
	}

	async load(id: string): Promise<boolean> {
		if (this.agentTabs.kindOf(id) !== 'claude') {
			return false;
		}
		if (this.agentTabs.isClaudeReady(id)) {
			return true;
		}
		const ready = Event.toPromise(Event.filter(this.agentTabs.onClaudeReady, readyId => readyId === id));
		await showPage(this.viewsService, this.agentModeService, false);
		const started = await raceTimeout(ready.then(() => true), LOAD_TIMEOUT_MS);
		ready.cancel();
		return !!started;
	}

	close(id: string): void {
		if (this.agentTabs.kindOf(id) === 'claude') {
			this.agentTabs.close(id);
		}
	}

	rename(id: string, title: string, auto = false): void {
		if (this.agentTabs.kindOf(id) !== 'claude' || !title) {
			return;
		}
		if (auto) {
			this.agentTabs.setAutoTitle(id, title);
		} else {
			this.agentTabs.rename(id, title);
		}
	}
}

export class AiCliAgentOmpTabs extends Disposable implements IAiCliOmpTabs {
	declare readonly _serviceBrand: undefined;

	readonly onDidChange: Event<void>;
	readonly onDidOmpEvent: Event<IAiCliOmpEvent>;

	constructor(
		@IAiCliAgentTabs private readonly agentTabs: IAiCliAgentTabs,
		@IViewsService private readonly viewsService: IViewsService,
		@IAiCliAgentModeService private readonly agentModeService: IAiCliAgentModeService,
	) {
		super();
		this.onDidChange = Event.any(agentTabs.onDidChange, Event.map(agentTabs.onActiveChanged, () => undefined));
		this.onDidOmpEvent = agentTabs.onOmpEvent;
	}

	tabs(): IOmpTabInfo[] {
		return this.agentTabs.tabs().filter(tab => tab.kind === 'ompv').map(tab => ({ id: tab.id, title: tab.title, userTitle: tab.userTitle }));
	}

	get activeId(): string | undefined {
		const id = this.agentTabs.activeId;
		return id && this.agentTabs.kindOf(id) === 'ompv' ? id : undefined;
	}

	open(options: IAgentOmpStart = {}): void {
		this.agentTabs.createOmp(options);
		void showPage(this.viewsService, this.agentModeService, true);
	}

	reveal(id: string): void {
		if (this.agentTabs.kindOf(id) === 'ompv') {
			this.agentTabs.activate(id);
			void showPage(this.viewsService, this.agentModeService, true);
		}
	}

	close(id: string): void {
		if (this.agentTabs.kindOf(id) === 'ompv') {
			this.agentTabs.close(id);
		}
	}

	rename(id: string, title: string): void {
		if (this.agentTabs.kindOf(id) === 'ompv') {
			this.agentTabs.rename(id, title);
		}
	}
}
