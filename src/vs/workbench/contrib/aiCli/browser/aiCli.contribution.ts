/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../base/common/lifecycle.js';
import { localize } from '../../../../nls.js';
import { registerAction2 } from '../../../../platform/actions/common/actions.js';
import { SyncDescriptor } from '../../../../platform/instantiation/common/descriptors.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { EditorPaneDescriptor, IEditorPaneRegistry } from '../../../browser/editor.js';
import { EditorExtensions, IEditorFactoryRegistry } from '../../../common/editor.js';
import { isBuiltInFeatureExtension } from '../../../../platform/extensionManagement/common/extensionManagementUtil.js';
import { ExtensionType, IExtension } from '../../../../platform/extensions/common/extensions.js';
import { INotificationService, Severity } from '../../../../platform/notification/common/notification.js';
import { IProductService } from '../../../../platform/product/common/productService.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { EnablementState, IWorkbenchExtensionEnablementService, IWorkbenchExtensionManagementService } from '../../../services/extensionManagement/common/extensionManagement.js';
import { AI_CLI_DIFF_EDITOR_ID, AI_CLI_DIFF_EDITOR_INPUT_ID } from '../common/aiCli.js';
import { registerAiCliConfiguration } from '../common/aiCliConfiguration.js';
import { AiCliBaselineProvider } from './diff/aiCliBaselineProvider.js';
import { AiCliBridgeNotifier, registerAiCliBridgeCommands } from './diff/aiCliBridge.js';
import { AiCliDiffEditor } from './diff/aiCliDiffEditor.js';
import { AiCliDiffEditorInput, AiCliDiffEditorInputSerializer } from './diff/aiCliDiffEditorInput.js';
import { AiCliDiffEditorService, IAiCliDiffEditorService } from './diff/aiCliDiffEditorService.js';
import { AiCliDiffService, IAiCliDiffService } from './diff/aiCliDiffService.js';
import { registerAiCliHunkActions } from './diff/aiCliHunkActions.js';
import { AiCliMultiDiffSource, ViewAllAiChangesAction } from './diff/aiCliMultiDiffSource.js';
import { AiCliSideEditorsStatusBarEntry, registerAgentModeActions } from './agentMode/agentModeActions.js';
import { AiCliAuxiliaryBarAutoHide } from './agentMode/auxiliaryBarAutoHide.js';
import { AiCliAgentModeService, IAiCliAgentModeService } from './agentMode/agentModeService.js';
import { AiCliWatchFileTabs, IAiCliWatchFileTabs, registerWatchFileTabActions } from './agentMode/watchFileTabs.js';
import { AiCliMermaidPreviewProvider, registerMermaidPreview } from './preview/aiCliMermaidPreview.js';
import { registerAiCliViews } from './views/aiCliViews.js';
import { AiCliWorkspaceWatcher, IAiCliWorkspaceWatcher } from './watcher/aiCliWorkspaceWatcher.js';

/**
 * Disables user-installed copies of extensions whose features are built into the app
 * (`product.json#builtInFeatureExtensions`, e.g. the Open VSX build of AI CLI Diff View),
 * so they do not run next to the built-in version.
 */
class BuiltInFeatureExtensionsContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.aiCli.builtInFeatureExtensions';

	constructor(
		@IWorkbenchExtensionManagementService private readonly extensionManagementService: IWorkbenchExtensionManagementService,
		@IWorkbenchExtensionEnablementService private readonly extensionEnablementService: IWorkbenchExtensionEnablementService,
		@INotificationService private readonly notificationService: INotificationService,
		@IProductService private readonly productService: IProductService,
	) {
		super();
		if (!this.productService.builtInFeatureExtensions?.length) {
			return;
		}
		this._register(this.extensionManagementService.onDidInstallExtensions(results => {
			this.disable(results.map(r => r.local).filter((e): e is NonNullable<typeof e> => !!e));
		}));
		this.extensionManagementService.getInstalled(ExtensionType.User).then(extensions => this.disable(extensions));
	}

	private async disable(extensions: readonly IExtension[]): Promise<void> {
		const toDisable = extensions.filter(e =>
			isBuiltInFeatureExtension(this.productService, e.identifier.id)
			&& this.extensionEnablementService.isEnabled(e)
			&& this.extensionEnablementService.canChangeEnablement(e));
		if (!toDisable.length) {
			return;
		}
		await this.extensionEnablementService.setEnablement(toDisable, EnablementState.DisabledGlobally);
		for (const extension of toDisable) {
			this.notificationService.notify({
				severity: Severity.Info,
				message: localize('builtInFeatureExtensionDisabled', "The extension '{0}' was disabled because its features are already built into {1}. You can uninstall it.", extension.manifest.displayName ?? extension.identifier.id, this.productService.nameLong),
			});
		}
	}
}

