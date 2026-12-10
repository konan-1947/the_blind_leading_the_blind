/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { extname } from '../../../../../base/common/path.js';

/**
 * How the Agent page previews a file (res/webview/preview/), and the Monaco language of its
 * diff: the extension's `preview/previewKind.ts` and `diff/language.ts`.
 */

export type PreviewKind = 'code' | 'markdown' | 'image' | 'csv' | 'mermaid';

const KIND_BY_EXTENSION: Record<string, PreviewKind> = {
	'.md': 'markdown',
	'.markdown': 'markdown',
	'.png': 'image',
	'.jpg': 'image',
	'.jpeg': 'image',
	'.gif': 'image',
	'.webp': 'image',
	'.bmp': 'image',
	'.ico': 'image',
	'.svg': 'image',
	'.csv': 'csv',
	'.tsv': 'csv',
	'.mmd': 'mermaid',
	'.mermaid': 'mermaid',
};

/** Image bytes that are not text: read as a file, never as a text model */
const BINARY_IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico']);

export function getPreviewKind(filePath: string): PreviewKind {
	const ext = extname(filePath).toLowerCase();
	return Object.prototype.hasOwnProperty.call(KIND_BY_EXTENSION, ext) ? KIND_BY_EXTENSION[ext] : 'code';
}

export function isBinaryImage(filePath: string): boolean {
	return BINARY_IMAGE_EXTENSIONS.has(extname(filePath).toLowerCase());
}

/** The Monaco language of a file in the page's diffs, by its extension */
export function detectLanguageId(filePath: string): string {
	switch (extname(filePath).toLowerCase()) {
		case '.ts': case '.tsx': return 'typescript';
		case '.js': case '.jsx': case '.mjs': case '.cjs': return 'javascript';
		case '.json': return 'json';
		case '.html': case '.htm': return 'html';
		case '.css': return 'css';
		case '.scss': return 'scss';
		case '.less': return 'less';
		case '.md': case '.markdown': return 'markdown';
		case '.py': return 'python';
		case '.go': return 'go';
		case '.rs': return 'rust';
		case '.java': return 'java';
		case '.kt': case '.kts': return 'kotlin';
		case '.c': case '.h': return 'c';
		case '.cpp': case '.cc': case '.cxx': case '.hpp': return 'cpp';
		case '.cs': return 'csharp';
		case '.php': return 'php';
		case '.rb': return 'ruby';
		case '.sh': case '.bash': case '.zsh': return 'shell';
		case '.yaml': case '.yml': return 'yaml';
		case '.xml': return 'xml';
		case '.sql': return 'sql';
		case '.swift': return 'swift';
		case '.lua': return 'lua';
		case '.dart': return 'dart';
		case '.vue': return 'html';
		default: return 'plaintext';
	}
}
