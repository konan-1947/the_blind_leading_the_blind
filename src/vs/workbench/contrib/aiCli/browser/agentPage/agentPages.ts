/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable, IDisposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { CommandsRegistry } from '../../../../../platform/commands/common/commands.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';

/** What an open Agent page does with files (see agentPageFeatures.ts) */
export interface IAgentPageFiles {
	/** The side view, or the Agent panel (an editor) in Agent mode */
	readonly kind: 'view' | 'panel';
	/** Agent mode, Watch: the file opens (or comes to front) as a file tab of the page; false otherwise */
	openFileTab(file: URI): boolean;
	/** Agent mode: a file tab (Watch), the diff preview of a pending file, else the file preview */
	openFileInAgent(file: URI): boolean;
	/** Agent mode: a pending file as a file tab (Watch) or in the diff preview */
	openPendingFileInAgent(file: URI): boolean;
	/** Opens or closes the page's diff preview */
	toggleDiffPreview(): void;
}

export const IAiCliAgentPages = createDecorator<IAiCliAgentPages>('aiCliAgentPages');

/**
 * The Agent pages open in the window, to send them files: what the extension did through its
 * `agentModeTerminal` (the panel's TerminalPanelProvider).
 */
export interface IAiCliAgentPages {
	readonly _serviceBrand: undefined;
	/** The pending file the page's preview shows (undefined: none, or not a pending file) */
	readonly onDidChangePreviewActiveFile: Event<URI | undefined>;
	/** The page's diff or file preview opened or closed */
	readonly onDidChangePreviewVisibility: Event<boolean>;
	/** The Agent panel when there is one, else the last page opened */
	readonly page: IAgentPageFiles | undefined;
	register(page: IAgentPageFiles): IDisposable;
	firePreviewActiveFile(page: IAgentPageFiles, file: URI | undefined): void;
	firePreviewVisibility(page: IAgentPageFiles, open: boolean): void;
}

export class AiCliAgentPages extends Disposable implements IAiCliAgentPages {
	declare readonly _serviceBrand: undefined;

	private readonly pages: IAgentPageFiles[] = [];

	private readonly _onDidChangePreviewActiveFile = this._register(new Emitter<URI | undefined>());
	readonly onDidChangePreviewActiveFile = this._onDidChangePreviewActiveFile.event;
	private readonly _onDidChangePreviewVisibility = this._register(new Emitter<boolean>());
	readonly onDidChangePreviewVisibility = this._onDidChangePreviewVisibility.event;

	get page(): IAgentPageFiles | undefined {
		return this.pages.find(page => page.kind === 'panel') ?? this.pages.at(-1);
	}

	register(page: IAgentPageFiles): IDisposable {
		this.pages.push(page);
		return toDisposable(() => {
			const index = this.pages.indexOf(page);
			if (index >= 0) {
				this.pages.splice(index, 1);
			}
		});
	}

	firePreviewActiveFile(page: IAgentPageFiles, file: URI | undefined): void {
		if (this.page === page) {
			this._onDidChangePreviewActiveFile.fire(file);
		}
	}

	firePreviewVisibility(page: IAgentPageFiles, open: boolean): void {
		if (this.page === page) {
			this._onDidChangePreviewVisibility.fire(open);
		}
	}
}

/** Internal: Watch opens a pending file as a file tab of the Agent page (a normal editor when no page takes it) */
export const OPEN_WATCH_FILE_COMMAND = '_aiCli.openWatchFile';

export function registerAgentPageCommands(): void {
	CommandsRegistry.registerCommand(OPEN_WATCH_FILE_COMMAND, async (accessor, file: unknown, preserveFocus?: boolean) => {
		const uri = typeof file === 'string' ? URI.file(file) : URI.isUri(file) ? file : URI.revive(file as URI);
		if (accessor.get(IAiCliAgentPages).page?.openFileTab(uri)) {
			return;
		}
		await accessor.get(IEditorService).openEditor({ resource: uri, options: { pinned: true, preserveFocus: !!preserveFocus } });
	});
}
