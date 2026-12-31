/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { WorkMapApproachStatus, WorkMapStatus } from '../../../../../platform/aiCli/common/workMap.js';
import { isFinished } from '../../common/workMapModel.js';
import { svg } from '../agentArea/popupParts.js';

/**
 * The marks of the work map. Each status has its own shape and sign, the colour (workMap.css) only
 * repeats it: the map must read the same without telling red from green.
 */

const CHECK = 'M-.42 .05L-.1 .42L.5 -.42';
const CROSS = 'M-.4 -.4L.4 .4M.4 -.4L-.4 .4';
const PLAY = 'M-.33 -.48L.55 0L-.33 .48Z';
const DASH = 'M-.42 0H.42';
const ARROW = 'M-.55 0H.5M.1 -.4L.5 0L.1 .4';

const GOAL_SIGN: Partial<Record<WorkMapStatus, string>> = { doing: PLAY, merged: CHECK, confirmed: CHECK, dropped: CROSS, unknown: DASH };
const APPROACH_SIGN: Partial<Record<WorkMapApproachStatus, string>> = { chosen: CHECK, rejected: CROSS, replaced: ARROW, trying: PLAY };

/** `path` is drawn for a mark of radius 1 */
function sign(path: string, size: number, r: number): SVGElement {
	const c = size / 2;
	const d = path.replace(/([MLHV]) ?(-?[\d.]+)(?: (-?[\d.]+))?/g, (_, command: string, x: string, y?: string) =>
		`${command}${c + Number(x) * r}${y === undefined ? '' : ` ${c + Number(y) * r}`}`);
	return svg('path', { class: path === PLAY ? 'sign solid' : 'sign', d, 'stroke-width': Math.max(1.2, r * 0.27) });
}

function letter(text: string, size: number, r: number): SVGElement {
	const element = svg('text', { class: 'sign', x: size / 2, y: size / 2 + r * 0.54, 'text-anchor': 'middle', 'font-size': r * 1.5 });
	element.textContent = text;
	return element;
}

function mark(name: string, size: number, ...parts: SVGElement[]): SVGElement {
	return svg('svg', { class: `wm-mark ${name}`, width: size, height: size, 'aria-hidden': 'true' }, ...parts);
}

export function goalMark(status: WorkMapStatus, size = 18): SVGElement {
	const c = size / 2, r = c - 2;
	const shape = status === 'needs_user'
		? svg('rect', { class: 'shape', x: c - r - .5, y: c - r - .5, width: 2 * r + 1, height: 2 * r + 1, rx: 2 })
		: svg('circle', { class: 'shape', cx: c, cy: c, r });
	const path = GOAL_SIGN[status];
	const text = status === 'needs_user' ? '!' : status === 'unchecked' ? '?' : undefined;
	return mark(`goal-${status}`, size, shape, ...path ? [sign(path, size, r)] : text ? [letter(text, size, r)] : []);
}

/** A question: a speech bubble, as a ring with "?" is work the user has not checked; ticked once it is answered */
export function questionMark(status: WorkMapStatus, size = 18): SVGElement {
	const at = (n: number) => n * size / 18;
	const path = status === 'dropped' ? CROSS : isFinished(status) ? CHECK : undefined;
	const bubble = svg('svg', { x: 0, y: at(-1.6), width: size, height: size, overflow: 'visible' }, ...path ? [sign(path, size, at(6))] : [letter('?', size, at(6.4))]);
	return mark('goal-question', size, svg('path', { class: 'shape', transform: `scale(${size / 18})`, d: 'M3.5 1.5H14.5A2.5 2.5 0 0 1 17 4V10.5A2.5 2.5 0 0 1 14.5 13H9L5 16.8V13H3.5A2.5 2.5 0 0 1 1 10.5V4A2.5 2.5 0 0 1 3.5 1.5Z' }), bubble);
}

/** A goal with sub goals: a ring, with a plus while its branch is folded */
export function branchMark(folded: boolean, finished: boolean, size = 18): SVGElement {
	const c = size / 2;
	return mark(finished ? 'branch finished' : 'branch', size, svg('circle', { class: 'shape', cx: c, cy: c, r: 7 }),
		...folded ? [svg('path', { class: 'sign', d: `M${c} ${c - 3.2}V${c + 3.2}M${c - 3.2} ${c}H${c + 3.2}`, 'stroke-width': 1.8 })] : []);
}

export function approachMark(status: WorkMapApproachStatus, size = 14): SVGElement {
	const c = size / 2, r = c - 1;
	const path = APPROACH_SIGN[status];
	return mark(`approach-${status}`, size, svg('circle', { class: 'shape', cx: c, cy: c, r }),
		...path ? [sign(path, size, r)] : status === 'agent_dropped' ? [letter('?', size, r)] : []);
}

/** The icons of the column switches: a tree, a stack of cards */
export function columnIcon(column: 'goals' | 'sessions'): SVGElement {
	const attributes = { width: 14, height: 14, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'aria-hidden': 'true' };
	return column === 'goals'
		? svg('svg', attributes, svg('circle', { cx: 3, cy: 2.8, r: 1.8 }), svg('path', { d: 'M3 4.6V11H7.5M3 6.8H7.5' }), svg('circle', { cx: 9.5, cy: 6.8, r: 1.8 }), svg('circle', { cx: 9.5, cy: 11, r: 1.8 }))
		: svg('svg', attributes, svg('rect', { x: 1.5, y: 1.8, width: 11, height: 4, rx: 1 }), svg('rect', { x: 1.5, y: 8.2, width: 11, height: 4, rx: 1 }));
}
