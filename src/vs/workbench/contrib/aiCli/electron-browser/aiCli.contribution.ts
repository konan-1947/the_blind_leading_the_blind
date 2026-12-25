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
import { AI_CLI_HOST_GIT_STATUS, AI_CLI_HOST_READ_COMMIT, AI_CLI_HOST_READ_GIT_INDEX, IAiCliHostService } from '../common/aiCliHostService.js';
import { IAiCliWorkspaceWatcher } from '../browser/watcher/aiCliWorkspaceWatcher.js';
import { Disposable, DisposableStore } from '../../../../base/common/lifecycle.js';
import { AGENT_CLIS } from '../../../../platform/aiCli/common/agentClis.js';
import { ITerminalInstance, ITerminalService } from '../../terminal/browser/terminal.js';
import { TerminalCapability } from '../../../../platform/terminal/common/capabilities/capabilities.js';
import { AI_CLI_RENDERER_PING } from '../../../../platform/aiCli/common/aiCliHost.js';
import { AiCliHostService } from './aiCliHostService.js';
import '../browser/claudeUi/claudeUiCommands.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { AiCliCoreSessions, AiCliSessionsContribution, IAiCliSessionsService } from '../browser/sessions/aiCliCoreSessions.js';
import { IAiCliWorkMapService } from '../common/workMapService.js';
import { AiCliWorkMapService } from '../browser/workMap/workMapService.js';
import { AiCliSoundNotifications } from '../browser/sessions/soundNotifications.js';
import { AiCliLegacySettingsImport } from '../browser/legacy/legacySettingsImport.js';
import { AiCliLegacyTabsImport } from '../browser/legacy/legacyTabsImport.js';
import { AI_CLI_NEW_CLAUDE_UI_COMMAND, AiCliClaudeChats, IAiCliClaudeChats } from '../browser/claudeUi/claudeChats.js';
import { AI_CLI_NEW_OMP_COMMAND, AiCliOmpTabs, IAiCliOmpTabs } from '../browser/omp/ompTabs.js';
import { AiCliChatTabsMigration } from '../browser/claudeUi/chatTabsMigration.js';
import { AiCliChatTabStatus } from '../browser/claudeUi/chatTabStatus.js';
import { AiCliAgentAreaStartup, registerAgentAreaButtons, registerAgentAreaLayout, registerAgentAreaPopups } from '../browser/agentArea/agentArea.js';
import { AiCliAgentPopups, AiCliSessionsBadge, AiCliTerminalColors, IAiCliAgentPopups } from '../browser/agentArea/agentPopups.js';
import { AiCliAgentViewBadge, registerAgentSideViews } from '../browser/agentArea/agentSideViews.js';
import { AiCliIntroduceStartup } from '../browser/agentArea/introducePopup.js';
import { AiCliAgentTerminalProfiles, registerAgentAreaAddTabMenu } from '../browser/agentArea/agentTerminals.js';
import { registerAgentAreaAddTabMenuRenderer } from '../browser/agentArea/addTabMenu.js';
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

