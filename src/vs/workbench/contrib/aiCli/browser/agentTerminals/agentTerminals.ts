/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../../base/common/codicons.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { localize, localize2 } from '../../../../../nls.js';
import { Action2, MenuId } from '../../../../../platform/actions/common/actions.js';
import { ContextKeyExpr } from '../../../../../platform/contextkey/common/contextkey.js';
import { ActiveEditorGroupLockedContext } from '../../../../common/contextkeys.js';
import { AiCliAgentModeActive } from '../../common/aiCli.js';
import { IAiCliAgentModeService } from '../agentMode/agentModeService.js';
import { AGENT_CLIS, IAgentCli } from '../../../../../platform/aiCli/common/agentClis.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { IQuickInputService, IQuickPickItem } from '../../../../../platform/quickinput/common/quickInput.js';
import { ACTIVE_GROUP } from '../../../../services/editor/common/editorService.js';
import { editorGroupToColumn } from '../../../../services/editor/common/editorGroupColumn.js';
import { IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { ITerminalService } from '../../../terminal/browser/terminal.js';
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

interface IAgentCliPick extends IQuickPickItem {
	readonly agent: IAgentCli;
}

/**
 * Opens an AI CLI in a terminal editor, run directly (no shell around it) with the PATH of the
 * user's shell environment. Argument: the id of an `AGENT_CLIS` entry; asks when absent.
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
			// The agent group's title bar
			menu: { id: MenuId.EditorTitle, group: 'navigation', order: 1, when: ContextKeyExpr.and(AiCliAgentModeActive, ActiveEditorGroupLockedContext) },
		});
	}

	async run(accessor: ServicesAccessor, agentId?: unknown): Promise<void> {
		const hostService = accessor.get(IAiCliHostService);
		const configurationService = accessor.get(IConfigurationService);
		const quickInputService = accessor.get(IQuickInputService);
		const notificationService = accessor.get(INotificationService);
		const terminalService = accessor.get(ITerminalService);
		const agentModeService = accessor.get(IAiCliAgentModeService);
		const editorGroupsService = accessor.get(IEditorGroupsService);

		const lookup = (async () => {
			const host = await hostService.host();
			const [locations, pong] = await Promise.all([host.findAgentClis(), hostService.ping()]);
			const found = new Map(locations.map(location => [location.id, location.path]));
			const configuredClaude = configurationService.getValue<unknown>(AiCliSetting.ClaudeCliPath);
			if (typeof configuredClaude === 'string' && configuredClaude.trim()) {
				found.set('claude', configuredClaude.trim());
			}
			return { found, path: pong.path };
		})();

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

		const { found, path } = await lookup;
		// In Agent mode, beside the other agents (a terminal's viewColumn is a column, not a group id)
		const agentGroupColumn = () => {
			const group = agentModeService.active && agentModeService.agentGroup !== undefined ? editorGroupsService.getGroup(agentModeService.agentGroup) : undefined;
			return group ? editorGroupToColumn(editorGroupsService, group) : undefined;
		};
		const executable = found.get(agent.id);
		if (!executable) {
			notificationService.warn(localize('aiCli.agentCliNotFound', "{0} was not found on PATH.", agent.label));
			return;
		}
		const instance = await terminalService.createTerminal({
			config: {
				executable,
				icon: agentCliIcon(agent.id),
				// Scripts such as `#!/usr/bin/env node` need the PATH of the user's shell
				env: path ? { PATH: path } : undefined,
			},
			location: { viewColumn: agentGroupColumn() ?? ACTIVE_GROUP },
		});
		terminalService.setActiveInstance(instance);
		await instance.focusWhenReady(true);
	}
}
