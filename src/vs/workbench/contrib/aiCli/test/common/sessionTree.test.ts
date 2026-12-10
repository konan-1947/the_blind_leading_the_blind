/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { ISessionTreeNode, sessionTree } from '../../common/sessionTree.js';

suite('AiCli session tree', () => {
	ensureNoDisposablesAreLeakedInTestSuite();

	type Row = { key: string; parentKey?: string };
	const shape = (nodes: readonly ISessionTreeNode<Row, { additions: number; deletions: number }>[]): unknown[] =>
		nodes.map(node => [node.row.key, node.files.length, node.additions, node.deletions, shape(node.children)]);

	test('sub sessions go under their parent, wherever they are; totals of the files', () => {
		const rows: Row[] = [{ key: 'child', parentKey: 'a' }, { key: 'a' }, { key: 'orphan', parentKey: 'gone' }, { key: 'grandchild', parentKey: 'child' }];
		const files: Record<string, { additions: number; deletions: number }[]> = { a: [{ additions: 2, deletions: 1 }, { additions: 3, deletions: 0 }], grandchild: [{ additions: 1, deletions: 4 }] };
		assert.deepStrictEqual(shape(sessionTree(rows, key => files[key] ?? [])), [
			['a', 2, 5, 1, [['child', 0, 0, 0, [['grandchild', 1, 1, 4, []]]]]],
			['orphan', 0, 0, 0, []],
		]);
	});

	test('a parent loop stops at the first repeat', () => {
		const rows: Row[] = [{ key: 'a' }, { key: 'b', parentKey: 'a' }, { key: 'self', parentKey: 'self' }];
		assert.deepStrictEqual(shape(sessionTree(rows, () => [])), [['a', 0, 0, 0, [['b', 0, 0, 0, []]]], ['self', 0, 0, 0, []]]);
	});
});
