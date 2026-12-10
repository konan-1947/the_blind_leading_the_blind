/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { Schemas } from '../../../../../base/common/network.js';
import { EditorCloseContext, GroupModelChangeKind } from '../../../../common/editor.js';
import { EditorInput } from '../../../../common/editor/editorInput.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { FILE_EDITOR_INPUT_ID } from '../../../files/common/files.js';
import { IAiCliAgentModeService } from './agentModeService.js';

/** `CustomEditorInput.typeId` (custom editors: image preview, other extensions' viewers) */
const CUSTOM_EDITOR_INPUT_ID = 'workbench.editors.webviewEditor';

/** What the router does with an editor opened (or brought to front) while Agent mode is on */
export const enum AgentRoute {
	/** Left where it is */
	Keep,
	/** Closed, and shown inside the Agent panel instead */
	IntoPanel,
}

export interface IRoutedEditor {
	readonly typeId: string;
	readonly resource: { readonly scheme: string } | undefined;
	/** Custom editors' view type */
	readonly viewType?: string;
	isDirty(): boolean;
}

/**
 * The extension's `autoRouteTab` in Agent mode. Text editors and custom editors of files would
 * cover the Agent panel, so they close and the file shows inside the panel. Kept: files the user
 * sent beside the panel on purpose, text editors with unsaved edits (closing them would ask to
 * save or lose the edits), AI CLI's own editors, and everything that is not a file.
 */
export function agentRoute(editor: IRoutedEditor, openedBeside: boolean): AgentRoute {
	if (editor.resource?.scheme !== Schemas.file || openedBeside) {
		return AgentRoute.Keep;
	}
	if (editor.typeId === CUSTOM_EDITOR_INPUT_ID) {
		return editor.viewType?.startsWith('aiCli.') ? AgentRoute.Keep : AgentRoute.IntoPanel;
	}
	if (editor.typeId === FILE_EDITOR_INPUT_ID) {
		return editor.isDirty() ? AgentRoute.Keep : AgentRoute.IntoPanel;
	}
	return AgentRoute.Keep;
}

/** Routes the editors opened in Agent mode (see `agentRoute`) and forgets files opened beside once their editors close. */
export class AiCliAgentModeRouting extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.agentModeRouting';

	constructor(
		@IAiCliAgentModeService private readonly agentModeService: IAiCliAgentModeService,
		@IEditorService editorService: IEditorService,
		@IEditorGroupsService private readonly editorGroupsService: IEditorGroupsService,
	) {
		super();
		this._register(editorService.onDidEditorsChange(({ groupId, event }) => {
			if (event.editor && (event.kind === GroupModelChangeKind.EDITOR_OPEN || event.kind === GroupModelChangeKind.EDITOR_ACTIVE)) {
				this.route(groupId, event.editor);
			}
		}));
		this._register(editorService.onDidCloseEditor(({ editor, context }) => {
			const file = editor.resource;
			if (file && context !== EditorCloseContext.MOVE && !editorService.findEditors(file).length) {
				agentModeService.forgetOpenedBeside(file);
			}
		}));
	}

	private route(groupId: number, editor: EditorInput): void {
		if (!this.agentModeService.active || !editor.resource) {
			return;
		}
		const routed: IRoutedEditor = { typeId: editor.typeId, resource: editor.resource, viewType: (editor as EditorInput & { viewType?: string }).viewType, isDirty: () => editor.isDirty() };
		if (agentRoute(routed, this.agentModeService.isOpenedBeside(editor.resource)) !== AgentRoute.IntoPanel) {
			return;
		}
		const file = editor.resource;
		// After the open settles, as the extension did (the tab was closed from its onDidChangeTabs)
		setTimeout(() => {
			const group = this.editorGroupsService.getGroup(groupId);
			if (this._store.isDisposed || !group?.contains(editor) || editor.isDirty()) {
				return;
			}
			// False while the panel is still loading: the editor then stays
			if (this.agentModeService.openFileInAgent(file)) {
				void group.closeEditor(editor, { preserveFocus: true });
			}
		}, 0);
	}
}
