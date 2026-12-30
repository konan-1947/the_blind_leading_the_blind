/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { promises as fs } from 'fs';

/** For changes no file tells of (a new model the provider offers) */
const MAX_AGE_MS = 10 * 60_000;

/**
 * What a throwaway CLI said about its configuration (models, commands, account), kept while the
 * files it comes from stay the same: every chat that opens asks for it, and a CLI takes hundreds
 * of MB while it answers.
 */
export class ConfigProbe<T> {
	private kept: { readonly key: string; readonly at: number; readonly value: Promise<T> } | undefined;

	constructor(private readonly read: (cwd: string) => Promise<T>, private readonly now: () => number = Date.now) { }

	/** `files` are what the answer for `cwd` depends on (files or folders, which may be missing) */
	async get(cwd: string, files: readonly string[]): Promise<T> {
		const stamps = await Promise.all(files.map(file => fs.stat(file).then(stat => `${stat.mtimeMs}:${stat.size}`, () => '-')));
		const key = JSON.stringify([cwd, files, stamps]);
		const kept = this.kept;
		if (kept?.key === key && this.now() - kept.at < MAX_AGE_MS) {
			return kept.value;
		}
		const entry = { key, at: this.now(), value: this.read(cwd) };
		this.kept = entry;
		try {
			return await entry.value;
		} catch (error) {
			// A failed read is tried again
			if (this.kept === entry) {
				this.kept = undefined;
			}
			throw error;
		}
	}

	forget(): void {
		this.kept = undefined;
	}
}
