/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** An AI CLI that can run in an agent terminal. */
export interface IAgentCli {
	readonly id: string;
	readonly label: string;
	/** Looked up on PATH */
	readonly command: string;
}

export const AGENT_CLIS: readonly IAgentCli[] = [
	{ id: 'claude', label: 'Claude Code', command: 'claude' },
	{ id: 'opencode', label: 'OpenCode', command: 'opencode' },
	{ id: 'copilot', label: 'Copilot', command: 'copilot' },
	{ id: 'codex', label: 'Codex', command: 'codex' },
	{ id: 'pi', label: 'Pi', command: 'pi' },
];

/** Where an agent CLI of `AGENT_CLIS` was found; absent when it was not. */
export interface IAgentCliLocation {
	readonly id: string;
	readonly path: string;
}
