/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../../base/common/codicons.js';
import { Disposable, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { basename, dirname } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize, localize2 } from '../../../../../nls.js';
import { Action2, registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { CommandsRegistry } from '../../../../../platform/commands/common/commands.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILabelService } from '../../../../../platform/label/common/label.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { IQuickInputService, IQuickPickItem } from '../../../../../platform/quickinput/common/quickInput.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IStatusbarEntryAccessor, IStatusbarService, StatusbarAlignment } from '../../../../services/statusbar/browser/statusbar.js';
import { AiCliAgentModeActive, AiCliHasPending } from '../../common/aiCli.js';
import { IAiCliDiffEditorService } from '../diff/aiCliDiffEditorService.js';
import { IAiCliDiffService } from '../diff/aiCliDiffService.js';
import { IAiCliAgentModeService } from './agentModeService.js';

const category = localize2('aiCli', "AI CLI");

export const ACCEPT_ALL_CHANGES_COMMAND_ID = 'aiCli.acceptAll';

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

class CloseBesideEditorsAction extends Action2 {
	static readonly ID = 'aiCli.closeBesideEditors';

	constructor() {
		super({
			id: CloseBesideEditorsAction.ID,
			title: localize2('aiCli.closeBesideEditors', "Close Side Editor"),
			category,
			f1: true,
			precondition: AiCliAgentModeActive,
		});
	}

	run(accessor: ServicesAccessor): Promise<void> {
		return accessor.get(IAiCliAgentModeService).closeBesideEditors();
	}
}

class FocusAgentTerminalAction extends Action2 {
	constructor() {
		super({
			id: 'aiCli.focusAgentTerminal',
			title: localize2('aiCli.focusAgentTerminal', "Back to Agent"),
			category,
			icon: Codicon.terminal,
			f1: true,
			precondition: AiCliAgentModeActive,
		});
	}

	run(accessor: ServicesAccessor): void {
		accessor.get(IAiCliAgentModeService).focusAgent();
	}
}

/** Keeps every pending file as it is now (the PENDING FILES view's "Accept All Changes"). */
class AcceptAllChangesAction extends Action2 {
	constructor() {
		super({
			id: ACCEPT_ALL_CHANGES_COMMAND_ID,
			title: localize2('aiCli.acceptAllChanges', "Accept All Changes (All Files)"),
			category,
			f1: true,
			precondition: AiCliHasPending,
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const notificationService = accessor.get(INotificationService);
		const count = await accessor.get(IAiCliDiffEditorService).acceptAll();
		notificationService.info(count === 0
			? localize('aiCli.acceptedNone', "No pending changes to accept.")
			: localize('aiCli.acceptedFiles', "Accepted all changes in {0} file(s).", count));
	}
}

/**
 * Opens a pending file: inside the Agent panel in Agent mode, else as a diff. Without a file
 * (Command Palette) it asks which one.
 */
class OpenPendingFileAction extends Action2 {
	constructor() {
		super({
			id: 'aiCli.openPendingFile',
			title: localize2('aiCli.openPendingFile', "Open Pending File..."),
			category,
			f1: true,
			precondition: AiCliHasPending,
		});
	}

	async run(accessor: ServicesAccessor, arg?: unknown): Promise<void> {
		const diffService = accessor.get(IAiCliDiffService);
		const agentModeService = accessor.get(IAiCliAgentModeService);
		const diffEditorService = accessor.get(IAiCliDiffEditorService);
		let file = typeof arg === 'string' ? URI.file(arg) : URI.isUri(arg) ? arg : undefined;
		if (!file) {
			const labelService = accessor.get(ILabelService);
			const items: (IQuickPickItem & { file: URI })[] = diffService.files().map(file => ({
				file,
				label: basename(file),
				description: labelService.getUriLabel(dirname(file), { relative: true }),
			}));
			const picked = await accessor.get(IQuickInputService).pick(items, { placeHolder: localize('aiCli.openPendingFilePlaceholder', "Select a file with pending AI changes"), matchOnDescription: true });
			file = picked?.file;
		}
		if (file && !agentModeService.openPendingFileInAgent(file)) {
			await diffEditorService.openDiff(file);
		}
	}
}

/** Agent mode hides the tab bar, so a file opened beside the panel has no close button of its own. */
export class AiCliBesideEditorsStatusBarEntry extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.besideEditorsStatusBar';

	private readonly entry = this._register(new MutableDisposable<IStatusbarEntryAccessor>());

	constructor(
		@IAiCliAgentModeService private readonly agentModeService: IAiCliAgentModeService,
		@IStatusbarService private readonly statusbarService: IStatusbarService,
	) {
		super();
		this._register(agentModeService.onDidChange(() => this.update()));
		this._register(agentModeService.onDidChangeOpenedBeside(() => this.update()));
		this.update();
	}

	private update(): void {
		if (!this.agentModeService.active || !this.agentModeService.hasOpenedBeside()) {
			this.entry.clear();
			return;
		}
		this.entry.value ??= this.statusbarService.addEntry({
			name: localize('aiCli.besideEditorsName', "Close Side Editor"),
			text: `$(close) ${localize('aiCli.besideEditorsText', "Close side editor")}`,
			ariaLabel: localize('aiCli.besideEditorsAria', "Close the file opened beside the agent terminal"),
			tooltip: localize('aiCli.besideEditorsTooltip', "Close the file opened beside the agent terminal"),
			command: CloseBesideEditorsAction.ID,
		}, 'status.aiCli.besideEditors', StatusbarAlignment.LEFT, 1000);
	}
}

export function registerAgentModeActions(): void {
	registerAction2(ToggleAgentModeAction);
	registerAction2(CloseBesideEditorsAction);
	registerAction2(FocusAgentTerminalAction);
	registerAction2(AcceptAllChangesAction);
	registerAction2(OpenPendingFileAction);
	CommandsRegistry.registerCommand('aiCli.enterAgentMode', accessor => accessor.get(IAiCliAgentModeService).enter());
	CommandsRegistry.registerCommand('aiCli.exitAgentMode', accessor => accessor.get(IAiCliAgentModeService).exit());
	CommandsRegistry.registerCommand('_aiCli.agentModeActive', accessor => accessor.get(IAiCliAgentModeService).active);
}
