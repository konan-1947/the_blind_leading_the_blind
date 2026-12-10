/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '../../../base/common/event.js';
import { Disposable } from '../../../base/common/lifecycle.js';
import { IProcessEnvironment } from '../../../base/common/platform.js';
import { LogLevel } from '../../log/common/log.js';
import { homedir } from 'os';
import { FileAccess } from '../../../base/common/network.js';
import { dirname, join } from '../../../base/common/path.js';
import { IAiCliCommittedFile, IAiCliHost, IAiCliHostLogMessage, IAiCliHostPong, IClaudeCliLocation } from '../common/aiCliHost.js';
import { locateClaudeCli } from './claudeCliLocator.js';
import { IAiCliRendererResponse, RendererRequests } from '../common/rendererRequests.js';
import { readCommit } from './gitCommitReader.js';

export class AiCliHost extends Disposable implements IAiCliHost {

	private readonly _onLog = this._register(new Emitter<IAiCliHostLogMessage>());
	readonly onLog = this._onLog.event;

	protected readonly renderer = this._register(new RendererRequests());
	readonly onRendererRequest = this.renderer.onRequest;

	/** Environment for the CLIs the host runs: its own until the renderer sends the user's shell env. */
	private env: IProcessEnvironment = { ...process.env };

	protected log(level: LogLevel, message: string): void {
		this._onLog.fire({ level, message });
	}

	async setEnvironment(env: IProcessEnvironment): Promise<void> {
		this.env = { ...process.env, ...env };
		// The Claude UI backend and the CLIs it runs read process.env (PATH, CLAUDE_CONFIG_DIR, ...)
		Object.assign(process.env, env);
		this.log(LogLevel.Info, `environment set, PATH=${this.env.PATH ?? ''}`);
	}

	async ping(): Promise<IAiCliHostPong> {
		return { pid: process.pid, path: this.env.PATH };
	}

	readCommit(folder: string, sha: string, only: readonly string[]): Promise<IAiCliCommittedFile[]> {
		return readCommit(this.env, folder, sha, only);
	}

	async locateClaudeCli(configured: string): Promise<IClaudeCliLocation | undefined> {
		// The app's node_modules: out/ sits next to it, in a checkout and in a package.
		const nodeModules = join(dirname(FileAccess.asFileUri('').fsPath), 'node_modules');
		return locateClaudeCli({ configured, env: this.env, home: homedir(), nodeModules });
	}

	async respondToRenderer(response: IAiCliRendererResponse): Promise<void> {
		this.renderer.respond(response);
	}

	async measureRendererRoundTrip(count: number): Promise<number> {
		const runs = Math.max(1, Math.min(count, 100));
		const start = performance.now();
		for (let i = 0; i < runs; i++) {
			await this.renderer.request('_aiCli.agentModeActive', [], 5000);
		}
		return (performance.now() - start) / runs;
	}
}
