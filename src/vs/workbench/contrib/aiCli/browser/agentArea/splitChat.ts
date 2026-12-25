/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { EditorInput } from '../../../../common/editor/editorInput.js';
import { GroupDirection, IEditorGroup, IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';

/** Splits the agent area: argument `ISplitArguments`, or the group of an `IEditorCommandsContext` */
export const SPLIT_CHAT_COMMAND_ID = 'aiCli.agentArea.split';

export interface ISplitArguments {
	/** Id of the Claude UI chat to move; without it the group's tab in front */
	readonly chat?: string;
	/** Below its group instead of right of it */
	readonly down?: boolean;
	readonly groupId?: number;
}

/**
 * Moves a tab to a new group beside its own, as the tab menu's Split does. The only tab of its group
 * stays: moving it would leave nothing to be beside, so the new group gets a new chat (`openChat`).
 */
export function splitTab(groups: Pick<IEditorGroupsService, 'addGroup' | 'activateGroup'>, group: IEditorGroup, editor: EditorInput | undefined, direction: GroupDirection, openChat: (groupId: number) => void): void {
	const moved = editor ?? group.activeEditor;
	if (!moved) {
		return;
	}
	const target = groups.addGroup(group, direction);
	if (group.count > 1) {
		group.moveEditor(moved, target);
		groups.activateGroup(target);
		target.focus();
	} else {
		openChat(target.id);
	}
}
