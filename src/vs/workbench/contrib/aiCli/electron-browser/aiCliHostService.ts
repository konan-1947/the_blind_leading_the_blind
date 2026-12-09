/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '../../../../base/common/event.js';
import { Disposable, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { ProxyChannel } from '../../../../base/parts/ipc/common/ipc.js';
import { localize } from '../../../../nls.js';
import { AI_CLI_HOST_CHANNEL, AI_CLI_HOST_MODULE, IAiCliHost, IAiCliHostPong } from '../../../../platform/aiCli/common/aiCliHost.js';
import { ILogger, ILoggerService, LogLevel } from '../../../../platform/log/common/log.js';
import { INotificationService, Severity } from '../../../../platform/notification/common/notification.js';
import { IShellEnvironmentService } from '../../../services/environment/electron-browser/shellEnvironmentService.js';
import { IUtilityProcessWorkerWorkbenchService } from '../../../services/utilityProcess/electron-browser/utilityProcessWorkerWorkbenchService.js';
import { IAiCliHostService } from '../common/aiCliHostService.js';
import { RestartBudget } from '../common/restartBudget.js';

export class AiCliHostService extends Disposable implements IAiCliHostService {

	declare readonly _serviceBrand: undefined;

	private readonly _onDidRestart = this._register(new Emitter<void>());
	readonly onDidRestart = this._onDidRestart.event;

	private readonly logger: ILogger;
	private readonly worker = this._register(new MutableDisposable());
	private current: Promise<IAiCliHost> | undefined;
	private readonly restarts = new RestartBudget(5, 60_000);
	private gaveUp = false;

	constructor(
		@IUtilityProcessWorkerWorkbenchService private readonly utilityProcessWorkerService: IUtilityProcessWorkerWorkbenchService,
		@IShellEnvironmentService private readonly shellEnvironmentService: IShellEnvironmentService,
		@INotificationService private readonly notificationService: INotificationService,
		@ILoggerService loggerService: ILoggerService,
	) {
		super();
		this.logger = this._register(loggerService.createLogger('aiCliHost', { name: localize('aiCliHost.log', "AI CLI Host") }));
	}

	host(): Promise<IAiCliHost> {
		if (this.gaveUp) {
			return Promise.reject(new Error('The AI CLI host crashed too often and was not restarted.'));
		}
		this.current ??= this.start();
		return this.current;
	}

	async ping(): Promise<IAiCliHostPong> {
		return (await this.host()).ping();
	}

	private async start(): Promise<IAiCliHost> {
		const worker = await this.utilityProcessWorkerService.createWorker({
			moduleId: AI_CLI_HOST_MODULE,
			type: 'aiCliHost',
			name: 'ai-cli-host',
		});
		this.worker.value = worker;
		const host = ProxyChannel.toService<IAiCliHost>(worker.client.getChannel(AI_CLI_HOST_CHANNEL));
		const logs = host.onLog(({ level, message }) => this.write(level, message));

		worker.onDidTerminate.then(({ reason }) => {
			logs.dispose();
			if (this.worker.value !== worker || this._store.isDisposed) {
				return; // replaced, or the window is closing
			}
			this.worker.clear();
			this.current = undefined;
			this.logger.error(`host process exited (code ${reason?.code}, signal ${reason?.signal})`);
			if (!this.restarts.take(Date.now())) {
				this.gaveUp = true;
				this.notificationService.notify({
					severity: Severity.Error,
					message: localize('aiCliHost.gaveUp', "The AI CLI host process crashed repeatedly and was not restarted. Reload the window to try again."),
				});
				return;
			}
			this.logger.info('restarting host process');
			this.host().then(() => this._onDidRestart.fire(), error => this.logger.error(error));
		});

		await host.setEnvironment(await this.shellEnvironmentService.getShellEnv());
		this.logger.info(`host process started`);
		return host;
	}

	private write(level: LogLevel, message: string): void {
		switch (level) {
			case LogLevel.Error: this.logger.error(message); break;
			case LogLevel.Warning: this.logger.warn(message); break;
			case LogLevel.Debug: this.logger.debug(message); break;
			case LogLevel.Trace: this.logger.trace(message); break;
			default: this.logger.info(message);
		}
	}
}
