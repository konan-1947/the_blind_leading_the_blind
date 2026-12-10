/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize, localize2 } from '../../../../nls.js';
import { Categories } from '../../../../platform/action/common/actionCommonCategories.js';
import { Action2, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { ContextKeyExpr } from '../../../../platform/contextkey/common/contextkey.js';
import { CommandsRegistry } from '../../../../platform/commands/common/commands.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { AiCliSetting } from '../common/aiCliConfiguration.js';
import { AI_CLI_HOST_READ_COMMIT, IAiCliHostService } from '../common/aiCliHostService.js';
import { AiCliHostService } from './aiCliHostService.js';
import '../browser/claudeUi/claudeUiCommands.js';
import { registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { AiCliAgentTerminalProfiles, registerAgentTerminalActions } from '../browser/agentTerminals/agentTerminals.js';
import { AiCliCoreSessions, AiCliSessionsContribution, IAiCliSessionsService } from '../browser/sessions/aiCliCoreSessions.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { SyncDescriptor } from '../../../../platform/instantiation/common/descriptors.js';
import { Extensions as ViewExtensions, IViewContainersRegistry, IViewsRegistry } from '../../../common/views.js';
import { AI_CLI_SESSIONS_VIEW_ID, AiCliSessionsView } from '../browser/views/aiCliSessionsView.js';
import { AI_CLI_VIEW_CONTAINER_ID } from '../browser/views/aiCliChangesView.js';
import { AiCliSoundNotifications } from '../browser/sessions/soundNotifications.js';
import { AiCliLegacySettingsImport } from '../browser/legacy/legacySettingsImport.js';
import { AiCliLegacyTabsImport } from '../browser/legacy/legacyTabsImport.js';
import { AiCliAgentTabs, IAiCliAgentTabs } from '../browser/agentPage/agentTabs.js';
import { AiCliAgentPageViews, registerAgentPageViews } from '../browser/agentPage/agentViews.js';
import { AiCliAgentClaudeChats, AiCliAgentOmpTabs, IAiCliClaudeChats, IAiCliOmpTabs } from '../browser/agentPage/agentChats.js';
import { AiCliChatEditorsMigration } from '../browser/agentPage/chatEditorsMigration.js';

registerSingleton(IAiCliHostService, AiCliHostService, InstantiationType.Delayed);

// The old extension's Agent page (CP13): its tabs, and the "AI CLI" view that shows it
registerSingleton(IAiCliAgentTabs, AiCliAgentTabs, InstantiationType.Delayed);
registerAgentPageViews();
registerWorkbenchContribution2(AiCliAgentPageViews.ID, AiCliAgentPageViews, WorkbenchPhase.AfterRestored);

/** Internal: what a commit changed in these pending files (see IAiCliHost.readCommit); used by the git HEAD watcher. */
CommandsRegistry.registerCommand(AI_CLI_HOST_READ_COMMIT, async (accessor, folder: string, sha: string, only: readonly string[]) => {
	return (await accessor.get(IAiCliHostService).host()).readCommit(folder, sha, only);
});


registerAction2(class PingAiCliHostAction extends Action2 {
	constructor() {
		super({
			id: 'aiCli.pingHost',
			title: localize2('aiCli.pingHost', "Check AI CLI Host Process"),
			category: Categories.Developer,
			f1: true,
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const notificationService = accessor.get(INotificationService);
		try {
			const hostService = accessor.get(IAiCliHostService);
			const pong = await hostService.ping();
			const roundTrip = await (await hostService.host()).measureRendererRoundTrip(20);
			notificationService.info(localize('aiCli.pingHost.ok', "AI CLI host is running (pid {0}). Host to window round trip: {1} ms.", pong.pid, roundTrip.toFixed(1)));
		} catch (error) {
			notificationService.error(localize('aiCli.pingHost.failed', "AI CLI host is not running: {0}", error instanceof Error ? error.message : String(error)));
		}
	}
});

// The page's Claude UI and OMP tabs, as the Sessions list and links see them
registerSingleton(IAiCliClaudeChats, AiCliAgentClaudeChats, InstantiationType.Delayed);
registerSingleton(IAiCliOmpTabs, AiCliAgentOmpTabs, InstantiationType.Delayed);
// Chat and OMP editors of an earlier version open again as tabs of the page
registerWorkbenchContribution2(AiCliChatEditorsMigration.ID, AiCliChatEditorsMigration, WorkbenchPhase.AfterRestored);
registerSingleton(IAiCliSessionsService, AiCliCoreSessions, InstantiationType.Delayed);
registerWorkbenchContribution2(AiCliSessionsContribution.ID, AiCliSessionsContribution, WorkbenchPhase.AfterRestored);
// The extension's chat and OMP tabs, once it is gone
registerWorkbenchContribution2(AiCliLegacyTabsImport.ID, AiCliLegacyTabsImport, WorkbenchPhase.Eventually);
registerWorkbenchContribution2(AiCliLegacySettingsImport.ID, AiCliLegacySettingsImport, WorkbenchPhase.Eventually);
registerWorkbenchContribution2(AiCliSoundNotifications.ID, AiCliSoundNotifications, WorkbenchPhase.Eventually);

const claudeChatCategory = localize2('aiCli.claudeCategory', "Claude");

registerAction2(class NewClaudeChatAction extends Action2 {
	constructor() {
		super({
			id: 'aiCli.newClaudeChat',
			title: localize2('aiCli.newClaudeChat', "New Chat"),
			category: claudeChatCategory,
			icon: Codicon.claude,
			f1: true,
		});
	}
	run(accessor: ServicesAccessor): void {
		accessor.get(IAiCliClaudeChats).open();
	}
});

registerAgentTerminalActions();
registerWorkbenchContribution2(AiCliAgentTerminalProfiles.ID, AiCliAgentTerminalProfiles, WorkbenchPhase.Eventually);

registerAction2(class NewOmpTabAction extends Action2 {
	constructor() {
		super({
			id: 'aiCli.newOmpTab',
			title: localize2('aiCli.newOmpTab', "New OMP Tab (Experimental)"),
			category: localize2('aiCli.category', "AI CLI"),
			f1: true,
			precondition: ContextKeyExpr.equals(`config.${AiCliSetting.OmpEnabled}`, true),
		});
	}
	run(accessor: ServicesAccessor): void {
		accessor.get(IAiCliOmpTabs).open();
	}
});

// The Sessions view (its sessions come from the AI CLI host)
Registry.as<IViewsRegistry>(ViewExtensions.ViewsRegistry).registerViews([{
	id: AI_CLI_SESSIONS_VIEW_ID,
	name: localize2('aiCli.sessionsView', "Sessions"),
	containerIcon: Codicon.commentDiscussion,
	ctorDescriptor: new SyncDescriptor(AiCliSessionsView),
	canToggleVisibility: true,
	canMoveView: true,
	order: 1,
	openCommandActionDescriptor: {
		id: 'workbench.action.aiCli.focusSessions',
		title: localize2('aiCli.focusSessions', "Focus on Agent Sessions View"),
		order: 1,
	},
}], Registry.as<IViewContainersRegistry>(ViewExtensions.ViewContainersRegistry).get(AI_CLI_VIEW_CONTAINER_ID)!);

// Files copied in the OS file manager, for the terminal's Paste (Task 9.4)
CommandsRegistry.registerCommand('_aiCli.readClipboardFiles', async accessor => (await accessor.get(IAiCliHostService).host()).readClipboardFiles());
