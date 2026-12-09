/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '../../../base/common/event.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { IProcessEnvironment } from '../../../base/common/platform.js';
import { LogLevel } from '../../log/common/log.js';
import { IAiCliHost, IAiCliHostLogMessage, IAiCliHostPong } from '../common/aiCliHost.js';

export class AiCliHost extends Disposable implements IAiCliHost {

	private readonly _onLog = this._register(new Emitter<IAiCliHostLogMessage>());
	readonly onLog = this._onLog.event;

	/** Environment for the CLIs the host runs: its own until the renderer sends the user's shell env. */
	private env: IProcessEnvironment = { ...process.env };

	protected log(level: LogLevel, message: string): void {
		this._onLog.fire({ level, message });
	}

	async setEnvironment(env: IProcessEnvironment): Promise<void> {
		this.env = { ...process.env, ...env };
		this.log(LogLevel.Info, `environment set, PATH=${this.env.PATH ?? ''}`);
	}

	async ping(): Promise<IAiCliHostPong> {
		return { pid: process.pid, path: this.env.PATH };
	}
}
