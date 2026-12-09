/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DisposableStore } from '../../../base/common/lifecycle.js';
import { ProxyChannel } from '../../../base/parts/ipc/common/ipc.js';
import { Server as UtilityProcessServer } from '../../../base/parts/ipc/node/ipc.mp.js';
import { AI_CLI_HOST_CHANNEL } from '../common/aiCliHost.js';
import { AiCliHost } from './aiCliHost.js';

// Runs in a utility process the window starts (IUtilityProcessWorkerWorkbenchService), one per window.
const server = new UtilityProcessServer();
const disposables = new DisposableStore();
const host = disposables.add(new AiCliHost());
server.registerChannel(AI_CLI_HOST_CHANNEL, ProxyChannel.fromService(host, disposables));
