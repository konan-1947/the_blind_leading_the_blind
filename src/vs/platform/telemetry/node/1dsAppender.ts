/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IRequestService } from '../../request/common/request.js';
import { ITelemetryAppender } from '../common/telemetryUtils.js';

/**
 * The 1DS / OneCollector telemetry client is removed from this build. This inert class only keeps
 * the constructor shape so remaining callers (the agent host) compile; it never sends anything.
 */
export class OneDataSystemAppender implements ITelemetryAppender {

	constructor(
		_requestService: IRequestService | undefined,
		_isInternalTelemetry: boolean,
		_eventPrefix: string,
		_defaultData: { [key: string]: unknown } | null,
		_iKeyOrClientFactory: string | (() => unknown),
	) { }

	log(_eventName: string, _data?: unknown): void {
		// noop
	}

	flush(): Promise<void> {
		return Promise.resolve(undefined);
	}
}
