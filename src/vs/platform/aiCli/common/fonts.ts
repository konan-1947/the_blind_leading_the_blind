/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** A font the agent area's Settings popup can install (the extension's `INSTALLABLE_FONTS` entry). */
export interface IAiCliInstallableFont {
	readonly displayName: string;
	readonly files: readonly { readonly url: string; readonly filename: string; readonly regName: string }[];
}

export interface IAiCliFontInstallResult {
	readonly targetDir: string;
	/** Windows: Electron reads the system font list at start, so the font shows after a restart */
	readonly restartRecommended: boolean;
}
