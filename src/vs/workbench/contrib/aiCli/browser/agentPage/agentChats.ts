/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** The view the Agent page is shown in outside Agent mode (in Agent mode it is the Agent panel) */
export const AI_CLI_TERMINAL_VIEW_ID = 'aiCli.terminal';

// The Claude UI and OMP tabs are editors now (CP14): their services moved out of the Agent page
export { IAiCliClaudeChats } from '../claudeUi/claudeChats.js';
export type { IClaudeChatInfo } from '../claudeUi/claudeChats.js';
export { IAiCliOmpTabs } from '../omp/ompTabs.js';
export type { IOmpTabInfo } from '../omp/ompTabs.js';
