/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface ContentPolicy {
	/** Whether scripts of the page may run. */
	readonly scripts: boolean;

	/** Whether the page may load from, and connect to, other hosts. */
	readonly external: boolean;
}

/**
 * The policy sent as a response header with every file of the preview. A page can add restrictions with
 * its own `<meta>` policy, but cannot lift these. `'self'` is the preview's own origin, see `PreviewServer`.
 */
export function buildCsp(policy: ContentPolicy): string {
	const sources = policy.external
		? `'self' data: blob: https: http:`
		: `'self' data: blob:`;
	const directives = [
		`default-src ${sources}`,
		`script-src ${policy.scripts ? `${sources} 'unsafe-inline' 'unsafe-eval'` : `'none'`}`,
		`style-src ${sources} 'unsafe-inline'`,
		`connect-src ${sources}${policy.external ? ' wss: ws:' : ''}`,
		`object-src 'none'`,
		`form-action 'self'`,
	];
	if (!policy.external) {
		directives.push(`webrtc 'block'`); // Not supported by Chromium yet, see also `PreviewServer`
	}
	return directives.join('; ');
}
