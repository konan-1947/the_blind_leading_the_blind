/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI, UriComponents } from '../../../../../base/common/uri.js';
import { CommandsRegistry } from '../../../../../platform/commands/common/commands.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { SessionKey } from '../../common/attributionLedger.js';
import { IAiCliWorkspaceWatcher } from '../watcher/aiCliWorkspaceWatcher.js';
import { IAiCliDiffService } from './aiCliDiffService.js';

/**
 * Internal commands the AI CLI host calls in the window (`renderer.request`): a known writer
 * (a Claude chat's tools, OMP) is about to change a file, or changed one.
 */

type UriArg = string | UriComponents;

function toUri(value: UriArg): URI {
	return typeof value === 'string' ? (value.includes('://') ? URI.parse(value) : URI.file(value)) : URI.revive(value);
}

function command<A extends unknown[]>(id: string, handler: (accessor: ServicesAccessor, ...args: A) => unknown): void {
	CommandsRegistry.registerCommand(id, handler as (accessor: ServicesAccessor, ...args: unknown[]) => unknown);
}

export function registerAiCliBridgeCommands(): void {

	/**
	 * A known writer (PreToolUse hook, OMP, runner) is about to write a file, or
	 * just did (`alreadyWritten`, OMP does not wait): the watcher's baseline is
	 * the content before; without one the file is read, unless it is already written.
	 */
	command('_aiCli.snapshotBefore', async (accessor, uri: UriArg, key?: SessionKey, alreadyWritten?: boolean) => {
		const diffService = accessor.get(IAiCliDiffService);
		const watcher = accessor.get(IAiCliWorkspaceWatcher);
		const file = toUri(uri);
		if (key !== undefined) {
			diffService.recordWrite(file, key);
		}
		// Written already: its baseline, open editor or git index has the content before. Not yet: the disk has it.
		const content = alreadyWritten ? await watcher.baselineBeforeWrite(file) : watcher.baselineOf(file);
		if (alreadyWritten && content === undefined) {
			return;
		}
		await diffService.snapshotBefore(file, content, c => watcher.isTrackedContent(c));
	});

	command('_aiCli.notifyContentChanged', (accessor, uri: UriArg) => {
		accessor.get(IAiCliDiffService).notifyContentChanged(toUri(uri));
	});
}
