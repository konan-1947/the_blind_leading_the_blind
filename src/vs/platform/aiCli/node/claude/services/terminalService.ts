/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createDecorator } from '../../../../instantiation/common/instantiation.js';
import { IClaudeUiHost } from './claudeUiHost.js';

export const ITerminalService = createDecorator<ITerminalService>('claudeUi.terminalService');

export interface IClaudeUiTerminalOptions {
	readonly name?: string;
	readonly cwd?: string;
	readonly env?: Record<string, string>;
	/** Command line typed into the new terminal. */
	readonly text?: string;
}

/** Terminals of the window (core terminal service, through the renderer). */
export interface ITerminalService {
	readonly _serviceBrand: undefined;
	/** Opens a terminal and runs `text` in it, if given. */
	runInTerminal(options: IClaudeUiTerminalOptions): Promise<void>;
}

export class TerminalService implements ITerminalService {
	declare readonly _serviceBrand: undefined;

	constructor(@IClaudeUiHost private readonly host: IClaudeUiHost) { }

	runInTerminal(options: IClaudeUiTerminalOptions): Promise<void> {
		return this.host.ui('runInTerminal', options);
	}
}
