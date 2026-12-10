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
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { AiCliCoreSessions, AiCliSessionsContribution, IAiCliSessionsService } from '../browser/sessions/aiCliCoreSessions.js';
import { AiCliSoundNotifications } from '../browser/sessions/soundNotifications.js';
import { AiCliLegacySettingsImport } from '../browser/legacy/legacySettingsImport.js';
import { AiCliLegacyTabsImport } from '../browser/legacy/legacyTabsImport.js';
import { AiCliAgentTabs, IAiCliAgentTabs } from '../browser/agentPage/agentTabs.js';
import { AiCliAgentPageViews, registerAgentPageViews } from '../browser/agentPage/agentViews.js';
import { AI_CLI_NEW_CLAUDE_UI_COMMAND, AiCliClaudeChats, IAiCliClaudeChats } from '../browser/claudeUi/claudeChats.js';
import { AI_CLI_NEW_OMP_COMMAND, AiCliOmpTabs, IAiCliOmpTabs } from '../browser/omp/ompTabs.js';
import { AiCliChatTabsMigration } from '../browser/claudeUi/chatTabsMigration.js';
import { AiCliChatTabStatus } from '../browser/claudeUi/chatTabStatus.js';
import { AiCliAgentChangesView, registerAgentChangesView } from '../browser/agentPage/agentChangesView.js';
import { AiCliTerminalViewPlacement } from '../browser/agentPage/agentViewContainer.js';
import { AiCliAgentAreaStartup, registerAgentAreaButtons, registerAgentAreaLayout, registerAgentAreaPopups } from '../browser/agentArea/agentArea.js';
import { AiCliAgentPopups, AiCliSessionsBadge, AiCliTerminalColors, IAiCliAgentPopups } from '../browser/agentArea/agentPopups.js';
import { AiCliIntroduceStartup } from '../browser/agentArea/introducePopup.js';
import { AiCliAgentTerminalProfiles, registerAgentAreaAddTabMenu } from '../browser/agentArea/agentTerminals.js';
import { AiCliTabStatus, AiCliTabStatusContribution, IAiCliTabStatus, registerTerminalTabStatus } from '../browser/agentArea/tabStatus.js';

registerSingleton(IAiCliHostService, AiCliHostService, InstantiationType.Delayed);

/** Creates the Claude UI and OMP services before the editors are restored: they revive their editors */
class AiCliChatEditorsStartup implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.chatEditors';
	constructor(
		@IAiCliClaudeChats _claudeChats: IAiCliClaudeChats,
		@IAiCliOmpTabs _ompTabs: IAiCliOmpTabs,
	) { }
}

