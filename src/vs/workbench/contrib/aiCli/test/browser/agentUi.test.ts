/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { testWorkspace } from '../../../../../platform/workspace/test/common/testWorkspace.js';
import { TestContextService } from '../../../../test/common/workbenchTestServices.js';
import { agentJoinPath, agentMediaRoot, agentUiWebview, IAgentUiModule, loadAgentUi } from '../../browser/agentPage/agentUi.js';

suite('AiCli agentUi', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	const root = URI.file('/app/out/vs/workbench/contrib/aiCli/browser/media/agent');

	test('extension paths map to the core media folders', () => {
		assert.strictEqual(agentJoinPath(root, root, ['node_modules', 'monaco-editor', 'min', 'vs']).path, '/app/out/vs/workbench/contrib/aiCli/browser/media/agent/vendor/monaco-editor/min/vs');
		assert.strictEqual(agentJoinPath(root, root, ['dist', 'claude-ui']).path, '/app/out/vs/workbench/contrib/aiCli/browser/media/claude-ui');
		assert.strictEqual(agentJoinPath(root, root, ['dist', 'claude-ui', 'main.js']).path, '/app/out/vs/workbench/contrib/aiCli/browser/media/claude-ui/main.js');
		assert.strictEqual(agentJoinPath(root, root, ['res', 'webview', 'fileTab.js']).path, '/app/out/vs/workbench/contrib/aiCli/browser/media/agent/res/webview/fileTab.js');
		// Only directly below the root: a folder named node_modules deeper down is left alone
		const media = agentJoinPath(root, root, ['media']);
		assert.strictEqual(agentJoinPath(root, media, ['node_modules']).path, '/app/out/vs/workbench/contrib/aiCli/browser/media/agent/media/node_modules');
	});

	/** agentUi.js exists once `npm run compile-ai-cli-ui` has run; without it these tests are skipped. */
	async function load(context: Mocha.Context): Promise<IAgentUiModule> {
		const workspace = new TestContextService(testWorkspace(URI.file('/work/proj')));
		try {
			return await loadAgentUi(workspace);
		} catch {
			return context.skip();
		}
	}

	test('Agent page HTML: every resource resolves into the core media folders', async function () {
		const ui = await load(this);
		const html = ui.buildTerminalHtml({ webview: agentUiWebview, extensionUri: agentMediaRoot() });
		assert.ok(html.startsWith('<!DOCTYPE html>'));
		assert.ok(!/(src|href)="[^"]*node_modules/.test(html), 'no node_modules URL');
		assert.ok(!html.includes('/dist/claude-ui'), 'no extension dist URL');
		assert.ok(html.includes('/media/agent/vendor/monaco-editor/min/vs'));
		assert.ok(html.includes('/media/claude-ui/main.js'));
		assert.ok(html.includes(`script-src 'nonce-`) && html.includes(`'unsafe-eval'`));
		assert.ok(html.includes('worker-src blob:') && html.includes('child-src blob:'));
		assert.ok(html.includes('<option value="watch">Watch (view only)</option>'));
		assert.strictEqual(ui.DEFAULT_FOCUS_SETTINGS.agentModeStyle, 'watch');
	});

	test('pending tree and hunks work through the core shims', async function () {
		const ui = await load(this);
		const tree = ui.renderPendingTree([{ filePath: URI.file('/work/proj/src/a.ts').fsPath, additions: 2, deletions: 1, hunks: 1 }], undefined, 'icons/');
		assert.ok(tree.includes('>a.ts<'), tree);
		assert.ok(tree.includes('>proj/src<'), tree);
		const hunks = ui.calculateHunks('a\nb\nc\n', 'a\nB\nc\nd\n');
		assert.deepStrictEqual(hunks.map(h => [h.originalStart, h.modifiedStart, h.removedLines.map(l => l.text), h.addedLines.map(l => l.text)]), [
			[1, 1, ['b'], ['B']],
			[3, 3, [], ['d']],
		]);
	});
});
