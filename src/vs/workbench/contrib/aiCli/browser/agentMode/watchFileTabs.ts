/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../../base/common/codicons.js';
import { MarkdownString } from '../../../../../base/common/htmlContent.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { ResourceSet } from '../../../../../base/common/map.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize, localize2 } from '../../../../../nls.js';
import { Action2, MenuId, registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { CommandsRegistry } from '../../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { ContextKeyExpr, IContextKey, IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { createDecorator, ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { EditorResourceAccessor, SideBySideEditor } from '../../../../common/editor.js';
import { EditorInput } from '../../../../common/editor/editorInput.js';
import { IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { IFilesConfigurationService } from '../../../../services/filesConfiguration/common/filesConfigurationService.js';
import { ILifecycleService, LifecyclePhase } from '../../../../services/lifecycle/common/lifecycle.js';
import { ITextFileService } from '../../../../services/textfile/common/textfiles.js';
import { AiCliActiveEditorPending, AiCliDiffEditorActive, AiCliWatchStyle } from '../../common/aiCli.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { AiCliDiffEditorInput } from '../diff/aiCliDiffEditorInput.js';
import { IAiCliDiffEditorService } from '../diff/aiCliDiffEditorService.js';
import { IAiCliDiffService } from '../diff/aiCliDiffService.js';
import { IAiCliAgentModeService } from './agentModeService.js';

/** The file an editor shows: the modified side of an AI CLI diff, else its resource. */
function fileOf(editor: EditorInput | undefined): URI | undefined {
	return editor instanceof AiCliDiffEditorInput ? editor.file : EditorResourceAccessor.getCanonicalUri(editor, { supportSideBySide: SideBySideEditor.PRIMARY });
}

/** Editors Watch opened, closed when Watch ends (also on the next launch: they are not restored). */
const OPENED_KEY = 'aiCli.watch.openedFiles';

export const IAiCliWatchFileTabs = createDecorator<IAiCliWatchFileTabs>('aiCliWatchFileTabs');

export interface IAiCliWatchFileTabs {
	readonly _serviceBrand: undefined;
	/** Opens the file as a normal editor (beside the agent) and keeps track of it. */
	open(file: URI, preserveFocus?: boolean): Promise<void>;
}

/**
 * Agent mode, Watch style: pending files are core editors beside the agent.
 * - read-only while a session that wrote the file is still busy (core's per-file read-only);
 * - the user's first edit marks the AI's changes to the file seen, so later diffs show only new AI writes;
 * - closed when Watch ends.
 */
export class AiCliWatchFileTabs extends Disposable implements IAiCliWatchFileTabs {
	declare readonly _serviceBrand: undefined;

	private readonly opened = new ResourceSet();
	/** Files this made read-only, to give back. */
	private readonly locked = new ResourceSet();
	private readonly activePending: IContextKey<boolean>;
	private wasWatching = false;

	constructor(
		@IAiCliAgentModeService private readonly agentModeService: IAiCliAgentModeService,
		@IAiCliDiffService private readonly diffService: IAiCliDiffService,
		@IEditorService private readonly editorService: IEditorService,
		@IEditorGroupsService private readonly editorGroupsService: IEditorGroupsService,
		@IFilesConfigurationService private readonly filesConfigurationService: IFilesConfigurationService,
		@ITextFileService textFileService: ITextFileService,
		@IStorageService private readonly storageService: IStorageService,
		@IConfigurationService configurationService: IConfigurationService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@ILifecycleService lifecycleService: ILifecycleService,
	) {
		super();
		this.activePending = AiCliActiveEditorPending.bindTo(contextKeyService);
		this.wasWatching = this.watching();

		this._register(editorService.onDidActiveEditorChange(() => this.updateActivePending()));
		this._register(diffService.onDidChangeDiffs(() => {
			this.updateActivePending();
			this.updateLocks();
		}));
		this._register(diffService.onDidChangeAttribution(() => this.updateLocks()));
		this._register(diffService.onDidChangeSessions(() => this.updateLocks()));
		this._register(agentModeService.onDidChange(() => this.onWatchMaybeChanged()));
		this._register(configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(AiCliSetting.AgentModeStyle)) {
				this.onWatchMaybeChanged();
			}
		}));
		// A user edit to a pending file: what the AI wrote so far counts as seen.
		this._register(textFileService.files.onDidChangeDirty(model => {
			if (model.isDirty() && this.watching() && this.diffService.has(model.resource)) {
				this.diffService.markSeen([model.resource]);
			}
		}));

		// Watch tabs of the last session came back with the layout: close them.
		void lifecycleService.when(LifecyclePhase.Restored).then(() => {
			const leftover = this.storageService.getObject<string[]>(OPENED_KEY, StorageScope.WORKSPACE, []);
			this.storageService.remove(OPENED_KEY, StorageScope.WORKSPACE);
			void this.closeEditors(leftover.map(value => URI.parse(value)));
			this.wasWatching = this.watching();
			this.updateActivePending();
		});
	}

	private watching(): boolean {
		return this.agentModeService.active && this.agentModeService.style === 'watch';
	}

	async open(file: URI, preserveFocus = false): Promise<void> {
		this.opened.add(file);
		this.storeOpened();
		await this.editorService.openEditor({ resource: file, options: { pinned: true, preserveFocus } });
		this.updateLocks();
	}

	private onWatchMaybeChanged(): void {
		const watching = this.watching();
		if (watching === this.wasWatching) {
			return;
		}
		this.wasWatching = watching;
		this.updateLocks();
		if (!watching) {
			const files = [...this.opened];
			this.opened.clear();
			this.storeOpened();
			void this.closeEditors(files);
		}
	}

	/** Closes the text editors and AI CLI diffs of these files, except dirty ones (nothing to lose). */
	private async closeEditors(files: URI[]): Promise<void> {
		if (!files.length) {
			return;
		}
		const set = new ResourceSet(files);
		for (const group of this.editorGroupsService.groups) {
			const editors = group.editors.filter(editor => {
				const resource = editor instanceof AiCliDiffEditorInput ? editor.file : editor.resource;
				return resource && set.has(resource) && !editor.isDirty();
			});
			if (editors.length) {
				await group.closeEditors(editors, { preserveFocus: true });
			}
		}
	}

	private storeOpened(): void {
		const files = [...this.opened].map(file => file.toString());
		if (files.length) {
			this.storageService.store(OPENED_KEY, JSON.stringify(files), StorageScope.WORKSPACE, StorageTarget.MACHINE);
		} else {
			this.storageService.remove(OPENED_KEY, StorageScope.WORKSPACE);
		}
	}

	/** Read-only while a session that wrote the file is still busy; only in Watch. */
	private updateLocks(): void {
		const busy = new Map(this.diffService.sessions().filter(s => s.busy).map(s => [s.key, s.label ?? s.key]));
		const next = new Map<URI, string>();
		if (this.watching() && busy.size) {
			for (const file of this.diffService.files()) {
				const writer = this.diffService.sessionsOf(file).find(key => busy.has(key));
				if (writer !== undefined) {
					next.set(file, busy.get(writer)!);
				}
			}
		}
		const nextSet = new ResourceSet([...next.keys()]);
		for (const file of [...this.locked]) {
			if (!nextSet.has(file)) {
				this.locked.delete(file);
				void this.filesConfigurationService.updateReadonly(file, 'reset');
			}
		}
		for (const [file, label] of next) {
			if (!this.locked.has(file)) {
				this.locked.add(file);
				void this.filesConfigurationService.updateReadonly(file, new MarkdownString(localize('aiCli.watchLocked', "Read-only while {0} is writing this file.", label)));
			}
		}
	}

	private updateActivePending(): void {
		const file = fileOf(this.editorService.activeEditor);
		this.activePending.set(!!file && this.diffService.has(file));
	}

	override dispose(): void {
		for (const file of this.locked) {
			void this.filesConfigurationService.updateReadonly(file, 'reset');
		}
		super.dispose();
	}
}