// The old extension's Agent page (CP13): its tabs, and the "AI CLI" view that shows it
registerSingleton(IAiCliAgentTabs, AiCliAgentTabs, InstantiationType.Delayed);
registerAgentPageViews();
registerWorkbenchContribution2(AiCliAgentPageViews.ID, AiCliAgentPageViews, WorkbenchPhase.AfterRestored);
// Agent mode's PENDING FILES view
registerAgentChangesView();
registerWorkbenchContribution2(AiCliAgentChangesView.ID, AiCliAgentChangesView, WorkbenchPhase.AfterRestored);
// CP14: the editor area is the Agent panel (its tab bar, "+" menu, buttons and session dots), in every window
registerAgentAreaLayout();
registerTerminalTabStatus();
registerWorkbenchContribution2(AiCliAgentAreaStartup.ID, AiCliAgentAreaStartup, WorkbenchPhase.BlockRestore);
registerSingleton(IAiCliTabStatus, AiCliTabStatus, InstantiationType.Delayed);
registerWorkbenchContribution2(AiCliTabStatusContribution.ID, AiCliTabStatusContribution, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(AiCliAgentTerminalProfiles.ID, AiCliAgentTerminalProfiles, WorkbenchPhase.AfterRestored);
registerAgentAreaAddTabMenu();
registerAgentAreaButtons();
// Their popups (Sessions with its badge, Pending files, Settings, Introduce), and Settings' terminal colours
registerAgentAreaPopups();
registerSingleton(IAiCliAgentPopups, AiCliAgentPopups, InstantiationType.Delayed);
registerWorkbenchContribution2(AiCliSessionsBadge.ID, AiCliSessionsBadge, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(AiCliTerminalColors.ID, AiCliTerminalColors, WorkbenchPhase.BlockRestore);
registerWorkbenchContribution2(AiCliIntroduceStartup.ID, AiCliIntroduceStartup, WorkbenchPhase.Eventually);
// The "AI CLI" view goes to the secondary side bar on the first run
registerWorkbenchContribution2(AiCliTerminalViewPlacement.ID, AiCliTerminalViewPlacement, WorkbenchPhase.Eventually);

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

// The Claude UI and OMP tabs: webview editors in the editor area (CP14), restored with the window
registerSingleton(IAiCliClaudeChats, AiCliClaudeChats, InstantiationType.Delayed);
registerSingleton(IAiCliOmpTabs, AiCliOmpTabs, InstantiationType.Delayed);
registerWorkbenchContribution2(AiCliChatEditorsStartup.ID, AiCliChatEditorsStartup, WorkbenchPhase.BlockRestore);
// The chat tabs the Agent page kept (CP13) open again as editors, once
registerWorkbenchContribution2(AiCliChatTabsMigration.ID, AiCliChatTabsMigration, WorkbenchPhase.AfterRestored);
// Their tab labels show their session's state
registerWorkbenchContribution2(AiCliChatTabStatus.ID, AiCliChatTabStatus, WorkbenchPhase.AfterRestored);
registerSingleton(IAiCliSessionsService, AiCliCoreSessions, InstantiationType.Delayed);
registerWorkbenchContribution2(AiCliSessionsContribution.ID, AiCliSessionsContribution, WorkbenchPhase.AfterRestored);
// The extension's chat and OMP tabs, once it is gone
registerWorkbenchContribution2(AiCliLegacyTabsImport.ID, AiCliLegacyTabsImport, WorkbenchPhase.Eventually);
registerWorkbenchContribution2(AiCliLegacySettingsImport.ID, AiCliLegacySettingsImport, WorkbenchPhase.Eventually);
registerWorkbenchContribution2(AiCliSoundNotifications.ID, AiCliSoundNotifications, WorkbenchPhase.Eventually);

const aiCliCategory = localize2('aiCli.category', "AI CLI");

/** `groupId`: the editor group to open in (the "+" of a group's tab bar) */
interface INewChatTabArgs {
	readonly groupId?: number;
}

function groupIdOf(args: unknown): number | undefined {
	const groupId = (args as INewChatTabArgs | undefined)?.groupId;
	return typeof groupId === 'number' ? groupId : undefined;
}

registerAction2(class NewClaudeUiTabAction extends Action2 {
	constructor() {
		super({
			id: AI_CLI_NEW_CLAUDE_UI_COMMAND,
			title: localize2('aiCli.claudeUi.new', "New Claude UI Tab"),
			category: aiCliCategory,
			icon: Codicon.claude,
			f1: true,
		});
	}
	run(accessor: ServicesAccessor, args?: INewChatTabArgs): void {
		accessor.get(IAiCliClaudeChats).open({ groupId: groupIdOf(args) });
	}
});

registerAction2(class NewOmpTabAction extends Action2 {
	constructor() {
		super({
			id: AI_CLI_NEW_OMP_COMMAND,
			title: localize2('aiCli.omp.new', "New OMP Tab (experimental)"),
			category: aiCliCategory,
			f1: true,
			precondition: ContextKeyExpr.equals(`config.${AiCliSetting.OmpEnabled}`, true),
		});
	}
	run(accessor: ServicesAccessor, args?: INewChatTabArgs): void {
		accessor.get(IAiCliOmpTabs).open({ groupId: groupIdOf(args) });
	}
});

// The ids these commands had before CP14
CommandsRegistry.registerCommandAlias('aiCli.newClaudeChat', AI_CLI_NEW_CLAUDE_UI_COMMAND);
CommandsRegistry.registerCommandAlias('aiCli.newOmpTab', AI_CLI_NEW_OMP_COMMAND);

// Files copied in the OS file manager, for the terminal's Paste (Task 9.4)
CommandsRegistry.registerCommand('_aiCli.readClipboardFiles', async accessor => (await accessor.get(IAiCliHostService).host()).readClipboardFiles());
