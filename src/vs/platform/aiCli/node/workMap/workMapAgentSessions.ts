/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { promises as fs } from 'fs';
import { join } from '../../../../base/common/path.js';
import { workMapsRoot } from './workMapLocation.js';

/** In the folder of the maps; no project's folder starts with a dot */
export const AGENT_STARTED_DIR = '.agent-started';

/**
 * Remembers which conversations an agent started (sub sessions), so their first message is never
 * taken for the user's words: a chat loses the link to its parent when that one is closed. One
 * empty file per conversation id, as several windows (processes) add to them.
 */
export class AgentStartedSessions {

	constructor(private readonly dir = join(workMapsRoot(), AGENT_STARTED_DIR)) { }

	async has(sessionId: string): Promise<boolean> {
		try {
			await fs.access(join(this.dir, sessionId));
			return true;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
				return false;
			}
			throw error;
		}
	}

	async add(sessionId: string): Promise<void> {
		await fs.mkdir(this.dir, { recursive: true, mode: 0o700 });
		await fs.writeFile(join(this.dir, sessionId), '');
	}
}
