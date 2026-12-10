/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type * as ClaudeAgentSdk from '@anthropic-ai/claude-agent-sdk';

type SdkModule = typeof ClaudeAgentSdk;

let cached: Promise<SdkModule> | undefined;

/** Loads the bundled Agent SDK (ESM) on first use. */
export function loadClaudeSdk(): Promise<SdkModule> {
	if (!cached) {
		cached = import('@anthropic-ai/claude-agent-sdk').catch((error: unknown) => {
			// Do not cache a failure: the user may fix the installation and retry.
			cached = undefined;
			throw error;
		});
	}
	return cached;
}

/** Test hook: forget the cached module (used by unit tests). */
export function resetClaudeSdkCache(): void {
	cached = undefined;
}
