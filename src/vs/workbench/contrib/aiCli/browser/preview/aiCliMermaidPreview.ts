/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Codicon } from '../../../../../base/common/codicons.js';
import { Disposable, DisposableStore, IReference } from '../../../../../base/common/lifecycle.js';
import { Schemas } from '../../../../../base/common/network.js';
import { URI } from '../../../../../base/common/uri.js';
import { ITextModel } from '../../../../../editor/common/model.js';
import { ILanguageService } from '../../../../../editor/common/languages/language.js';
import { IModelService } from '../../../../../editor/common/services/model.js';
import { IResolvedTextEditorModel, ITextModelContentProvider, ITextModelService } from '../../../../../editor/common/services/resolverService.js';
import { localize2 } from '../../../../../nls.js';
import { Action2, MenuId, registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { ContextKeyExpr } from '../../../../../platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { EditorResourceAccessor, SideBySideEditor } from '../../../../common/editor.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { wrapMermaid } from '../../common/mermaidFence.js';

const MERMAID_FILE = ContextKeyExpr.regex('resourceExtname', /^\.(mmd|mermaid)$/i);

export function toMermaidPreviewUri(file: URI): URI {
	return URI.from({ scheme: Schemas.aiCliMermaid, path: file.path, query: file.toString() });
}

/**
 * Serves `ai-cli-mermaid:` models: a Mermaid file wrapped in a ```mermaid fence, kept in
 * step with the file's own model (unsaved edits and agent writes alike), so the Markdown
 * preview (with the built-in mermaid-markdown-features) renders and refreshes it.
 */
export class AiCliMermaidPreviewProvider extends Disposable implements IWorkbenchContribution, ITextModelContentProvider {

	static readonly ID = 'workbench.contrib.aiCli.mermaidPreview';

	constructor(
		@ITextModelService private readonly textModelService: ITextModelService,
		@IModelService private readonly modelService: IModelService,
		@ILanguageService private readonly languageService: ILanguageService,
	) {
		super();
		this._register(textModelService.registerTextModelContentProvider(Schemas.aiCliMermaid, this));
	}

	async provideTextContent(resource: URI): Promise<ITextModel | null> {
		const existing = this.modelService.getModel(resource);
		if (existing) {
			return existing;
		}
		let file: URI;
		try {
			file = URI.parse(resource.query);
		} catch {
			return null;
		}
		let source: IReference<IResolvedTextEditorModel>;
		try {
			source = await this.textModelService.createModelReference(file);
		} catch {
			return null;
		}
		const raced = this.modelService.getModel(resource);
		if (raced) {
			source.dispose();
			return raced;
		}
		const sourceModel = source.object.textEditorModel;
		const model = this.modelService.createModel(wrapMermaid(sourceModel.getValue()), this.languageService.createById('markdown'), resource);
		const store = new DisposableStore();
		store.add(source);
		store.add(sourceModel.onDidChangeContent(() => model.setValue(wrapMermaid(sourceModel.getValue()))));
		store.add(model.onWillDispose(() => store.dispose()));
		return model;
	}
}

class PreviewMermaidAction extends Action2 {
	constructor() {
		super({
			id: 'aiCli.previewMermaid',
			title: localize2('aiCli.previewMermaid', "Open Mermaid Preview"),
			category: localize2('aiCli', "AI CLI"),
			icon: Codicon.openPreview,
			f1: true,
			precondition: MERMAID_FILE,
			menu: [
				{ id: MenuId.EditorTitle, when: MERMAID_FILE, group: 'navigation' },
				{ id: MenuId.ExplorerContext, when: MERMAID_FILE, group: 'navigation', order: 30 },
			],
		});
	}

	async run(accessor: ServicesAccessor, arg?: unknown): Promise<void> {
		const editorService = accessor.get(IEditorService);
		const commandService = accessor.get(ICommandService);
		const file = URI.isUri(arg) ? arg : EditorResourceAccessor.getCanonicalUri(editorService.activeEditor, { supportSideBySide: SideBySideEditor.PRIMARY });
		if (file) {
			await commandService.executeCommand('markdown.showPreview', toMermaidPreviewUri(file));
		}
	}
}

export function registerMermaidPreview(): void {
	registerAction2(PreviewMermaidAction);
}
