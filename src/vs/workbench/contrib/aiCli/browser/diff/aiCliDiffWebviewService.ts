/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { isEqual } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { isCodeEditor } from '../../../../../editor/browser/editorBrowser.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { ITextEditorOptions } from '../../../../../platform/editor/common/editor.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { localize } from '../../../../../nls.js';
import { IEditorIdentifier } from '../../../../common/editor.js';
import { EditorInput } from '../../../../common/editor/editorInput.js';
import { IEditorGroup, IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { ACTIVE_GROUP, IEditorService } from '../../../../services/editor/common/editorService.js';
import { ITextEditorService } from '../../../../services/textfile/common/textEditorService.js';
import { FILE_EDITOR_INPUT_ID } from '../../../files/common/files.js';
import { AiCliAgentModeActive, AiCliHasPending, AiCliPendingCount } from '../../common/aiCli.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { AiCliDiffEditorInput } from './aiCliDiffEditorInput.js';
import { IAiCliDiffEditorService, IOpenAiCliDiffOptions } from './aiCliDiffEditorService.js';
import { IAiCliDiffService } from './aiCliDiffService.js';

/**
 * Opens a pending file's diff as the extension did (its DiffManager's tab handling): one Monaco
 * diff page per file (`AiCliDiffEditorInput`), replaced by the text editor once its changes are
 * accepted, then on to the next pending file.
 */
export class AiCliDiffEditorService extends Disposable implements IAiCliDiffEditorService {

	declare readonly _serviceBrand: undefined;

	constructor(
		@IEditorService private readonly editorService: IEditorService,
		@IEditorGroupsService private readonly editorGroupsService: IEditorGroupsService,
		@ITextEditorService private readonly textEditorService: ITextEditorService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IFileService private readonly fileService: IFileService,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
		@IAiCliDiffService private readonly diffModel: IAiCliDiffService,
		@INotificationService private readonly notificationService: INotificationService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
	) {
		super();

		const hasPending = AiCliHasPending.bindTo(contextKeyService);
		const pendingCount = AiCliPendingCount.bindTo(contextKeyService);
		const updatePending = () => {
			const count = diffModel.files().length;
			hasPending.set(count > 0);
			pendingCount.set(count);
		};
		updatePending();
		this._register(diffModel.onDidChange(files => {
			updatePending();
			this.closeResolved(files);
			const active = this.editorService.activeEditor;
			if (active?.resource && files.some(file => isEqual(file, active.resource))) {
				this.routeActiveTextEditor();
			}
		}));

		// A pending file opened as text (Explorer, Quick Open, a link) shows its diff instead.
		this._register(this.editorService.onDidActiveEditorChange(() => this.routeActiveTextEditor()));
	}

	async openDiff(file: URI, options?: IOpenAiCliDiffOptions): Promise<boolean> {
		const baseline = this.diffModel.get(file);
		if (!baseline) {
			return false;
		}
		// A pure line ending change (checkout, files.eol, formatter) has nothing to show.
		if (!await this.diffModel.hasChanges(file)) {
			if (baseline.existedBefore) {
				this.diffModel.accept(file);
			}
			// A new empty file stays pending (accept keeps it, revert deletes it) but has no hunk.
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

	reviewTarget(): URI | undefined {
		return this.activeDiffFile() ?? this.openDiffFiles().find(file => this.diffModel.has(file)) ?? this.diffModel.files()[0];
	}

	private async closeOne(group: IEditorGroup, editor: AiCliDiffEditorInput, reopenAsText: boolean): Promise<void> {
		if (!reopenAsText && !editor.isDirty()) {
			await group.closeEditor(editor, { preserveFocus: true });
			return;
		}
		// At the page's cursor, its top line at the top (the extension's reopenAsTextEditor)
		const cursor = editor.lastCursor;
		const options: ITextEditorOptions = {
			pinned: true,
			selection: cursor ? { startLineNumber: Math.max(1, cursor.line), startColumn: Math.max(1, cursor.column) } : undefined,
		};
		const replacement = this.textEditorService.createTextEditor({ resource: editor.file });
		await group.replaceEditors([{ editor, replacement, options, forceReplaceDirty: true }]);
		const control = group.activeEditor === replacement ? group.activeEditorPane?.getControl() : undefined;
		if (cursor?.topLine !== undefined && isCodeEditor(control) && control.hasModel()) {
			const top = Math.min(control.getModel().getLineCount(), Math.max(1, cursor.topLine));
			control.setScrollTop(control.getTopForLineNumber(top));
		}
	}

	// --- Flows

	/** Files whose diff becomes a text editor (instead of closing) when they leave pending. */
	private readonly reopenAsText = new Set<string>();
	private closing: Promise<unknown> = Promise.resolve();

	/** Files that left pending: their diff tabs go (or become text editors, see `reopenAsText`). */
	private closeResolved(files: readonly URI[]): void {
		const work: Promise<void>[] = [];
		for (const file of files) {
			const reopen = this.reopenAsText.delete(file.toString());
			if (this.diffModel.has(file)) {
				continue;
			}
			if (this.findDiffs(file).length) {
				work.push(this.closeDiff(file, reopen));
			} else if (reopen) {
				work.push(this.openAsText(file));
			}
		}
		if (work.length) {
			this.closing = Promise.all([this.closing, ...work]);
		}
	}

	private async openAsText(file: URI): Promise<void> {
		if (await this.fileService.exists(file)) {
			await this.editorService.openEditor({ resource: file, options: { pinned: true } });
		}
	}

	private async thenOpen(next: URI | undefined): Promise<void> {
		await this.closing;
		if (next && this.diffModel.has(next)) {
			await this.openDiff(next);
		}
	}

	async acceptFile(file: URI, inPlace = false): Promise<void> {
		if (!this.diffModel.has(file)) {
			return;
		}
		const next = inPlace ? undefined : this.diffModel.nextAfter(file);
		if (!inPlace) {
			this.reopenAsText.add(file.toString());
		}
		this.diffModel.accept(file);
		await this.thenOpen(next);
	}

	async revertFile(file: URI, inPlace = false): Promise<void> {
		const baseline = this.diffModel.get(file);
		if (!baseline) {
			return;
		}
		const next = inPlace ? undefined : this.diffModel.nextAfter(file);
		if (!inPlace && baseline.existedBefore) {
			this.reopenAsText.add(file.toString());
		}
		await this.diffModel.revert(file);
		await this.thenOpen(next);
	}

	async acceptHunk(file: URI, newOriginal: string, newCurrent: string): Promise<void> {
		const next = this.diffModel.nextAfter(file);
		this.reopenAsText.add(file.toString());
		if (this.diffModel.acceptHunk(file, newOriginal, newCurrent)) {
			await this.thenOpen(next);
		} else {
			this.reopenAsText.delete(file.toString());
		}
	}

	async rejectHunk(file: URI, newOriginal: string, newCurrent: string): Promise<void> {
		const next = this.diffModel.nextAfter(file);
		if (await this.diffModel.rejectHunk(file, newOriginal, newCurrent)) {
			await this.thenOpen(next);
		}
	}

	async navigate(direction: 1 | -1): Promise<void> {
		const files = this.diffModel.files();
		if (!files.length) {
			this.notificationService.info(localize('aiCli.noPending', "No files with pending diffs."));
			return;
		}
		const current = this.activeDiffFile() ?? this.editorService.activeEditor?.resource;
		if (files.length === 1) {
			if (!current || !isEqual(current, files[0])) {
				await this.openDiff(files[0]);
			}
			return;
		}
		let index = current ? this.diffModel.indexOf(current) : -1;
		if (index === -1) {
			// Not on a pending file: start from the end the direction points away from.
			index = direction > 0 ? 0 : files.length - 1;
		} else {
			index += direction;
			if (index < 0 || index >= files.length) {
				return;
			}
		}
		await this.openDiff(files[index]);
	}

	async acceptAll(): Promise<number> {
		const count = this.diffModel.acceptAll();
		await this.closing;
		return count;
	}

	private activeBeforeAutoOpen: { file: URI | undefined; at: number } | undefined;
	/** A hint older than this belongs to some earlier burst that was no branch switch. */
	private static readonly ACTIVE_HINT_TTL_MS = 15_000;

	markActiveEditorBeforeAutoOpen(): void {
		const active = this.editorService.activeEditor;
		const file = active instanceof AiCliDiffEditorInput ? active.file : active?.resource;
		this.activeBeforeAutoOpen = { file, at: Date.now() };
	}

	async clearAll(): Promise<void> {
		const hint = this.activeBeforeAutoOpen;
		this.activeBeforeAutoOpen = undefined;
		// The active tab right now may be a diff the burst opened in a race; the hint is what the user was on.
		const active = hint && Date.now() - hint.at <= AiCliDiffEditorService.ACTIVE_HINT_TTL_MS
			? (hint.file && this.diffModel.has(hint.file) ? hint.file : undefined)
			: this.activeDiffFile();
		if (active) {
			this.reopenAsText.add(active.toString());
		}
		this.diffModel.clearAll();
		await this.closing;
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
		// Watch style shows pending files as they are (file tabs), not as diffs.
		if (this.contextKeyService.getContextKeyValue<boolean>(AiCliAgentModeActive.key)
			&& this.configurationService.getValue<string>(AiCliSetting.AgentModeStyle) === 'watch') {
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
