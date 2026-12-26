/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';
import { Readable } from 'stream';

export interface FileStat {
	readonly type: 'file' | 'directory';
	readonly size: number;
}

/** The only folder a preview can read from. */
export interface FileRoot {
	/** `undefined` if there is no such file, or if it must not be read. */
	stat(segments: readonly string[]): Promise<FileStat | undefined>;

	/** Reads the bytes from `start` up to and including `end`. */
	read(segments: readonly string[], start: number, end: number): Promise<Readable | Uint8Array>;
}

export class DiskFileRoot implements FileRoot {

	private _realRoot: Promise<string> | undefined;

	constructor(private readonly rootPath: string) { }

	async stat(segments: readonly string[]): Promise<FileStat | undefined> {
		try {
			const stat = await fs.promises.stat(await this.resolve(segments));
			return stat.isFile() ? { type: 'file', size: stat.size }
				: stat.isDirectory() ? { type: 'directory', size: 0 }
					: undefined; // Reading from a pipe or a device could block forever
		} catch {
			return undefined;
		}
	}

	async read(segments: readonly string[], start: number, end: number): Promise<Readable> {
		return fs.createReadStream(await this.resolve(segments), { start, end });
	}

	/** Resolves links too: one in the folder must not lead out of it. */
	private async resolve(segments: readonly string[]): Promise<string> {
		this._realRoot ??= fs.promises.realpath(this.rootPath);
		this._realRoot.catch(() => { this._realRoot = undefined; });
		const root = await this._realRoot;
		const target = await fs.promises.realpath(path.join(root, ...segments));
		const relative = path.relative(root, target);
		if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
			throw new Error('Outside of the preview folder');
		}
		return target;
	}
}
