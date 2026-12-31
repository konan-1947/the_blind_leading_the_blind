/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';
import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import { DiskFileRoot } from '../fileRoot';
import { AllowedScripts, PreviewServer } from '../previewServer';

suite('HTML Preview: server', () => {
	let folder: string;
	let server: PreviewServer;
	let requested: string[];
	let blocked: number;

	const start = (scripts: AllowedScripts = 'all') => PreviewServer.start({
		root: new DiskFileRoot(path.join(folder, 'root')),
		scripts,
		helperScript: '/* helper */',
		onDidBlockScripts: () => blocked++,
		onDidRequestFile: segments => requested.push(segments.join('/')),
	});

	function get(requestPath: string, headers: http.OutgoingHttpHeaders = {}, method = 'GET'): Promise<{ status?: number; headers: http.IncomingHttpHeaders; body: string }> {
		const { host, port } = new URL(server.origin);
		return new Promise((resolve, reject) => {
			http.request({ host: '127.0.0.1', port, path: requestPath, method, headers: { host, ...headers } }, response => {
				let body = '';
				response.setEncoding('utf8').on('data', chunk => body += chunk).on('end', () => resolve({ status: response.statusCode, headers: response.headers, body }));
			}).on('error', reject).end();
		});
	}

	setup(async () => {
		requested = [];
		blocked = 0;
		folder = fs.mkdtempSync(path.join(os.tmpdir(), 'html-preview-'));
		const write = (name: string, content: string) => {
			fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
			fs.writeFileSync(path.join(folder, name), content);
		};
		write('secret.txt', 'secret');
		write('root/index.html', '<!DOCTYPE html><p>home</p>');
		write('root/thư mục/ảnh 1.css', 'body { color: red }');
		write('root/sub/index.html', '<p>sub</p>');
		write('root/empty.js', '');
		server = await start();
	});

	teardown(() => {
		server.dispose();
		fs.rmSync(folder, { recursive: true, force: true });
	});

	test('serves files of the folder, without limits on where they load from', async () => {
		const page = await get('/index.html');
		assert.strictEqual(page.status, 200);
		assert.ok(page.body.startsWith('<!DOCTYPE html><script src="/__html_preview__/'), page.body);
		const css = await get('/' + encodeURIComponent('thư mục') + '/' + encodeURIComponent('ảnh 1.css'));
		assert.strictEqual(css.body, 'body { color: red }');
		assert.strictEqual((await get('/empty.js')).status, 200);
		for (const { headers } of [page, css, await get('/missing')]) {
			assert.strictEqual(headers['content-security-policy'], undefined);
			assert.strictEqual(headers['referrer-policy'], 'no-referrer');
		}
	});

	test('reports missing files too', async () => {
		assert.strictEqual((await get('/img/later.png')).status, 404);
		assert.deepStrictEqual(requested, ['img/later.png']);
	});

	test('folders', async () => {
		const redirect = await get('/sub');
		assert.deepStrictEqual([redirect.status, redirect.headers.location], [302, '/sub/']);
		assert.match((await get('/sub/')).body, /<p>sub<\/p>$/);
	});

	test('does not add the script without trust', async () => {
		server.dispose();
		server = await start('none');
		const page = await get('/index.html');
		assert.strictEqual(page.body, '<!DOCTYPE html><p>home</p>');
		assert.match(String(page.headers['content-security-policy']), /script-src 'none'/);
	});

	test('only runs the helper until the page is allowed to run scripts', async () => {
		fs.writeFileSync(path.join(folder, 'root/script.html'), '<p>x</p><script>1</script>');
		await get('/script.html');
		assert.strictEqual(blocked, 0);

		server.dispose();
		server = await start('helper');
		const page = await get('/index.html');
		assert.ok(page.body.startsWith('<!DOCTYPE html><script src="/__html_preview__/'), page.body);
		assert.strictEqual(blocked, 0);
		await get('/script.html');
		assert.strictEqual(blocked, 1);
		for (const { headers } of [page, await get('/empty.js'), await get('/missing'), await get('/../x')]) {
			const policy = String(headers['content-security-policy']).split('; ');
			assert.ok(policy.includes(`default-src 'none'`), policy.join());
			assert.ok(policy.includes(`script-src ${server.origin}/__html_preview__/pageHelper.js`), policy.join());
			assert.ok(policy.includes(`form-action 'none'`), policy.join());
		}
	});

	test('stays inside of the folder', async () => {
		for (const attempt of ['/../secret.txt', '/sub/../../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt']) {
			const response = await get(attempt);
			assert.strictEqual(response.status, 403, attempt);
			assert.ok(response.body === 'Forbidden', attempt);
		}
	});

	test('does not follow links out of the folder', async function () {
		try {
			fs.symlinkSync(path.join(folder, 'secret.txt'), path.join(folder, 'root/link.txt'));
			fs.symlinkSync(folder, path.join(folder, 'root/up'));
			fs.symlinkSync(path.join(folder, 'root/index.html'), path.join(folder, 'root/inside.html'));
		} catch {
			this.skip(); // Needs a permission on Windows
		}
		assert.strictEqual((await get('/link.txt')).status, 404);
		assert.strictEqual((await get('/up/secret.txt')).status, 404);
		assert.strictEqual((await get('/inside.html')).status, 200);
	});

	test('refuses requests that do not know the host name', async () => {
		const { port } = new URL(server.origin);
		for (const host of [`127.0.0.1:${port}`, `localhost:${port}`, `x.localhost:${port}`]) {
			const response = await get('/index.html', { host });
			assert.deepStrictEqual([response.status, response.body], [403, '']);
		}
	});

	test('refuses writes and service workers', async () => {
		assert.strictEqual((await get('/index.html', {}, 'POST')).status, 405);
		assert.strictEqual((await get('/empty.js', { 'service-worker': 'script' })).status, 403);
	});

	test('ranges', async () => {
		const part = await get('/' + encodeURIComponent('thư mục') + '/' + encodeURIComponent('ảnh 1.css'), { range: 'bytes=0-3' });
		assert.deepStrictEqual([part.status, part.body, part.headers['content-range']], [206, 'body', 'bytes 0-3/19']);
	});
});
