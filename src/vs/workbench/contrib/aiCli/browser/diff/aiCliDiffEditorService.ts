/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { isEqual } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { isDiffEditor } from '../../../../../editor/browser/editorBrowser.js';
import { IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { createDecorator, IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { ITextEditorOptions } from '../../../../../platform/editor/common/editor.js';
import { IEditorIdentifier } from '../../../../common/editor.js';
import { EditorInput } from '../../../../common/editor/editorInput.js';
import { IEditorGroup, IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { ACTIVE_GROUP, IEditorService } from '../../../../services/editor/common/editorService.js';
import { ITextEditorService } from '../../../../services/textfile/common/textEditorService.js';
import { FILE_EDITOR_INPUT_ID } from '../../../files/common/files.js';
import { AiCliHasPending, EXTENSION_AGENT_MODE_CONTEXT } from '../../common/aiCli.js';
import { AiCliDiffEditorInput } from './aiCliDiffEditorInput.js';
import { IAiCliDiffModel } from './aiCliDiffModel.js';

export const IAiCliDiffEditorService = createDecorator<IAiCliDiffEditorService>('aiCliDiffEditorService');

export interface IOpenAiCliDiffOptions {
	readonly preserveFocus?: boolean;
}

/** Opens, finds and closes AI CLI diff editors. */
export interface IAiCliDiffEditorService {
	readonly _serviceBrand: undefined;

	/** Opens (or reveals) the diff of a pending file; false when the file has no baseline. */
	openDiff(file: URI, options?: IOpenAiCliDiffOptions): Promise<boolean>;

	/**
	 * Closes the diff editors of \`file\`. With \`reopenAsText\` (or when the file has
	 * unsaved changes) each one is replaced in place by the file's text editor,
	 * keeping cursor and scroll position.
	 */
	closeDiff(file: URI, reopenAsText: boolean): Promise<void>;

	/** Closes every AI CLI diff editor (replacing dirty ones by text editors). */
	closeAll(): Promise<void>;

	/** Files with an open diff editor. */
	openDiffFiles(): URI[];

	/** The file of the active editor when it is an AI CLI diff. */
	activeDiffFile(): URI | undefined;
}

export class AiCliDiffEditorService extends Disposable implements IAiCliDiffEditorService {

	declare readonly _serviceBrand: undefined;

	constructor(
		@IEditorService private readonly editorService: IEditorService,
		@IEditorGroupsService private readonly editorGroupsService: IEditorGroupsService,
		@ITextEditorService private readonly textEditorService: ITextEditorService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IFileService private readonly fileService: IFileService,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
		@IAiCliDiffModel private readonly diffModel: IAiCliDiffModel,
	) {
		super();

		const hasPending = AiCliHasPending.bindTo(contextKeyService);
		hasPending.set(diffModel.files().length > 0); // the extension may have reported baselines already
		this._register(diffModel.onDidChange(files => {
			hasPending.set(diffModel.files().length > 0);
			const active = this.editorService.activeEditor;
			if (active?.resource && files.some(file => isEqual(file, active.resource))) {
				this.routeActiveTextEditor();
			}
		}));

		// A pending file opened as text (Explorer, Quick Open, a link) shows its diff instead.
		this._register(this.editorService.onDidActiveEditorChange(() => this.routeActiveTextEditor()));
	}

	async openDiff(file: URI, options?: IOpenAiCliDiffOptions): Promise<boolean> {
		if (!this.diffModel.has(file)) {
			return false;
		}
		const existing = this.findDiffs(file)[0];
		if (existing) {
			await existing.group.openEditor(existing.editor, { preserveFocus: options?.preserveFocus });
			return true;
		}

		// Do not leave a second tab of the same file: close its plain text editors
		// (dirty ones stay, closing them would ask to save or discard).
		const textEditors = this.findTextEditors(file).filter(({ editor }) => !editor.isDirty());
		if (textEditors.length) {
			await this.editorService.closeEditors(textEditors, { preserveFocus: true });
		}

		const input = AiCliDiffEditorInput.create(this.instantiationService, file);
		await this.editorService.openEditor(input, { pinned: true, preserveFocus: options?.preserveFocus }, ACTIVE_GROUP);
		return true;
	}

	async closeDiff(file: URI, reopenAsText: boolean): Promise<void> {
		const exists = reopenAsText && await this.fileService.exists(file);
		for (const { group, editor } of this.findDiffs(file)) {
			await this.closeOne(group, editor, exists);
		}
	}

	async closeAll(): Promise<void> {
		for (const group of this.editorGroupsService.groups) {
			for (const editor of [...group.editors]) {
				if (editor instanceof AiCliDiffEditorInput) {
					await this.closeOne(group, editor, false);
				}
			}
		}
	}

	openDiffFiles(): URI[] {
		const files: URI[] = [];
		for (const group of this.editorGroupsService.groups) {
			for (const editor of group.editors) {
				if (editor instanceof AiCliDiffEditorInput && !files.some(file => isEqual(file, editor.file))) {
					files.push(editor.file);
				}
			}
		}
		return files;
	}

	activeDiffFile(): URI | undefined {
		const active = this.editorService.activeEditor;
		return active instanceof AiCliDiffEditorInput ? active.file : undefined;
	}

	private async closeOne(group: IEditorGroup, editor: AiCliDiffEditorInput, reopenAsText: boolean): Promise<void> {
		if (!reopenAsText && !editor.isDirty()) {
			await group.closeEditor(editor, { preserveFocus: true });
			return;
		}
		const options: ITextEditorOptions = { pinned: true };
		if (group.activeEditor === editor) {
			const control = group.activeEditorPane?.getControl();
			if (isDiffEditor(control)) {
				const viewState = control.getModifiedEditor().saveViewState();
				if (viewState) {
					(options as { viewState?: object }).viewState = viewState;
				}
			}
		}
		const replacement = this.textEditorService.createTextEditor({ resource: editor.file });
		await group.replaceEditors([{ editor, replacement, options, forceReplaceDirty: true }]);
	}

	private routeActiveTextEditor(): void {
		const group = this.editorGroupsService.activeGroup;
		const active = group.activeEditor;
		if (!active || active.typeId !== FILE_EDITOR_INPUT_ID || !active.resource || active.isDirty()) {
			return;
		}
		if (!this.diffModel.has(active.resource)) {
			return;
		}
		// The extension's Agent mode routes editors itself (removed in Checkpoint 6).
		if (this.contextKeyService.getContextKeyValue<boolean>(EXTENSION_AGENT_MODE_CONTEXT)) {
			return;
		}
		const replacement = AiCliDiffEditorInput.create(this.instantiationService, active.resource);
		void group.replaceEditors([{ editor: active, replacement, options: { pinned: true } }]);
	}

	private findDiffs(file: URI): { group: IEditorGroup; editor: AiCliDiffEditorInput }[] {
		const result: { group: IEditorGroup; editor: AiCliDiffEditorInput }[] = [];
		for (const group of this.editorGroupsService.groups) {
			for (const editor of group.editors) {
				if (editor instanceof AiCliDiffEditorInput && isEqual(editor.file, file)) {
					result.push({ group, editor });
				}
			}
		}
		return result;
	}

	private findTextEditors(file: URI): IEditorIdentifier[] {
		return this.editorService.findEditors(file).filter(({ editor }) => isPlainTextEditor(editor));
	}
}

function isPlainTextEditor(editor: EditorInput): boolean {
	return editor.typeId === FILE_EDITOR_INPUT_ID;
}
