/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomBytes } from 'crypto';
import * as http from 'http';
import { AddressInfo } from 'net';
import { pipeline } from 'stream';
import { FileRoot } from './fileRoot';
import { contentTypeOf, hasScripts, injectScript, mimeTypeOf, parseRange } from './html';
import { parseRequestPath, toRequestPath } from './paths';

const helperPath = '/__html_preview__/pageHelper.js';

/**
 * Which scripts run in the pages: all of them, only the one of this extension (for shortcuts, links and the
 * scroll position), or none at all.
 */
export type AllowedScripts = 'all' | 'helper' | 'none';

export interface PreviewServerOptions {
	readonly root: FileRoot;
	readonly scripts: AllowedScripts;

	/** Added to every page, unless no scripts are allowed. */
	readonly helperScript: string;

	/** Called for a page whose own scripts do not run. */
	onDidBlockScripts(): void;

	/** Called for every file that is asked for, also when it does not exist (yet). */
	onDidRequestFile(segments: readonly string[]): void;
}

/**
 * Serves the folder of one preview to that preview.
 *
 * A page that is put in a webview directly shares its origin with the frame around it, and gets at the
 * messages to the extension through that frame. Here each preview has an origin of
 * its own instead, which also makes relative urls, `<base>`, `url()`, `@import`, modules and `fetch` just work.
 *
 * Only this machine can connect. Other programs and pages on it cannot read the files either, since they do not
 * know the random host name: Chromium maps all of `*.localhost` to the loopback address without a DNS lookup.
 */
export class PreviewServer {

	static async start(options: PreviewServerOptions): Promise<PreviewServer> {
		const server = new PreviewServer(options);
		await new Promise<void>((resolve, reject) => {
			server._server.once('error', reject);
			server._server.listen(0, '127.0.0.1', () => {
				server._server.off('error', reject);
				resolve();
			});
		});
		server._host = `${randomBytes(20).toString('hex')}.localhost:${(server._server.address() as AddressInfo).port}`;
		return server;
	}

	private readonly _server: http.Server;
	private _host: string | undefined;

	private constructor(private readonly options: PreviewServerOptions) {
		this._server = http.createServer((request, response) => {
			this.handle(request, response).catch(() => {
				if (!response.headersSent) {
					this.fail(response, 500, 'Internal Error');
				} else {
					response.destroy();
				}
			});
		});
	}

	get origin(): string {
		return `http://${this._host}`;
	}

	dispose(): void {
		this._server.close();
		this._server.closeAllConnections();
	}

	/**
	 * For pages that opened without being asked for: a look at them must not run anything, nor send anything
	 * of the folder elsewhere. Styles, fonts and pictures may come from the internet, but only through https.
	 */
	private get staticPolicy(): string {
		const script = this.options.scripts === 'helper' ? this.origin + helperPath : `'none'`;
		return [
			`default-src 'none'`,
			`script-src ${script}`,
			`style-src 'self' https: 'unsafe-inline'`,
			`img-src 'self' https: data:`,
			`font-src 'self' https: data:`,
			`media-src 'self' https: data:`,
			`frame-src 'self'`,
			`form-action 'none'`,
		].join('; ');
	}

	private async handle(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
		if (!this._host || request.headers.host !== this._host) {
			response.writeHead(403).end();
			return;
		}

		if (this.options.scripts !== 'all') {
			response.setHeader('Content-Security-Policy', this.staticPolicy);
		}
		response.setHeader('Cache-Control', 'no-store');
		response.setHeader('Referrer-Policy', 'no-referrer'); // The host name is a secret
		response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');

		if (request.method !== 'GET' && request.method !== 'HEAD') {
			return this.fail(response, 405, 'Method Not Allowed');
		}
		if (request.headers['service-worker']) {
			// Would answer in place of this server, with files as they were before
			return this.fail(response, 403, 'Service workers are not available in the preview');
		}

		const url = request.url ?? '/';
		if (url === helperPath) {
			response.setHeader('Content-Type', 'text/javascript; charset=utf-8');
			response.end(this.options.helperScript);
			return;
		}

		const path = parseRequestPath(url);
		if (!path) {
			return this.fail(response, 403, 'Forbidden');
		}

		let segments: readonly string[] = path.segments;
		let stat = await this.options.root.stat(segments);
		if (stat?.type === 'directory') {
			if (!path.isDirectory) {
				response.writeHead(302, { Location: toRequestPath(segments) + '/' }).end();
				return;
			}
			segments = [...segments, 'index.html'];
			stat = await this.options.root.stat(segments);
		}
		if (segments.length) {
			this.options.onDidRequestFile(segments);
		}
		if (stat?.type !== 'file') {
			return this.fail(response, 404, `Not found in the preview folder: ${toRequestPath(segments)}`);
		}

		const name = segments[segments.length - 1];
		if (mimeTypeOf(name) === 'text/html') {
			let html = await toBuffer(await this.options.root.read(segments, 0, Math.max(0, stat.size - 1)));
			response.setHeader('Content-Type', contentTypeOf(name, html));
			if (this.options.scripts !== 'all' && hasScripts(html)) {
				this.options.onDidBlockScripts();
			}
			if (this.options.scripts !== 'none') {
				html = injectScript(html, helperPath);
			}
			response.setHeader('Content-Length', html.length);
			response.end(request.method === 'HEAD' ? undefined : html);
			return;
		}

		response.setHeader('Content-Type', contentTypeOf(name));
		response.setHeader('Accept-Ranges', 'bytes');
		const range = parseRange(request.headers.range, stat.size);
		if (range === 'invalid') {
			response.setHeader('Content-Range', `bytes */${stat.size}`);
			return this.fail(response, 416, 'Range Not Satisfiable');
		}
		if (range) {
			response.statusCode = 206;
			response.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${stat.size}`);
		}
		const { start, end } = range ?? { start: 0, end: stat.size - 1 };
		if (request.method === 'HEAD' || end < start) {
			response.end();
			return;
		}

		// No length: the file can change while it is read
		const content = await this.options.root.read(segments, start, end);
		if (content instanceof Uint8Array) {
			response.end(content);
		} else {
			pipeline(content, response, () => { /* The page went away, or the file did */ });
		}
	}

	private fail(response: http.ServerResponse, status: number, message: string): void {
		response.statusCode = status;
		response.setHeader('Content-Type', 'text/plain; charset=utf-8');
		response.end(message);
	}
}

async function toBuffer(content: AsyncIterable<Uint8Array> | Uint8Array): Promise<Buffer> {
	if (content instanceof Uint8Array) {
		return Buffer.from(content);
	}
	const chunks: Uint8Array[] = [];
	for await (const chunk of content) {
		chunks.push(chunk);
	}
	return Buffer.concat(chunks);
}
