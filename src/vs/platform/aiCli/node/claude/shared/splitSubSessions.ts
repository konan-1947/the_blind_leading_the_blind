/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * What the chat's "Split into sub sessions" button (Ctrl+Enter) sends along with a message: only
 * an instruction to the agent. An `ide_` tag, so that what reads the user's own words back from a
 * transcript (work map quotes, chat titles) leaves it out like the other context the editor adds.
 */
const TAG = 'ide_split_sub_sessions';

export const SPLIT_SUB_SESSIONS_INSTRUCTION = `<${TAG}>
The user pressed "Split into sub sessions": split the work into independent parts and hand them to sub sessions that run in parallel.
- The work is what the user asks for in this message; if they wrote nothing in it, it is the work discussed just before.
- Start each part with the mcp__tabs__session_spawn tool, all of them in one message so that they run at the same time. Do not use the Agent tool for this.
- A sub session does not see this conversation: put the goal, the context, the files to start from and what to report back in its prompt.
- Every sub session that changes files works in its own git worktree.
- After starting them say in a line or two what each one does, and end your turn: the user can go on talking to you meanwhile. Each answer comes into this chat by itself.
- While others are still running, only note briefly what came in. When the last one has finished, check their results and give the user one combined summary.
If the work cannot be split usefully, or you do not have that tool, say so in one sentence and do the work yourself.
</${TAG}>`;

const SENT = new RegExp(`^\\s*<${TAG}>[\\s\\S]*?</${TAG}>\\s*`);

/** The rest of a message text that starts with the instruction; undefined when it does not. */
export function withoutSplitInstruction(text: string): string | undefined {
	return SENT.test(text) ? text.replace(SENT, '') : undefined;
}
