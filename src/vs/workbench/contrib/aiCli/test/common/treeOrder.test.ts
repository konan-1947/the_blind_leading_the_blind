/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { sortLikeFileTree } from '../../common/treeOrder.js';

suite('AiCli - treeOrder', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	const sort = (paths: string[]) => sortLikeFileTree(paths, p => p.split('/'));

	test('folders before files, then by name, depth first', () => {
		assert.deepStrictEqual(sort([
			'ws/z.ts',
			'ws/src/b.ts',
			'ws/a.ts',
			'ws/src/util/x.ts',
			'ws/src/A.ts',
			'ws/lib/c.ts',
		]), [
			'ws/lib/c.ts',
			'ws/src/util/x.ts',
			'ws/src/A.ts',
			'ws/src/b.ts',
			'ws/a.ts',
			'ws/z.ts',
		]);
	});

	test('workspace folders are the first level', () => {
		assert.deepStrictEqual(sort(['web/a.ts', 'api/z.ts', 'api/m/n.ts']), ['api/m/n.ts', 'api/z.ts', 'web/a.ts']);
	});
});
