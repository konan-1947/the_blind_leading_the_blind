/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI, UriComponents } from '../../../../../base/common/uri.js';
import { CommandsRegistry } from '../../../../../platform/commands/common/commands.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { IAiCliDiffEditorService, IOpenAiCliDiffOptions } from './aiCliDiffEditorService.js';
import { IAiCliDiffModel } from './aiCliDiffModel.js';

/**
 * Internal commands the AI CLI Diff View extension calls while it still owns
 * the pending state: it mirrors its baselines here and opens / closes the
 * native diff editors through them. Removed when the state moves into core
 * (Checkpoint 5).
 */

function toUri(value: string | UriComponents): URI {
	return typeof value === 'string' ? URI.parse(value) : URI.revive(value);
}

interface IBaselineEntry {
	readonly uri: string | UriComponents;
	readonly content: string;
	readonly existedBefore: boolean;
}

export function registerAiCliBridgeCommands(): void {
	CommandsRegistry.registerCommand('_aiCli.setBaseline', (accessor: ServicesAccessor, uri: string | UriComponents, content: string, existedBefore: boolean) => {
		accessor.get(IAiCliDiffModel).set(toUri(uri), { content, existedBefore: existedBefore !== false });
	});

	CommandsRegistry.registerCommand('_aiCli.setBaselines', (accessor: ServicesAccessor, entries: readonly IBaselineEntry[]) => {
		const model = accessor.get(IAiCliDiffModel);
		for (const entry of entries ?? []) {
			model.set(toUri(entry.uri), { content: entry.content, existedBefore: entry.existedBefore !== false });
		}
	});

	CommandsRegistry.registerCommand('_aiCli.clearBaseline', (accessor: ServicesAccessor, uri: string | UriComponents) => {
		accessor.get(IAiCliDiffModel).delete(toUri(uri));
	});

	CommandsRegistry.registerCommand('_aiCli.clearAll', (accessor: ServicesAccessor) => {
		accessor.get(IAiCliDiffModel).clear();
	});

	CommandsRegistry.registerCommand('_aiCli.openDiff', (accessor: ServicesAccessor, uri: string | UriComponents, options?: IOpenAiCliDiffOptions) => {
		return accessor.get(IAiCliDiffEditorService).openDiff(toUri(uri), options);
	});

	CommandsRegistry.registerCommand('_aiCli.closeDiff', (accessor: ServicesAccessor, uri: string | UriComponents, reopenAsText?: boolean) => {
		return accessor.get(IAiCliDiffEditorService).closeDiff(toUri(uri), !!reopenAsText);
	});

	CommandsRegistry.registerCommand('_aiCli.closeAllDiffs', (accessor: ServicesAccessor) => {
		return accessor.get(IAiCliDiffEditorService).closeAll();
	});

	CommandsRegistry.registerCommand('_aiCli.getOpenDiffs', (accessor: ServicesAccessor) => {
		return accessor.get(IAiCliDiffEditorService).openDiffFiles().map(file => file.toString());
	});

	CommandsRegistry.registerCommand('_aiCli.getActiveDiff', (accessor: ServicesAccessor) => {
		return accessor.get(IAiCliDiffEditorService).activeDiffFile()?.toString();
	});
}
