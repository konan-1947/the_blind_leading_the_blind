/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from 'path';
import { run } from '../esbuild-webview-common.mts';

const srcDir = path.join(import.meta.dirname, 'preview-src');
const outDir = path.join(import.meta.dirname, 'media');

run({
	entryPoints: {
		'pageHelper': path.join(srcDir, 'pageHelper.ts'),
		'previewFrame': path.join(srcDir, 'previewFrame.ts'),
	},
	srcDir,
	outdir: outDir,
	additionalOptions: {
		// Runs as a classic script in the page, where its names would become globals
		format: 'iife',
	}
}, process.argv);
