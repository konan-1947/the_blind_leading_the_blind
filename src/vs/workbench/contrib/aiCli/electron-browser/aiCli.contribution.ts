/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize, localize2 } from '../../../../nls.js';
import { Categories } from '../../../../platform/action/common/actionCommonCategories.js';
import { Action2, MenuId, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { Codicon } from '../../../../base/common/codicons.js';
import { ContextKeyExpr } from '../../../../platform/contextkey/common/contextkey.js';
import { ActiveEditorGroupLockedContext } from '../../../common/contextkeys.js';
import { AiCliAgentModeActive } from '../common/aiCli.js';
import { CommandsRegistry } from '../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { AiCliSetting } from '../common/aiCliConfiguration.js';
import { AI_CLI_HOST_READ_COMMIT, IAiCliHostService } from '../common/aiCliHostService.js';
import { AiCliHostService } from './aiCliHostService.js';
import '../browser/claudeUi/claudeUiCommands.js';
import { AiCliClaudeChats, IAiCliClaudeChats } from '../browser/claudeUi/claudeChats.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { AiCliAgentTerminalProfiles, registerAgentTerminalActions } from '../browser/agentTerminals/agentTerminals.js';
import { AiCliCoreSessions, AiCliSessionsContribution, IAiCliSessionsService } from '../browser/sessions/aiCliCoreSessions.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { SyncDescriptor } from '../../../../platform/instantiation/common/descriptors.js';
import { Extensions as ViewExtensions, IViewContainersRegistry, IViewsRegistry } from '../../../common/views.js';
import { AI_CLI_SESSIONS_VIEW_ID, AiCliSessionsView } from '../browser/views/aiCliSessionsView.js';
import { AI_CLI_VIEW_CONTAINER_ID } from '../browser/views/aiCliChangesView.js';
import { IClaudeSubSessionMail } from '../../../../platform/aiCli/common/aiCliHost.js';
import { AiCliOmpTabs, IAiCliOmpTabs } from '../browser/omp/ompTabs.js';
import { AiCliSoundNotifications } from '../browser/sessions/soundNotifications.js';
import { AiCliLegacySettingsImport } from '../browser/legacy/legacySettingsImport.js';
import { AiCliLegacyTabsImport } from '../browser/legacy/legacyTabsImport.js';

registerSingleton(IAiCliHostService, AiCliHostService, InstantiationType.Delayed);

/** Internal: the host's pid and PATH (checks that the host answers). */
CommandsRegistry.registerCommand('_aiCli.pingHost', accessor => accessor.get(IAiCliHostService).ping());

/** Internal: what a commit changed in these pending files (see IAiCliHost.readCommit); used by the git HEAD watcher. */
CommandsRegistry.registerCommand(AI_CLI_HOST_READ_COMMIT, async (accessor, folder: string, sha: string, only: readonly string[]) => {
	return (await accessor.get(IAiCliHostService).host()).readCommit(folder, sha, only);
});

/** Internal: the Claude Code CLI to run, found by the host (`aiCli.claude.cliPath`, PATH, install locations). */
CommandsRegistry.registerCommand('_aiCli.host.locateClaudeCli', async accessor => {
	const configured = accessor.get(IConfigurationService).getValue<string>(AiCliSetting.ClaudeCliPath) ?? '';
	return (await accessor.get(IAiCliHostService).host()).locateClaudeCli(typeof configured === 'string' ? configured : '');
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

registerSingleton(IAiCliClaudeChats, AiCliClaudeChats, InstantiationType.Eager);
registerSingleton(IAiCliOmpTabs, AiCliOmpTabs, InstantiationType.Eager);

/** Creates the chats and OMP services at startup: they revive the editors restored with the layout. */
class AiCliClaudeChatsRevival implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.claudeChatsRevival';
	constructor(@IAiCliClaudeChats _chats: IAiCliClaudeChats, @IAiCliOmpTabs _omp: IAiCliOmpTabs) { }
}
registerWorkbenchContribution2(AiCliClaudeChatsRevival.ID, AiCliClaudeChatsRevival, WorkbenchPhase.AfterRestored);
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
			// The agent group's title bar
			menu: { id: MenuId.EditorTitle, group: 'navigation', order: 0, when: ContextKeyExpr.and(AiCliAgentModeActive, ActiveEditorGroupLockedContext) },
		});
	}
	run(accessor: ServicesAccessor): void {
		accessor.get(IAiCliClaudeChats).open();
	}
});

registerAction2(class ClaudeSessionsAction extends Action2 {
	constructor() {
		super({ id: 'aiCli.claudeSessions', title: localize2('aiCli.claudeSessions', "Show Sessions"), category: claudeChatCategory, f1: true });
	}
	run(accessor: ServicesAccessor): void {
		accessor.get(IAiCliClaudeChats).open({ page: 'sessions' });
	}
});

registerAction2(class ClaudeSettingsAction extends Action2 {
	constructor() {
		super({ id: 'aiCli.claudeSettings', title: localize2('aiCli.claudeSettings', "Open Claude Settings"), category: claudeChatCategory, f1: true });
	}
	run(accessor: ServicesAccessor): void {
		accessor.get(IAiCliClaudeChats).open({ page: 'settings' });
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

// The extension's sub session mailboxes, once, when its chats move to core
CommandsRegistry.registerCommand('_aiCli.importLegacySubSessionMail', (accessor, mail: IClaudeSubSessionMail) => accessor.get(IAiCliSessionsService).importLegacyMail(mail));
// Files copied in the OS file manager, for the terminal's Paste (Task 9.4)
CommandsRegistry.registerCommand('_aiCli.readClipboardFiles', async accessor => (await accessor.get(IAiCliHostService).host()).readClipboardFiles());
// The extension's Claude chats: it tracks their CLIs itself (until they move to core)
CommandsRegistry.registerCommand('_aiCli.excludeClaudeProcessesUnder', (accessor, pid: number) => {
	if (typeof pid === 'number') {
		accessor.get(IAiCliSessionsService).excludeClaudeProcessesUnder(pid);
	}
});
