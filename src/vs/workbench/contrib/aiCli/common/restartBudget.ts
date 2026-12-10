/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** At most `max` restarts in any `windowMs`: a process that keeps crashing is not restarted forever. */
export class RestartBudget {
	private readonly times: number[] = [];

	constructor(private readonly max: number, private readonly windowMs: number) { }

	/** Records a restart at `now`; false when the budget of the last `windowMs` is spent. */
	take(now: number): boolean {
		while (this.times.length && now - this.times[0] >= this.windowMs) {
			this.times.shift();
		}
		if (this.times.length >= this.max) {
			return false;
		}
		this.times.push(now);
		return true;
	}
}
