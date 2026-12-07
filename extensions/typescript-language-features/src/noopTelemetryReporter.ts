/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

type TelemetryProperties = { readonly [key: string]: string | undefined };
type TelemetryMeasurements = { readonly [key: string]: number | undefined };

/**
 * Inert replacement for the reporter of `@vscode/extension-telemetry`.
 * Telemetry is removed from this build: every method is a no-op and nothing is ever sent.
 */
export default class TelemetryReporter {

	constructor(_key?: string) { }

	sendTelemetryEvent(_eventName: string, _properties?: TelemetryProperties, _measurements?: TelemetryMeasurements): void { }

	sendTelemetryErrorEvent(_eventName: string, _properties?: TelemetryProperties, _measurements?: TelemetryMeasurements): void { }

	dispose(): Promise<void> {
		return Promise.resolve();
	}
}
