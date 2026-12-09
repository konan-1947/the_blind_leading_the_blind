/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { URI, UriComponents } from '../../../../../base/common/uri.js';
import { CommandsRegistry, ICommandService } from '../../../../../platform/commands/common/commands.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IAttributionEntry, SessionKey } from '../../common/attributionLedger.js';
import { IAiCliWorkspaceWatcher } from '../watcher/aiCliWorkspaceWatcher.js';
import { IAiCliDiffEditorService, IOpenAiCliDiffOptions } from './aiCliDiffEditorService.js';
import { IAiCliDiffService, IAiCliSessionState } from './aiCliDiffService.js';

/**
 * Internal commands for the AI CLI Diff View extension. Core owns the pending
 * state; the extension reports writes from the CLIs it runs, reads the state
 * for its views (Pending Files, Agent mode, session rows) and resolves files
 * from those views. Shrinks as the views move into core (Checkpoint 6).
 */

type UriArg = string | UriComponents;

function toUri(value: UriArg): URI {
	return typeof value === 'string' ? (value.includes('://') ? URI.parse(value) : URI.file(value)) : URI.revive(value);
}

/** One pending file, as the extension mirrors it. */
export interface IAiCliPendingFileState {
	readonly uri: string;
	readonly existedBefore: boolean;
	readonly writes: readonly IAttributionEntry[];
}

/** The extension's mirror of the pending state is refreshed through this command. */
const EXTENSION_STATE_CHANGED = 'ai-cli-diff-view._onDidChangeState';

/** Lets the extension know the state changed (coalesced by the service events). */
export class AiCliBridgeNotifier extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.aiCli.bridgeNotifier';

	constructor(
		@IAiCliDiffService diffService: IAiCliDiffService,
		@ICommandService commandService: ICommandService,
	) {
		super();
		const notify = (kind: 'diffs' | 'attribution') => {
			if (CommandsRegistry.getCommand(EXTENSION_STATE_CHANGED)) {
				commandService.executeCommand(EXTENSION_STATE_CHANGED, kind).catch(() => { /* extension gone */ });
			}
		};
		this._register(diffService.onDidChangeDiffs(() => notify('diffs')));
		this._register(diffService.onDidChangeAttribution(() => notify('attribution')));
	}
}

function command<A extends unknown[]>(id: string, handler: (accessor: ServicesAccessor, ...args: A) => unknown): void {
	CommandsRegistry.registerCommand(id, handler as (accessor: ServicesAccessor, ...args: unknown[]) => unknown);
}

