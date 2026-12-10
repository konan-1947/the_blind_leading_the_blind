/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createDecorator } from '../../../../instantiation/common/instantiation.js';
import { IClaudeUiHost } from './claudeUiHost.js';

export const INotificationService = createDecorator<INotificationService>('claudeUi.notificationService');

/** Notifications of the window; the promise resolves with the button picked (undefined when dismissed). */
export interface INotificationService {
	readonly _serviceBrand: undefined;
	showInformation(message: string, ...items: string[]): Promise<string | undefined>;
	showWarning(message: string, ...items: string[]): Promise<string | undefined>;
	showError(message: string, ...items: string[]): Promise<string | undefined>;
}

export class NotificationService implements INotificationService {
	declare readonly _serviceBrand: undefined;

	constructor(@IClaudeUiHost private readonly host: IClaudeUiHost) { }

	showInformation(message: string, ...items: string[]): Promise<string | undefined> {
		return this.host.ui('showMessage', 'info', message, items);
	}

	showWarning(message: string, ...items: string[]): Promise<string | undefined> {
		return this.host.ui('showMessage', 'warning', message, items);
	}

	showError(message: string, ...items: string[]): Promise<string | undefined> {
		return this.host.ui('showMessage', 'error', message, items);
	}
}
