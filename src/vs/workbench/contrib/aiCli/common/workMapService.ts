/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '../../../../base/common/event.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { IWorkMapSnapshot } from '../../../../platform/aiCli/common/workMap.js';

export const IAiCliWorkMapService = createDecorator<IAiCliWorkMapService>('aiCliWorkMapService');

/** A Claude conversation the work map mentions, that is open in this window, or that this folder can open again. */
export interface IWorkMapConversation {
	/** The CLI's session id, as in the journal */
	readonly sessionId: string;
	/** Its title in the transcript; undefined when the transcript is gone or has none */
	readonly title: string | undefined;
	/** The start of its first message, when it has no title */
	readonly prompt?: string;
	/** Epoch ms; undefined when its transcript is gone */
	readonly startedAt: number | undefined;
	readonly lastActivityAt: number | undefined;
	/** The user's last message in it, as typed (the start of it), and when (epoch ms) */
	readonly lastSaid?: { readonly text: string; readonly at: number };
	/** The key of its row in `IAiCliSessionsService.rows()` while it is open in this window (or runs outside it); of several, the one in front or last in front */
	readonly rowKey: string | undefined;
	/** Its transcript exists, so it can be opened again */
	readonly canOpen: boolean;
}

export interface IWorkMapState {
	readonly projectName: string;
	readonly map: IWorkMapSnapshot;
	/** By session id */
	readonly conversations: ReadonlyMap<string, IWorkMapConversation>;
}

/** The work map of the window's project, for the sidebar: read only, the agents write it. */
export interface IAiCliWorkMapService {
	readonly _serviceBrand: undefined;

	/** The map, the open sessions or their conversations changed. */
	readonly onDidChange: Event<void>;

	/**
	 * What is known now; undefined until loaded, without a folder, or with the work map turned off.
	 * Nothing is loaded (and no host process started) before the first `load`.
	 */
	readonly state: IWorkMapState | undefined;

	/** The last read failed: `state` is what was known before, if anything. It is read again on later changes. */
	readonly failed: boolean;

	/** Called by the view when it becomes visible: loads the map and follows its changes from then on. */
	load(): Promise<void>;

	/** Shows the conversation's chat: its open tab, else a new chat that resumes it. */
	open(sessionId: string): Promise<void>;

	/** Opens a chat in which Claude puts the folder's earlier conversations on the map. Returns the chat's id. */
	buildFromHistory(): string;

	/** Opens a chat in which Claude words all goals and approaches of the map anew, once the user agreed. */
	rebuild(): void;
}