export function registerAiCliBridgeCommands(): void {

	// --- Writes reported by the CLIs the extension runs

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
		const content = watcher.baselineOf(file);
		if (alreadyWritten && content === undefined) {
			return;
		}
		await diffService.snapshotBefore(file, content, c => watcher.isTrackedContent(c));
	});

	command('_aiCli.recordWrite', (accessor, uri: UriArg, key?: SessionKey, at?: number) => {
		accessor.get(IAiCliDiffService).recordWrite(toUri(uri), key, at);
	});

	command('_aiCli.reattributeWrite', (accessor, uri: UriArg, key: SessionKey, near: number) => {
		accessor.get(IAiCliDiffService).reattributeWrite(toUri(uri), key, near);
	});

	command('_aiCli.renameSessionKey', (accessor, from: SessionKey, to: SessionKey) => {
		accessor.get(IAiCliDiffService).renameSessionKey(from, to);
	});

	command('_aiCli.setSessions', (accessor, sessions: readonly IAiCliSessionState[]) => {
		accessor.get(IAiCliDiffService).setSessions(sessions ?? []);
	});

	command('_aiCli.notifyContentChanged', (accessor, uri: UriArg) => {
		accessor.get(IAiCliDiffService).notifyContentChanged(toUri(uri));
	});

	// --- State

	command('_aiCli.getState', (accessor): IAiCliPendingFileState[] => {
		const diffService = accessor.get(IAiCliDiffService);
		return diffService.files().map(file => ({
			uri: file.toString(),
			existedBefore: diffService.get(file)?.existedBefore !== false,
			writes: diffService.attributionOf(file),
		}));
	});

	command('_aiCli.getBaseline', (accessor, uri: UriArg) => {
		const baseline = accessor.get(IAiCliDiffService).get(toUri(uri));
		return baseline && { content: baseline.content, existedBefore: baseline.existedBefore };
	});

	command('_aiCli.getStats', async (accessor) => {
		const stats = await accessor.get(IAiCliDiffService).getStats();
		return stats.map(s => ({ uri: s.file.toString(), additions: s.additions, deletions: s.deletions, hunks: s.hunks }));
	});

	command('_aiCli.importLegacyState', (accessor, snapshots: Record<string, unknown>, attribution: string | undefined) => {
		accessor.get(IAiCliDiffService).importLegacyState(snapshots ?? {}, attribution);
	});

	// --- Resolving files from the extension's views

	command('_aiCli.openDiff', (accessor, uri: UriArg, options?: IOpenAiCliDiffOptions) => {
		return accessor.get(IAiCliDiffEditorService).openDiff(toUri(uri), options);
	});

	command('_aiCli.acceptFile', (accessor, uri: UriArg, inPlace?: boolean) => {
		return accessor.get(IAiCliDiffEditorService).acceptFile(toUri(uri), !!inPlace);
	});

	command('_aiCli.revertFile', (accessor, uri: UriArg, inPlace?: boolean) => {
		return accessor.get(IAiCliDiffEditorService).revertFile(toUri(uri), !!inPlace);
	});

	/** `newOriginal` / `newCurrent` in LF. In place: no editor is opened or closed. */
	command('_aiCli.acceptHunk', async (accessor, uri: UriArg, newOriginal: string, newCurrent: string, inPlace?: boolean) => {
		const file = toUri(uri);
		if (inPlace) {
			accessor.get(IAiCliDiffService).acceptHunk(file, newOriginal, newCurrent);
		} else {
			await accessor.get(IAiCliDiffEditorService).acceptHunk(file, newOriginal, newCurrent);
		}
	});

	command('_aiCli.rejectHunk', async (accessor, uri: UriArg, newOriginal: string, newCurrent: string, inPlace?: boolean) => {
		const file = toUri(uri);
		if (inPlace) {
			await accessor.get(IAiCliDiffService).rejectHunk(file, newOriginal, newCurrent);
		} else {
			await accessor.get(IAiCliDiffEditorService).rejectHunk(file, newOriginal, newCurrent);
		}
	});

	command('_aiCli.acceptAll', (accessor) => {
		return accessor.get(IAiCliDiffEditorService).acceptAll();
	});

	command('_aiCli.markSeen', (accessor, uris: readonly UriArg[]) => {
		return accessor.get(IAiCliDiffService).markSeen((uris ?? []).map(toUri));
	});

	/** Watch style: a commit's content becomes the baseline (`content` null = not in the commit). */
	command('_aiCli.rebaseSnapshots', (accessor, entries: readonly { uri: UriArg; content: string | null }[]) => {
		return accessor.get(IAiCliDiffService).rebaseSnapshots((entries ?? []).map(e => ({ file: toUri(e.uri), content: e.content })));
	});

	// --- Diff editors

	command('_aiCli.closeDiff', (accessor, uri: UriArg, reopenAsText?: boolean) => {
		return accessor.get(IAiCliDiffEditorService).closeDiff(toUri(uri), !!reopenAsText);
	});

	command('_aiCli.getOpenDiffs', (accessor) => {
		return accessor.get(IAiCliDiffEditorService).openDiffFiles().map(file => file.toString());
	});

	command('_aiCli.getActiveDiff', (accessor) => {
		return accessor.get(IAiCliDiffEditorService).activeDiffFile()?.toString();
	});
}
