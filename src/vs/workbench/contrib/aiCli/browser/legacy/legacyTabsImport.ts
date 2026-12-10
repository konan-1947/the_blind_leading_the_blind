/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { generateUuid } from '../../../../../base/common/uuid.js';
import { ExtensionIdentifier } from '../../../../../platform/extensions/common/extensions.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IExtensionService } from '../../../../services/extensions/common/extensions.js';
import { IClaudeSubSessionMail } from '../../../../../platform/aiCli/common/aiCliHost.js';
import { LEGACY_EXTENSION_ID, readLegacyState } from '../../common/legacyTabs.js';
import { IAiCliDiffService } from '../diff/aiCliDiffService.js';
import { IAiCliClaudeChats } from '../claudeUi/claudeChats.js';
import { IAiCliOmpTabs } from '../omp/ompTabs.js';
import { IAiCliSessionsService } from '../sessions/aiCliCoreSessions.js';

/** Set once the extension's tabs were opened in this workspace */
const IMPORTED_KEY = 'aiCli.legacyTabsImported';

/**
 * Once the AI CLI Diff View extension is gone, its Claude UI and OMP tabs (its workspace state)
 * open again as editors (in the background), once per workspace, its sub session mailboxes join core's, and
 * pending files an older version kept itself become core's.
 * Nothing happens while the extension runs: its tabs are still its own.
 */
export class AiCliLegacyTabsImport extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.legacyTabsImport';

	constructor(
		@IExtensionService private readonly extensionService: IExtensionService,
		@IStorageService private readonly storageService: IStorageService,
		@IAiCliClaudeChats private readonly claudeChats: IAiCliClaudeChats,
		@IAiCliOmpTabs private readonly ompTabs: IAiCliOmpTabs,
		@IAiCliSessionsService private readonly sessions: IAiCliSessionsService,
		@ILogService private readonly logService: ILogService,
		@IAiCliDiffService private readonly diffService: IAiCliDiffService,
	) {
		super();
		void this.run();
	}

	private async run(): Promise<void> {
		if (this.storageService.getBoolean(IMPORTED_KEY, StorageScope.WORKSPACE, false)) {
			return;
		}
		await this.extensionService.whenInstalledExtensionsRegistered();
		if (this.extensionService.extensions.some(extension => ExtensionIdentifier.equals(extension.identifier, LEGACY_EXTENSION_ID))) {
			return;
		}
		const state = readLegacyState(this.storageService.get(LEGACY_EXTENSION_ID, StorageScope.WORKSPACE));
		this.storageService.store(IMPORTED_KEY, true, StorageScope.WORKSPACE, StorageTarget.MACHINE);
		if (!state) {
			return;
		}
		if (state.snapshots || state.attribution) {
			this.diffService.importLegacyState(state.snapshots ?? {}, state.attribution);
		}
		this.logService.info(`[aiCli] opening ${state.tabs.length} tabs of the AI CLI Diff View extension`);
		if (state.mail) {
			await this.sessions.importLegacyMail(state.mail as IClaudeSubSessionMail);
		}
		// The extension's ids (`s1`…) are also the Agent page's terminals': the chats get new ones,
		// their sub session links follow (the mail is kept by conversation)
		const ids = new Map(state.tabs.flatMap(tab => tab.kind === 'claude' ? [[tab.id, generateUuid()] as const] : []));
		// Parents before their sub sessions, so the link holds
		const subSession = (tab: typeof state.tabs[number]) => Number(tab.kind === 'claude' && !!tab.parentId);
		for (const tab of [...state.tabs].sort((a, b) => subSession(a) - subSession(b))) {
			if (tab.kind === 'claude') {
				const parentId = tab.parentId ? ids.get(tab.parentId) : undefined;
				this.claudeChats.open({ id: ids.get(tab.id), resume: tab.resume, fork: tab.fork, title: tab.title, userTitle: tab.userTitle, parentId, inactive: true });
			} else {
				this.ompTabs.open({ resume: tab.resume, title: tab.title, userTitle: tab.userTitle, inactive: true });
			}
		}
	}
}
