/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../../base/common/codicons.js';
import { Disposable, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { localize, localize2 } from '../../../../../nls.js';
import { Action2, MenuId, registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { ContextKeyExpr, IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { URI } from '../../../../../base/common/uri.js';
import { basename, dirname } from '../../../../../base/common/resources.js';
import { SyncDescriptor } from '../../../../../platform/instantiation/common/descriptors.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IDialogService } from '../../../../../platform/dialogs/common/dialogs.js';
import { ILabelService } from '../../../../../platform/label/common/label.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { IQuickInputService, IQuickPickItem } from '../../../../../platform/quickinput/common/quickInput.js';
import { Registry } from '../../../../../platform/registry/common/platform.js';
import { registerIcon } from '../../../../../platform/theme/common/iconRegistry.js';
import { ViewPaneContainer } from '../../../../browser/parts/views/viewPaneContainer.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../../common/contributions.js';
import { Extensions as ViewExtensions, IViewContainersRegistry, IViewsRegistry, ViewContainerLocation } from '../../../../common/views.js';
import { IStatusbarEntryAccessor, IStatusbarService, StatusbarAlignment } from '../../../../services/statusbar/browser/statusbar.js';
import { AiCliAgentModeActive, AiCliHasPending } from '../../common/aiCli.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { IAiCliDiffEditorService } from '../diff/aiCliDiffEditorService.js';
import { IAiCliDiffService } from '../diff/aiCliDiffService.js';
import { ViewAllAiChangesAction } from '../diff/aiCliMultiDiffSource.js';
import { AI_CLI_CHANGES_VIEW_ID, AI_CLI_VIEW_CONTAINER_ID, AiCliChangesView, openPendingFile } from './aiCliChangesView.js';

const aiCliViewIcon = registerIcon('ai-cli-view-icon', Codicon.diffMultiple, localize('aiCliViewIcon', "View icon of the AI CLI view."));
const category = localize2('aiCli', "AI CLI");
const inChangesView = ContextKeyExpr.equals('view', AI_CLI_CHANGES_VIEW_ID);
const watchStyle = ContextKeyExpr.and(AiCliAgentModeActive, ContextKeyExpr.equals(`config.${AiCliSetting.AgentModeStyle}`, 'watch'));
const notWatchStyle = ContextKeyExpr.or(AiCliAgentModeActive.negate(), ContextKeyExpr.notEquals(`config.${AiCliSetting.AgentModeStyle}`, 'watch'));

class AcceptAllAction extends Action2 {
	static readonly ID = 'aiCli.acceptAll';

	constructor() {
		super({
			id: AcceptAllAction.ID,
			title: localize2('aiCli.acceptAll', "Accept All AI Changes"),
			category,
			icon: Codicon.checkAll,
			f1: true,
			precondition: AiCliHasPending,
			menu: { id: MenuId.ViewTitle, when: ContextKeyExpr.and(inChangesView, notWatchStyle), group: 'navigation', order: 2 },
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const notificationService = accessor.get(INotificationService);
		const count = await accessor.get(IAiCliDiffEditorService).acceptAll();
		if (count) {
			notificationService.info(count === 1
				? localize('aiCli.acceptedOne', "Accepted the changes in 1 file.")
				: localize('aiCli.acceptedMany', "Accepted the changes in {0} files.", count));
		}
	}
}

/** Writes every pending file back to its baseline (created files are deleted), after a confirmation. */
class RevertAllAction extends Action2 {
	constructor() {
		super({
			id: 'aiCli.revertAll',
			title: localize2('aiCli.revertAll', "Revert All AI Changes"),
			category,
			icon: Codicon.discard,
			f1: true,
			precondition: AiCliHasPending,
			menu: { id: MenuId.ViewTitle, when: ContextKeyExpr.and(inChangesView, notWatchStyle), group: 'navigation', order: 1 },
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const diffService = accessor.get(IAiCliDiffService);
		const diffEditorService = accessor.get(IAiCliDiffEditorService);
		const dialogService = accessor.get(IDialogService);
		const files = diffService.files();
		if (!files.length) {
			return;
		}
		const { confirmed } = await dialogService.confirm({
			message: files.length === 1
				? localize('aiCli.revertAllOne', "Revert the AI changes in 1 file?")
				: localize('aiCli.revertAllMany', "Revert the AI changes in {0} files?", files.length),
			detail: localize('aiCli.revertAllDetail', "Each file goes back to its content before the AI CLI wrote it; files it created are deleted."),
			primaryButton: localize({ key: 'aiCli.revertAllButton', comment: ['&& denotes a mnemonic'] }, "&&Revert"),
		});
		if (!confirmed) {
			return;
		}
		for (const file of files) {
			await diffEditorService.revertFile(file, true);
		}
	}
}

/** Quick pick over the pending files; the picked one opens for review. */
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

	async run(accessor: ServicesAccessor): Promise<void> {
		const diffService = accessor.get(IAiCliDiffService);
		const quickInputService = accessor.get(IQuickInputService);
		const labelService = accessor.get(ILabelService);
		const contextKeyService = accessor.get(IContextKeyService);
		const configurationService = accessor.get(IConfigurationService);
		const commandService = accessor.get(ICommandService);
		const diffEditorService = accessor.get(IAiCliDiffEditorService);
		const items: (IQuickPickItem & { file: URI })[] = diffService.files().map(file => ({
			file,
			label: basename(file),
			description: labelService.getUriLabel(dirname(file), { relative: true }),
		}));
		const picked = await quickInputService.pick(items, { placeHolder: localize('aiCli.openPendingFilePlaceholder', "Select a file with pending AI changes"), matchOnDescription: true });
		if (picked) {
			const watch = !!contextKeyService.getContextKeyValue<boolean>(AiCliAgentModeActive.key)
				&& configurationService.getValue<string>(AiCliSetting.AgentModeStyle) === 'watch';
			openPendingFile(picked.file, false, watch, commandService, diffEditorService);
		}
	}
}

/** Watch style: every pending file counts as seen. */
class MarkAllSeenAction extends Action2 {
	constructor() {
		super({
			id: 'aiCli.markAllSeen',
			title: localize2('aiCli.markAllSeen', "Mark All AI Changes Seen"),
			category,
			icon: Codicon.eye,
			f1: true,
			precondition: ContextKeyExpr.and(AiCliHasPending, watchStyle),
			menu: { id: MenuId.ViewTitle, when: ContextKeyExpr.and(inChangesView, watchStyle), group: 'navigation', order: 2 },
		});
	}

	run(accessor: ServicesAccessor): void {
		const diffService = accessor.get(IAiCliDiffService);
		diffService.markSeen(diffService.files());
	}
}

/** "$(diff-multiple) N" while files are pending; opens all of them in one multi diff. */
class AiCliStatusBarEntry extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.statusBar';

	private readonly entry = this._register(new MutableDisposable<IStatusbarEntryAccessor>());

	constructor(
		@IAiCliDiffService private readonly diffService: IAiCliDiffService,
		@IStatusbarService private readonly statusbarService: IStatusbarService,
	) {
		super();
		this.update();
		this._register(diffService.onDidChangeDiffs(() => this.update()));
	}

	private generation = 0;

	/** Counts files that still differ, like the Changes view (a pending file whose content went back has nothing to show). */
	private async update(): Promise<void> {
		const generation = ++this.generation;
		const count = (await this.diffService.getStats()).length;
		if (generation !== this.generation) {
			return;
		}
		if (!count) {
			this.entry.clear();
			return;
		}
		const entry = {
			name: localize('aiCli.statusName', "AI CLI Pending Changes"),
			text: `$(diff-multiple) ${count}`,
			ariaLabel: count === 1 ? localize('aiCli.statusOne', "1 file with pending AI changes") : localize('aiCli.statusMany', "{0} files with pending AI changes", count),
			tooltip: localize('aiCli.statusTooltip', "Pending AI changes: view all"),
			command: ViewAllAiChangesAction.ID,
		};
		if (this.entry.value) {
			this.entry.value.update(entry);
		} else {
			this.entry.value = this.statusbarService.addEntry(entry, 'status.aiCli.pending', StatusbarAlignment.LEFT, 10);
		}
	}
}

export function registerAiCliViews(): void {
	const container = Registry.as<IViewContainersRegistry>(ViewExtensions.ViewContainersRegistry).registerViewContainer({
		id: AI_CLI_VIEW_CONTAINER_ID,
		title: localize2('aiCli.viewContainer', "AI CLI"),
		icon: aiCliViewIcon,
		order: 1,
		ctorDescriptor: new SyncDescriptor(ViewPaneContainer, [AI_CLI_VIEW_CONTAINER_ID, { mergeViewWithContainerWhenSingleView: true }]),
		storageId: AI_CLI_VIEW_CONTAINER_ID,
		hideIfEmpty: true,
	}, ViewContainerLocation.AuxiliaryBar, { isDefault: true });

	Registry.as<IViewsRegistry>(ViewExtensions.ViewsRegistry).registerViews([{
		id: AI_CLI_CHANGES_VIEW_ID,
		name: localize2('aiCli.changesView', "AI Changes"),
		containerIcon: aiCliViewIcon,
		ctorDescriptor: new SyncDescriptor(AiCliChangesView),
		canToggleVisibility: true,
		canMoveView: true,
		openCommandActionDescriptor: {
			id: 'workbench.action.aiCli.focusChanges',
			title: localize2('aiCli.focusChanges', "Focus on AI Changes View"),
			order: 0,
		},
	}], container);

	registerAction2(AcceptAllAction);
	registerAction2(RevertAllAction);
	registerAction2(OpenPendingFileAction);
	registerAction2(MarkAllSeenAction);
	// The multi diff of everything, from the view's title bar too.
	registerAction2(class extends Action2 {
		constructor() {
			super({
				id: 'aiCli.viewAllChangesFromView',
				title: localize2('aiCli.viewAllChanges', "View All AI Changes"),
				icon: Codicon.diffMultiple,
				precondition: AiCliHasPending,
				menu: { id: MenuId.ViewTitle, when: inChangesView, group: 'navigation', order: 1 },
			});
		}
		run(accessor: ServicesAccessor) {
			return new ViewAllAiChangesAction().run(accessor);
		}
	});

	registerWorkbenchContribution2(AiCliStatusBarEntry.ID, AiCliStatusBarEntry, WorkbenchPhase.AfterRestored);
}
