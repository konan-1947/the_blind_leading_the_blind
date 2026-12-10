/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '../../../base/common/event.js';
import { IProcessEnvironment } from '../../../base/common/platform.js';
import { LogLevel } from '../../log/common/log.js';
import { IAiCliRendererRequest, IAiCliRendererResponse } from './rendererRequests.js';

/** Module the AI CLI host process runs (a utility process per window). */
export const AI_CLI_HOST_MODULE = 'vs/platform/aiCli/node/aiCliHostMain';

/** IPC channel the host serves `IAiCliHost` on. */
export const AI_CLI_HOST_CHANNEL = 'aiCliHost';

export interface IAiCliHostLogMessage {
	readonly level: LogLevel;
	readonly message: string;
}

export interface IAiCliHostPong {
	readonly pid: number;
	/** PATH the host runs CLIs (claude, omp, git) with: the user's shell PATH once `setEnvironment` ran. */
	readonly path: string | undefined;
}

/** Where the Claude Code CLI was found: the setting, PATH, a well-known install location, or the SDK's own binary. */
export interface IClaudeCliLocation {
	readonly path: string;
	readonly source: 'setting' | 'path' | 'known-location' | 'bundled';
}

/** A pending file a commit changed: its content at that commit, null when the commit deleted it. */
export interface IAiCliCommittedFile {
	readonly path: string;
	readonly content: string | null;
}

/**
 * The AI CLI host: a Node process for what needs Node (spawning CLIs, git, `~/.claude`, `/proc`).
 * Every method must be callable over IPC (`ProxyChannel`): arguments and results are plain data.
 */
export interface IAiCliHost {
	/** Log lines of the host, written by the renderer to the "AI CLI Host" output. */
	readonly onLog: Event<IAiCliHostLogMessage>;

	/**
	 * Calls from the host to the renderer: the renderer runs the `_aiCli.*` command `method` with
	 * `args` and answers with `respondToRenderer`.
	 */
	readonly onRendererRequest: Event<IAiCliRendererRequest>;

	respondToRenderer(response: IAiCliRendererResponse): Promise<void>;

	/** Average ms of `count` host → renderer → host round trips (Task 7.4 budget: < 20 ms). */
	measureRendererRoundTrip(count: number): Promise<number>;

	/**
	 * The environment to run CLIs with: the user's resolved shell environment, so `claude`, `omp`
	 * and `git` are found on PATH also when the app starts from a GUI launcher.
	 */
	setEnvironment(env: IProcessEnvironment): Promise<void>;

	ping(): Promise<IAiCliHostPong>;

	/**
	 * The files of `only` (absolute paths) that commit `sha` changed, in the repository holding
	 * `folder`, with their content at that commit. Rejects when git fails.
	 */
	readCommit(folder: string, sha: string, only: readonly string[]): Promise<IAiCliCommittedFile[]>;

	/** The Claude Code CLI to run; `configured` is the `aiCli.claude.cliPath` setting. */
	locateClaudeCli(configured: string): Promise<IClaudeCliLocation | undefined>;
}
