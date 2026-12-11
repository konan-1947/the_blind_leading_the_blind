/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../../base/common/codicons.js';
import { Emitter } from '../../../../../base/common/event.js';
import { Disposable, DisposableStore, IDisposable } from '../../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { localize, localize2 } from '../../../../../nls.js';
import { Action2, MenuId, MenuRegistry, registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { AGENT_CLIS, IAgentCli } from '../../../../../platform/aiCli/common/agentClis.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { ContextKeyExpr, IContextKeyService, RawContextKey } from '../../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService, ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { ICreateContributedTerminalProfileOptions, TerminalLocation } from '../../../../../platform/terminal/common/terminal.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IEditorCommandsContext } from '../../../../common/editor.js';
import { editorGroupToColumn } from '../../../../services/editor/common/editorGroupColumn.js';
import { IEditorGroup, IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { ILifecycleService, LifecyclePhase } from '../../../../services/lifecycle/common/lifecycle.js';
import { ITerminalService } from '../../../terminal/browser/terminal.js';
import { ITerminalProfileService } from '../../../terminal/common/terminal.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { IAiCliHostService } from '../../common/aiCliHostService.js';
import { rememberLaunchedAgent } from './tabStrip.js';

const category = localize2('aiCli', "AI CLI");

/** Commands of the agent area's "+" menu */
export const NEW_TERMINAL_COMMAND_ID = 'aiCli.agentArea.newTerminal';
/** Registered by the Claude UI editors (they open in the group of their `IEditorCommandsContext` argument) */
export const NEW_CLAUDE_UI_COMMAND_ID = 'aiCli.claudeUi.new';
/** Registered by the OMP editors (they open in the group of their `IEditorCommandsContext` argument) */
export const NEW_OMP_COMMAND_ID = 'aiCli.omp.new';
export const START_AGENT_COMMAND_PREFIX = 'aiCli.agentArea.startAgent.';

/** As the extension: only Claude has a mark, the other agent CLIs show the terminal icon (the agent area's tabs draw the coloured Clawd mark, tabStrip.ts) */
const AGENT_CLI_ICONS: Record<string, ThemeIcon> = {
	claude: Codicon.claude,
};

export function agentCliIcon(id: string): ThemeIcon {
	return AGENT_CLI_ICONS[id] ?? Codicon.terminal;
}

/** Whether agent CLI `id` was found (its "+" menu entry is enabled) */
export function agentFoundKey(id: string): RawContextKey<boolean> {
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

/** The editor group a "+" menu command was run from (its `IEditorCommandsContext`), else the active one */
export function contextGroup(editorGroupsService: IEditorGroupsService, context: unknown): IEditorGroup {
	const groupId = (context as Partial<IEditorCommandsContext> | undefined)?.groupId;
	return (typeof groupId === 'number' ? editorGroupsService.getGroup(groupId) : undefined) ?? editorGroupsService.activeGroup;
}

interface IAgentTerminalServices {
	readonly terminalService: ITerminalService;
	readonly editorGroupsService: IEditorGroupsService;
	readonly configurationService: IConfigurationService;
	readonly notificationService: INotificationService;
	readonly hostService: IAiCliHostService;
}

/** Taken while the accessor is valid (before any await) */
function agentTerminalServices(accessor: ServicesAccessor): IAgentTerminalServices {
	return {
		terminalService: accessor.get(ITerminalService),
		editorGroupsService: accessor.get(IEditorGroupsService),
		configurationService: accessor.get(IConfigurationService),
		notificationService: accessor.get(INotificationService),
		hostService: accessor.get(IAiCliHostService),
	};
}

/** A terminal editor in `group` running the user's default shell */
export async function createShellTerminal(terminalService: ITerminalService, editorGroupsService: IEditorGroupsService, group: IEditorGroup | undefined): Promise<void> {
	const instance = await terminalService.createTerminal({
		location: group ? { viewColumn: editorGroupToColumn(editorGroupsService, group) } : TerminalLocation.Editor,
	});
	terminalService.setActiveInstance(instance);
	await instance.focusWhenReady(true);
}

/**
 * Runs `agent` in a terminal (the executable itself, no shell around it), with the PATH of the
 * user's shell: at `location`, else in a terminal editor of `group`.
 */
async function createAgentTerminal(services: IAgentTerminalServices, agent: IAgentCli, lookup: IAgentLookup, group: IEditorGroup | undefined, location?: ICreateContributedTerminalProfileOptions['location']): Promise<void> {
	const { terminalService, editorGroupsService } = services;
	const executable = lookup.found.get(agent.id);
	if (!executable) {
		services.notificationService.warn(localize('aiCli.agentCliNotFound', "{0} was not found on PATH.", agent.label));
		return;
	}
	const instance = await terminalService.createTerminal({
		config: { executable, icon: agentCliIcon(agent.id), env: lookup.path ? { PATH: lookup.path } : undefined },
		// A terminal's viewColumn is a column, not a group id
		location: location ?? (group ? { viewColumn: editorGroupToColumn(editorGroupsService, group) } : TerminalLocation.Editor),
	});
	// Its tab shows the Clawd mark before Claude Code sets its first title (tabStrip.ts)
	rememberLaunchedAgent(instance, agent.id);
	terminalService.setActiveInstance(instance);
	// In the panel (a terminal profile picked there), the panel opens
	await terminalService.revealTerminal(instance);
	await instance.focusWhenReady(true);
}

class NewTerminalAction extends Action2 {
	constructor() {
		super({
			id: NEW_TERMINAL_COMMAND_ID,
			title: localize2('aiCli.agentArea.newTerminal', "New Terminal Tab"),
			category,
			icon: Codicon.terminal,
			f1: true,
		});
	}

	async run(accessor: ServicesAccessor, context?: unknown): Promise<void> {
		const editorGroupsService = accessor.get(IEditorGroupsService);
		await createShellTerminal(accessor.get(ITerminalService), editorGroupsService, contextGroup(editorGroupsService, context));
	}
}

/** The agent area's "+" menu: a terminal, a Claude UI or OMP tab, an agent CLI */
export function registerAgentAreaAddTabMenu(): IDisposable {
	const store = new DisposableStore();
	const menu = MenuId.EditorTabsBarAddTab;
	store.add(registerAction2(NewTerminalAction));
	store.add(MenuRegistry.appendMenuItem(menu, { command: { id: NEW_TERMINAL_COMMAND_ID, title: localize('aiCli.addTab.terminal', "Terminal"), icon: Codicon.terminal }, group: '1_new', order: 0 }));
	store.add(MenuRegistry.appendMenuItem(menu, { command: { id: NEW_CLAUDE_UI_COMMAND_ID, title: localize('aiCli.addTab.claudeUi', "Claude UI"), icon: Codicon.claude }, group: '1_new', order: 1 }));
	store.add(MenuRegistry.appendMenuItem(menu, {
		command: { id: NEW_OMP_COMMAND_ID, title: localize('aiCli.addTab.omp', "OMP (experimental)") },
		group: '1_new',
		order: 2,
		when: ContextKeyExpr.equals(`config.${AiCliSetting.OmpEnabled}`, true),
	}));
	// "Start an agent": a disabled title, then the agent CLIs (those not found are disabled)
	store.add(MenuRegistry.appendMenuItem(menu, {
		command: { id: `${START_AGENT_COMMAND_PREFIX}title`, title: localize('aiCli.addTab.startAgent', "Start an agent"), precondition: ContextKeyExpr.false() },
		group: '2_agents',
		order: -1,
	}));
	AGENT_CLIS.forEach((agent, index) => {
		const id = `${START_AGENT_COMMAND_PREFIX}${agent.id}`;
		const found = agentFoundKey(agent.id);
		store.add(registerAction2(class extends Action2 {
			constructor() {
				super({ id, title: localize2('aiCli.startAgentOf', "Start {0}", agent.label), category, icon: agentCliIcon(agent.id), precondition: found, f1: true });
			}
			async run(accessor: ServicesAccessor, context?: unknown): Promise<void> {
				const services = agentTerminalServices(accessor);
				const group = contextGroup(services.editorGroupsService, context);
				await createAgentTerminal(services, agent, await lookupAgents(services.hostService, services.configurationService), group);
			}
		}));
		store.add(MenuRegistry.appendMenuItem(menu, { command: { id, title: agent.label, icon: agentCliIcon(agent.id), precondition: found }, group: '2_agents', order: index, when: found }));
		store.add(MenuRegistry.appendMenuItem(menu, {
			command: { id, title: localize('aiCli.addTab.notInstalled', "{0} (not installed)", agent.label), icon: agentCliIcon(agent.id), precondition: found },
			group: '2_agents',
			order: index,
			when: found.negate(),
		}));
	});
	return store;
}

/** Where the agent CLIs were found last time (application storage): the "+" menu is right at startup without the host */
const AGENT_LOOKUP_KEY = 'aiCli.agentCliLookup';
/** The "+" menu opening looks again, at most this often */
const MENU_REFRESH_MS = 60_000;

const onWillShowAgentMenuEmitter = new Emitter<void>();
/** The agent area's "+" menu is about to show (addTabMenu.ts) */
export function notifyAgentMenuWillShow(): void {
	onWillShowAgentMenuEmitter.fire();
}

/**
 * The agent CLIs found: those are enabled in the "+" menu and are terminal profiles (the terminal
 * panel's "+" dropdown). Looking needs the AI CLI host, which a window that does not use AI should
 * not start: the last result is kept in storage and used at startup; it is looked up again when the
 * host runs anyway, when the "+" menu opens, and once (when idle) on a profile with nothing stored.
 */
export class AiCliAgentTerminalProfiles extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.agentTerminalProfiles';

	private readonly profiles = this._register(new DisposableStore());
	private running: Promise<void> | undefined;
	private lastLookupAt = 0;

	constructor(
		@IAiCliHostService private readonly hostService: IAiCliHostService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@ITerminalProfileService private readonly terminalProfileService: ITerminalProfileService,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IStorageService private readonly storageService: IStorageService,
		@ILifecycleService lifecycleService: ILifecycleService,
	) {
		super();
		const stored = this.stored();
		if (stored) {
			this.apply(stored);
		}
		if (this.hostService.started) {
			void this.update();
		} else if (!stored) {
			void lifecycleService.when(LifecyclePhase.Eventually).then(() => this._store.isDisposed || this.lastLookupAt ? undefined : this.update());
		}
		this._register(this.configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(AiCliSetting.ClaudeCliPath)) {
				void this.update();
			}
		}));
		// The host's PATH comes from the user's shell: look again once a (restarted) host has it
		this._register(this.hostService.onDidStart(() => void this.update()));
		this._register(onWillShowAgentMenuEmitter.event(() => {
			if (Date.now() - this.lastLookupAt > MENU_REFRESH_MS) {
				void this.update();
			}
		}));
	}

	private stored(): IAgentLookup | undefined {
		try {
			const raw = JSON.parse(this.storageService.get(AGENT_LOOKUP_KEY, StorageScope.APPLICATION) ?? 'null');
			if (raw && typeof raw.found === 'object' && raw.found) {
				const found = new Map<string, string>(Object.entries(raw.found).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
				return { found, path: typeof raw.path === 'string' ? raw.path : undefined };
			}
		} catch {
			// Damaged: looked up again
		}
		return undefined;
	}

	private update(): Promise<void> {
		this.running ??= this.lookup().finally(() => this.running = undefined);
		return this.running;
	}

	private async lookup(): Promise<void> {
		this.lastLookupAt = Date.now();
		let lookup: IAgentLookup;
		try {
			lookup = await lookupAgents(this.hostService, this.configurationService);
		} catch {
			return;
		}
		if (this._store.isDisposed) {
			return;
		}
		this.storageService.store(AGENT_LOOKUP_KEY, JSON.stringify({ found: Object.fromEntries(lookup.found), path: lookup.path }), StorageScope.APPLICATION, StorageTarget.MACHINE);
		this.apply(lookup);
	}

	private apply(lookup: IAgentLookup): void {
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
					await this.instantiationService.invokeFunction(accessor => createAgentTerminal(agentTerminalServices(accessor), agent, fresh, undefined, options.location));
				},
			}));
			this.profiles.add(this.terminalProfileService.registerInternalContributedProfile({ extensionIdentifier: PROFILE_PROVIDER, id, title: agent.label, icon: agentCliIcon(agent.id).id }));
		}
	}
}
