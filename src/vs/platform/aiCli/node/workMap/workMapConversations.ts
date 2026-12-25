/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { promises as fs } from 'fs';
import { Limiter } from '../../../../base/common/async.js';
import { join } from '../../../../base/common/path.js';
import { IWorkMapTranscript } from '../../common/workMap.js';
import { cleanTitle, readEnds, titleSource } from '../claude/claudeSessionTitle.js';

/** Transcripts read at once */
const MAX_READS = 8;
const TIMESTAMP = /"timestamp":"([^"\\]+)"/g;

interface IKnownTranscript {
	/** Path, size and time of the file when it was read */
	readonly stamp: string;
	readonly about: Omit<IWorkMapTranscript, 'sessionId' | 'canResume'>;
}

/** What the transcripts say of conversations. Reads only their ends, and those only when they changed. */
export class WorkMapConversations {

	private readonly known = new Map<string, IKnownTranscript>();

	constructor(private readonly configDir: () => string) { }

	/** The conversations asked for, then the others a chat of the folder can resume: no goal names those */
	async read(folder: string, sessionIds: readonly string[]): Promise<IWorkMapTranscript[]> {
		const projects = join(this.configDir(), 'projects');
		// Named after the chat's folder, as ClaudeSessionService looks them up
		const own = join(projects, folder.replace(/[^a-zA-Z0-9]/g, '-'));
		const asked = new Set(sessionIds);
		const files = await findTranscripts(projects, own, asked);
		const limiter = new Limiter<IWorkMapTranscript>(MAX_READS);
		try {
			const all = await Promise.all([...asked, ...[...files.keys()].filter(id => !asked.has(id)).sort()].map(sessionId => limiter.queue(async () => {
				const found = files.get(sessionId);
				const about = found && await this.about(sessionId, found.file);
				return { sessionId, ...about, canResume: !!about && found.dir === own };
			})));
			return all.filter(({ sessionId, title, prompt }) => asked.has(sessionId) || title || prompt);
		} finally {
			limiter.dispose();
		}
	}

	private async about(sessionId: string, file: string): Promise<IKnownTranscript['about'] | undefined> {
		try {
			const { size, mtimeMs } = await fs.stat(file);
			const stamp = `${file}:${size}:${mtimeMs}`;
			let known = this.known.get(sessionId);
			if (known?.stamp !== stamp) {
				const { head, tail } = await readEnds(file);
				const times = (text: string) => [...text.matchAll(TIMESTAMP)].map(match => Date.parse(match[1])).filter(time => !isNaN(time));
				const first = times(head);
				// The file's own time only as a last resort: it also changes without activity (see resumeVisibility.ts)
				const startedAt = first.at(0) ?? mtimeMs;
				const lastActivityAt = times(tail).at(-1) ?? (tail ? mtimeMs : first.at(-1) ?? mtimeMs);
				const { title, prompt } = titleSource(head, tail);
				known = { stamp, about: { title, ...prompt ? { prompt: cleanTitle(prompt) } : {}, startedAt, lastActivityAt } };
				this.known.set(sessionId, known);
			}
			return known.about;
		} catch {
			return undefined; // deleted meanwhile
		}
	}
}

/** The transcripts of `sessionIds`, and all of `own`. Lists each project folder once instead of probing it for every id; the transcript in `own` wins. */
async function findTranscripts(projects: string, own: string, sessionIds: ReadonlySet<string>): Promise<Map<string, { readonly dir: string; readonly file: string }>> {
	const found = new Map<string, { readonly dir: string; readonly file: string }>();
	const folders = await fs.readdir(projects).catch((): string[] => []);
	await Promise.all(folders.map(async folder => {
		const dir = join(projects, folder);
		for (const name of await fs.readdir(dir).catch((): string[] => [])) {
			const sessionId = name.endsWith('.jsonl') ? name.slice(0, -'.jsonl'.length) : '';
			if (dir === own ? sessionId : sessionIds.has(sessionId) && !found.has(sessionId)) {
				found.set(sessionId, { dir, file: join(dir, name) });
			}
		}
	}));
	return found;
}
