/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { dirname, isEqual } from '../../../../../base/common/resources.js';
import { basename } from '../../../../../base/common/path.js';
import { URI } from '../../../../../base/common/uri.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILabelService } from '../../../../../platform/label/common/label.js';
import { IThemeService } from '../../../../../platform/theme/common/themeService.js';
import { EditorInputCapabilities, GroupIdentifier, IEditorSerializer, IRevertOptions, ISaveOptions, IUntypedEditorInput, Verbosity } from '../../../../common/editor.js';
import { EditorInput } from '../../../../common/editor/editorInput.js';
import { ITextFileService } from '../../../../services/textfile/common/textfiles.js';
import { IOverlayWebview, IWebviewService, WebviewContentPurpose } from '../../../webview/browser/webview.js';
import { WebviewInput } from '../../../webviewPanel/browser/webviewEditorInput.js';
import { AI_CLI_DIFF_EDITOR_INPUT_ID, AI_CLI_DIFF_VIEW_TYPE } from '../../common/aiCli.js';
import { agentMediaRoot } from '../agentPage/agentUi.js';
import { AiCliDiffWebview, IAiCliDiffCursor } from './aiCliDiffWebview.js';

/**
 * The diff of one pending file, as the extension showed it: its Monaco diff webview (a custom text
 * editor there, `ai-cli-diff-view.diffEditor`) titled with the file's name. The page edits the file's
 * text model, so the tab is dirty, saved and reverted with it.
 */
export class AiCliDiffEditorInput extends WebviewInput {

	static readonly ID: string = AI_CLI_DIFF_EDITOR_INPUT_ID;

	static create(instantiationService: IInstantiationService, file: URI): AiCliDiffEditorInput {
		return instantiationService.invokeFunction(accessor => {
			const webview = accessor.get(IWebviewService).createWebviewOverlay({
				providedViewType: AI_CLI_DIFF_VIEW_TYPE,
				title: basename(file.path),
				// As the extension registered its editor: the page keeps its Monaco while the tab is hidden
				options: { purpose: WebviewContentPurpose.CustomEditor, retainContextWhenHidden: true },
				contentOptions: { allowScripts: true, localResourceRoots: [agentMediaRoot()] },
				extension: undefined,
			});
			return instantiationService.createInstance(AiCliDiffEditorInput, file, webview);
		});
	}

	private readonly page: AiCliDiffWebview;

	constructor(
		readonly file: URI,
		webview: IOverlayWebview,
		@IThemeService themeService: IThemeService,
		@IInstantiationService instantiationService: IInstantiationService,
		@ITextFileService private readonly textFileService: ITextFileService,
		@ILabelService private readonly labelService: ILabelService,
	) {
		super({ viewType: AI_CLI_DIFF_VIEW_TYPE, providedId: undefined, name: basename(file.path), iconPath: undefined }, webview, themeService);
		this.page = this._register(instantiationService.createInstance(AiCliDiffWebview, file, webview, undefined));
		// The extension disposed its panel: the tab closes
		this._register(this.page.onDidRequestClose(() => this.dispose()));
		this._register(textFileService.files.onDidChangeDirty(model => {
			if (isEqual(model.resource, file)) {
				this._onDidChangeDirty.fire();
			}
		}));
		this._register(labelService.onDidChangeFormatters(() => this._onDidChangeLabel.fire()));
	}

	/** Where the cursor was in the page (the text editor replacing the diff opens there). */
	get lastCursor(): IAiCliDiffCursor | undefined {
		return this.page.lastCursor;
	}

	override get typeId(): string {
		return AiCliDiffEditorInput.ID;
	}

	override get resource(): URI {
		return this.file;
	}

	override get capabilities(): EditorInputCapabilities {
		return EditorInputCapabilities.Singleton | EditorInputCapabilities.CanDropIntoEditor;
	}

	// Labels of a custom editor: the file name, its folder as description
	override getName(): string {
		return basename(this.labelService.getUriLabel(this.file));
	}

	override getDescription(verbosity = Verbosity.MEDIUM): string | undefined {
		switch (verbosity) {
			case Verbosity.SHORT:
				return this.labelService.getUriBasenameLabel(dirname(this.file));
			case Verbosity.LONG:
				return this.labelService.getUriLabel(dirname(this.file));
			default:
				return this.labelService.getUriLabel(dirname(this.file), { relative: true });
		}
	}

	override getTitle(verbosity?: Verbosity): string {
		switch (verbosity) {
			case Verbosity.SHORT:
				return this.getName();
			case Verbosity.LONG:
				return this.labelService.getUriLabel(this.file);
			default:
				return this.labelService.getUriLabel(this.file, { relative: true });
		}
	}

	override isDirty(): boolean {
		return this.textFileService.isDirty(this.file);
	}

	override async save(_group: GroupIdentifier, options?: ISaveOptions): Promise<EditorInput | undefined> {
		return await this.textFileService.save(this.file, options) ? this : undefined;
	}

	override async revert(_group: GroupIdentifier, options?: IRevertOptions): Promise<void> {
		await this.textFileService.revert(this.file, options);
	}

	override matches(other: EditorInput | IUntypedEditorInput): boolean {
		return this === other || (other instanceof AiCliDiffEditorInput && isEqual(other.file, this.file));
	}
}

interface ISerializedAiCliDiff {
	readonly file: string;
}

/** Same format as the native diff editor this replaced, so its tabs come back as diff pages. */
export class AiCliDiffEditorInputSerializer implements IEditorSerializer {

	canSerialize(editor: EditorInput): boolean {
		return editor instanceof AiCliDiffEditorInput;
	}

	serialize(editor: EditorInput): string | undefined {
		return editor instanceof AiCliDiffEditorInput ? JSON.stringify({ file: editor.file.toString() } satisfies ISerializedAiCliDiff) : undefined;
	}

	deserialize(instantiationService: IInstantiationService, serialized: string): EditorInput | undefined {
		try {
			const { file } = JSON.parse(serialized) as ISerializedAiCliDiff;
			return AiCliDiffEditorInput.create(instantiationService, URI.parse(file));
		} catch {
			return undefined;
		}
	}
}
