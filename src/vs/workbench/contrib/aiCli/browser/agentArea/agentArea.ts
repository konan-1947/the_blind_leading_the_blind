/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/agentArea.css';
import { Codicon } from '../../../../../base/common/codicons.js';
import { Disposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { localize, localize2 } from '../../../../../nls.js';
import { Action2, MenuId, registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { ContextKeyExpr } from '../../../../../platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { registerIcon } from '../../../../../platform/theme/common/iconRegistry.js';
import { EditorTabsControl } from '../../../../browser/parts/editor/editorTabsControl.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IsTopRightEditorGroupContext } from '../../../../common/contextkeys.js';
import { IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { IWorkbenchLayoutService } from '../../../../services/layout/browser/layoutService.js';
import { ITerminalService } from '../../../terminal/browser/terminal.js';
import { AiCliAgentModeActive } from '../../common/aiCli.js';
import { IAiCliAgentModeService } from '../agentMode/agentModeService.js';
import { IAiCliAgentPopups, registerAgentPopup } from './agentPopups.js';
import { createShellTerminal } from './agentTerminals.js';
import { IntroducePopup } from './introducePopup.js';
import { PendingPopup } from './pendingPopup.js';
import { SessionsPopup } from './sessionsPopup.js';
import { SettingsPopup } from './settingsPopup.js';

/** On every workbench container: the editor area is the Agent panel, its tab bar styled as the extension's (agentArea.css) */
export const AGENT_AREA_CLASS = 'aicli-agent-area';

/** The extension's tab strip height (its tabs are 26px, see agentArea.css) */
const TAB_STRIP_HEIGHT = 38;

/** Sizes the editor tab bars as the agent area's tab strip. Called before the editor part is created. */
export function registerAgentAreaLayout(): void {
	EditorTabsControl.multiTabTitleHeight = TAB_STRIP_HEIGHT;
}

/**
 * Every window starts with the agent area: the class on its containers (and on those of the
 * windows opened later), and a terminal tab when no editor came back from last time.
 * Created before the editors are restored (BlockRestore), so the tab bar never shows its old look.
 */
export class AiCliAgentAreaStartup extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.agentModeStartup';

	constructor(
		// Sets `aiCli.agentModeActive`
		@IAiCliAgentModeService _agentModeService: IAiCliAgentModeService,
		@IWorkbenchLayoutService layoutService: IWorkbenchLayoutService,
		@IEditorGroupsService private readonly editorGroupsService: IEditorGroupsService,
		@ITerminalService private readonly terminalService: ITerminalService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
		for (const container of layoutService.containers) {
			container.classList.add(AGENT_AREA_CLASS);
		}
		this._register(layoutService.onDidAddContainer(({ container }) => container.classList.add(AGENT_AREA_CLASS)));
		this._register(toDisposable(() => {
			for (const container of layoutService.containers) {
				container.classList.remove(AGENT_AREA_CLASS);
			}
		}));
		void editorGroupsService.mainPart.whenRestored.then(() => this.openTerminalWhenEmpty());
	}

	/** The area is never empty at startup: a terminal tab when no editor was restored */
	private async openTerminalWhenEmpty(): Promise<void> {
		if (this._store.isDisposed || this.editorGroupsService.groups.some(group => !group.isEmpty)) {
			return;
		}
		try {
			await this.terminalService.whenConnected;
			if (!this._store.isDisposed && this.editorGroupsService.groups.every(group => group.isEmpty)) {
				await createShellTerminal(this.terminalService, this.editorGroupsService, this.editorGroupsService.activeGroup);
			}
		} catch (error) {
			this.logService.error('[aiCli] Agent area: could not open a terminal', error);
		}
	}
}

// --- The buttons right of the tabs (the extension's header buttons)

const sessionsIcon = registerIcon('aicli-tab-sessions', Codicon.listTree, localize('aiCli.sessionsIcon', "Icon of the agent area's Sessions button."));
const pendingIcon = registerIcon('aicli-tab-pending', Codicon.diffMultiple, localize('aiCli.pendingIcon', "Icon of the agent area's Pending files button."));
const introduceIcon = registerIcon('aicli-tab-introduce', Codicon.info, localize('aiCli.introduceIcon', "Icon of the agent area's Introduce button."));
const settingsIcon = registerIcon('aicli-tab-settings', Codicon.settingsGear, localize('aiCli.settingsIcon', "Icon of the agent area's Settings button."));

/** Once per tab bar row: in the top right editor group */
const tabBarButtons = ContextKeyExpr.and(AiCliAgentModeActive, IsTopRightEditorGroupContext);
const category = localize2('aiCli', "AI CLI");

export const AGENT_AREA_SESSIONS_COMMAND_ID = 'aiCli.agentArea.sessions';
export const AGENT_AREA_PENDING_COMMAND_ID = 'aiCli.agentArea.pendingFiles';
export const AGENT_AREA_INTRODUCE_COMMAND_ID = 'aiCli.agentArea.introduce';
export const AGENT_AREA_SETTINGS_COMMAND_ID = 'aiCli.agentArea.settings';

/** The popups of the buttons (agentPopups.ts) */
export function registerAgentAreaPopups(): void {
	registerAgentPopup('sessions', instantiationService => instantiationService.createInstance(SessionsPopup));
	registerAgentPopup('pending', instantiationService => instantiationService.createInstance(PendingPopup));
	registerAgentPopup('settings', instantiationService => instantiationService.createInstance(SettingsPopup));
	registerAgentPopup('introduce', instantiationService => instantiationService.createInstance(IntroducePopup));
}

export function registerAgentAreaButtons(): void {
	registerAction2(class extends Action2 {
		constructor() {
			super({
				id: AGENT_AREA_SESSIONS_COMMAND_ID,
				title: localize2('aiCli.agentArea.sessions', "Sessions"),
				category,
				icon: sessionsIcon,
				f1: true,
				menu: { id: MenuId.EditorTitle, group: 'navigation', order: 1000, when: tabBarButtons },
			});
		}
		run(accessor: ServicesAccessor): void {
			accessor.get(IAiCliAgentPopups).toggle('sessions');
		}
	});
	registerAction2(class extends Action2 {
		constructor() {
			super({
				id: AGENT_AREA_PENDING_COMMAND_ID,
				title: localize2('aiCli.agentArea.pendingFiles', "Pending Files"),
				category,
				icon: pendingIcon,
				f1: true,
				menu: { id: MenuId.EditorTitle, group: 'navigation', order: 1001, when: tabBarButtons },
			});
		}
		run(accessor: ServicesAccessor): void {
			accessor.get(IAiCliAgentPopups).toggle('pending');
		}
	});
	registerAction2(class extends Action2 {
		constructor() {
			super({
				id: AGENT_AREA_INTRODUCE_COMMAND_ID,
				title: localize2('aiCli.agentArea.introduce', "Introduce"),
				category,
				icon: introduceIcon,
				f1: true,
				menu: { id: MenuId.EditorTitle, group: 'navigation', order: 1002, when: tabBarButtons },
			});
		}
		run(accessor: ServicesAccessor): void {
			accessor.get(IAiCliAgentPopups).toggle('introduce');
		}
	});
	registerAction2(class extends Action2 {
		constructor() {
			super({
				id: AGENT_AREA_SETTINGS_COMMAND_ID,
				title: localize2('aiCli.agentArea.settings', "Agent Settings"),
				category,
				icon: settingsIcon,
				f1: true,
				menu: { id: MenuId.EditorTitle, group: 'navigation', order: 1003, when: tabBarButtons },
			});
		}
		run(accessor: ServicesAccessor): void {
			accessor.get(IAiCliAgentPopups).toggle('settings');
		}
	});
	// Until it is removed: the CP13 Agent page, only from the Command Palette
	registerAction2(class extends Action2 {
		constructor() {
			super({
				id: 'aiCli.openLegacyAgentPage',
				title: localize2('aiCli.openLegacyAgentPage', "Open Legacy Agent Page (debug)"),
				category,
				f1: true,
			});
		}
		run(accessor: ServicesAccessor): Promise<void> {
			return accessor.get(IAiCliAgentModeService).enter();
		}
	});
}
