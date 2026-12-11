/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../base/browser/dom.js';
import { Disposable, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { FileAccess } from '../../../../../base/common/network.js';
import { localize, localize2 } from '../../../../../nls.js';
import { SyncDescriptor } from '../../../../../platform/instantiation/common/descriptors.js';
import { Registry } from '../../../../../platform/registry/common/platform.js';
import { ViewPane } from '../../../../browser/parts/views/viewPane.js';
import { ViewPaneContainer } from '../../../../browser/parts/views/viewPaneContainer.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { Extensions as ViewExtensions, IViewContainersRegistry, IViewsRegistry, ViewContainerLocation } from '../../../../common/views.js';
import { IActivityService, NumberBadge } from '../../../../services/activity/common/activity.js';
import { IAiCliDiffService } from '../diff/aiCliDiffService.js';
import { IAgentPopupContent } from './agentPopups.js';
import { PendingPopup } from './pendingPopup.js';
import { SessionsPopup } from './sessionsPopup.js';

/** The "Agent" container of the activity bar: the Sessions and Pending Files lists, always there */
export const AGENT_VIEW_CONTAINER_ID = 'workbench.view.aiCliAgent';
export const AGENT_SESSIONS_VIEW_ID = 'aiCli.sessionsView';
export const AGENT_PENDING_VIEW_ID = 'aiCli.pendingView';

/** The extension's activity bar icon: two rounded panes */
const agentViewIcon = FileAccess.asBrowserUri('vs/workbench/contrib/aiCli/browser/agentArea/media/agent-view.svg');

/**
 * A side view showing what a tab bar popup shows (the same content class, so the same data and
 * actions); its requests to close are ignored, a view stays.
 */
abstract class AgentListView extends ViewPane {
	private readonly content = this._register(new MutableDisposable<IAgentPopupContent>());

	protected abstract createContent(): IAgentPopupContent;

	protected override renderBody(container: HTMLElement): void {
		super.renderBody(container);
		const content = this.content.value = this.createContent();
		content.element.classList.add('aicli-popup', 'aicli-in-view');
		dom.append(container, content.element);
	}

	protected override layoutBody(height: number, width: number): void {
		super.layoutBody(height, width);
		const style = this.content.value?.element.style;
		if (style) {
			style.height = `${height}px`;
			style.width = `${width}px`;
		}
	}

	override focus(): void {
		super.focus();
		this.content.value?.focus();
	}
}

class AgentSessionsView extends AgentListView {
	protected createContent(): IAgentPopupContent {
		return this.instantiationService.createInstance(SessionsPopup);
	}
}

class AgentPendingView extends AgentListView {
	protected createContent(): IAgentPopupContent {
		return this.instantiationService.createInstance(PendingPopup);
	}
}

export function registerAgentSideViews(): void {
	const container = Registry.as<IViewContainersRegistry>(ViewExtensions.ViewContainersRegistry).registerViewContainer({
		id: AGENT_VIEW_CONTAINER_ID,
		title: localize2('aiCli.agentViewContainer', "Agent"),
		icon: agentViewIcon,
		order: 10,
		ctorDescriptor: new SyncDescriptor(ViewPaneContainer, [AGENT_VIEW_CONTAINER_ID, { mergeViewWithContainerWhenSingleView: true }]),
		storageId: AGENT_VIEW_CONTAINER_ID,
	}, ViewContainerLocation.Sidebar);

	Registry.as<IViewsRegistry>(ViewExtensions.ViewsRegistry).registerViews([{
		id: AGENT_SESSIONS_VIEW_ID,
		name: localize2('aiCli.sessionsView', "Sessions"),
		ctorDescriptor: new SyncDescriptor(AgentSessionsView),
		canToggleVisibility: true,
		canMoveView: true,
		order: 1,
	}, {
		id: AGENT_PENDING_VIEW_ID,
		name: localize2('aiCli.pendingView', "Pending Files"),
		ctorDescriptor: new SyncDescriptor(AgentPendingView),
		canToggleVisibility: true,
		canMoveView: true,
		order: 2,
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
