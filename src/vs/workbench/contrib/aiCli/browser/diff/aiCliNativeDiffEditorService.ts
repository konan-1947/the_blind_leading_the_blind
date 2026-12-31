/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '../../../../../base/common/event.js';
import { hash } from '../../../../../base/common/hash.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { ResourceMap } from '../../../../../base/common/map.js';
import { basename, extname, isEqual } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { ICodeEditor, isCodeEditor } from '../../../../../editor/browser/editorBrowser.js';
import { localize } from '../../../../../nls.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { FileChangeType, IFileService } from '../../../../../platform/files/common/files.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILabelService } from '../../../../../platform/label/common/label.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { DEFAULT_EDITOR_ASSOCIATION, IEditorSerializer } from '../../../../common/editor.js';
import { EditorInput } from '../../../../common/editor/editorInput.js';
import { IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { ACTIVE_GROUP, IEditorService, SIDE_GROUP } from '../../../../services/editor/common/editorService.js';
import { ITextEditorService } from '../../../../services/textfile/common/textEditorService.js';
import { ITextFileEditorModel, ITextFileService } from '../../../../services/textfile/common/textfiles.js';
import { AiCliHasPending, AiCliPendingCount } from '../../common/aiCli.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { AiCliChangesController } from './aiCliChangesController.js';
import { IAiCliDiffEditorService, IOpenAiCliDiffOptions } from './aiCliDiffEditorService.js';
import { IAiCliDiffService } from './aiCliDiffService.js';

/** `CONFLICT_RESOLUTION_SCHEME` of contrib/files' save conflict handler: reads a file from disk (`TextFileContentProvider`). */
const CONFLICT_RESOLUTION_SCHEME = 'conflictResolution';
const MARKDOWN_EXTENSIONS = new Set(['.md', '.markdown']);
const IMAGE_TEXT_EXTENSIONS = new Set(['.svg']);

/**
 * AI changes live in the files' normal text editors (`AiCliChangesController` draws them), so
 * "opening a diff" opens the file as text in the active group at its first hunk, and "closing" one
 * leaves the editor as it is. Accepting or reverting a whole file moves on to the next pending file,
 * as the extension did.
 */
export class AiCliNativeDiffEditorService extends Disposable implements IAiCliDiffEditorService {

	declare readonly _serviceBrand: undefined;

	private readonly _onDidChangeConflict = this._register(new Emitter<URI>());
	readonly onDidChangeConflict = this._onDidChangeConflict.event;
	/** Text on disk of files that changed under unsaved edits. */
	private readonly conflicts = new ResourceMap<string>();
	/** Hash of what each open file's model last read from or wrote to disk: its own saves are no conflict. */
	private readonly knownOnDisk = new ResourceMap<number>();

	constructor(
		@IEditorService private readonly editorService: IEditorService,
		@IEditorGroupsService private readonly editorGroupsService: IEditorGroupsService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IAiCliDiffService private readonly diffModel: IAiCliDiffService,
		@INotificationService private readonly notificationService: INotificationService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@ITextFileService private readonly textFileService: ITextFileService,
		@IFileService private readonly fileService: IFileService,
		@ILabelService private readonly labelService: ILabelService,
		@ICommandService private readonly commandService: ICommandService,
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
		this._register(diffModel.onDidChange(() => updatePending()));

		// Watch: your first edit to a pending file counts the AI's changes to it as seen, so what shows
		// next is only what the AI writes after it, never your own code.
		this._register(textFileService.files.onDidChangeDirty(model => {
			if (model.isDirty() && this.isWatch() && diffModel.has(model.resource)) {
				diffModel.markSeen([model.resource]);
			}
		}));

		// The extension's conflict bar: the file changed on disk (the AI wrote it) under unsaved edits.
		const remember = (model: ITextFileEditorModel) => {
			const text = model.textEditorModel?.getValue();
			if (text !== undefined) {
				this.knownOnDisk.set(model.resource, hash(text));
			}
		};
		this._register(textFileService.files.onDidResolve(e => {
			if (!e.model.isDirty()) {
				remember(e.model);
			}
		}));
		this._register(textFileService.files.onDidSave(e => {
			remember(e.model);
			this.setConflict(e.model.resource, undefined);
		}));
		this._register(textFileService.files.onDidRevert(model => this.setConflict(model.resource, undefined)));
		this._register(textFileService.files.onDidChangeDirty(model => {
			if (!model.isDirty()) {
				this.setConflict(model.resource, undefined);
			}
		}));
		this._register(textFileService.files.onDidRemove(resource => {
			this.knownOnDisk.delete(resource);
			this.setConflict(resource, undefined);
		}));
		this._register(fileService.onDidFilesChange(e => {
			for (const model of textFileService.files.models) {
				if (model.isDirty() && e.contains(model.resource, FileChangeType.UPDATED, FileChangeType.ADDED)) {
					void this.checkConflict(model);
				}
			}
		}));
	}

	private async checkConflict(model: ITextFileEditorModel): Promise<void> {
		let onDisk: string;
		try {
			onDisk = (await this.fileService.readFile(model.resource)).value.toString();
		} catch {
			return;
		}
		if (model.isDisposed() || !model.isDirty() || onDisk === model.textEditorModel?.getValue() || hash(onDisk) === this.knownOnDisk.get(model.resource)) {
			return;
		}
		this.setConflict(model.resource, onDisk);
	}

	private setConflict(file: URI, onDisk: string | undefined): void {
		if (this.conflicts.get(file) === onDisk) {
			return;
		}
		if (onDisk === undefined) {
			this.conflicts.delete(file);
		} else {
			this.conflicts.set(file, onDisk);
		}
		this._onDidChangeConflict.fire(file);
	}

	conflictOf(file: URI): string | undefined {
		return this.conflicts.get(file);
	}

	async compareConflict(file: URI): Promise<void> {
		const name = basename(file);
		await this.editorService.openEditor({
			original: { resource: file.with({ scheme: CONFLICT_RESOLUTION_SCHEME, query: JSON.stringify({ scheme: file.scheme, query: file.query }) }) },
			modified: { resource: file },
			label: localize('aiCli.conflict.compareLabel', "{0}: on disk \u2194 your edits", name),
			options: { pinned: true },
		}, SIDE_GROUP);
	}

	async resolveConflict(file: URI, keepMine: boolean): Promise<void> {
		this.setConflict(file, undefined);
		if (keepMine) {
			await this.textFileService.save(file, { ignoreModifiedSince: true });
		} else {
			await this.textFileService.revert(file);
		}
	}

	fileLabel(file: URI): string {
		return this.labelService.getUriLabel(file, { relative: true });
	}

	canPreview(file: URI): boolean {
		const ext = extname(file).toLowerCase();
		return MARKDOWN_EXTENSIONS.has(ext) || IMAGE_TEXT_EXTENSIONS.has(ext);
	}

	async openPreview(file: URI): Promise<void> {
		if (MARKDOWN_EXTENSIONS.has(extname(file).toLowerCase())) {
			await this.commandService.executeCommand('markdown.showPreview', file);
		} else {
			await this.editorService.openEditor({ resource: file, options: { pinned: true, override: 'imagePreview.previewEditor' } });
		}
	}

	async openBeside(file: URI): Promise<ICodeEditor | undefined> {
		const pane = await this.editorService.openEditor({ resource: file, options: { pinned: true, override: DEFAULT_EDITOR_ASSOCIATION.id } }, SIDE_GROUP);
		const control = pane?.getControl();
		return isCodeEditor(control) ? control : undefined;
	}

	private isWatch(): boolean {
		return this.configurationService.getValue<string>(AiCliSetting.AgentModeStyle) !== 'review';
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
		const wasOpen = this.editorService.findEditors(file).length > 0;
		const pane = await this.editorService.openEditor({ resource: file, options: { pinned: true, preserveFocus: options?.preserveFocus, revealIfOpened: true, override: DEFAULT_EDITOR_ASSOCIATION.id } }, ACTIVE_GROUP);
		const control = pane?.getControl();
		// An editor already open where you work keeps its cursor when a diff opens by itself.
		if (isCodeEditor(control) && (!wasOpen || !options?.preserveFocus)) {
			AiCliChangesController.get(control)?.revealFirstHunk();
		}
		return true;
	}

	async closeDiff(file: URI, reopenAsText: boolean): Promise<void> {
		if (reopenAsText) {
			return; // the diff is the text editor
		}
		const editors = this.editorService.findEditors(file).filter(({ editor }) => !editor.isDirty());
		if (editors.length) {
			await this.editorService.closeEditors(editors, { preserveFocus: true });
		}
	}

	async closeAll(): Promise<void> {
		// Nothing to close: the changes show in the files' own editors.
	}

	openDiffFiles(): URI[] {
		const files: URI[] = [];
		for (const group of this.editorGroupsService.groups) {
			for (const editor of group.editors) {
				const resource = editor.resource;
				if (resource && this.diffModel.has(resource) && !files.some(file => isEqual(file, resource))) {
					files.push(resource);
				}
			}
		}
		return files;
	}

	activeDiffFile(): URI | undefined {
		const control = this.editorService.activeTextEditorControl;
		const resource = isCodeEditor(control) ? control.getModel()?.uri : undefined;
		return resource && this.diffModel.has(resource) ? resource : undefined;
	}

	reviewTarget(): URI | undefined {
		return this.activeDiffFile() ?? this.openDiffFiles()[0] ?? this.diffModel.files()[0];
	}

	// --- Flows

	private async openNext(next: URI | undefined): Promise<void> {
		if (next && this.diffModel.has(next)) {
			await this.openDiff(next);
		}
	}

	async acceptFile(file: URI, inPlace = false): Promise<void> {
		if (!this.diffModel.has(file)) {
			return;
		}
		const next = inPlace ? undefined : this.diffModel.nextAfter(file);
		this.diffModel.accept(file);
		await this.openNext(next);
	}

	async revertFile(file: URI, inPlace = false): Promise<void> {
		if (!this.diffModel.has(file)) {
			return;
		}
		const next = inPlace ? undefined : this.diffModel.nextAfter(file);
		await this.diffModel.revert(file);
		await this.openNext(next);
	}

	async acceptHunk(file: URI, newOriginal: string, newCurrent: string): Promise<void> {
		const next = this.diffModel.nextAfter(file);
		if (this.diffModel.acceptHunk(file, newOriginal, newCurrent)) {
			await this.openNext(next);
		}
	}

	async rejectHunk(file: URI, newOriginal: string, newCurrent: string): Promise<void> {
		const next = this.diffModel.nextAfter(file);
		if (await this.diffModel.rejectHunk(file, newOriginal, newCurrent)) {
			await this.openNext(next);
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
		return this.diffModel.acceptAll();
	}

	markActiveEditorBeforeAutoOpen(): void {
		// The files' editors stay as they are when their changes go: nothing to remember.
	}

	async clearAll(): Promise<void> {
		this.diffModel.clearAll();
	}
}

/** Tabs of the per-file diff page of earlier versions come back as the file's text editor. */
export class AiCliLegacyDiffEditorSerializer implements IEditorSerializer {
	canSerialize(): boolean {
		return false;
	}

	serialize(): string | undefined {
		return undefined;
	}

	deserialize(instantiationService: IInstantiationService, serialized: string): EditorInput | undefined {
		try {
			const { file } = JSON.parse(serialized) as { file?: unknown };
			return typeof file === 'string'
				? instantiationService.invokeFunction(accessor => accessor.get(ITextEditorService).createTextEditor({ resource: URI.parse(file) }))
				: undefined;
		} catch {
			return undefined;
		}
	}
}
