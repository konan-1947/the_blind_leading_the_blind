/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createDecorator } from '../../../../instantiation/common/instantiation.js';
import { ClaudeUiLogLevel, IClaudeUiHost } from './claudeUiHost.js';

/** Claude chats log every message, and the CLI's own debug output (the window's log level does not reach this process) */
export const CLAUDE_VERBOSE_LOG_SETTING = 'aiCli.claude.verboseLog';

export const ILogService = createDecorator<ILogService>('claudeUi.logService');

export { ClaudeUiLogLevel as LogLevel };

export interface ILogService {
	readonly _serviceBrand: undefined;

	trace(message: string, ...args: unknown[]): void;
	debug(message: string, ...args: unknown[]): void;
	info(message: string, ...args: unknown[]): void;
	warn(message: string, ...args: unknown[]): void;
	error(message: string | Error, ...args: unknown[]): void;
	setLevel(level: ClaudeUiLogLevel): void;
	/** Whether debug and trace lines are wanted */
	isVerbose(): boolean;
}

function format(message: string, args: unknown[]): string {
	if (!args.length) {
		return message;
	}
	return [message, ...args.map(arg => {
		if (arg instanceof Error) {
			return arg.stack ?? arg.message;
		}
		if (typeof arg === 'string') {
			return arg;
		}
		try {
			return JSON.stringify(arg);
		} catch {
			return String(arg);
		}
	})].join(' ');
}

/** Claude UI log lines, written by the AI CLI host's log (the "AI CLI Host" output). */
export class LogService implements ILogService {
	declare readonly _serviceBrand: undefined;

	private level = ClaudeUiLogLevel.Info;

	constructor(@IClaudeUiHost private readonly host: IClaudeUiHost) { }

	setLevel(level: ClaudeUiLogLevel): void {
		this.level = level;
	}

	isVerbose(): boolean {
		return this.level < ClaudeUiLogLevel.Info || this.host.getSetting<boolean>(CLAUDE_VERBOSE_LOG_SETTING) === true;
	}

	private write(level: ClaudeUiLogLevel, message: string, args: unknown[]): void {
		if (this.level <= level) {
			this.host.log(level, format(message, args));
		} else if (this.isVerbose()) {
			// As info: the output shows no lower level unless it is told to as well
			this.host.log(ClaudeUiLogLevel.Info, format(message, args));
		}
	}

	trace(message: string, ...args: unknown[]): void { this.write(ClaudeUiLogLevel.Trace, message, args); }
	debug(message: string, ...args: unknown[]): void { this.write(ClaudeUiLogLevel.Debug, message, args); }
	info(message: string, ...args: unknown[]): void { this.write(ClaudeUiLogLevel.Info, message, args); }
	warn(message: string, ...args: unknown[]): void { this.write(ClaudeUiLogLevel.Warning, message, args); }

	error(message: string | Error, ...args: unknown[]): void {
		if (message instanceof Error) {
			this.write(ClaudeUiLogLevel.Error, message.stack ?? message.message, args);
		} else {
			this.write(ClaudeUiLogLevel.Error, message, args);
		}
	}
}
