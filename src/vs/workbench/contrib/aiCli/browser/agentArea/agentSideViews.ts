/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { FileAccess } from '../../../../../base/common/network.js';
import { localize, localize2 } from '../../../../../nls.js';
import { SyncDescriptor } from '../../../../../platform/instantiation/common/descriptors.js';
import { Registry } from '../../../../../platform/registry/common/platform.js';
import { ViewPaneContainer } from '../../../../browser/parts/views/viewPaneContainer.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { Extensions as ViewExtensions, IViewContainersRegistry, IViewsRegistry, ViewContainerLocation } from '../../../../common/views.js';
import { IActivityService, NumberBadge } from '../../../../services/activity/common/activity.js';
import { IAiCliDiffService } from '../diff/aiCliDiffService.js';
import { WorkMapView } from '../workMap/workMapView.js';
import { TEXT as WORK_MAP_TEXT } from '../workMap/workMapStrings.js';

/** The "Agent" container, the only one of the primary side bar: the work map with the sessions. Files, Git and the like are in the secondary side bar. */
export const AGENT_VIEW_CONTAINER_ID = 'workbench.view.aiCliAgent';
export const AGENT_SESSIONS_VIEW_ID = 'aiCli.sessionsView';

/** The two people of the app's logo (branding/logo.svg) */
const agentViewIcon = FileAccess.asBrowserUri('vs/workbench/contrib/aiCli/browser/agentArea/media/agent-view.svg');

export function registerAgentSideViews(): void {
	const container = Registry.as<IViewContainersRegistry>(ViewExtensions.ViewContainersRegistry).registerViewContainer({
		id: AGENT_VIEW_CONTAINER_ID,
		title: localize2('aiCli.agentViewContainer', "Agent"),
		icon: agentViewIcon,
		order: 10,
		// Not merged: the work map's buttons are in the view's own header
		ctorDescriptor: new SyncDescriptor(ViewPaneContainer, [AGENT_VIEW_CONTAINER_ID, { mergeViewWithContainerWhenSingleView: false }]),
		storageId: AGENT_VIEW_CONTAINER_ID,
	}, ViewContainerLocation.Sidebar, { isDefault: true });

	Registry.as<IViewsRegistry>(ViewExtensions.ViewsRegistry).registerViews([{
		id: AGENT_SESSIONS_VIEW_ID,
		name: { value: WORK_MAP_TEXT.title, original: 'Work Map' },
		ctorDescriptor: new SyncDescriptor(WorkMapView),
		canToggleVisibility: true,
		canMoveView: true,
		order: 1,
	}], container);
}

/** The number of pending files on the "Agent" activity bar icon */
export class AiCliAgentViewBadge extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.agentViewBadge';

	private readonly badge = this._register(new MutableDisposable());

	constructor(
		@IAiCliDiffService private readonly diffService: IAiCliDiffService,
		@IActivityService private readonly activityService: IActivityService,
	) {
		super();
		this._register(diffService.onDidChange(() => this.update()));
		this.update();
	}

	private update(): void {
		const count = this.diffService.files().length;
		this.badge.value = count > 0
			? this.activityService.showViewContainerActivity(AGENT_VIEW_CONTAINER_ID, {
				badge: new NumberBadge(count, n => n === 1 ? localize('aiCli.agentBadgeOne', "1 pending file") : localize('aiCli.agentBadgeMany', "{0} pending files", n)),
			})
			: undefined;
	}
}
