/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** Widths below this are a part being hidden or laid out, not a user resize. */
const MIN_VALID_WIDTH = 50;

/**
 * Tracks the width of a part and reports the moment it is resized from at least `threshold`
 * to below it: once per wide → narrow crossing, again only after it was wide again.
 */
export class NarrowCrossing {
	private baseline: number | undefined;
	private fired = false;

	/** Returns true when this width crosses below `threshold` from a width at or above it. */
	update(width: number, threshold: number): boolean {
		if (width < MIN_VALID_WIDTH) {
			this.baseline = undefined;
			return false;
		}
		let crossed = false;
		if (this.baseline !== undefined && !this.fired && this.baseline >= threshold && width < threshold) {
			this.fired = true;
			crossed = true;
		}
		if (width >= threshold) {
			this.fired = false;
		}
		this.baseline = width;
		return crossed;
	}

	/** The part was hidden: the next width starts a new baseline. */
	reset(): void {
		this.baseline = undefined;
		this.fired = false;
	}
}
