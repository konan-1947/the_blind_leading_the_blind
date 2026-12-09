/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { Schemas } from '../../../../../base/common/network.js';
import { ITextModel } from '../../../../../editor/common/model.js';
import { ILanguageService } from '../../../../../editor/common/languages/language.js';
import { IModelService } from '../../../../../editor/common/services/model.js';
import { ITextModelContentProvider, ITextModelService } from '../../../../../editor/common/services/resolverService.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { fromBaselineUri, toBaselineUri } from '../../common/aiCli.js';
import { IAiCliDiffService } from './aiCliDiffService.js';

/** How long a restored diff tab waits for the extension to report its baseline. */
const RESTORE_WAIT_MS = 30_000;

/**
 * Serves `ai-cli-baseline:` models (the original side of AI CLI diffs) and
 * keeps them in sync with the baselines, so open diff editors recompute when a
 * hunk is accepted.
 */
export class AiCliBaselineProvider extends Disposable implements IWorkbenchContribution, ITextModelContentProvider {

	static readonly ID = 'workbench.contrib.aiCli.baselineProvider';

	constructor(
		@ITextModelService textModelService: ITextModelService,
		@IModelService private readonly modelService: IModelService,
		@ILanguageService private readonly languageService: ILanguageService,
		@IAiCliDiffService private readonly diffModel: IAiCliDiffService,
	) {
		super();
		this._register(textModelService.registerTextModelContentProvider(Schemas.aiCliBaseline, this));
		this._register(diffModel.onDidChange(files => {
			for (const file of files) {
				const model = this.modelService.getModel(toBaselineUri(file));
				const baseline = diffModel.get(file);
				if (model && baseline && model.getValue() !== baseline.content) {
					model.setValue(baseline.content);
				}
			}
		}));
	}

	async provideTextContent(resource: URI): Promise<ITextModel | null> {
		const existing = this.modelService.getModel(resource);
		if (existing) {
			return existing;
		}
		const file = fromBaselineUri(resource);
		if (!file) {
			return null;
		}
		const baseline = await this.diffModel.whenKnown(file, RESTORE_WAIT_MS);
		const language = this.languageService.createByFilepathOrFirstLine(file, baseline?.content.split(/\r?\n/, 1)[0]);
		return this.modelService.getModel(resource) ?? this.modelService.createModel(baseline?.content ?? '', language, resource);
	}
}
