/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getMachineId, getSqmMachineId, getDevDeviceId } from '../../../base/node/id.js';
import { ILogService } from '../../log/common/log.js';
import { IStateReadService } from '../../state/node/state.js';

// Machine identifiers are removed from this build. Values cached in state by earlier (upstream)
// runs are deliberately ignored so a real identifier is never reused; see `base/node/id.ts`.

export async function resolveMachineId(_stateService: IStateReadService, logService: ILogService): Promise<string> {
	return getMachineId(logService.error.bind(logService));
}

export async function resolveSqmId(_stateService: IStateReadService, logService: ILogService): Promise<string> {
	return getSqmMachineId(logService.error.bind(logService));
}

export async function resolveDevDeviceId(_stateService: IStateReadService, logService: ILogService): Promise<string> {
	return getDevDeviceId(logService.error.bind(logService));
}
