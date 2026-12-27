/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { promises as fs } from 'fs';
import { join } from '../../../../base/common/path.js';
import { IWorkMapTranscript } from '../../common/workMap.js';
import { WorkMapConversations } from './workMapConversations.js';
import { WorkMapError } from './workMapStore.js';
import { IWorkMapUtterance, readDialogue } from './workMapTranscript.js';

/** Well below what the CLI takes from a tool, also in languages with many tokens for each letter */
const PART_CHARS = 24_000;
/** The start tells what it is about, the end how it came out */
const USER_CHARS: readonly [number, number] = [2000, 500];
const AGENT_CHARS: readonly [number, number] = [700, 500];

/** The earlier conversations of a folder, as text for the agent that puts them on the work map. */
export class WorkMapHistory {

	private readonly conversations: WorkMapConversations;
	/** The conversation read last: it is read part by part, and may be hundreds of megabytes */
	private last: { readonly stamp: string; readonly dialogue: readonly IWorkMapUtterance[] } | undefined;

	constructor(private readonly folder: string, private readonly configDir: () => string) {
		this.conversations = new WorkMapConversations(configDir);
	}

	/** Oldest first, without those in `except`; empty when there are none */
	async list(except: ReadonlySet<string>): Promise<string> {
		const found = (await this.all()).filter(({ sessionId }) => !except.has(sessionId)).sort((a, b) => (a.lastActivityAt ?? 0) - (b.lastActivityAt ?? 0));
		return found.length ? [
			`${found.length} conversations are not on the work map yet, oldest first (id, last used, title):`,
			...found.map(({ sessionId, title, prompt, lastActivityAt }) => `${sessionId}  ${day(lastActivityAt)}  ${title ?? prompt}`),
		].join('\n') : '';
	}

	/** @param part 1-based */
	async read(sessionId: string, part: number, startedByAgent: boolean): Promise<string> {
		const { file } = await this.find(sessionId);
		const { size, mtimeMs } = await fs.stat(file);
		const stamp = `${file}:${size}:${mtimeMs}`;
		if (this.last?.stamp !== stamp) {
			this.last = { stamp, dialogue: await readDialogue(file) };
		}
		const parts = toParts(this.last.dialogue.map(({ who, text, at, opening }) => {
			const speaker = who === 'agent' ? 'AGENT' : opening && startedByAgent ? 'PARENT AGENT (not the user)' : 'USER';
			return `[${day(at)}] ${speaker}: ${shorten(text, who === 'agent' ? AGENT_CHARS : USER_CHARS)}`;
		}));
		if (!parts.length) {
			return 'Nothing was said in this conversation.';
		}
		if (part > parts.length) {
			throw new WorkMapError(`this conversation has only ${parts.length} part(s)`);
		}
		return `Part ${part} of ${parts.length}. "[…]" marks what was left out: do not quote across it.\n\n${parts[part - 1]}`;
	}

	/** Only conversations of the folder: the id comes from the agent */
	async find(sessionId: string): Promise<IWorkMapTranscript & { readonly file: string }> {
		const found = (await this.all()).find(conversation => conversation.sessionId === sessionId);
		if (!found) {
			throw new WorkMapError(`there is no earlier conversation "${sessionId}" in this folder`);
		}
		return { ...found, file: join(this.configDir(), 'projects', this.folder.replace(/[^a-zA-Z0-9]/g, '-'), `${sessionId}.jsonl`) };
	}

	private all(): Promise<IWorkMapTranscript[]> {
		return this.conversations.read(this.folder, []);
	}
}

function day(time: number | string | undefined): string {
	const date = new Date(time ?? NaN);
	return isNaN(date.getTime()) ? 'unknown day' : date.toISOString().slice(0, 10);
}

function shorten(text: string, [start, end]: readonly [number, number]): string {
	return text.length <= start + end ? text : `${text.slice(0, start)} […] ${text.slice(-end)}`;
}

function toParts(texts: readonly string[]): string[] {
	const parts: string[] = [];
	for (const text of texts) {
		const last = parts.at(-1);
		if (last !== undefined && last.length + text.length < PART_CHARS) {
			parts[parts.length - 1] = `${last}\n\n${text}`;
		} else {
			parts.push(text);
		}
	}
	return parts;
}
