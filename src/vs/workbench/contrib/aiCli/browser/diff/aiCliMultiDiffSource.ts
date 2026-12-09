/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ValueWithChangeEvent } from '../../../../../base/common/event.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { Schemas } from '../../../../../base/common/network.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize, localize2 } from '../../../../../nls.js';
import { Action2 } from '../../../../../platform/actions/common/actions.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { IMultiDiffSourceResolver, IMultiDiffSourceResolverService, IResolvedMultiDiffSource, MultiDiffEditorItem } from '../../../multiDiffEditor/browser/multiDiffSourceResolverService.js';
import { AiCliHasPending, AiCliMultiDiffItem, toBaselineUri } from '../../common/aiCli.js';
import { IAiCliDiffService } from './aiCliDiffService.js';

/** The multi diff of every pending file. */
export const AI_CLI_PENDING_URI = URI.from({ scheme: Schemas.aiCliPending, path: '/' });

/** Lists all pending files (in file tree order) for the "All AI Changes" multi diff editor. */
export class AiCliMultiDiffSource extends Disposable implements IWorkbenchContribution, IMultiDiffSourceResolver {

	static readonly ID = 'workbench.contrib.aiCli.multiDiffSource';

	constructor(
		@IMultiDiffSourceResolverService resolverService: IMultiDiffSourceResolverService,
		@IAiCliDiffService private readonly diffModel: IAiCliDiffService,
	) {
		super();
		this._register(resolverService.registerResolver(this));
	}

	canHandleUri(uri: URI): boolean {
		return uri.scheme === Schemas.aiCliPending;
	}

	private resources: ValueWithChangeEvent<readonly MultiDiffEditorItem[]> | undefined;

	async resolveDiffSource(_uri: URI): Promise<IResolvedMultiDiffSource> {
		if (!this.resources) {
			const resources = this.resources = new ValueWithChangeEvent<readonly MultiDiffEditorItem[]>(this.items());
			this._register(this.diffModel.onDidChange(() => resources.value = this.items()));
		}
		return { resources: this.resources };
	}

	private items(): MultiDiffEditorItem[] {
		return this.diffModel.files().map(file => new MultiDiffEditorItem(toBaselineUri(file), file, file, undefined, { [AiCliMultiDiffItem.key]: true }));
	}
}

export class ViewAllAiChangesAction extends Action2 {
	static readonly ID = 'aiCli.viewAllChanges';

	constructor() {
		super({
			id: ViewAllAiChangesAction.ID,
			title: localize2('aiCli.viewAllChanges', "View All AI Changes"),
			category: localize2('aiCli', "AI CLI"),
			f1: true,
			precondition: AiCliHasPending,
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		await accessor.get(IEditorService).openEditor({
			multiDiffSource: AI_CLI_PENDING_URI,
			label: localize('aiCli.allChanges', "All AI Changes"),
			options: { pinned: true },
		});
	}
}
