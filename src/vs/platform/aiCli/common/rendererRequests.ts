/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationError } from '../../../base/common/errors.js';
import { Emitter, Event } from '../../../base/common/event.js';
import { Disposable } from '../../../base/common/lifecycle.js';

/** A call from the host to the renderer: the renderer runs `method` and answers with `respond(id, …)`. */
export interface IAiCliRendererRequest {
	readonly id: number;
	readonly method: string;
	readonly args: readonly unknown[];
}

/** The renderer's answer: `error` set when the call failed. */
export interface IAiCliRendererResponse {
	readonly id: number;
	readonly result?: unknown;
	readonly error?: string;
}

interface IPending {
	resolve(value: unknown): void;
	reject(error: Error): void;
	timer: ReturnType<typeof setTimeout> | undefined;
}

/**
 * Host side of the host → renderer calls (the other direction of IPC, Task 7.3): a request goes out
 * as an event, the promise settles when the renderer responds, on timeout, or when cancelled.
 */
export class RendererRequests extends Disposable {

	private readonly _onRequest = this._register(new Emitter<IAiCliRendererRequest>());
	readonly onRequest: Event<IAiCliRendererRequest> = this._onRequest.event;

	private nextId = 1;
	private readonly pending = new Map<number, IPending>();

	/**
	 * Asks the renderer to run `method`. `timeoutMs` undefined waits as long as it takes
	 * (a permission prompt); a timed-out call rejects with an error naming the method.
	 */
	request<T>(method: string, args: readonly unknown[], timeoutMs?: number): Promise<T> {
		const id = this.nextId++;
		return new Promise<T>((resolve, reject) => {
			const timer = timeoutMs === undefined ? undefined : setTimeout(() => {
				this.pending.delete(id);
				reject(new Error(`Renderer did not answer ${method} within ${timeoutMs} ms`));
			}, timeoutMs);
			this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject, timer });
			this._onRequest.fire({ id, method, args });
		});
	}

	respond(response: IAiCliRendererResponse): void {
		const pending = this.pending.get(response.id);
		if (!pending) {
			return; // timed out or cancelled already
		}
		this.pending.delete(response.id);
		if (pending.timer) {
			clearTimeout(pending.timer);
		}
		if (response.error !== undefined) {
			pending.reject(new Error(response.error));
		} else {
			pending.resolve(response.result);
		}
	}

	/** Rejects every open call (the renderer went away). */
	cancelAll(): void {
		for (const [id, pending] of this.pending) {
			this.pending.delete(id);
			if (pending.timer) {
				clearTimeout(pending.timer);
			}
			pending.reject(new CancellationError());
		}
	}

	override dispose(): void {
		this.cancelAll();
		super.dispose();
	}
}
