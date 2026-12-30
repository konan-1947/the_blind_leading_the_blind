/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { Dimension } from '../../../base/browser/dom.js';
import { mock } from '../../../base/test/common/mock.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../base/test/common/utils.js';
import { Extensions, IConfigurationRegistry } from '../../../platform/configuration/common/configurationRegistry.js';
import { TestConfigurationService } from '../../../platform/configuration/test/common/testConfigurationService.js';
import { Registry } from '../../../platform/registry/common/platform.js';
import { StorageScope, StorageTarget } from '../../../platform/storage/common/storage.js';
import { LayoutStateKeys, LayoutStateModel } from '../../browser/layout.js';
import '../../browser/workbench.contribution.js';
import { IBrowserWorkbenchEnvironmentService } from '../../services/environment/browser/environmentService.js';
import { TestContextService, TestStorageService } from '../common/workbenchTestServices.js';

suite('Workbench layout state', () => {

	const store = ensureNoDisposablesAreLeakedInTestSuite();

	function isStatusBarHidden(visibleSetting: boolean, storedHidden: boolean): boolean {
		const storageService = store.add(new TestStorageService());
		storageService.store('workbench.statusBar.hidden', storedHidden, StorageScope.WORKSPACE, StorageTarget.MACHINE);

		const model = store.add(new LayoutStateModel(
			storageService,
			new TestConfigurationService({ workbench: { statusBar: { visible: visibleSetting } } }),
			new TestContextService(),
			new class extends mock<IBrowserWorkbenchEnvironmentService>() { }
		));
		model.load({ mainContainerDimension: new Dimension(1200, 800), resetLayout: false });

		return model.getRuntimeValue(LayoutStateKeys.STATUSBAR_HIDDEN);
	}

	test('status bar is hidden by default, also in workspaces that stored it as visible', () => {
		const defaultVisible = Registry.as<IConfigurationRegistry>(Extensions.Configuration).getConfigurationProperties()['workbench.statusBar.visible'].default;

		assert.deepStrictEqual({
			defaultVisible,
			storedAsVisible: isStatusBarHidden(defaultVisible, false),
			explicitlyEnabled: isStatusBarHidden(true, true),
		}, {
			defaultVisible: false,
			storedAsVisible: true,
			explicitlyEnabled: false,
		});
	});
});
