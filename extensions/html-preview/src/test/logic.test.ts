/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as assert from 'assert';
import { contentTypeOf, hasScripts, injectScript, mimeTypeOf, parseRange } from '../html';
import { parseRequestPath, relativeSegments, toRequestPath } from '../paths';

suite('HTML Preview: paths', () => {
	test('decodes spaces, Unicode and reserved characters', () => {
		assert.deepStrictEqual(parseRequestPath('/th%C6%B0%20m%E1%BB%A5c/%E1%BA%A3nh%20%231.png?v=1#x')?.segments, ['thư mục', 'ảnh #1.png']);
		assert.deepStrictEqual(parseRequestPath('/a//./b/'), { segments: ['a', 'b'], isDirectory: true });
		assert.deepStrictEqual(parseRequestPath('/'), { segments: [], isDirectory: true });
	});

	test('round trips', () => {
		for (const segments of [['a b', 'ảnh đẹp.html'], ['100%', '#?&+.html'], ['..a', '.hidden']]) {
			assert.deepStrictEqual(parseRequestPath(toRequestPath(segments))?.segments, segments);
		}
	});

	test('refuses everything that could leave the root', () => {
		for (const path of ['/../x', '/a/../../x', '/%2e%2e/x', '/a/%2E./x', '/..%2fx', '/a%2f..%2fx', '/..%5cx', '/a%5cb', '/a%00b', '/%', 'http://x/', '', '/.. /x']) {
			assert.strictEqual(parseRequestPath(path), undefined, path);
		}
	});

	test('relativeSegments', () => {
		assert.deepStrictEqual(relativeSegments('/work/app', '/work/app/a/b.html'), ['a', 'b.html']);
		assert.deepStrictEqual(relativeSegments('/', '/b.html'), ['b.html']);
		assert.deepStrictEqual(relativeSegments('/C:/app', '/c:/app/b.html'), ['b.html']);
		assert.strictEqual(relativeSegments('/work/app', '/work/app2/b.html'), undefined);
	});
});

suite('HTML Preview: html', () => {
	const inject = (html: string) => injectScript(Buffer.from(html), '/h.js').toString();
	const tag = '<script src="/h.js"></script>';

	test('adds the script first, but after the doctype', () => {
		assert.strictEqual(inject('<!DOCTYPE html>\n<html lang="vi">'), `<!DOCTYPE html>${tag}\n<html lang="vi">`);
		assert.strictEqual(inject('\uFEFF <!-- <head> -->\n<!doctype html><p>'), `\uFEFF <!-- <head> -->\n<!doctype html>${tag}<p>`);
		assert.strictEqual(inject('<p>đ</p>'), `${tag}<p>đ</p>`);
		assert.strictEqual(inject('\uFEFF<p>'), `\uFEFF${tag}<p>`);
		assert.strictEqual(inject(''), tag);
	});

	test('is not misled by a doctype in the content', () => {
		assert.strictEqual(inject('<script>"<!DOCTYPE html>"</script>'), `${tag}<script>"<!DOCTYPE html>"</script>`);
		assert.strictEqual(inject('<!-- <!DOCTYPE html>'), `${tag}<!-- <!DOCTYPE html>`);
	});

	test('hasScripts', () => {
		for (const html of ['<script>1</script>', '<SCRIPT\nsrc=a.js></SCRIPT>', '<body class="a" onload="x()">', '<a href="javascript:x()">', Buffer.from('\uFEFF<script>', 'utf16le')]) {
			assert.strictEqual(hasScripts(Buffer.from(html as string)), true, String(html));
		}
		for (const html of ['', '<p>one = 1</p>', '<style>a { content: "x" }</style>', '<!-- description -->']) {
			assert.strictEqual(hasScripts(Buffer.from(html)), false, html);
		}
	});

	test('charset', () => {
		assert.strictEqual(contentTypeOf('a.html', Buffer.from('<p>')), 'text/html; charset=utf-8');
		assert.strictEqual(contentTypeOf('a.html', Buffer.from('<meta charset="windows-1258">')), 'text/html');
		assert.strictEqual(contentTypeOf('A.CSS'), 'text/css; charset=utf-8');
		assert.strictEqual(mimeTypeOf('x'), 'application/octet-stream');
	});

	test('ranges', () => {
		assert.strictEqual(parseRange(undefined, 10), undefined);
		assert.deepStrictEqual(parseRange('bytes=2-', 10), { start: 2, end: 9 });
		assert.deepStrictEqual(parseRange('bytes=2-99', 10), { start: 2, end: 9 });
		assert.deepStrictEqual(parseRange('bytes=-3', 10), { start: 7, end: 9 });
		assert.strictEqual(parseRange('bytes=10-', 10), 'invalid');
	});
});
