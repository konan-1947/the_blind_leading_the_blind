/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Event } from '../../../../../base/common/event.js';
import { URI } from '../../../../../base/common/uri.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';

export type AgentModeStyle = 'review' | 'watch';

export const IAiCliAgentModeService = createDecorator<IAiCliAgentModeService>('aiCliAgentModeService');

/**
 * Agent mode. Since CP14 the editor area is the Agent panel and Agent mode is always on (`active`
 * is always true, `toggle` does nothing); `enter` / `exit` open and close the CP13 Agent page
 * (a webview editor kept until it is removed), which still hosts Introduce, Settings and the diff
 * preview. The implementation is `AiCliAgentModeService` (agentMode.ts).
 */
export interface IAiCliAgentModeService {
	readonly _serviceBrand: undefined;

	readonly active: boolean;
	readonly style: AgentModeStyle;
	/** Fires with the new `active`. */
	readonly onDidChange: Event<boolean>;

	enter(): Promise<void>;
	exit(): Promise<void>;
	toggle(): Promise<void>;

	/** Brings the Agent panel to front and puts the cursor in its terminal (the extension's `focusAgentTerminal`). */
	focusAgent(): void;
	/** Brings the Agent panel to front. */
	revealPanel(preserveFocus: boolean): void;
	/** The PENDING FILES view's header buttons, run in the Agent panel's page. */
	toggleDiffPreview(): void;
	showIntroduce(): void;
	showSettings(): void;

	/** The pending file the panel's preview shows (its path as the pending list has it), undefined when none. */
	readonly onDidChangePreviewActiveFile: Event<string | undefined>;
	/** A preview (diff or file) covers the panel's terminal. */
	readonly onDidChangePreviewVisibility: Event<boolean>;
	/** Shows a file inside the Agent panel (a file tab in Watch, its diff preview when pending, else the file preview); false outside Agent mode. */
	openFileInAgent(file: URI): boolean;
	/** Shows a pending file inside the Agent panel; false when it is not pending or Agent mode is off. */
	openPendingFileInAgent(file: URI): boolean;

	/** Files the user sent to an editor beside the panel on purpose: they are not routed into the panel. */
	readonly onDidChangeOpenedBeside: Event<void>;
	/** Opens the file with its own editor in a group beside, keeping the focus where it is. */
	openBeside(file: URI): Promise<void>;
	isOpenedBeside(file: URI): boolean;
	forgetOpenedBeside(file: URI): void;
	hasOpenedBeside(): boolean;
	/** Closes the editors opened beside the panel and gives the focus back to its terminal. */
	closeBesideEditors(): Promise<void>;
}
