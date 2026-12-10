/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { ConfigurationTarget, IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { IWorkspaceContextService, WorkbenchState } from '../../../../../platform/workspace/common/workspace.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { LEGACY_EXTENSION_ID } from '../../common/legacyTabs.js';

const SHOW_TABS = 'workbench.editor.showTabs';

/** Storage of an earlier version: Agent mode came back when the window closed with it on (the agent area is now always on) */
export const WAS_ACTIVE_KEY = 'aiCli.agentMode.wasActive';
/** Storage of an earlier version: the editor group its Agent mode locked */
export const LOCKED_GROUP_KEY = 'aiCli.agentMode.lockedGroup';
/** Storage of CP13 (profile): the "AI CLI" side view (the Agent page) was moved to the secondary side bar */
export const MOVED_RIGHT_KEY = 'aiCli.terminal.movedToRight';
/** The extension's workspace state key for the `showTabs` value its Agent mode replaced */
const LEGACY_TABS_STATE_KEY = 'ai-cli-diff-view.agentMode.editorTabsState';

/**
 * Cleans up what earlier versions of Agent mode (the extension's, and core's before CP14) left in
 * the settings and the storage. The CP13 Agent page's tabs (`aiCli.agentTabs`) are handled by
 * `AiCliChatTabsMigration`: its chats open as editors, its terminals are not revived.
 */
export class AiCliAgentModeLeftovers extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.agentModeLeftovers';

	/** Done (for tests) */
	readonly done: Promise<void>;

	constructor(
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IStorageService private readonly storageService: IStorageService,
		@IEditorGroupsService private readonly editorGroupsService: IEditorGroupsService,
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
		this.done = this.cleanUp();
	}

	private async cleanUp(): Promise<void> {
		this.storageService.remove(WAS_ACTIVE_KEY, StorageScope.WORKSPACE);
		this.storageService.remove(MOVED_RIGHT_KEY, StorageScope.PROFILE);
		await this.restoreLegacyEditorTabs();
		await this.editorGroupsService.mainPart.whenReady;
		this.unlockLeftoverGroup();
	}

	/** The native Agent mode of an earlier version locked a group, and the lock was saved with the layout */
	private unlockLeftoverGroup(): void {
		const id = this.storageService.getNumber(LOCKED_GROUP_KEY, StorageScope.WORKSPACE);
		if (id === undefined) {
			return;
		}
		this.storageService.remove(LOCKED_GROUP_KEY, StorageScope.WORKSPACE);
		this.editorGroupsService.getGroup(id)?.lock(false);
	}

	/**
	 * The extension saved the `showTabs` value its Agent mode replaced, and put it back on exit;
	 * a window closed (or crashed) in Agent mode left `none` in the settings. Puts the saved value back.
	 */
	private async restoreLegacyEditorTabs(): Promise<void> {
		const raw = this.storageService.get(LEGACY_EXTENSION_ID, StorageScope.WORKSPACE);
		let state: Record<string, unknown> | undefined;
		try {
			state = raw ? JSON.parse(raw) : undefined;
		} catch {
			return;
		}
		const saved = state?.[LEGACY_TABS_STATE_KEY] as { target?: unknown; value?: unknown } | undefined;
		if (!state || !saved || typeof saved !== 'object') {
			return;
		}
		// vscode.ConfigurationTarget: 1 Global, 2 Workspace, 3 WorkspaceFolder
		const target = saved.target === 1 || this.workspaceService.getWorkbenchState() === WorkbenchState.EMPTY ? ConfigurationTarget.USER : ConfigurationTarget.WORKSPACE;
		const value = saved.value === 'multiple' || saved.value === 'single' || saved.value === 'none' ? saved.value : undefined;
		try {
			await this.configurationService.updateValue(SHOW_TABS, value, target);
			delete state[LEGACY_TABS_STATE_KEY];
			this.storageService.store(LEGACY_EXTENSION_ID, JSON.stringify(state), StorageScope.WORKSPACE, StorageTarget.MACHINE);
			this.logService.info('[aiCli] Agent mode: put back the editor tabs setting the extension left hidden');
		} catch (error) {
			this.logService.error('[aiCli] Agent mode: could not put back the editor tabs setting', error);
		}
	}
}
