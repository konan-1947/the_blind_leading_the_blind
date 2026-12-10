/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { localize } from '../../../../../nls.js';
import { ConfigurationTarget, IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { ExtensionIdentifier } from '../../../../../platform/extensions/common/extensions.js';
import { INotificationService, Severity } from '../../../../../platform/notification/common/notification.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IExtensionService } from '../../../../services/extensions/common/extensions.js';
import { LEGACY_EXTENSION_ID } from '../../common/legacyTabs.js';
import { ILegacySetting, readLegacySettings } from '../../common/legacySettings.js';

/** Set once the offer was answered (or there was nothing to offer) in this profile */
const OFFERED_KEY = 'aiCli.legacySettingsOffered';

/**
 * Once the AI CLI Diff View extension is gone, offers once to keep the fonts and sizes the user
 * chose in it: its terminal panel's font as the terminal's, its Claude UI's look as the Claude
 * chats'. Settings the user already set are left alone.
 */
export class AiCliLegacySettingsImport extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.legacySettingsImport';

	constructor(
		@IExtensionService private readonly extensionService: IExtensionService,
		@IStorageService private readonly storageService: IStorageService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@INotificationService private readonly notificationService: INotificationService,
	) {
		super();
		void this.run();
	}

	private async run(): Promise<void> {
		if (this.storageService.getBoolean(OFFERED_KEY, StorageScope.PROFILE, false)) {
			return;
		}
		await this.extensionService.whenInstalledExtensionsRegistered();
		if (this.extensionService.extensions.some(extension => ExtensionIdentifier.equals(extension.identifier, LEGACY_EXTENSION_ID))) {
			return;
		}
		const settings = readLegacySettings(this.storageService.get(LEGACY_EXTENSION_ID, StorageScope.PROFILE))
			.filter(setting => this.configurationService.inspect(setting.key).userValue === undefined);
		if (!settings.length) {
			this.done();
			return;
		}
		const list = settings.map(setting => `${setting.key}: ${typeof setting.value === 'string' ? setting.value : String(setting.value)}`).join(', ');
		this.notificationService.prompt(
			Severity.Info,
			localize('aiCli.legacySettings', "Keep the fonts you chose in AI CLI Diff View? {0}", list),
			[
				{ label: localize('aiCli.legacySettingsApply', "Apply"), run: () => void this.apply(settings) },
				{ label: localize('aiCli.legacySettingsSkip', "Keep Current Fonts"), run: () => this.done() },
			],
			// Closed without an answer, it is offered again at the next start
			{ sticky: true },
		);
	}

	private async apply(settings: readonly ILegacySetting[]): Promise<void> {
		this.done();
		for (const setting of settings) {
			await this.configurationService.updateValue(setting.key, setting.value, ConfigurationTarget.USER);
		}
	}

	private done(): void {
		this.storageService.store(OFFERED_KEY, true, StorageScope.PROFILE, StorageTarget.USER);
	}
}
