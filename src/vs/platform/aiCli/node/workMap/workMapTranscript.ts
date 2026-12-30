/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { promises as fs } from 'fs';
import { Sequencer } from '../../../../base/common/async.js';
import { LRUCache } from '../../../../base/common/map.js';
import { IWorkMapTranscript } from '../../common/workMap.js';

const CHUNK_BYTES = 1024 * 1024;
/** How much of what was already read is compared to notice a replaced file */
const FINGERPRINT_BYTES = 1024;
const NEWLINE = 10;
/** How far back the user's last message is looked for: between two of them an agent may write a lot */
const LAST_SAID_BYTES = 64 * 1024 * 1024;
const FIRST_CHUNK_BYTES = 64 * 1024;
const LAST_SAID_CHARS = 200;
/** Shorter quotes ("ok") are found in too many messages: they must be a whole one */
export const MIN_PARTIAL_QUOTE_CHARS = 8;

/** What the permission prompts and the CLI answer a tool call with when the user turns it down with words of their own */
const REJECTION = /^The user doesn't want to proceed with this (?:tool use|plan yet)\.[^\n]* the user said:\n([\s\S]+)$/i;
/** A slash command the user typed; those the agent runs have no slash in the name */
const SLASH_COMMAND = /^\s*<command-(?:name|message)>[\s\S]*?<command-name>\/|^\s*<command-name>\//;
const CLEAR_COMMAND = /^\s*(?:<command-message>[^<]*<\/command-message>\s*)?<command-name>\/(?:clear|reset|new)<\/command-name>/;
/** Messages the CLI, the editor or this app write as the user. Not every tag: users write about `<Button>` too */
const WRAPPED = /^(?:\[Request interrupted by user|<(?:command-|local-command-|bash-|ide_|system-|mcp-|task-notification|tab-result|cross-session-message|agent-message|teammate-message|user-prompt-submit-hook|user-memory-input|remote-review|fork-boilerplate|persisted-output|tool_use_error|browser_instruction|browser tabGroupId=|terminal name=|channel source=|event nonce=))/;

/** The part of a transcript line that matters here; all of it may be missing. */
interface ITranscriptEntry {
	readonly type?: string;
	/** ISO time */
	readonly timestamp?: string;
	readonly isSidechain?: boolean;
	readonly isMeta?: boolean;
	readonly isCompactSummary?: boolean;
	/** Who wrote it; missing in most entries */
	readonly origin?: IOrigin;
	readonly message?: { readonly content?: Content };
	/** type=attachment: among others, a message sent while a turn was running */
	readonly attachment?: { readonly type?: string; readonly commandMode?: string; readonly prompt?: Content; readonly origin?: IOrigin };
	readonly toolUseResult?: {
		readonly answers?: Record<string, unknown>;
		readonly annotations?: Record<string, { readonly notes?: string; readonly unanswered?: string } | null>;
		/** Typed instead of choosing an option */
		readonly response?: string;
		readonly afkTimeoutMs?: number;
	};
	readonly sourceToolUseID?: string;
	readonly planContent?: string;
	readonly planFeedback?: string;
}

type Content = string | readonly (IContentBlock | null)[];

interface IOrigin {
	readonly kind?: string;
}

interface IContentBlock {
	readonly type?: string;
	readonly text?: string;
	readonly id?: string;
	readonly name?: string;
	readonly tool_use_id?: string;
	readonly is_error?: boolean;
	readonly content?: Content;
}

interface IUserText {
	/** Normalized */
	readonly text: string;
	/** Part of the first message, which a parent agent writes in a sub session */
	readonly opening: boolean;
}

/** Something said in a conversation, for an agent that reads it afterwards */
export interface IWorkMapUtterance {
	readonly who: 'user' | 'agent';
	/** As written */
	readonly text: string;
	/** ISO time, when known */
	readonly at?: string;
	/** Part of the first message, which a parent agent writes in a sub session */
	readonly opening: boolean;
}

interface ITranscriptState {
	/** Filled only when the whole conversation is asked for */
	readonly dialogue?: IWorkMapUtterance[];
	/** Up to where the file was read, always after a whole line */
	offset: number;
	/** The bytes before `offset` */
	fingerprint: Buffer;
	hasOpening: boolean;
	readonly questionIds: Set<string>;
	readonly texts: IUserText[];
}

function newState(dialogue?: IWorkMapUtterance[]): ITranscriptState {
	return { dialogue, offset: 0, fingerprint: Buffer.alloc(0), hasOpening: false, questionIds: new Set(), texts: [] };
}

/** Quotes are compared without quotation marks, case and white space differences. */
export function normalizeQuote(text: string): string {
	return text.normalize('NFC').toLowerCase().replace(/[“”"'‘’]/g, '').replace(/\s+/g, ' ').trim();
}

/** Looks up what the user typed in Claude transcripts, reading only what was added since the last time. */
export class WorkMapTranscripts {

	private readonly states = new LRUCache<string, ITranscriptState>(20);
	private readonly reads = new Sequencer();

	/** Whether the user wrote `quote` in the conversation; undefined when there is no transcript. */
	async userWrote(transcriptPath: string, startedByAgent: boolean, quote: string): Promise<boolean | undefined> {
		const state = await this.reads.queue(() => this.read(transcriptPath));
		const wanted = normalizeQuote(quote);
		return state && wanted.length > 0 && state.texts.some(({ text, opening }) =>
			!(opening && startedByAgent) && (wanted.length >= MIN_PARTIAL_QUOTE_CHARS ? containsWords(text, wanted) : text === wanted));
	}

	private async read(file: string): Promise<ITranscriptState | undefined> {
		let handle: fs.FileHandle;
		try {
			handle = await fs.open(file, 'r');
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
				this.states.delete(file);
				return undefined;
			}
			throw error;
		}
		try {
			let state = this.states.get(file);
			if (!state || !state.fingerprint.equals(await readBefore(handle, state.offset))) {
				state = newState();
			}
			// Not kept while half read: an error below must not leave offset and fingerprint apart
			this.states.delete(file);
			await readNewLines(handle, state);
			state.fingerprint = await readBefore(handle, state.offset);
			this.states.set(file, state);
			return state;
		} finally {
			await handle.close();
		}
	}
}

/**
 * What the user said and what the agent answered at the end of each turn: not its steps on the way,
 * which are most of a transcript.
 */
export async function readDialogue(file: string): Promise<readonly IWorkMapUtterance[]> {
	const dialogue: IWorkMapUtterance[] = [];
	const handle = await fs.open(file, 'r');
	try {
		await readNewLines(handle, newState(dialogue));
	} finally {
		await handle.close();
	}
	return dialogue.filter(({ who }, i) => who === 'user' || dialogue[i + 1]?.who !== 'agent');
}

type LastSaid = NonNullable<IWorkMapTranscript['lastSaid']>;

/** What `readLastSaid` found, and up to where it looked: always after a whole line */
export interface ILastSaidRead {
	readonly said?: LastSaid;
	readonly offset: number;
	/** Where the parent agent's message ends in a sub session: nothing before it is the user's */
	readonly start: number;
}

/**
 * The user's last message, by the rules of `userWrote`. Reads backwards from the end, as a transcript
 * may be hundreds of megabytes; with `before`, what the last read found, only what was added since.
 */
export async function readLastSaid(file: string, startedByAgent: boolean, before?: ILastSaidRead): Promise<ILastSaidRead> {
	const handle = await fs.open(file, 'r');
	try {
		const { size } = await handle.stat();
		let known = before && before.offset <= size ? before : undefined;
		if (!known && startedByAgent) {
			known = await readOpening(handle);
			if (!known) {
				return { offset: 0, start: 0 }; // the parent's message may still come
			}
		}
		const { said, offset, start } = known ?? { offset: 0, start: 0 };
		let end: number | undefined;
		/** Answers to a question that is further up, newest first */
		const answers: Buffer[] = [];
		for await (const { line, position } of linesBackwards(handle, size, Math.max(start, size - LAST_SAID_BYTES))) {
			// What follows the last newline is read again next time: it may still be being written
			end ??= position;
			if (position < offset && !answers.length) {
				break;
			}
			let found: LastSaid | undefined;
			if (line.includes('"user"') || line.includes('"queued_command"')) {
				found = saidIn(line);
				if (!found && line.includes('"tool_result"') && line.includes('"answers"')) {
					answers.push(line);
				}
			} else if (answers.length && line.includes('AskUserQuestion')) {
				for (const answer of answers) {
					found ??= saidIn(line, answer);
				}
			}
			if (found) {
				return { said: found, offset: end, start };
			}
		}
		return { said, offset: Math.max(offset, end ?? 0), start };
	} finally {
		await handle.close();
	}
}

/** Reads a sub session up to the message its parent wrote; undefined when that is not there. */
async function readOpening(handle: fs.FileHandle): Promise<ILastSaidRead | undefined> {
	const dialogue: IWorkMapUtterance[] = [];
	const state = newState(dialogue);
	await readNewLines(handle, state, () => state.hasOpening || state.offset > LAST_SAID_BYTES);
	// The user may have said something before it, or with it (to a plan)
	return state.hasOpening ? { said: lastSaidOf(dialogue.filter(({ opening }) => !opening)), offset: state.offset, start: state.offset } : undefined;
}

/** What the user says in the last of `lines`; the ones before it are what it answers. */
function saidIn(...lines: readonly Buffer[]): LastSaid | undefined {
	const dialogue: IWorkMapUtterance[] = [];
	const state = newState(dialogue);
	lines.forEach(line => addLine(state, line));
	return lastSaidOf(dialogue);
}

/** The words of the last entry in which the user says something: a message or a dialog may have several parts. */
function lastSaidOf(dialogue: readonly IWorkMapUtterance[]): LastSaid | undefined {
	const words = dialogue.filter(({ who }) => who === 'user');
	const last = words.at(-1)?.at;
	const at = Date.parse(last ?? '');
	if (isNaN(at)) {
		return undefined;
	}
	const text = words.filter(word => word.at === last).map(word => word.text).join('\n');
	const start = [...text.slice(0, 2 * LAST_SAID_CHARS)].slice(0, LAST_SAID_CHARS).join(''); // no half emoji
	return { text: start.length < text.length ? `${start.trimEnd()}…` : text, at };
}

/** The lines between `from` and `end`, last one first; the first one may be cut by `from`. */
async function* linesBackwards(handle: fs.FileHandle, end: number, from: number): AsyncIterable<{ readonly line: Buffer; readonly position: number }> {
	/** The parts read of a line whose beginning is further up */
	let rest: Buffer[] = [];
	for (let length = FIRST_CHUNK_BYTES; end > from; length = Math.min(length * 2, CHUNK_BYTES)) {
		const start = Math.max(from, end - length);
		const chunk = Buffer.allocUnsafe(end - start);
		const { bytesRead } = await handle.read(chunk, 0, chunk.length, start);
		if (bytesRead < chunk.length) {
			return; // the file was cut meanwhile
		}
		let lineEnd = chunk.length;
		while (lineEnd > 0) {
			const newline = chunk.lastIndexOf(NEWLINE, lineEnd - 1);
			if (newline < 0) {
				break;
			}
			const line = Buffer.concat([chunk.subarray(newline + 1, lineEnd), ...rest]);
			rest = [];
			lineEnd = newline;
			yield { line, position: start + newline + 1 };
		}
		rest.unshift(chunk.subarray(0, lineEnd));
		end = start;
	}
	yield { line: Buffer.concat(rest), position: from };
}

/** The last bytes before `offset`; fewer when the file is shorter now. */
async function readBefore(handle: fs.FileHandle, offset: number): Promise<Buffer> {
	const start = Math.max(0, offset - FINGERPRINT_BYTES);
	const buffer = Buffer.alloc(offset - start);
	const { bytesRead } = await handle.read(buffer, 0, buffer.length, start);
	return buffer.subarray(0, bytesRead);
}

/** @param enough asked after each line: stops there */
async function readNewLines(handle: fs.FileHandle, state: ITranscriptState, enough = () => false): Promise<void> {
	const chunk = Buffer.allocUnsafe(CHUNK_BYTES);
	let position = state.offset;
	let partial: Buffer[] = [];
	while (true) {
		const { bytesRead } = await handle.read(chunk, 0, chunk.length, position);
		if (bytesRead === 0) {
			break;
		}
		const data = chunk.subarray(0, bytesRead);
		let start = 0;
		for (let end = data.indexOf(NEWLINE); end >= 0; end = data.indexOf(NEWLINE, start)) {
			addLine(state, Buffer.concat([...partial, data.subarray(start, end)]));
			partial = [];
			start = end + 1;
			state.offset = position + start;
			if (enough()) {
				return;
			}
		}
		if (start < bytesRead) {
			partial.push(Buffer.from(data.subarray(start)));
		}
		position += bytesRead;
	}
	// The last line may be complete without its newline, or still being written: then it is read again next time
	if (partial.length && addLine(state, Buffer.concat(partial))) {
		state.offset = position;
	}
}

/** Returns whether the line was a whole entry that matters. */
function addLine(state: ITranscriptState, line: Buffer): boolean {
	// Most of a big transcript is tool traffic: don't parse what cannot matter
	if (!line.includes('"user"') && !line.includes('AskUserQuestion') && !line.includes('"queued_command"') && !(state.dialogue && line.includes('"assistant"'))) {
		return false;
	}
	let entry: ITranscriptEntry | null;
	try {
		entry = JSON.parse(line.toString('utf8'));
	} catch {
		return false;
	}
	if (entry && !entry.isSidechain && !entry.isMeta && !entry.isCompactSummary && isHuman(entry.origin)) {
		if (entry.type === 'user') {
			addUserEntry(state, entry);
		} else if (entry.type === 'assistant') {
			const answer = state.dialogue ? textsOf(entry.message?.content).join('\n').trim() : '';
			if (answer) {
				state.dialogue?.push({ who: 'agent', text: answer, at: entry.timestamp, opening: false });
			}
			for (const block of blocksOf(entry.message?.content)) {
				if (block?.type === 'tool_use' && block.name === 'AskUserQuestion' && block.id) {
					state.questionIds.add(block.id);
				}
			}
		} else if (entry.type === 'attachment') {
			const queued = entry.attachment;
			if (queued?.type === 'queued_command' && queued.commandMode === 'prompt' && isHuman(queued.origin)) {
				textsOf(queued.prompt).forEach(text => addText(state, typedPart(text), entry.timestamp));
			}
		}
	}
	return true;
}

function addUserEntry(state: ITranscriptState, entry: ITranscriptEntry): void {
	const content = entry.message?.content;
	for (const block of blocksOf(content)) {
		if (block?.type !== 'tool_result') {
			continue;
		}
		if (block.is_error) {
			addText(state, REJECTION.exec(textsOf(block.content).join('\n'))?.[1], entry.timestamp);
		} else if (block.tool_use_id && state.questionIds.has(block.tool_use_id)) {
			addAnswers(state, entry.toolUseResult, entry.timestamp);
		}
	}
	if (typeof entry.planContent === 'string') {
		// "Clear context and implement the plan": a new conversation that starts with the agent's plan
		state.hasOpening = true;
		addText(state, entry.planFeedback, entry.timestamp);
		return;
	}
	if (entry.sourceToolUseID) {
		return; // written by a tool, for example a skill the agent started
	}
	const texts = textsOf(content);
	if (texts.some(text => CLEAR_COMMAND.test(text))) {
		// The conversation a parent agent opened ended there
		state.hasOpening = true;
	}
	const opening = !state.hasOpening;
	for (const text of texts) {
		const typed = typedPart(text);
		addText(state, typed, entry.timestamp, opening);
		if (typed || SLASH_COMMAND.test(text)) {
			state.hasOpening = true;
		}
	}
}

function addAnswers(state: ITranscriptState, result: ITranscriptEntry['toolUseResult'], at: string | undefined): void {
	if (!result || result.afkTimeoutMs !== undefined) {
		return; // the dialog closed by itself
	}
	const annotations = result.annotations ?? {};
	for (const [question, answer] of Object.entries(result.answers ?? {})) {
		if (!annotations[question]?.unanswered) {
			addText(state, answer, at);
		}
	}
	Object.values(annotations).forEach(annotation => addText(state, annotation?.notes, at));
	addText(state, result.response, at);
}

function addText(state: ITranscriptState, text: unknown, at: string | undefined, opening = false): void {
	const normalized = typeof text === 'string' ? normalizeQuote(text) : '';
	if (normalized) {
		state.texts.push({ text: normalized, opening });
		state.dialogue?.push({ who: 'user', text: (text as string).trim(), at, opening });
	}
}

function isHuman(origin: IOrigin | undefined): boolean {
	return !origin || origin.kind === 'human';
}

function blocksOf(content: Content | undefined): readonly (IContentBlock | null)[] {
	return typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content : [];
}

function textsOf(content: Content | undefined): string[] {
	return blocksOf(content).flatMap(block => block?.type === 'text' && typeof block.text === 'string' ? [block.text] : []);
}

/** The user's own words in a message, without what they pasted and what the CLI and the app put around them. */
function typedPart(message: string): string {
	const text = message
		.replace(/<(pasted_content\b[^>]*)>[\s\S]*?(?:<\/\1>|$)/g, ' ')
		.replace(/<(system-reminder|ide_[a-z_]+)>[\s\S]*?<\/\1>/g, '')
		.trim();
	if (SLASH_COMMAND.test(text)) {
		return /<command-args>([\s\S]*)<\/command-args>/.exec(text)?.[1].trim() ?? '';
	}
	return WRAPPED.test(text) ? '' : text;
}

/** Whether `quote` is in `text` as whole words: "approved" is not in "disapproved". */
function containsWords(text: string, quote: string): boolean {
	const startsInWord = /^[\p{L}\p{N}\p{M}]/u.test(quote);
	const endsInWord = /[\p{L}\p{N}]\p{M}*$/u.test(quote);
	for (let at = text.indexOf(quote); at >= 0; at = text.indexOf(quote, at + 1)) {
		const end = at + quote.length;
		if (!(startsInWord && /[\p{L}\p{N}\p{M}]$/u.test(text.slice(Math.max(0, at - 2), at)))
			&& !(endsInWord && /^[\p{L}\p{N}\p{M}]/u.test(text.slice(end, end + 2)))) {
			return true;
		}
	}
	return false;
}
