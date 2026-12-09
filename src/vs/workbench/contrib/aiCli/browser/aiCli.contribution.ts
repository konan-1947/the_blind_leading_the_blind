/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../base/common/lifecycle.js';
import { localize } from '../../../../nls.js';
import { isBuiltInFeatureExtension } from '../../../../platform/extensionManagement/common/extensionManagementUtil.js';
import { ExtensionType, IExtension } from '../../../../platform/extensions/common/extensions.js';
import { INotificationService, Severity } from '../../../../platform/notification/common/notification.js';
import { IProductService } from '../../../../platform/product/common/productService.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../common/contributions.js';
import { EnablementState, IWorkbenchExtensionEnablementService, IWorkbenchExtensionManagementService } from '../../../services/extensionManagement/common/extensionManagement.js';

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
