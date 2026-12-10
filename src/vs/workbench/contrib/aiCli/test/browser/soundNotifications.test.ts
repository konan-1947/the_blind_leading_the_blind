/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { sessionSounds } from '../../browser/sessions/soundNotifications.js';
import { SessionRowState } from '../../browser/sessions/sessionMonitor.js';

suite('AiCli sound notifications', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const states = (entries: Record<string, SessionRowState>) => new Map(Object.entries(entries));

	test('a turn that ends, or a session that waits for the user, sounds', () => {
		assert.deepStrictEqual(sessionSounds(states({ a: 'working' }), states({ a: 'doneUnseen' })), ['done']);
		assert.deepStrictEqual(sessionSounds(states({ a: 'working' }), states({ a: 'idle' })), ['done']);
		assert.deepStrictEqual(sessionSounds(states({ a: 'working' }), states({ a: 'needs' })), ['needs']);
		assert.deepStrictEqual(sessionSounds(states({ a: 'idle' }), states({ a: 'needs' })), ['needs']);
	});

	test('no sound for new sessions, unchanged states and other changes', () => {
		assert.deepStrictEqual(sessionSounds(states({}), states({ a: 'doneUnseen', b: 'needs' })), []);
		assert.deepStrictEqual(sessionSounds(states({ a: 'needs' }), states({ a: 'needs' })), []);
		assert.deepStrictEqual(sessionSounds(states({ a: 'doneUnseen' }), states({ a: 'idle' })), []);
		assert.deepStrictEqual(sessionSounds(states({ a: 'idle' }), states({ a: 'working' })), []);
		assert.deepStrictEqual(sessionSounds(states({ a: 'working' }), states({ a: 'ended' })), []);
	});

	test('one sound per kind when several sessions change together', () => {
		assert.deepStrictEqual(sessionSounds(
			states({ a: 'working', b: 'working', c: 'working' }),
			states({ a: 'doneUnseen', b: 'doneUnseen', c: 'needs' }),
		).sort(), ['done', 'needs']);
	});
});
