/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './localHistoryCommands.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { IFileService } from '../../../../platform/files/common/files.js';
import { IWorkbenchContribution, WorkbenchPhase, registerWorkbenchContribution2 } from '../../../common/contributions.js';
import { LocalHistoryFileSystemProvider } from './localHistoryFileSystemProvider.js';

// Fork: there is no Timeline view, only the file system that shows local history entries in editors
class LocalHistoryFileSystemContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.localHistoryFileSystem';

	constructor(@IFileService fileService: IFileService) {
		super();

		this._register(fileService.registerProvider(LocalHistoryFileSystemProvider.SCHEMA, new LocalHistoryFileSystemProvider(fileService)));
	}
}

registerWorkbenchContribution2(LocalHistoryFileSystemContribution.ID, LocalHistoryFileSystemContribution, WorkbenchPhase.BlockRestore /* registrations only */);
