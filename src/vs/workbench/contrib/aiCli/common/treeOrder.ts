/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// One shared collator: localeCompare() with options builds a new one per call,
// which made sorting ~1,300 pending files take ~200ms instead of ~1ms.
const nameCollator = new Intl.Collator(undefined, { sensitivity: 'base' });

/**
 * Sorts items in the order a file tree lists them: depth first, folders before
 * files, siblings by name. `segmentsOf` gives an item's path segments, e.g.
 * `[workspaceFolderName, 'src', 'a.ts']`.
 */
export function sortLikeFileTree<T>(items: readonly T[], segmentsOf: (item: T) => readonly string[]): T[] {
	const keyed = items.map(item => ({ item, segments: segmentsOf(item) }));
	keyed.sort((left, right) => {
		const shared = Math.min(left.segments.length, right.segments.length);
		for (let i = 0; i < shared; i++) {
			const leftIsFolder = i < left.segments.length - 1;
			const rightIsFolder = i < right.segments.length - 1;
			if (leftIsFolder !== rightIsFolder) {
				return leftIsFolder ? -1 : 1;
			}
			const byName = nameCollator.compare(left.segments[i], right.segments[i]);
			if (byName !== 0) {
				return byName;
			}
		}
		return left.segments.length - right.segments.length;
	});
	return keyed.map(entry => entry.item);
}
