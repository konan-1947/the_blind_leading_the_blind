/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { DeferredPromise, timeout } from '../../../../../base/common/async.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { ResourceMap } from '../../../../../base/common/map.js';
import { URI } from '../../../../../base/common/uri.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';

export interface IAiCliBaseline {
	/** File content before the AI edits, with its original line endings. */
	readonly content: string;
	/** False for a file the AI created: reverting deletes it. */
	readonly existedBefore: boolean;
}

export const IAiCliDiffModel = createDecorator<IAiCliDiffModel>('aiCliDiffModel');

/**
 * Baselines of the files with pending AI changes, as the AI CLI Diff View
 * extension reports them (it still owns the pending state until Checkpoint 5).
 */
export interface IAiCliDiffModel {
	readonly _serviceBrand: undefined;

	/** Fires with the files whose baseline was set or removed. */
	readonly onDidChange: Event<readonly URI[]>;

	get(file: URI): IAiCliBaseline | undefined;
	has(file: URI): boolean;
	files(): URI[];

	set(file: URI, baseline: IAiCliBaseline): void;
	delete(file: URI): void;
	clear(): void;

	/** Resolves with the baseline once it is known (e.g. a diff tab restored before the extension started), or undefined after `timeoutMs`. */
	whenKnown(file: URI, timeoutMs: number): Promise<IAiCliBaseline | undefined>;
}

export class AiCliDiffModel extends Disposable implements IAiCliDiffModel {

	declare readonly _serviceBrand: undefined;

	private readonly baselines = new ResourceMap<IAiCliBaseline>();

	private readonly _onDidChange = this._register(new Emitter<readonly URI[]>());
	readonly onDidChange = this._onDidChange.event;

	get(file: URI): IAiCliBaseline | undefined {
		return this.baselines.get(file);
	}

	has(file: URI): boolean {
		return this.baselines.has(file);
	}

	files(): URI[] {
		return [...this.baselines.keys()];
	}

	set(file: URI, baseline: IAiCliBaseline): void {
		const existing = this.baselines.get(file);
		if (existing && existing.content === baseline.content && existing.existedBefore === baseline.existedBefore) {
			return;
		}
		this.baselines.set(file, baseline);
		this._onDidChange.fire([file]);
	}

	delete(file: URI): void {
		if (this.baselines.delete(file)) {
			this._onDidChange.fire([file]);
		}
	}

	clear(): void {
		const files = this.files();
		this.baselines.clear();
		if (files.length) {
			this._onDidChange.fire(files);
		}
	}

	async whenKnown(file: URI, timeoutMs: number): Promise<IAiCliBaseline | undefined> {
		const known = this.get(file);
		if (known) {
			return known;
		}
		const deferred = new DeferredPromise<IAiCliBaseline | undefined>();
		const listener = this.onDidChange(() => {
			const baseline = this.get(file);
			if (baseline) {
				deferred.complete(baseline);
			}
		});
		try {
			return await Promise.race([deferred.p, timeout(timeoutMs).then(() => undefined)]);
		} finally {
			listener.dispose();
		}
	}
}
