/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '../../../../../base/common/event.js';
import { isEqualOrParent } from '../../../../../base/common/extpath.js';
import { isLinux } from '../../../../../base/common/platform.js';
import { createDecorator } from '../../../../instantiation/common/instantiation.js';
import { IClaudeUiHost, IClaudeUiWorkspaceFolder } from './claudeUiHost.js';

export const IWorkspaceService = createDecorator<IWorkspaceService>('claudeUi.workspaceService');

export interface IWorkspaceService {
	readonly _serviceBrand: undefined;
	getWorkspaceFolders(): readonly IClaudeUiWorkspaceFolder[];
	/** The workspace folder holding this path. */
	getWorkspaceFolder(path: string): IClaudeUiWorkspaceFolder | undefined;
	getDefaultWorkspaceFolder(): IClaudeUiWorkspaceFolder | undefined;
	readonly onDidChangeWorkspaceFolders: Event<void>;
}

export class WorkspaceService implements IWorkspaceService {
	declare readonly _serviceBrand: undefined;

	constructor(@IClaudeUiHost private readonly host: IClaudeUiHost) { }

	get onDidChangeWorkspaceFolders(): Event<void> {
		return this.host.onDidChangeWorkspaceFolders;
	}

	getWorkspaceFolders(): readonly IClaudeUiWorkspaceFolder[] {
		return this.host.workspaceFolders;
	}

	getWorkspaceFolder(path: string): IClaudeUiWorkspaceFolder | undefined {
		return this.host.workspaceFolders.find(folder => isEqualOrParent(path, folder.path, !isLinux));
	}

	getDefaultWorkspaceFolder(): IClaudeUiWorkspaceFolder | undefined {
		return this.host.workspaceFolders[0];
	}
}
