/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { WebviewInput } from '../../../webviewPanel/browser/webviewEditorInput.js';
import { mermaidPreviewFile, mermaidPreviewHtml } from '../../browser/preview/aiCliMermaidPreview.js';

suite('AiCli - Mermaid preview', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	test('the page loads the bundled Mermaid with its nonce, and only scripts with it', () => {
		const html = mermaidPreviewHtml('graph TD\n  A-->B\n', 'https://file+.vscode-resource.vscode-cdn.net/x/mermaid.min.js', 'n0nce');
		assert.match(html, /<meta http-equiv="Content-Security-Policy" content="[^"]*script-src 'nonce-n0nce'[;"]/);
		assert.doesNotMatch(html, /unsafe-eval/);
		assert.ok(html.includes('<script nonce="n0nce" src="https://file+.vscode-resource.vscode-cdn.net/x/mermaid.min.js"></script>'));
		assert.ok(html.includes(JSON.stringify('graph TD\n  A-->B\n')));
		const scripts = html.match(/<script\b[^>]*>/g) ?? [];
		assert.ok(scripts.length > 0 && scripts.every(tag => tag.includes('nonce="n0nce"')));
	});

	test('the diagram source cannot end its script element', () => {
		const html = mermaidPreviewHtml('A["</script><script>alert(1)</script>"]', 'x', 'n');
		assert.ok(!html.includes('</script><script>alert(1)'));
		assert.ok(html.includes('\\u003c/script>'));
	});

	test('the previewed file comes back from the saved state', () => {
		const input = (state: string | undefined) => ({ webview: { state } }) as unknown as WebviewInput;
		const file = URI.file('/work/flow.mmd');
		assert.strictEqual(mermaidPreviewFile(input(JSON.stringify({ file: file.toString() })))?.toString(), file.toString());
		assert.strictEqual(mermaidPreviewFile(input(undefined)), undefined);
		assert.strictEqual(mermaidPreviewFile(input('{damaged')), undefined);
		assert.strictEqual(mermaidPreviewFile(input(JSON.stringify({ file: 3 }))), undefined);
	});
});
