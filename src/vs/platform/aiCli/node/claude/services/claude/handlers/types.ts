/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Handler type definitions
 *
 * All handlers follow one signature, which simplifies routing and reuse
 */

import { ILogService } from '../../logService.js';
import { IConfigurationService } from '../../configurationService.js';
import { IWorkspaceService } from '../../workspaceService.js';
import { IFileSystemService } from '../../fileSystemService.js';
import { INotificationService } from '../../notificationService.js';
import { ITerminalService } from '../../terminalService.js';
import { IClaudeUiHost } from '../../claudeUiHost.js';
import { IClaudeSessionService } from '../ClaudeSessionService.js';
import { IClaudeSdkService } from '../ClaudeSdkService.js';
import { IClaudeAgentService } from '../ClaudeAgentService.js';
import { IWebViewService } from '../../webViewService.js';

/**
 * Handler context
 * Holds every required service interface; do not use native VS Code APIs directly
 */
export interface HandlerContext {
	logService: ILogService;
	configService: IConfigurationService;
	workspaceService: IWorkspaceService;
	fileSystemService: IFileSystemService;
	notificationService: INotificationService;
	terminalService: ITerminalService;
	/** The window: its UI (`host.ui(...)`), state and settings. */
	host: IClaudeUiHost;
	sessionService: IClaudeSessionService;
	sdkService: IClaudeSdkService;
	agentService: IClaudeAgentService;
	webViewService: IWebViewService;
}

/**
 * Handler function type
 */
export type HandlerFunction<TRequest = any, TResponse = any> = (
	request: TRequest,
	context: HandlerContext,
	signal?: AbortSignal
) => Promise<TResponse>;
