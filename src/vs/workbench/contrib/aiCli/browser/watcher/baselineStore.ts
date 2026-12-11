/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ResourceMap, ResourceSet } from '../../../../../base/common/map.js';
import { URI } from '../../../../../base/common/uri.js';

/**
 * Content of workspace files as they were before the next write, so the
 * watcher can tell what an outside process (an AI CLI) changed. Kept in
 * memory only. In git folders it holds only the files that may differ from
 * the git index (changed at start, saved or written since); every other file
 * is read from the index when written. Folders outside git hold every file.
 */
export class BaselineStore {

	private readonly contents: ResourceMap<string>;
	/** Files left out because they are over the size / line limit. */
	private readonly sizeSkipped: ResourceSet;

	constructor(private readonly keyOf: (uri: URI) => string) {
		this.contents = new ResourceMap<string>(keyOf);
		this.sizeSkipped = new ResourceSet(keyOf);
	}

	get(file: URI): string | undefined {
		return this.contents.get(file);
	}

	set(file: URI, content: string): void {
		this.contents.set(file, content);
	}

	/** Has a baseline, or was skipped for its size. */
	hasState(file: URI): boolean {
		return this.contents.has(file) || this.sizeSkipped.has(file);
	}

	delete(file: URI): void {
		this.contents.delete(file);
		this.sizeSkipped.delete(file);
	}

	/** Files with a baseline or skipped for their size */
	files(): URI[] {
		return [...this.contents.keys(), ...this.sizeSkipped.keys()];
	}

	markSizeSkipped(file: URI): void {
		this.contents.delete(file);
		this.sizeSkipped.add(file);
	}

	/**
	 * Whether the file was skipped for its size (and forgets it): a file that just
	 * got under the limit is not a new file.
	 */
	consumeSizeSkipped(file: URI): boolean {
		return this.sizeSkipped.delete(file);
	}

	/** Forgets the file, or everything below it when it is a deleted folder. */
	deleteUnder(root: URI): void {
		const rootKey = this.keyOf(root);
		const prefix = rootKey.endsWith('/') ? rootKey : rootKey + '/';
		const matches = (uri: URI) => {
			const key = this.keyOf(uri);
			return key === rootKey || key.startsWith(prefix);
		};
		for (const file of [...this.contents.keys()]) {
			if (matches(file)) {
				this.contents.delete(file);
			}
		}
		for (const file of [...this.sizeSkipped.keys()]) {
			if (matches(file)) {
				this.sizeSkipped.delete(file);
			}
		}
	}

	clear(): void {
		this.contents.clear();
		this.sizeSkipped.clear();
	}

	get size(): number {
		return this.contents.size;
	}

	/** Total characters held, to report memory use. */
	totalLength(): number {
		let total = 0;
		for (const content of this.contents.values()) {
			total += content.length;
		}
		return total;
	}
}
