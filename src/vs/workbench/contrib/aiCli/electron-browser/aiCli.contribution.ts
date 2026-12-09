/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize, localize2 } from '../../../../nls.js';
import { Categories } from '../../../../platform/action/common/actionCommonCategories.js';
import { Action2, registerAction2 } from '../../../../platform/actions/common/actions.js';
import { CommandsRegistry } from '../../../../platform/commands/common/commands.js';
import { InstantiationType, registerSingleton } from '../../../../platform/instantiation/common/extensions.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { INotificationService } from '../../../../platform/notification/common/notification.js';
import { AI_CLI_HOST_READ_COMMIT, IAiCliHostService } from '../common/aiCliHostService.js';
import { AiCliHostService } from './aiCliHostService.js';

registerSingleton(IAiCliHostService, AiCliHostService, InstantiationType.Delayed);

/** Internal: the host's pid and PATH (checks that the host answers). */
CommandsRegistry.registerCommand('_aiCli.pingHost', accessor => accessor.get(IAiCliHostService).ping());

/** Internal: what a commit changed in these pending files (see IAiCliHost.readCommit); used by the git HEAD watcher. */
CommandsRegistry.registerCommand(AI_CLI_HOST_READ_COMMIT, async (accessor, folder: string, sha: string, only: readonly string[]) => {
	return (await accessor.get(IAiCliHostService).host()).readCommit(folder, sha, only);
});

registerAction2(class PingAiCliHostAction extends Action2 {
	constructor() {
		super({
			id: 'aiCli.pingHost',
			title: localize2('aiCli.pingHost', "Check AI CLI Host Process"),
			category: Categories.Developer,
			f1: true,
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const notificationService = accessor.get(INotificationService);
		try {
			const pong = await accessor.get(IAiCliHostService).ping();
			notificationService.info(localize('aiCli.pingHost.ok', "AI CLI host is running (pid {0}).", pong.pid));
		} catch (error) {
			notificationService.error(localize('aiCli.pingHost.failed', "AI CLI host is not running: {0}", error instanceof Error ? error.message : String(error)));
		}
	}
});