// CP14: the editor area is the Agent panel (its tab bar, "+" menu, buttons and session dots), in every window
registerAgentAreaLayout();
registerTerminalTabStatus();
registerWorkbenchContribution2(AiCliAgentAreaStartup.ID, AiCliAgentAreaStartup, WorkbenchPhase.BlockRestore);
registerSingleton(IAiCliTabStatus, AiCliTabStatus, InstantiationType.Delayed);
registerWorkbenchContribution2(AiCliTabStatusContribution.ID, AiCliTabStatusContribution, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(AiCliAgentTerminalProfiles.ID, AiCliAgentTerminalProfiles, WorkbenchPhase.AfterRestored);
registerAgentAreaAddTabMenu();
// Drawn as the extension's launcher menu
registerAgentAreaAddTabMenuRenderer();
registerAgentAreaButtons();
// Their popups (Sessions with its badge, Pending files, Settings, Introduce), and Settings' terminal colours
registerAgentAreaPopups();
// The Sessions and Pending Files lists in the side bar too ("Agent" in the activity bar)
registerAgentSideViews();
registerWorkbenchContribution2(AiCliAgentViewBadge.ID, AiCliAgentViewBadge, WorkbenchPhase.AfterRestored);
registerSingleton(IAiCliAgentPopups, AiCliAgentPopups, InstantiationType.Delayed);
registerWorkbenchContribution2(AiCliSessionsBadge.ID, AiCliSessionsBadge, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(AiCliTerminalColors.ID, AiCliTerminalColors, WorkbenchPhase.BlockRestore);
registerWorkbenchContribution2(AiCliIntroduceStartup.ID, AiCliIntroduceStartup, WorkbenchPhase.Eventually);

/** Internal: the AI CLI host measures its round trip to the window with it (Developer: Check AI CLI Host Process) */
CommandsRegistry.registerCommand(AI_CLI_RENDERER_PING, () => true);

/** Internal: what a commit changed in these pending files (see IAiCliHost.readCommit); used by the git HEAD watcher. */
CommandsRegistry.registerCommand(AI_CLI_HOST_READ_COMMIT, async (accessor, folder: string, sha: string, only: readonly string[]) => {
	return (await accessor.get(IAiCliHostService).host()).readCommit(folder, sha, only);
});

/** Internal: the files changed against the git index (see IAiCliHost.gitStatus); used by the workspace watcher when it starts. */
CommandsRegistry.registerCommand(AI_CLI_HOST_GIT_STATUS, async (accessor, folder: string) => {
	return (await accessor.get(IAiCliHostService).host()).gitStatus(folder);
});

/** Internal: files' git index content (see IAiCliHost.readGitIndex); the workspace watcher's content before a write. */
CommandsRegistry.registerCommand(AI_CLI_HOST_READ_GIT_INDEX, async (accessor, files: readonly string[]) => {
	return (await accessor.get(IAiCliHostService).host()).readGitIndex(files);
});

/** An agent CLI's name as a word of a terminal title (the process name, or the title the CLI sets) */
const AGENT_CLI_TITLE = new RegExp(`(^|[^\\w-])(${AGENT_CLIS.map(agent => agent.command).join('|')})([^\\w-]|$)`, 'i');

/** A command line that runs an agent CLI (its first word, a path or not) */
const AGENT_CLI_COMMAND = new RegExp(`^\\s*(\\S*/)?(${AGENT_CLIS.map(agent => agent.command).join('|')})(\\s|$)`, 'i');

/**
 * AI is in use: the AI CLI host runs, or a terminal runs an agent CLI (its title says so, or shell
 * integration saw its command line: a title stays the shell's when the shell sets it). The
 * workspace watcher starts then, before the agent writes anything. An earliest start only: writes
 * before it are not lost (see AiCliWorkspaceWatcher).
 */
class AiCliWorkspaceWatcherActivation extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.workspaceWatcherActivation';
	constructor(
		@IAiCliHostService hostService: IAiCliHostService,
		@IAiCliWorkspaceWatcher watcher: IAiCliWorkspaceWatcher,
		@ITerminalService terminalService: ITerminalService,
	) {
		super();
		const runsAgent = (instance: ITerminalInstance) => AGENT_CLI_TITLE.test(instance.title) || AGENT_CLI_TITLE.test(instance.shellLaunchConfig.executable ?? '');
		if (hostService.started || terminalService.instances.some(runsAgent)) {
			watcher.activate();
			return;
		}
		const store = this._register(new DisposableStore());
		const activate = () => {
			store.dispose();
			watcher.activate();
		};
		store.add(hostService.onDidStart(activate));
		store.add(terminalService.onAnyInstanceTitleChange(instance => runsAgent(instance) && activate()));
		store.add(terminalService.onDidCreateInstance(instance => runsAgent(instance) && activate()));
		const commands = store.add(terminalService.createOnInstanceCapabilityEvent(TerminalCapability.CommandDetection, capability => capability.onCommandExecuted));
		store.add(commands.event(({ data }) => AGENT_CLI_COMMAND.test(data.command) && activate()));
	}
}
registerWorkbenchContribution2(AiCliWorkspaceWatcherActivation.ID, AiCliWorkspaceWatcherActivation, WorkbenchPhase.AfterRestored);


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
registerSingleton(IAiCliWorkMapService, AiCliWorkMapService, InstantiationType.Delayed);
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
