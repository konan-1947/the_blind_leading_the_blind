/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '../../../../base/common/event.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { IAiCliHost, IAiCliHostPong } from '../../../../platform/aiCli/common/aiCliHost.js';

/** Command `(folder, sha, only: string[]) => IAiCliCommittedFile[]`, registered only where the host runs (desktop). */
export const AI_CLI_HOST_READ_COMMIT = '_aiCli.host.readCommit';
/** Command `(folder) => IAiCliGitStatus | undefined`, registered only where the host runs (desktop): see IAiCliHost.gitStatus. */
export const AI_CLI_HOST_GIT_STATUS = '_aiCli.host.gitStatus';
/** Command `(files: string[]) => (string | null)[]`, registered only where the host runs (desktop): see IAiCliHost.readGitIndex. */
export const AI_CLI_HOST_READ_GIT_INDEX = '_aiCli.host.readGitIndex';

export const IAiCliHostService = createDecorator<IAiCliHostService>('aiCliHostService');

/**
 * The window's AI CLI host process (desktop only): started on first use (never at startup by
 * itself), restarted when it dies (at most 5 times a minute).
 */
export interface IAiCliHostService {
	readonly _serviceBrand: undefined;

	/** A new host process took over: state kept in the old one is gone. */
	readonly onDidRestart: Event<void>;

	/**
	 * A host process is up: the first one, or one that replaced a crashed one. Listen to it
	 * (and check `started`) instead of calling `host()` to subscribe: that would start the
	 * process for a window that never uses AI.
	 */
	readonly onDidStart: Event<IAiCliHost>;

	/** Whether a host was asked for (it may still be starting): `onDidStart` fires once it is up. */
	readonly started: boolean;

	/** The running host, started if needed. Rejects when it could not start or crashes too often. */
	host(): Promise<IAiCliHost>;

	ping(): Promise<IAiCliHostPong>;
}
