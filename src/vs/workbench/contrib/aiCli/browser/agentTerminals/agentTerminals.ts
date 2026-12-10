/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../../base/common/codicons.js';
import { Disposable, DisposableStore } from '../../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { localize, localize2 } from '../../../../../nls.js';
import { Action2, MenuId, MenuRegistry, registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { ContextKeyExpr, IContextKeyService, RawContextKey } from '../../../../../platform/contextkey/common/contextkey.js';
import { ActiveEditorGroupLockedContext } from '../../../../common/contextkeys.js';
import { AiCliAgentModeActive } from '../../common/aiCli.js';
import { IAiCliAgentModeService } from '../agentMode/agentModeService.js';
import { AGENT_CLIS, IAgentCli } from '../../../../../platform/aiCli/common/agentClis.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IInstantiationService, ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { IQuickInputService, IQuickPickItem } from '../../../../../platform/quickinput/common/quickInput.js';
import { ICreateContributedTerminalProfileOptions } from '../../../../../platform/terminal/common/terminal.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { ACTIVE_GROUP } from '../../../../services/editor/common/editorService.js';
import { editorGroupToColumn } from '../../../../services/editor/common/editorGroupColumn.js';
import { IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { ITerminalService } from '../../../terminal/browser/terminal.js';
import { ITerminalProfileService } from '../../../terminal/common/terminal.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { IAiCliHostService } from '../../common/aiCliHostService.js';

const AGENT_CLI_ICONS: Record<string, ThemeIcon> = {
	claude: Codicon.claude,
	codex: Codicon.openai,
	copilot: Codicon.copilot,
	opencode: Codicon.terminal,
	pi: Codicon.robot,
};

export function agentCliIcon(id: string): ThemeIcon {
	return AGENT_CLI_ICONS[id] ?? Codicon.terminal;
}

/** Whether agent CLI `id` was found (its entry in the agent group's "+" menu shows) */
function agentFoundKey(id: string): RawContextKey<boolean> {
	return new RawContextKey<boolean>(`aiCli.agentCliFound.${id}`, false);
}

/** The terminal profiles of the agent CLIs: their provider's extension id */
const PROFILE_PROVIDER = 'aiCli';

/** Where the agent CLIs are, and the PATH of the user's shell (scripts such as `#!/usr/bin/env node` need it) */
interface IAgentLookup {
	readonly found: ReadonlyMap<string, string>;
	readonly path: string | undefined;
}

async function lookupAgents(hostService: IAiCliHostService, configurationService: IConfigurationService): Promise<IAgentLookup> {
	const host = await hostService.host();
	const [locations, pong] = await Promise.all([host.findAgentClis(), hostService.ping()]);
	const found = new Map(locations.map(location => [location.id, location.path]));
	const configuredClaude = configurationService.getValue<unknown>(AiCliSetting.ClaudeCliPath);
	if (typeof configuredClaude === 'string' && configuredClaude.trim()) {
		found.set('claude', configuredClaude.trim());
	}
	return { found, path: pong.path };
}

interface IAgentTerminalServices {
	readonly terminalService: ITerminalService;
	readonly agentModeService: IAiCliAgentModeService;
	readonly editorGroupsService: IEditorGroupsService;
	readonly configurationService: IConfigurationService;
	readonly notificationService: INotificationService;
	readonly hostService: IAiCliHostService;
}

/** Taken while the accessor is valid (before any await) */
function agentTerminalServices(accessor: ServicesAccessor): IAgentTerminalServices {
	return {
		terminalService: accessor.get(ITerminalService),
		agentModeService: accessor.get(IAiCliAgentModeService),
		editorGroupsService: accessor.get(IEditorGroupsService),
		configurationService: accessor.get(IConfigurationService),
		notificationService: accessor.get(INotificationService),
		hostService: accessor.get(IAiCliHostService),
	};
}

/**
 * Runs `agent` in a terminal: the executable itself (no shell around it) or, with
 * `aiCli.agentTerminals.runInShell`, typed in the user's shell (which stays when it exits).
 * At `location`, else in Agent mode beside the other agents, else in the active editor group.
 */
async function createAgentTerminal(services: IAgentTerminalServices, agent: IAgentCli, lookup: IAgentLookup, location?: ICreateContributedTerminalProfileOptions['location']): Promise<void> {
	const { terminalService, agentModeService, editorGroupsService, configurationService } = services;
	const executable = lookup.found.get(agent.id);
	if (!executable) {
		services.notificationService.warn(localize('aiCli.agentCliNotFound', "{0} was not found on PATH.", agent.label));
		return;
	}
	// A terminal's viewColumn is a column, not a group id
	const group = agentModeService.active && agentModeService.agentGroup !== undefined ? editorGroupsService.getGroup(agentModeService.agentGroup) : undefined;
	const inShell = configurationService.getValue<boolean>(AiCliSetting.AgentTerminalsRunInShell) === true;
	const instance = await terminalService.createTerminal({
		config: inShell
			? { icon: agentCliIcon(agent.id), name: agent.label }
			: { executable, icon: agentCliIcon(agent.id), env: lookup.path ? { PATH: lookup.path } : undefined },
		location: location ?? { viewColumn: group ? editorGroupToColumn(editorGroupsService, group) : ACTIVE_GROUP },
	});
	if (inShell) {
		await instance.sendText(await instance.preparePathForShell(executable), true);
	}
	terminalService.setActiveInstance(instance);
	// In the panel (a terminal profile picked there), the panel opens
	await terminalService.revealTerminal(instance);
	await instance.focusWhenReady(true);
}

interface IAgentCliPick extends IQuickPickItem {
	readonly agent: IAgentCli;
}

/**
 * Opens an AI CLI in a terminal editor, run with the PATH of the user's shell environment.
 * Argument: the id of an `AGENT_CLIS` entry; asks when absent.
 */
export class NewAgentTerminalAction extends Action2 {
	static readonly ID = 'aiCli.newAgentTerminal';

	constructor() {
		super({
			id: NewAgentTerminalAction.ID,
			title: localize2('aiCli.newAgentTerminal', "New Agent Terminal..."),
			category: localize2('aiCli', "AI CLI"),
			icon: Codicon.terminal,
			f1: true,
		});
	}

	async run(accessor: ServicesAccessor, agentId?: unknown): Promise<void> {
		const quickInputService = accessor.get(IQuickInputService);
		const services = agentTerminalServices(accessor);
		const lookup = lookupAgents(services.hostService, services.configurationService);

		let agent = typeof agentId === 'string' ? AGENT_CLIS.find(candidate => candidate.id === agentId) : undefined;
		if (!agent) {
			// Shown at once (busy until the host answers): opened later, it would lose the focus the
			// closing command palette gives back to the editor, and close
			const items = lookup.then(({ found }) => [...AGENT_CLIS]
				.sort((a, b) => Number(found.has(b.id)) - Number(found.has(a.id)))
				.map((candidate): IAgentCliPick => ({
					agent: candidate,
					label: candidate.label,
					iconClass: ThemeIcon.asClassName(agentCliIcon(candidate.id)),
					description: found.has(candidate.id) ? undefined : localize('aiCli.agentCliMissing', "not found on PATH"),
					disabled: !found.has(candidate.id),
				})));
			agent = (await quickInputService.pick(items, { placeHolder: localize('aiCli.pickAgentCli', "Select the AI CLI to run") }))?.agent;
			if (!agent) {
				return;
			}
		}
		await createAgentTerminal(services, agent, await lookup);
	}
}

/** The agent group's "+" menu: a new chat, an agent CLI, an OMP tab */
export const AiCliNewAgentMenu = new MenuId('AiCliNewAgent');

export function registerAgentTerminalActions(): void {
	registerAction2(NewAgentTerminalAction);
	const agentGroup = ContextKeyExpr.and(AiCliAgentModeActive, ActiveEditorGroupLockedContext);
	MenuRegistry.appendMenuItem(MenuId.EditorTitle, {
		submenu: AiCliNewAgentMenu,
		title: localize('aiCli.newAgent', "New Agent"),
		icon: Codicon.add,
		group: 'navigation',
		order: 1,
		when: agentGroup,
	});
	MenuRegistry.appendMenuItem(AiCliNewAgentMenu, { command: { id: 'aiCli.newClaudeChat', title: localize('aiCli.newClaudeChatItem', "Claude Chat"), icon: Codicon.claude }, group: '1_chat', order: 0 });
	AGENT_CLIS.forEach((agent, index) => {
		const id = `${NewAgentTerminalAction.ID}.${agent.id}`;
		registerAction2(class extends Action2 {
			constructor() {
				super({ id, title: localize2('aiCli.newAgentTerminalOf', "New {0} Terminal", agent.label), category: localize2('aiCli', "AI CLI"), icon: agentCliIcon(agent.id), precondition: agentFoundKey(agent.id) });
			}
			async run(accessor: ServicesAccessor): Promise<void> {
				const services = agentTerminalServices(accessor);
				await createAgentTerminal(services, agent, await lookupAgents(services.hostService, services.configurationService));
			}
		});
		MenuRegistry.appendMenuItem(AiCliNewAgentMenu, { command: { id, title: agent.label, icon: agentCliIcon(agent.id) }, group: '2_terminal', order: index, when: agentFoundKey(agent.id) });
	});
	MenuRegistry.appendMenuItem(AiCliNewAgentMenu, { command: { id: NewAgentTerminalAction.ID, title: localize('aiCli.otherAgentTerminal', "Other Agent Terminal...") }, group: '2_terminal', order: 100 });
	MenuRegistry.appendMenuItem(AiCliNewAgentMenu, { command: { id: 'aiCli.newOmpTab', title: localize('aiCli.newOmpTabItem', "OMP (Experimental)") }, group: '3_omp', when: ContextKeyExpr.equals(`config.${AiCliSetting.OmpEnabled}`, true) });
}

/**
 * Finds the agent CLIs once the window is up: those found show in the agent group's "+" menu and
 * are terminal profiles (the terminal's "+" dropdown).
 */
export class AiCliAgentTerminalProfiles extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.agentTerminalProfiles';

	private readonly profiles = this._register(new DisposableStore());

	constructor(
		@IAiCliHostService private readonly hostService: IAiCliHostService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@ITerminalProfileService private readonly terminalProfileService: ITerminalProfileService,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
	) {
		super();
		void this.update();
		this._register(this.configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(AiCliSetting.ClaudeCliPath)) {
				void this.update();
			}
		}));
		// The host's PATH comes from the user's shell: look again once a restarted host has it
		this._register(this.hostService.onDidRestart(() => void this.update()));
	}

	private async update(): Promise<void> {
		let lookup: IAgentLookup;
		try {
			lookup = await lookupAgents(this.hostService, this.configurationService);
		} catch {
			return;
		}
		this.profiles.clear();
		for (const agent of AGENT_CLIS) {
			const found = lookup.found.has(agent.id);
			agentFoundKey(agent.id).bindTo(this.contextKeyService).set(found);
			if (!found) {
				continue;
			}
			const id = `aiCli.agent.${agent.id}`;
			this.profiles.add(this.terminalProfileService.registerTerminalProfileProvider(PROFILE_PROVIDER, id, {
				createContributedTerminalProfile: async options => {
					// Looked up again: the CLI may have moved since
					const fresh = await lookupAgents(this.hostService, this.configurationService);
					await this.instantiationService.invokeFunction(accessor => createAgentTerminal(agentTerminalServices(accessor), agent, fresh, options.location));
				},
			}));
			this.profiles.add(this.terminalProfileService.registerInternalContributedProfile({ extensionIdentifier: PROFILE_PROVIDER, id, title: agent.label, icon: agentCliIcon(agent.id).id }));
		}
	}
}