registerWorkbenchContribution2(BuiltInFeatureExtensionsContribution.ID, BuiltInFeatureExtensionsContribution, WorkbenchPhase.Eventually);

// --- Settings

registerAiCliConfiguration();

// --- Pending state, watchers and native diff

registerSingleton(IAiCliDiffService, AiCliDiffService, InstantiationType.Delayed);
registerSingleton(IAiCliDiffEditorService, AiCliDiffEditorService, InstantiationType.Eager);
registerSingleton(IAiCliWorkspaceWatcher, AiCliWorkspaceWatcher, InstantiationType.Eager);
// Eager: it brings Agent mode back on startup when the window closed with it on.
registerSingleton(IAiCliAgentModeService, AiCliAgentModeService, InstantiationType.Eager);
registerSingleton(IAiCliWatchFileTabs, AiCliWatchFileTabs, InstantiationType.Eager);

Registry.as<IEditorPaneRegistry>(EditorExtensions.EditorPane).registerEditorPane(
	EditorPaneDescriptor.create(AiCliDiffEditor, AI_CLI_DIFF_EDITOR_ID, localize('aiCliDiffEditor', "AI Changes Editor")),
	[new SyncDescriptor(AiCliDiffEditorInput)]
);
Registry.as<IEditorFactoryRegistry>(EditorExtensions.EditorFactory).registerEditorSerializer(AI_CLI_DIFF_EDITOR_INPUT_ID, AiCliDiffEditorInputSerializer);

/**
 * Creates the diff editor service at startup (it routes pending files opened as
 * text and keeps `aiCli.hasPending` up to date) starts watching the workspace and restores Agent mode.
 */
class AiCliDiffEditorServiceStarter implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.diffEditorService';
	constructor(
		@IAiCliDiffEditorService _service: IAiCliDiffEditorService,
		@IAiCliWorkspaceWatcher _watcher: IAiCliWorkspaceWatcher,
		@IAiCliAgentModeService _agentMode: IAiCliAgentModeService,
		@IAiCliWatchFileTabs _watchTabs: IAiCliWatchFileTabs,
	) { }
}

registerWorkbenchContribution2(AiCliDiffEditorServiceStarter.ID, AiCliDiffEditorServiceStarter, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(AiCliBaselineProvider.ID, AiCliBaselineProvider, WorkbenchPhase.BlockStartup);
registerWorkbenchContribution2(AiCliMermaidPreviewProvider.ID, AiCliMermaidPreviewProvider, WorkbenchPhase.BlockStartup);
registerWorkbenchContribution2(AiCliMultiDiffSource.ID, AiCliMultiDiffSource, WorkbenchPhase.BlockStartup);
registerWorkbenchContribution2(AiCliBridgeNotifier.ID, AiCliBridgeNotifier, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(AiCliSideEditorsStatusBarEntry.ID, AiCliSideEditorsStatusBarEntry, WorkbenchPhase.AfterRestored);
registerWorkbenchContribution2(AiCliAuxiliaryBarAutoHide.ID, AiCliAuxiliaryBarAutoHide, WorkbenchPhase.AfterRestored);

registerAiCliBridgeCommands();
registerAiCliHunkActions();
registerAction2(ViewAllAiChangesAction);
registerAiCliViews();
registerAgentModeActions();
registerWatchFileTabActions();
registerMermaidPreview();
