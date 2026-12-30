/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { Emitter } from '../../../../../base/common/event.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IAiCliHost, IClaudeProcessUpdate } from '../../../../../platform/aiCli/common/aiCliHost.js';
import { TestInstantiationService } from '../../../../../platform/instantiation/test/common/instantiationServiceMock.js';
import { IWorkspaceContextService } from '../../../../../platform/workspace/common/workspace.js';
import { testWorkspace } from '../../../../../platform/workspace/test/common/testWorkspace.js';
import { TestContextService } from '../../../../test/common/workbenchTestServices.js';
import { ITerminalInstance, ITerminalService } from '../../../terminal/browser/terminal.js';
import { IAiCliDiffService } from '../../browser/diff/aiCliDiffService.js';
import { AiCliClaudeTerminals, terminalSessionKey, terminalSessionTitle } from '../../browser/sessions/claudeTerminals.js';
import { AiCliSessionMonitor } from '../../browser/sessions/sessionMonitor.js';

suite('AiCli claude in terminals', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	test('the name of a terminal session does not follow the spinner in its title', () => {
		assert.deepStrictEqual(['\u2733 Fix tests', '\u2802 Fix tests', '\u2810 Fix tests', 'Fix tests', 'zsh', '\u2733', ''].map(terminalSessionTitle),
			['Fix tests', 'Fix tests', 'Fix tests', 'Fix tests', 'zsh', '\u2733', '']);
	});

	test('a `claude` under a terminal\'s shell is that terminal\'s session, until the terminal goes', () => {
		const terminal = { instanceId: 4, processId: 1, title: 'zsh' } as unknown as ITerminalInstance;
		const instances = [terminal];
		const onDidDisposeInstance = store.add(new Emitter<ITerminalInstance>());
		const onAnyInstanceProcessIdReady = store.add(new Emitter<ITerminalInstance>());
		const monitor = store.add(new AiCliSessionMonitor({
			tabs: () => instances.map(instance => ({ id: terminalSessionKey(instance), title: instance.title, kind: 'terminal' as const })),
			activeId: undefined,
			roots: [],
			home: undefined,
		}));
		const instantiation = store.add(new TestInstantiationService());
		instantiation.stub(ITerminalService, { instances, onDidDisposeInstance: onDidDisposeInstance.event, onAnyInstanceProcessIdReady: onAnyInstanceProcessIdReady.event } as unknown as ITerminalService);
		instantiation.stub(IAiCliDiffService, {} as IAiCliDiffService);
		const workspace = new TestContextService(testWorkspace(URI.file('/work/proj')));
		instantiation.stub(IWorkspaceContextService, workspace);
		const terminals = store.add(instantiation.createInstance(AiCliClaudeTerminals, monitor));

		const roots: unknown[] = [];
		const onUpdate = store.add(new Emitter<IClaudeProcessUpdate>());
		const host = { setClaudeProcessRoots: async (pids: number[], folders: string[]) => { roots.push([pids, folders]); }, onClaudeProcessUpdate: onUpdate.event } as unknown as IAiCliHost;
		store.add(terminals.attach(host));
		assert.deepStrictEqual(roots, [[[1], [URI.file('/work/proj').fsPath]]]);

		onUpdate.fire({ sessions: [{ pid: 9, sessionId: 'conv1', cwd: '/work/proj', status: 'busy', rootPid: 1 }, { pid: 10, sessionId: 'conv2', cwd: '/work/proj', rootPid: 77 }], entries: [] });
		assert.deepStrictEqual(monitor.rows().map(r => [r.key, r.tabId, r.kind, r.state]), [['terminal:4', 'terminal:4', 'terminal', 'working']]);
		assert.strictEqual(terminals.sessionIdOf('terminal:4'), 'conv1');

		instances.length = 0;
		onDidDisposeInstance.fire(terminal);
		assert.deepStrictEqual(monitor.rows().map(r => r.key), []);
	});
});
