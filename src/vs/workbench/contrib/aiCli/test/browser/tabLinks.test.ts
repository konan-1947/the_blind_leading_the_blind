/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { Emitter } from '../../../../../base/common/event.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { AiCliTabLinks } from '../../browser/sessions/tabLinks.js';

suite('AiCli tab links', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	function setup() {
		const turnEnd = store.add(new Emitter<string>());
		const sent: { to: string; from: string; reason: string; body: string }[] = [];
		const notes: string[] = [];
		const sessions = [{ key: 'a', label: 'Alpha', kind: 'claude' }, { key: 'b', label: 'Beta', kind: 'claude' }, { key: 't', label: 'Term', kind: 'terminal' }];
		const answers: Record<string, string> = { a: 'done A', t: 'built' };
		const links = store.add(new AiCliTabLinks({
			sessions: () => sessions,
			lastAnswer: key => answers[key] ?? '',
			pendingFilesOf: key => key === 'a' ? [URI.file('/ws/x.ts')] : [],
			relativePath: file => file.path.slice(4),
			send: (to, from, reason, body) => sent.push({ to, from, reason, body }),
			notify: message => notes.push(message),
			onTurnEnd: turnEnd.event,
		}));
		return { turnEnd, sent, notes, sessions, links };
	}

	test('a result goes to a chat now, with the files the session changed', () => {
		const { sent, notes, links } = setup();
		assert.strictEqual(links.sendResult('a', 'b'), true);
		assert.deepStrictEqual(sent.map(s => [s.to, s.from, s.reason]), [['b', 'Alpha', 'send']]);
		assert.match(sent[0].body, /result of the tab "Alpha"[\s\S]*done A[\s\S]*Files it changed[\s\S]*- x\.ts/);
		assert.strictEqual(links.sendResult('a', 't'), false, 'a terminal takes no result');
		assert.strictEqual(links.sendResult('b', 'a'), false);
		assert.deepStrictEqual(notes, ['"Beta" has no result yet.']);
	});

	test('a waiting chat gets the result once, when the source finishes; no loops', () => {
		const { turnEnd, sent, notes, links } = setup();
		assert.strictEqual(links.wait('t', 'a'), true);
		assert.strictEqual(links.wait('a', 'b'), true);
		assert.strictEqual(links.wait('b', 'a'), false);
		assert.match(notes[0], /already waiting/);
		assert.deepStrictEqual(links.waitsFor('a'), ['t']);

		turnEnd.fire('t');
		assert.deepStrictEqual(sent.map(s => [s.to, s.from, s.reason]), [['a', 'Term', 'watch']]);
		assert.deepStrictEqual(links.waitsFor('a'), []);
		turnEnd.fire('t');
		assert.strictEqual(sent.length, 1);
	});

	test('waits of sessions that are gone are dropped', () => {
		const { sessions, links } = setup();
		links.wait('t', 'a');
		links.wait('t', 'b');
		sessions.splice(1, 1);
		links.prune();
		assert.deepStrictEqual([links.waitsFor('a'), links.waitsFor('b')], [['t'], []]);
		links.unwait('t', 'a');
		assert.deepStrictEqual(links.waitsFor('a'), []);
	});
});
