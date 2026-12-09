/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Measures how fast files are written, to tell a batch operation (git checkout,
 * npm install) from an AI tool editing files one by one. Record every write
 * event before any filtering (excludes, dedup, debounce), since those could
 * hide exactly the burst being measured.
 */

export interface IBurstMeterConfig {
	readonly enabled: boolean;
	readonly windowMs: number;
	readonly threshold: number;
}

export const DEFAULT_BURST_METER_CONFIG: IBurstMeterConfig = {
	enabled: true,
	windowMs: 300,
	threshold: 8,
};

export class BurstMeter {

	/** Times of the recent events, trimmed to `windowMs`. */
	private timestamps: number[] = [];

	constructor(
		private config: IBurstMeterConfig = DEFAULT_BURST_METER_CONFIG,
		private readonly now: () => number = Date.now,
	) { }

	updateConfig(config: IBurstMeterConfig): void {
		this.config = config;
		if (!config.enabled) {
			this.timestamps = [];
		}
	}

	/** Records one write; true when the sliding window reaches the burst threshold. */
	record(): boolean {
		if (!this.config.enabled) {
			return false;
		}
		const now = this.now();
		this.timestamps.push(now);
		while (this.timestamps.length > 0 && now - this.timestamps[0] > this.config.windowMs) {
			this.timestamps.shift();
		}
		return this.timestamps.length >= this.config.threshold;
	}
}
