/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '../../../../../base/common/event.js';
import { IProcessEnvironment } from '../../../../../base/common/platform.js';
import { createDecorator } from '../../../../instantiation/common/instantiation.js';

export const IClaudeUiHost = createDecorator<IClaudeUiHost>('claudeUi.host');

export interface IClaudeUiWorkspaceFolder {
	readonly name: string;
	/** Absolute file system path. */
	readonly path: string;
	readonly index: number;
}

export const enum ClaudeUiLogLevel {
	Trace = 0,
	Debug = 1,
	Info = 2,
	Warning = 3,
	Error = 4,
}

/**
 * What the Claude UI backend needs from the window it runs for, given by the AI CLI host:
 * calls into the window's UI (the `_aiCli.ui.*` commands), the host's log, and window state the
 * renderer pushes down (workspace folders, a few settings).
 */
export interface IClaudeUiHost {
	readonly _serviceBrand: undefined;

	/** Runs the renderer command `_aiCli.ui.<method>` (open a file, a dialog, a message, ...). */
	ui<T>(method: string, ...args: unknown[]): Promise<T>;

	log(level: ClaudeUiLogLevel, message: string): void;

	/** The user's shell environment (PATH with claude, git, ...). */
	readonly env: IProcessEnvironment;

	readonly workspaceFolders: readonly IClaudeUiWorkspaceFolder[];
	readonly onDidChangeWorkspaceFolders: Event<void>;

	/** A setting of the window (only those the renderer sends, see `CLAUDE_UI_SETTINGS`). */
	getSetting<T>(key: string): T | undefined;

	/** The app's `out/` folder as a path, for resources shipped with it. */
	readonly appOut: string;
}

/** Settings the renderer sends to the host for the Claude UI backend. */
export const CLAUDE_UI_SETTINGS = ['aiCli.claude.cliPath', 'aiCli.claude.allowBypassPermissions', 'search.exclude', 'files.exclude', 'search.useIgnoreFiles', 'search.useGlobalIgnoreFiles', 'search.useParentIgnoreFiles'];
