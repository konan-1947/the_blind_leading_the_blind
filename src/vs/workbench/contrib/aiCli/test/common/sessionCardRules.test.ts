/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { isFoldedCard, isWaitingForUser, shownState } from '../../common/sessionCardRules.js';

suite('AiCli session card rules', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	const STATES = ['needs', 'working', 'doneUnseen', 'idle', 'error', 'ended'];

	test('folded: all its goals are finished, it was seen and is not the one in view', () => {
		assert.deepStrictEqual(STATES.filter(state => isFoldedCard({ state }, [true, true], false)), ['idle', 'ended']);
		assert.deepStrictEqual(STATES.filter(state => isFoldedCard({ state }, [true, true], true)), []);
	});

	test('not folded: work left, no goal on the map, or others it waits for', () => {
		assert.deepStrictEqual([
			isFoldedCard({ state: 'idle' }, [true, false], false),
			isFoldedCard({ state: 'ended' }, [], false),
			isFoldedCard({ state: 'idle', waitsFor: ['other'] }, [true], false),
			isFoldedCard({ state: 'idle', subSessions: ['sub'] }, [true], false),
			isFoldedCard({ state: 'idle', waitsFor: [], subSessions: [] }, [true], false),
		], [false, false, false, false, true]);
	});

	test('waiting for the user: asks, or finished and not seen; a session outside the window cannot be seen here', () => {
		const waiting = (kind: string) => STATES.filter(state => isWaitingForUser({ kind, state }));
		assert.deepStrictEqual([waiting('claude'), waiting('omp'), waiting('terminal'), waiting('external')], [['needs', 'doneUnseen'], ['needs', 'doneUnseen'], ['needs', 'doneUnseen'], ['needs']]);
		assert.deepStrictEqual([shownState({ kind: 'external', state: 'doneUnseen' }), shownState({ kind: 'external', state: 'working' }), shownState({ kind: 'claude', state: 'doneUnseen' })], ['idle', 'working', 'doneUnseen']);
	});
});
