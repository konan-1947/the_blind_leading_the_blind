/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '../../../../base/common/event.js';
import { Disposable, DisposableStore, MutableDisposable } from '../../../../base/common/lifecycle.js';
import { ProxyChannel } from '../../../../base/parts/ipc/common/ipc.js';
import { localize } from '../../../../nls.js';
import { AI_CLI_HOST_CHANNEL, AI_CLI_HOST_MODULE, CLAUDE_UI_SETTINGS, IAiCliClaudeUiState, IAiCliHost, IAiCliHostPong } from '../../../../platform/aiCli/common/aiCliHost.js';
import { IAiCliRendererRequest, IAiCliRendererResponse } from '../../../../platform/aiCli/common/rendererRequests.js';
import { ICommandService } from '../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IWorkspaceContextService } from '../../../../platform/workspace/common/workspace.js';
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

	private readonly _onDidStart = this._register(new Emitter<IAiCliHost>());
	readonly onDidStart = this._onDidStart.event;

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
		@ICommandService private readonly commandService: ICommandService,
		@IWorkspaceContextService private readonly workspaceContextService: IWorkspaceContextService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
	) {
		super();
		this.logger = this._register(loggerService.createLogger('aiCliHost', { name: localize('aiCliHost.log', "AI CLI Host") }));
		// The Claude chat backend in the host reads the workspace folders and a few settings
		this._register(this.workspaceContextService.onDidChangeWorkspaceFolders(() => this.sendClaudeUiState()));
		this._register(this.configurationService.onDidChangeConfiguration(e => {
			if (CLAUDE_UI_SETTINGS.some(key => e.affectsConfiguration(key))) {
				this.sendClaudeUiState();
			}
		}));
	}

	private claudeUiState(): IAiCliClaudeUiState {
		const settings: Record<string, unknown> = {};
		for (const key of CLAUDE_UI_SETTINGS) {
			settings[key] = this.configurationService.getValue(key);
		}
		const workspaceFolders = this.workspaceContextService.getWorkspace().folders
			.filter(folder => folder.uri.scheme === 'file')
			.map(folder => ({ name: folder.name, path: folder.uri.fsPath, index: folder.index }));
		return { workspaceFolders, settings };
	}

	/** Only to a running host: a new one gets the state when it starts. */
	private sendClaudeUiState(): void {
		this.current?.then(host => host.setClaudeUiState(this.claudeUiState())).catch(error => this.logger.error(error));
	}

	get started(): boolean {
		return !!this.current;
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
		const logs = new DisposableStore();
		logs.add(host.onLog(({ level, message }) => this.write(level, message)));
		logs.add(host.onRendererRequest(request => this.answer(host, request)));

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
		await host.setClaudeUiState(this.claudeUiState());
		this.logger.info(`host process started`);
		// After `current` resolves: listeners calling `host()` get this one
		queueMicrotask(() => {
			if (this.worker.value === worker) {
				this._onDidStart.fire(host);
			}
		});
		return host;
	}

	/** A host → renderer call: runs the `_aiCli.*` command it names (nothing else may be called). */
	private async answer(host: IAiCliHost, request: IAiCliRendererRequest): Promise<void> {
		let response: IAiCliRendererResponse;
		try {
			if (!request.method.startsWith('_aiCli.')) {
				throw new Error(`Not an AI CLI command: ${request.method}`);
			}
			response = { id: request.id, result: await this.commandService.executeCommand(request.method, ...request.args) };
		} catch (error) {
			response = { id: request.id, error: error instanceof Error ? error.message : String(error) };
		}
		host.respondToRenderer(response).catch(() => { /* host gone */ });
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
