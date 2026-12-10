/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { generateUuid } from '../../../../../base/common/uuid.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IAiCliOmpTabs, IOmpTabStart } from '../omp/ompTabs.js';
import { IAiCliClaudeChats, IClaudeChatStart } from './claudeChats.js';

/** Workspace storage key of the chat tabs the Agent page kept across reloads (CP13) */
export const AGENT_TABS_KEY = 'aiCli.agentTabs';
/** Set once the Agent page's chat tabs became editors */
export const AGENT_TABS_MIGRATED_KEY = 'aiCli.agentTabs.migrated';

export type ChatTabMigration =
	| { readonly kind: 'claude'; readonly start: IClaudeChatStart }
	| { readonly kind: 'omp'; readonly start: IOmpTabStart };

const str = (value: unknown): string | undefined => typeof value === 'string' && value ? value : undefined;

/**
 * The editors to open for the chat tabs the Agent page saved (`aiCli.agentTabs`): Claude UI chats
 * (parents before their sub sessions) then OMP tabs, in the page's order. The page's ids (`s1`…)
 * are also its terminals': the chats get new ones (`newId`), their sub session links follow.
 */
export function planChatTabsMigration(raw: string | undefined, newId: () => string = generateUuid): ChatTabMigration[] {
	let saved: unknown;
	try {
		saved = raw ? JSON.parse(raw) : undefined;
	} catch {
		return [];
	}
	const tabs = (saved as { v?: unknown; tabs?: unknown } | undefined)?.tabs;
	if (!Array.isArray(tabs)) {
		return [];
	}
	const records = tabs.filter((tab): tab is Record<string, unknown> => !!tab && typeof tab === 'object' && typeof tab.id === 'string');
	const ids = new Map<string, string>();
	for (const tab of records) {
		if (tab.kind === 'claude' && !ids.has(tab.id as string)) {
			ids.set(tab.id as string, newId());
		}
	}
	const chats: ChatTabMigration[] = [];
	const seen = new Set<string>();
	for (const tab of records) {
		const id = ids.get(tab.id as string);
		if (tab.kind !== 'claude' || !id || seen.has(id)) {
			continue;
		}
		seen.add(id);
		const resume = str(tab.resume);
		const forkOf = resume ? undefined : str(tab.forkOf);
		const userTitle = str(tab.userTitle);
		const parent = str(tab.parentId);
		chats.push({
			kind: 'claude',
			start: {
				id,
				resume: resume ?? forkOf,
				fork: !!forkOf || undefined,
				title: userTitle ?? str(tab.title),
				userTitle: !!userTitle || undefined,
				parentId: parent ? ids.get(parent) : undefined,
			},
		});
	}
	// Parents before their sub sessions, so the link holds
	chats.sort((a, b) => Number(!!(a.start as IClaudeChatStart).parentId) - Number(!!(b.start as IClaudeChatStart).parentId));
	const omps: ChatTabMigration[] = records.filter(tab => tab.kind === 'ompv').map(tab => {
		const userTitle = str(tab.userTitle);
		// The page kept omp's title as shown ("OMP: …")
		const ompTitle = str(tab.title)?.replace(/^OMP(: )?/, '') || undefined;
		return { kind: 'omp', start: { resume: str(tab.resume), title: userTitle ?? ompTitle, userTitle: !!userTitle || undefined } };
	});
	return [...chats, ...omps];
}

/**
 * The Claude UI and OMP tabs the Agent page kept (CP13, workspace storage `aiCli.agentTabs`) open
 * again as editors, once; they are restored as editors from then on.
 */
export class AiCliChatTabsMigration extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.chatTabsMigration';

	constructor(
		@IStorageService private readonly storageService: IStorageService,
		@IAiCliClaudeChats private readonly claudeChats: IAiCliClaudeChats,
		@IAiCliOmpTabs private readonly ompTabs: IAiCliOmpTabs,
		@ILogService private readonly logService: ILogService,
	) {
		super();
		this.migrate();
	}

	private migrate(): void {
		const raw = this.storageService.get(AGENT_TABS_KEY, StorageScope.WORKSPACE);
		if (raw === undefined) {
			return;
		}
		this.storageService.remove(AGENT_TABS_KEY, StorageScope.WORKSPACE);
		if (this.storageService.getBoolean(AGENT_TABS_MIGRATED_KEY, StorageScope.WORKSPACE, false)) {
			return;
		}
		this.storageService.store(AGENT_TABS_MIGRATED_KEY, true, StorageScope.WORKSPACE, StorageTarget.MACHINE);
		const plan = planChatTabsMigration(raw);
		if (!plan.length) {
			return;
		}
		this.logService.info(`[aiCli] opening ${plan.length} chat tabs of the Agent page as editors`);
		for (const tab of plan) {
			// In the background: each one starts once shown
			if (tab.kind === 'claude') {
				this.claudeChats.open({ ...tab.start, inactive: true });
			} else {
				this.ompTabs.open({ ...tab.start, inactive: true });
			}
		}
	}
}
