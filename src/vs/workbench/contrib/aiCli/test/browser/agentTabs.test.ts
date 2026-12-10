/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { Emitter } from '../../../../../base/common/event.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import { testWorkspace } from '../../../../../platform/workspace/test/common/testWorkspace.js';
import { IAiCliHost } from '../../../../../platform/aiCli/common/aiCliHost.js';
import { IAiCliPtyEvent, IAiCliPtySnapshot, IAiCliPtyStart } from '../../../../../platform/aiCli/common/pty.js';
import { TestContextService } from '../../../../test/common/workbenchTestServices.js';
import { ITerminalProfileResolverService } from '../../../terminal/common/terminal.js';
import { IAiCliHostService } from '../../common/aiCliHostService.js';
import { AiCliAgentTabs } from '../../browser/agentPage/agentTabs.js';

/** The pty half of the AI CLI host, recording what the tabs ask */
export class FakePtyHost {
	readonly calls: string[] = [];
	readonly started: IAiCliPtyStart[] = [];
	readonly screens = new Map<string, string>();
	readonly onPtyEvent: Emitter<IAiCliPtyEvent>;
	readonly onRestart: Emitter<void>;

	constructor(store: DisposableStore) {
		this.onPtyEvent = store.add(new Emitter<IAiCliPtyEvent>());
		this.onRestart = store.add(new Emitter<void>());
	}

	readonly host = {
		onPtyEvent: (listener: (e: IAiCliPtyEvent) => void) => this.onPtyEvent.event(listener),
		createPty: async (start: IAiCliPtyStart) => { this.started.push(start); this.calls.push(`create ${start.id}`); },
		writePty: async (id: string, data: string) => { this.calls.push(`write ${id} ${JSON.stringify(data)}`); },
		resizePty: async (id: string, cols: number, rows: number) => { this.calls.push(`resize ${id} ${cols}x${rows}`); },
		restartPty: async (id: string) => { this.calls.push(`restart ${id}`); },
		closePty: async (id: string) => { this.calls.push(`close ${id}`); },
		snapshotPtys: async (ids?: readonly string[]): Promise<IAiCliPtySnapshot[]> => [...this.screens].filter(([id]) => !ids || ids.includes(id)).map(([id, serialized]) => ({ id, serialized, cols: 80, rows: 24, exited: false, exitCode: 0, title: `title of ${id}`, pid: 1 })),
	} as unknown as IAiCliHost;

	readonly service: IAiCliHostService = {
		_serviceBrand: undefined,
		onDidRestart: listener => this.onRestart.event(listener),
		host: async () => this.host,
		ping: async () => ({ pid: 1, path: undefined }),
	};
}

export const fakeProfileResolver = { getDefaultShell: async () => '/usr/bin/zsh' } as unknown as ITerminalProfileResolverService;

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

suite('AiCli agent tabs', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	function setup() {
		const fake = new FakePtyHost(store as DisposableStore);
		const workspace = new TestContextService(testWorkspace(URI.file('/work/proj')));
		const tabs = store.add(new AiCliAgentTabs(fake.service, workspace, fakeProfileResolver, new NullLogService()));
		const events: string[] = [];
		store.add(tabs.onCreated(e => events.push(`created ${e.id} ${e.kind} ${e.title}`)));
		store.add(tabs.onClosed(id => events.push(`closed ${id}`)));
		store.add(tabs.onData(e => events.push(`data ${e.id} ${e.data}`)));
		store.add(tabs.onExit(e => events.push(`exit ${e.id} ${e.code}`)));
		store.add(tabs.onTitle(e => events.push(`title ${e.id} ${e.title} ${e.user}`)));
		return { fake, tabs, events };
	}

	test('a terminal runs in the host; output, exit and restart go through its id', async () => {
		const { fake, tabs, events } = setup();
		const id = tabs.createTerminal(100, 30, 'claude');
		assert.strictEqual(id, 's1');
		assert.strictEqual(tabs.activeId, 's1');
		await flush();
		assert.deepStrictEqual(fake.started, [{ id: 's1', cwd: URI.file('/work/proj').fsPath, cols: 100, rows: 30, shell: '/usr/bin/zsh' }]);
		// The agent's command is typed once the shell started
		assert.deepStrictEqual(fake.calls, ['create s1', 'write s1 "claude\\r"']);

		tabs.write('s1', 'ls\r');
		tabs.resize('s1', 90, 20);
		fake.onPtyEvent.fire({ type: 'data', id: 's1', data: 'a.ts' });
		fake.onPtyEvent.fire({ type: 'data', id: 'other', data: 'ignored' });
		fake.onPtyEvent.fire({ type: 'exit', id: 's1', code: 2 });
		await flush();
		assert.deepStrictEqual(fake.calls.slice(2), ['write s1 "ls\\r"', 'resize s1 90x20']);
		assert.deepStrictEqual(tabs.tabs(), [{ id: 's1', kind: 'terminal', title: 'zsh', exited: true, pid: undefined }]);

		fake.screens.set('s1', 'old');
		tabs.restart('s1');
		await flush();
		await flush();
		assert.strictEqual(fake.calls.at(-1), 'restart s1');
		assert.deepStrictEqual(events, ['created s1 terminal bash', 'title s1 zsh ', 'data s1 a.ts', 'exit s1 2']);
	});

	test('closing the last tab opens a new terminal; rename and snapshot', async () => {
		const { fake, tabs, events } = setup();
		tabs.createTerminal(80, 24);
		tabs.createTerminal(80, 24);
		await flush();
		tabs.rename('s2', ' Build ');
		assert.strictEqual(tabs.titleOf('s2'), 'Build');
		fake.screens.set('s1', 'screen 1');
		fake.screens.set('s2', 'screen 2');
		fake.onPtyEvent.fire({ type: 'title', id: 's1', data: '', title: '~/proj' } as unknown as IAiCliPtyEvent);
		const snap = await tabs.snapshot();
		assert.deepStrictEqual(snap.map(s => [s.id, s.kind, s.serialized, s.rawTitle, s.userTitle]), [
			['s1', 'terminal', 'screen 1', 'title of s1', undefined],
			['s2', 'terminal', 'screen 2', 'title of s2', 'Build'],
		]);

		tabs.close('s1');
		tabs.close('s2');
		await flush();
		assert.deepStrictEqual(tabs.tabs().map(t => t.id), ['s3']);
		assert.ok(fake.calls.includes('close s1') && fake.calls.includes('close s2'));
		assert.deepStrictEqual(events.filter(e => e.startsWith('closed') || e.startsWith('created')), ['created s1 terminal bash', 'created s2 terminal bash', 'closed s1', 'closed s2', 'created s3 terminal zsh']);
	});

	test('a restarted host: running terminals show as exited, and restart creates them again', async () => {
		const { fake, tabs, events } = setup();
		tabs.createTerminal(80, 24);
		await flush();
		fake.onRestart.fire();
		assert.deepStrictEqual(events.at(-1), 'exit s1 -1');
		tabs.restart('s1');
		await flush();
		await flush();
		assert.deepStrictEqual(fake.calls.at(-1), 'create s1');
	});
});
