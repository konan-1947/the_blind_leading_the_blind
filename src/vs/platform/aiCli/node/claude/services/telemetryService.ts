/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Telemetry Service
 */

import { createDecorator } from '../../../../instantiation/common/instantiation.js';

export const ITelemetryService = createDecorator<ITelemetryService>('claudeUi.telemetryService');

export interface ITelemetryService {
	readonly _serviceBrand: undefined;
	logEvent(eventName: string, data?: Record<string, any>): void;
	logError(error: Error, data?: Record<string, any>): void;
}

export class NullTelemetryService implements ITelemetryService {
	readonly _serviceBrand: undefined;
	logEvent(): void { }
	logError(): void { }
}
