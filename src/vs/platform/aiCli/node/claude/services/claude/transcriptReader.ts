/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';

/**
 * Reading Claude Code transcripts (one JSON object per line) without holding the file: they grow
 * to hundreds of MB, nearly all of it base64 images in tool results that no tool card shows.
 */

const CHUNK_BYTES = 1024 * 1024;
const NEWLINE = 0x0a;

/** Calls `onEntry` with each parsed line of `file`, one after the other, until it returns `false`. A missing file has no lines. */
export async function readTranscript(file: string, onEntry: (entry: any) => boolean | void): Promise<void> {
	let handle: fs.promises.FileHandle;
	try {
		handle = await fs.promises.open(file, 'r');
	} catch {
		return;
	}
	const emit = (line: Buffer): boolean => {
		if (!line.length) {
			return true;
		}
		let entry: unknown;
		try {
			entry = JSON.parse(line.toString('utf8'));
		} catch {
			// blank, damaged, or still being written
			return true;
		}
		return !entry || typeof entry !== 'object' || onEntry(entry) !== false;
	};
	try {
		const chunk = Buffer.allocUnsafe(CHUNK_BYTES);
		/** The start of a line that goes on in the next chunk */
		let pending: Buffer[] = [];
		for (; ;) {
			const { bytesRead } = await handle.read(chunk, 0, CHUNK_BYTES, null);
			if (!bytesRead) {
				break;
			}
			let start = 0;
			for (let end = chunk.indexOf(NEWLINE); end >= 0 && end < bytesRead; end = chunk.indexOf(NEWLINE, start)) {
				const part = chunk.subarray(start, end);
				const line = pending.length ? Buffer.concat([...pending, part]) : part;
				pending = [];
				start = end + 1;
				if (!emit(line)) {
					return;
				}
			}
			if (start < bytesRead) {
				pending.push(Buffer.from(chunk.subarray(start, bytesRead)));
			}
		}
		emit(Buffer.concat(pending));
	} finally {
		await handle.close();
	}
}

/** Whether the raw text of `file` has one of `needles` (short, ASCII) */
export async function transcriptMentions(file: string, needles: readonly string[]): Promise<boolean> {
	const wanted = needles.map(needle => Buffer.from(needle));
	const overlap = Math.max(...wanted.map(needle => needle.length)) - 1;
	const handle = await fs.promises.open(file, 'r');
	try {
		const chunk = Buffer.allocUnsafe(CHUNK_BYTES);
		for (let kept = 0; ;) {
			const { bytesRead } = await handle.read(chunk, kept, CHUNK_BYTES - kept, null);
			if (!bytesRead) {
				return false;
			}
			const view = chunk.subarray(0, kept + bytesRead);
			if (wanted.some(needle => view.includes(needle))) {
				return true;
			}
			kept = Math.min(overlap, view.length);
			chunk.copyWithin(0, view.length - kept, view.length);
		}
	} finally {
		await handle.close();
	}
}

/** `value` without the data of the images and documents in it; the same object when it has none */
function withoutBlobs(value: unknown, depth = 0): unknown {
	if (!value || typeof value !== 'object' || depth > 8) {
		return value;
	}
	if (Array.isArray(value)) {
		let copy: unknown[] | undefined;
		for (let i = 0; i < value.length; i++) {
			const item = withoutBlobs(value[i], depth + 1);
			if (item !== value[i]) {
				(copy ??= [...value])[i] = item;
			}
		}
		return copy ?? value;
	}
	const source = value as Record<string, unknown>;
	let copy: Record<string, unknown> | undefined;
	for (const [key, item] of Object.entries(source)) {
		const isBlob = typeof item === 'string' && item.length > 0 && (
			// Read of an image or PDF: { file: { base64 } }
			key === 'base64'
			// A content block's source { type: 'base64', data }, an MCP block { type: 'image', data, mimeType }
			|| (key === 'data' && (source.type === 'base64' || typeof source.mimeType === 'string'))
			// Bash that printed an image: its data URL
			|| (key === 'stdout' && source.isImage === true)
		);
		const next = isBlob ? '' : withoutBlobs(item, depth + 1);
		if (next !== item) {
			(copy ??= { ...source })[key] = next;
		}
	}
	return copy ?? value;
}

/**
 * A user message (a transcript line or an SDK message) as the chat page needs it: the image data of
 * its tool results is dropped (the blocks stay, with empty data), and so is the whole file an Edit
 * result repeats. Images the user attached are shown, so they stay.
 */
export function withoutToolImages<T>(message: T): T {
	const source = message as { type?: string; message?: { content?: unknown }; toolUseResult?: unknown; tool_use_result?: unknown } | undefined;
	if (source?.type !== 'user') {
		return message;
	}
	const result: Record<string, unknown> = { ...source };
	const content = source.message?.content;
	if (Array.isArray(content)) {
		result.message = {
			...source.message,
			content: content.map(block => block?.type === 'tool_result' ? withoutBlobs(block) : block)
		};
	}
	for (const key of ['toolUseResult', 'tool_use_result'] as const) {
		const structured = source[key];
		if (structured && typeof structured === 'object') {
			const slim = withoutBlobs(structured) as Record<string, unknown>;
			if (typeof slim.originalFile === 'string') {
				const { originalFile: _dropped, ...rest } = slim;
				result[key] = rest;
			} else {
				result[key] = slim;
			}
		}
	}
	return result as T;
}
