/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../../base/common/codicons.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { localize, localize2 } from '../../../../../nls.js';
import { SyncDescriptor } from '../../../../../platform/instantiation/common/descriptors.js';
import { Registry } from '../../../../../platform/registry/common/platform.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { registerIcon } from '../../../../../platform/theme/common/iconRegistry.js';
import { ViewPaneContainer } from '../../../../browser/parts/views/viewPaneContainer.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { Extensions as ViewExtensions, IViewContainersRegistry, IViewDescriptorService, ViewContainer, ViewContainerLocation } from '../../../../common/views.js';
import { AI_CLI_TERMINAL_VIEW_ID } from './agentChats.js';

/** The "AI CLI" view container (the extension's `ai-cli-diff-view-terminal`) */
export const AI_CLI_VIEW_CONTAINER_ID = 'workbench.view.aiCli';

/** Set once the "AI CLI" view was moved to the secondary side bar (the extension's `terminal.movedToRight`) */
const MOVED_RIGHT_KEY = 'aiCli.terminal.movedToRight';

const aiCliViewIcon = registerIcon('ai-cli-view-icon', Codicon.claude, localize('aiCliViewIcon', "View icon of the AI CLI view."));

let container: ViewContainer | undefined;

/**
 * The "AI CLI" container of the activity bar, as the extension had it: the "AI CLI" view (the
 * Agent page, outside Agent mode) and the PENDING FILES view (in Agent mode). Registered on first use.
 */
export function aiCliViewContainer(): ViewContainer {
	container ??= Registry.as<IViewContainersRegistry>(ViewExtensions.ViewContainersRegistry).registerViewContainer({
		id: AI_CLI_VIEW_CONTAINER_ID,
		title: localize2('aiCli.viewContainer', "AI CLI"),
		icon: aiCliViewIcon,
		order: 10,
		ctorDescriptor: new SyncDescriptor(ViewPaneContainer, [AI_CLI_VIEW_CONTAINER_ID, { mergeViewWithContainerWhenSingleView: true }]),
		storageId: AI_CLI_VIEW_CONTAINER_ID,
		hideIfEmpty: true,
	}, ViewContainerLocation.Sidebar);
	return container;
}

/**
 * On the first run the "AI CLI" view moves to the secondary side bar, as the extension did
 * (`workbench.action.moveView` to `workbench.view.auxiliarybar`); the user may move it back.
 */
export class AiCliTerminalViewPlacement extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.terminalViewPlacement';

	constructor(
		@IStorageService storageService: IStorageService,
		@IViewDescriptorService viewDescriptorService: IViewDescriptorService,
	) {
		super();
		if (storageService.getBoolean(MOVED_RIGHT_KEY, StorageScope.PROFILE, false)) {
			return;
		}
		const view = viewDescriptorService.getViewDescriptorById(AI_CLI_TERMINAL_VIEW_ID);
		if (!view) {
			return;
		}
		storageService.store(MOVED_RIGHT_KEY, true, StorageScope.PROFILE, StorageTarget.USER);
		if (viewDescriptorService.getViewLocationById(AI_CLI_TERMINAL_VIEW_ID) !== ViewContainerLocation.AuxiliaryBar) {
			viewDescriptorService.moveViewToLocation(view, ViewContainerLocation.AuxiliaryBar, 'aiCli');
		}
	}
}
