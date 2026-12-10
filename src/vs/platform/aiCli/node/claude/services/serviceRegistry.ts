/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * The Claude chat backend's services, wired in one instantiation service that lives in the
 * AI CLI host. Everything that needs the renderer (dialogs, editors, terminals, settings)
 * goes through `IClaudeUiHost`.
 */

import { SyncDescriptor } from '../../../../instantiation/common/descriptors.js';
import { IInstantiationService } from '../../../../instantiation/common/instantiation.js';
import { InstantiationService } from '../../../../instantiation/common/instantiationService.js';
import { ServiceCollection } from '../../../../instantiation/common/serviceCollection.js';
import { IClaudeUiHost } from './claudeUiHost.js';
import { ILogService, LogService } from './logService.js';
import { IConfigurationService, ConfigurationService } from './configurationService.js';
import { IFileSystemService, FileSystemService } from './fileSystemService.js';
import { IWorkspaceService, WorkspaceService } from './workspaceService.js';
import { ITerminalService, TerminalService } from './terminalService.js';
import { ITelemetryService, NullTelemetryService } from './telemetryService.js';
import { INotificationService, NotificationService } from './notificationService.js';
import { IDialogService, DialogService } from './dialogService.js';
import { IWebViewService, WebViewService } from './webViewService.js';
import { IClaudeSdkService, ClaudeSdkService } from './claude/ClaudeSdkService.js';
import { IClaudeSessionService, ClaudeSessionService } from './claude/ClaudeSessionService.js';
import { IClaudeAgentService, ClaudeAgentService } from './claude/ClaudeAgentService.js';

export function createClaudeUiServices(host: IClaudeUiHost): IInstantiationService {
	const services = new ServiceCollection();
	services.set(IClaudeUiHost, host);
	services.set(ILogService, new SyncDescriptor(LogService));
	services.set(IConfigurationService, new SyncDescriptor(ConfigurationService));
	services.set(IFileSystemService, new SyncDescriptor(FileSystemService));
	services.set(IWorkspaceService, new SyncDescriptor(WorkspaceService));
	services.set(ITerminalService, new SyncDescriptor(TerminalService));
	// No telemetry is sent from the chat backend
	services.set(ITelemetryService, new SyncDescriptor(NullTelemetryService));
	services.set(INotificationService, new SyncDescriptor(NotificationService));
	services.set(IDialogService, new SyncDescriptor(DialogService));
	services.set(IWebViewService, new SyncDescriptor(WebViewService));
	services.set(IClaudeSdkService, new SyncDescriptor(ClaudeSdkService));
	services.set(IClaudeSessionService, new SyncDescriptor(ClaudeSessionService));
	services.set(IClaudeAgentService, new SyncDescriptor(ClaudeAgentService));
	return new InstantiationService(services, true);
}
