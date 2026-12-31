/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const mimeTypes: Readonly<Record<string, string>> = {
	'.html': 'text/html',
	'.htm': 'text/html',
	'.xhtml': 'application/xhtml+xml',
	'.css': 'text/css',
	'.js': 'text/javascript',
	'.mjs': 'text/javascript',
	'.cjs': 'text/javascript',
	'.json': 'application/json',
	'.map': 'application/json',
	'.webmanifest': 'application/manifest+json',
	'.xml': 'text/xml',
	'.txt': 'text/plain',
	'.md': 'text/plain',
	'.csv': 'text/csv',
	'.vtt': 'text/vtt',
	'.wasm': 'application/wasm',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.apng': 'image/apng',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.gif': 'image/gif',
	'.webp': 'image/webp',
	'.avif': 'image/avif',
	'.bmp': 'image/bmp',
	'.ico': 'image/x-icon',
	'.woff': 'font/woff',
	'.woff2': 'font/woff2',
	'.ttf': 'font/ttf',
	'.otf': 'font/otf',
	'.mp3': 'audio/mpeg',
	'.wav': 'audio/wav',
	'.ogg': 'audio/ogg',
	'.oga': 'audio/ogg',
	'.m4a': 'audio/mp4',
	'.mp4': 'video/mp4',
	'.webm': 'video/webm',
	'.ogv': 'video/ogg',
	'.pdf': 'application/pdf',
};

export function mimeTypeOf(fileName: string): string {
	const extension = /\.[^.]+$/.exec(fileName)?.[0].toLowerCase() ?? '';
	return mimeTypes[extension] ?? 'application/octet-stream';
}

/**
 * The `Content-Type` of a file. Text is taken for UTF-8, as the editor does, unless a page says otherwise:
 * a charset in the header would win over the one in the page.
 */
export function contentTypeOf(fileName: string, html?: Buffer): string {
	const mimeType = mimeTypeOf(fileName);
	if (html && (isUtf16(html) || /<meta[^>]+charset\s*=/i.test(html.toString('latin1', 0, 1024)))) {
		return mimeType;
	}
	return /^text\/|json$|xml$/.test(mimeType) ? `${mimeType}; charset=utf-8` : mimeType;
}

function isUtf16(content: Buffer): boolean {
	return content.length >= 2 && ((content[0] === 0xFF && content[1] === 0xFE) || (content[0] === 0xFE && content[1] === 0xFF));
}

/**
 * Adds `<script src>` as the first element of a page, so that it runs before any script of the page.
 *
 * It goes right after the doctype, because anything before that puts the page in quirks mode. The parser then
 * opens `<html>` and `<head>` by itself; the page's own tags still apply their attributes or are skipped.
 */
export function injectScript(html: Buffer, src: string): Buffer {
	if (isUtf16(html)) {
		return html; // Goes without: the tag would have to be in the same encoding
	}
	// latin1 maps every byte to one character, so this is right for all encodings that extend ASCII
	const start = html.toString('latin1', 0, 64 * 1024);
	const prolog = /^(?:\xEF\xBB\xBF)?(?:\s+|<!--[^]*?-->)*(?:<!doctype[^>]*>)?/i.exec(start)?.[0] ?? '';
	const offset = /<!doctype[^>]*>$/i.test(prolog) ? prolog.length : prolog.startsWith('\xEF\xBB\xBF') ? 3 : 0;
	return Buffer.concat([html.subarray(0, offset), Buffer.from(`<script src="${src}"></script>`, 'latin1'), html.subarray(offset)]);
}

/** Whether the page seems to have scripts. Only decides about a hint, so it may be wrong. */
export function hasScripts(html: Buffer): boolean {
	const text = html.toString(isUtf16(html) ? 'utf16le' : 'latin1');
	return /<script[\s>]|<[^>]+\son[a-z]+\s*=|javascript:/i.test(text);
}

/** A `Range` header: `undefined` if there is none to honor, `'invalid'` if it is outside of the file. */
export function parseRange(header: string | undefined, size: number): { readonly start: number; readonly end: number } | 'invalid' | undefined {
	const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? '');
	if (!match || (!match[1] && !match[2])) {
		return undefined;
	}
	const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
	const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
	return start > end || start >= size ? 'invalid' : { start, end };
}
