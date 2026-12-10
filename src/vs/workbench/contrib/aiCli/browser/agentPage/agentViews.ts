/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, DisposableStore } from '../../../../../base/common/lifecycle.js';
import { localize2 } from '../../../../../nls.js';
import { SyncDescriptor } from '../../../../../platform/instantiation/common/descriptors.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { Registry } from '../../../../../platform/registry/common/platform.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { Extensions as ViewExtensions, IViewContainersRegistry, IViewsRegistry } from '../../../../common/views.js';
import { WebviewViewPane } from '../../../webviewView/browser/webviewViewPane.js';
import { IWebviewViewService } from '../../../webviewView/browser/webviewViewService.js';
import { AiCliAgentModeActive } from '../../common/aiCli.js';
import { AI_CLI_VIEW_CONTAINER_ID } from '../views/aiCliChangesView.js';
import { AI_CLI_TERMINAL_VIEW_ID } from './agentChats.js';
import { AgentPageController } from './agentPageController.js';
import { loadAgentUi } from './agentUi.js';

/** The "AI CLI" view: the Agent page in the side bar while Agent mode is off (the extension's terminal view) */
export { AI_CLI_TERMINAL_VIEW_ID };

export function registerAgentPageViews(): void {
	Registry.as<IViewsRegistry>(ViewExtensions.ViewsRegistry).registerViews([{
		id: AI_CLI_TERMINAL_VIEW_ID,
		name: localize2('aiCli.terminalView', "AI CLI"),
		ctorDescriptor: new SyncDescriptor(WebviewViewPane),
		when: AiCliAgentModeActive.negate(),
		canToggleVisibility: false,
		canMoveView: true,
		order: -1,
	}], Registry.as<IViewContainersRegistry>(ViewExtensions.ViewContainersRegistry).get(AI_CLI_VIEW_CONTAINER_ID)!);
}

/** Fills the "AI CLI" view with the Agent page */
export class AiCliAgentPageViews extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.agentPageViews';

	constructor(
		@IWebviewViewService webviewViewService: IWebviewViewService,
		@IInstantiationService instantiationService: IInstantiationService,
		@IWorkspaceContextService workspaceService: IWorkspaceContextService,
		@ILogService logService: ILogService,
	) {
		super();
		this._register(webviewViewService.register(AI_CLI_TERMINAL_VIEW_ID, {
			resolve: async webviewView => {
				const store = new DisposableStore();
				store.add(webviewView.onDispose(() => store.dispose()));
				try {
					const ui = await loadAgentUi(workspaceService);
					webviewView.webview.options = { retainContextWhenHidden: true };
					store.add(instantiationService.createInstance(AgentPageController, { kind: 'view', webview: webviewView.webview }, ui));
				} catch (error) {
					logService.error('[aiCli] Agent page: could not load its UI (run `npm run compile-ai-cli-ui`)', error);
				}
			},
		}));
	}
}