function activeFile(accessor: ServicesAccessor): URI | undefined {
	return fileOf(accessor.get(IEditorService).activeEditor);
}

const watchedPending = ContextKeyExpr.and(AiCliWatchStyle, AiCliActiveEditorPending);

class MarkFileSeenAction extends Action2 {
	constructor() {
		super({
			id: 'aiCli.markFileSeen',
			title: localize2('aiCli.markFileSeen', "Mark AI Changes in File Seen"),
			category: localize2('aiCli', "AI CLI"),
			icon: Codicon.eye,
			f1: true,
			precondition: watchedPending,
			menu: { id: MenuId.EditorTitle, when: watchedPending, group: 'navigation', order: 1 },
		});
	}

	run(accessor: ServicesAccessor): void {
		const file = activeFile(accessor);
		if (file) {
			accessor.get(IAiCliDiffService).markSeen([file]);
		}
	}
}

/** Watch: from a file tab to the diff of what the AI changed (seen changes are part of the baseline). */
class ShowWatchDiffAction extends Action2 {
	constructor() {
		super({
			id: 'aiCli.showFileChanges',
			title: localize2('aiCli.showFileChanges', "Show AI Changes in File"),
			category: localize2('aiCli', "AI CLI"),
			icon: Codicon.diff,
			f1: true,
			precondition: watchedPending,
			menu: { id: MenuId.EditorTitle, when: ContextKeyExpr.and(watchedPending, AiCliDiffEditorActive.negate()), group: 'navigation', order: 2 },
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const diffEditorService = accessor.get(IAiCliDiffEditorService);
		const file = activeFile(accessor);
		if (file) {
			await diffEditorService.openDiff(file);
		}
	}
}

export function registerWatchFileTabActions(): void {
	registerAction2(MarkFileSeenAction);
	registerAction2(ShowWatchDiffAction);
	CommandsRegistry.registerCommand('_aiCli.openWatchFile', (accessor, file: unknown, preserveFocus?: boolean) => {
		const uri = typeof file === 'string' ? URI.file(file) : URI.isUri(file) ? file : URI.revive(file as URI);
		return accessor.get(IAiCliWatchFileTabs).open(uri, !!preserveFocus);
	});
}
