/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { basename } from '../../../../../base/common/resources.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize } from '../../../../../nls.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { IEditorDescriptor, IEditorPane, IEditorSerializer, IUntypedEditorInput, Verbosity } from '../../../../common/editor.js';
import { DiffEditorInput } from '../../../../common/editor/diffEditorInput.js';
import { EditorInput } from '../../../../common/editor/editorInput.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { ITextEditorService } from '../../../../services/textfile/common/textEditorService.js';
import { AI_CLI_DIFF_EDITOR_ID, AI_CLI_DIFF_EDITOR_INPUT_ID, toBaselineUri } from '../../common/aiCli.js';

/**
 * A pending AI change of one file: the baseline (`ai-cli-baseline:`, read-only)
 * against the file itself (editable, Ctrl+S saves the real file).
 */
export class AiCliDiffEditorInput extends DiffEditorInput {

	static override readonly ID: string = AI_CLI_DIFF_EDITOR_INPUT_ID;

	static create(instantiationService: IInstantiationService, file: URI): AiCliDiffEditorInput {
		return instantiationService.invokeFunction(accessor => {
			const textEditorService = accessor.get(ITextEditorService);
			const original = textEditorService.createTextEditor({ resource: toBaselineUri(file) });
			const modified = textEditorService.createTextEditor({ resource: file });
			return instantiationService.createInstance(AiCliDiffEditorInput, file, original, modified);
		});
	}

	constructor(
		readonly file: URI,
		original: EditorInput,
		modified: EditorInput,
		@IEditorService editorService: IEditorService,
	) {
		super(localize('aiCliDiffName', "{0} (AI)", basename(file)), undefined, original, modified, false, editorService);
	}

	override get typeId(): string {
		return AiCliDiffEditorInput.ID;
	}

	override get editorId(): string | undefined {
		return AI_CLI_DIFF_EDITOR_ID;
	}

	override getTitle(verbosity?: Verbosity): string {
		return verbosity === Verbosity.LONG
			? localize('aiCliDiffLongTitle', "{0} (AI changes)", this.file.fsPath)
			: this.getName();
	}

	override prefersEditorPane<T extends IEditorDescriptor<IEditorPane>>(editorPanes: T[]): T | undefined {
		return editorPanes.find(pane => pane.typeId === AI_CLI_DIFF_EDITOR_ID) ?? super.prefersEditorPane(editorPanes);
	}

	override matches(other: EditorInput | IUntypedEditorInput): boolean {
		if (this === other) {
			return true;
		}
		return other instanceof AiCliDiffEditorInput && other.file.toString() === this.file.toString();
	}

	// Not convertible to a plain diff: it must keep the AI CLI pane and actions.
	override toUntyped(): undefined {
		return undefined;
	}
}

interface ISerializedAiCliDiff {
	readonly file: string;
}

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
