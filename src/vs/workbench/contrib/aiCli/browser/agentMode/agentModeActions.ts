/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { localize, localize2 } from '../../../../../nls.js';
import { Action2, registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { CommandsRegistry } from '../../../../../platform/commands/common/commands.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { IStatusbarEntryAccessor, IStatusbarService, StatusbarAlignment } from '../../../../services/statusbar/browser/statusbar.js';
import { AiCliAgentModeActive } from '../../common/aiCli.js';
import { IAiCliAgentModeService } from './agentModeService.js';

const category = localize2('aiCli', "AI CLI");

class ToggleAgentModeAction extends Action2 {
	static readonly ID = 'aiCli.toggleAgentMode';

	constructor() {
		super({
			id: ToggleAgentModeAction.ID,
			title: localize2('aiCli.toggleAgentMode', "Toggle Agent Mode"),
			category,
			f1: true,
			toggled: AiCliAgentModeActive,
		});
	}

	run(accessor: ServicesAccessor): Promise<void> {
		return accessor.get(IAiCliAgentModeService).toggle();
	}
}

class CloseSideEditorsAction extends Action2 {
	static readonly ID = 'aiCli.closeSideEditors';

	constructor() {
		super({
			id: CloseSideEditorsAction.ID,
			title: localize2('aiCli.closeSideEditors', "Close Editors Beside the Agent"),
			category,
			f1: true,
			precondition: AiCliAgentModeActive,
		});
	}

	run(accessor: ServicesAccessor): Promise<void> {
		return accessor.get(IAiCliAgentModeService).closeSideEditors();
	}
}

class FocusAgentAction extends Action2 {
	constructor() {
		super({
			id: 'aiCli.focusAgent',
			title: localize2('aiCli.focusAgent', "Back to Agent"),
			category,
			f1: true,
			precondition: AiCliAgentModeActive,
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const id = accessor.get(IAiCliAgentModeService).agentGroup;
		const group = id !== undefined ? accessor.get(IEditorGroupsService).getGroup(id) : undefined;
		if (group) {
			accessor.get(IEditorGroupsService).activateGroup(group);
			group.focus();
		}
	}
}

/** Agent mode hides the tab bars, so the editors beside the agent get a close button here. */
export class AiCliSideEditorsStatusBarEntry extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.sideEditorsStatusBar';

	private readonly entry = this._register(new MutableDisposable<IStatusbarEntryAccessor>());

	constructor(
		@IAiCliAgentModeService private readonly agentModeService: IAiCliAgentModeService,
		@IStatusbarService private readonly statusbarService: IStatusbarService,
	) {
		super();
		this._register(agentModeService.onDidChange(() => this.update()));
		this._register(agentModeService.onDidChangeSideEditors(() => this.update()));
		this.update();
	}

	private update(): void {
		if (!this.agentModeService.sideEditors().length) {
			this.entry.clear();
			return;
		}
		this.entry.value ??= this.statusbarService.addEntry({
			name: localize('aiCli.sideEditorsName', "Close Editors Beside the Agent"),
			text: `$(close) ${localize('aiCli.sideEditorsText', "Close side editor")}`,
			ariaLabel: localize('aiCli.sideEditorsAria', "Close the editors opened beside the agent"),
			tooltip: localize('aiCli.sideEditorsTooltip', "Close the editors opened beside the agent terminal"),
			command: CloseSideEditorsAction.ID,
		}, 'status.aiCli.sideEditors', StatusbarAlignment.LEFT, 1000);
	}
}

export function registerAgentModeActions(): void {
	registerAction2(ToggleAgentModeAction);
	registerAction2(CloseSideEditorsAction);
	registerAction2(FocusAgentAction);
	CommandsRegistry.registerCommand('aiCli.enterAgentMode', accessor => accessor.get(IAiCliAgentModeService).enter());
	CommandsRegistry.registerCommand('aiCli.exitAgentMode', accessor => accessor.get(IAiCliAgentModeService).exit());
	CommandsRegistry.registerCommand('_aiCli.agentModeActive', accessor => accessor.get(IAiCliAgentModeService).active);
}
