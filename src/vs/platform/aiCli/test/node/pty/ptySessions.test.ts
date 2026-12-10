/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { tmpdir } from 'os';
import { Event } from '../../../../../base/common/event.js';
import { isWindows } from '../../../../../base/common/platform.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { IAiCliPtyEvent } from '../../../common/pty.js';
import { PtySessions } from '../../../node/pty/ptySessions.js';

(isWindows ? suite.skip : suite)('AiCli pty sessions', function () {
	this.timeout(20000);
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	function until(ptys: PtySessions, test: (e: IAiCliPtyEvent) => boolean): Promise<IAiCliPtyEvent> {
		return Event.toPromise(Event.filter(ptys.onEvent, test));
	}

	test('runs a shell, mirrors its screen, restarts after exit', async () => {
		const ptys = store.add(new PtySessions(() => ({ ...process.env, PS1: '$ ' })));
		const pidChanges: number[][] = [];
		store.add(ptys.onDidChangePids(() => pidChanges.push(ptys.pids())));

		await ptys.create({ id: 's1', cwd: tmpdir(), cols: 80, rows: 24, shell: '/bin/sh' });
		assert.strictEqual(ptys.pids().length, 1);

		let output = '';
		store.add(ptys.onEvent(e => { if (e.type === 'data') { output += e.data; } }));
		const printed = until(ptys, () => output.includes('hello-pty'));
		ptys.write('s1', 'printf "hello-%s\\n" pty\n');
		await printed;

		const [snap] = await ptys.snapshot(['s1']);
		assert.ok(snap.serialized.includes('hello-pty'), snap.serialized);
		assert.strictEqual(snap.exited, false);
		assert.strictEqual(snap.cols, 80);

		ptys.resize('s1', 100, 30);
		assert.strictEqual((await ptys.snapshot())[0].cols, 100);

		const exited = until(ptys, e => e.type === 'exit');
		ptys.write('s1', 'exit 3\n');
		assert.deepStrictEqual(await exited, { type: 'exit', id: 's1', code: 3 });
		const [after] = await ptys.snapshot();
		assert.deepStrictEqual([after.exited, after.exitCode, after.pid], [true, 3, undefined]);
		assert.strictEqual(ptys.pids().length, 0);

		await ptys.restart('s1');
		const [restarted] = await ptys.snapshot();
		assert.strictEqual(restarted.exited, false);
		assert.ok(restarted.pid);
		assert.ok(!restarted.serialized.includes('hello-pty'), 'the mirror is reset');

		ptys.close('s1');
		assert.deepStrictEqual(await ptys.snapshot(), []);
		assert.deepStrictEqual(pidChanges.map(p => p.length), [1, 0, 1, 0]);
	});

	test('a shell that cannot start reports an error or exits', async () => {
		const ptys = store.add(new PtySessions(() => process.env));
		const events: IAiCliPtyEvent[] = [];
		store.add(ptys.onEvent(e => events.push(e)));
		await ptys.create({ id: 's1', cwd: tmpdir(), cols: 80, rows: 24, shell: '/nonexistent/shell' });
		// node-pty reports a missing file by throwing (error) or by the child exiting right away
		for (let i = 0; i < 100 && !events.some(e => e.type === 'error' || e.type === 'exit'); i++) {
			await new Promise(r => setTimeout(r, 30));
		}
		assert.ok(events.some(e => (e.type === 'error' || e.type === 'exit') && e.id === 's1'), JSON.stringify(events));
		ptys.close('s1');
	});
});
