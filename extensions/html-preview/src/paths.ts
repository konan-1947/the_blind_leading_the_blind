/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Splits the path of a request into decoded segments below the root of the preview.
 *
 * Returns `undefined` for anything that could name a file outside of that root: the segments are joined to
 * the root as they are, so none may be a `..` or hold a separator of any platform.
 */
export function parseRequestPath(rawPath: string): { readonly segments: string[]; readonly isDirectory: boolean } | undefined {
	const path = rawPath.replace(/[?#].*$/s, '');
	if (!path.startsWith('/')) {
		return undefined;
	}

	const segments: string[] = [];
	for (const raw of path.split('/')) {
		let segment: string;
		try {
			segment = decodeURIComponent(raw);
		} catch {
			return undefined;
		}
		if (segment === '' || segment === '.') {
			continue;
		}
		// A colon would name a drive or an alternate data stream on Windows
		if (/^\.\.[. ]*$/.test(segment) || /[\\/\0]/.test(segment) || (process.platform === 'win32' && segment.includes(':'))) {
			return undefined;
		}
		segments.push(segment);
	}
	return { segments, isDirectory: path.endsWith('/') };
}

/** The request path of a file below the root, the inverse of {@link parseRequestPath}. */
export function toRequestPath(segments: readonly string[]): string {
	return '/' + segments.map(encodeURIComponent).join('/');
}

/**
 * The segments of `filePath` below `rootPath` (both the `path` of a uri), or `undefined` if it is not below it.
 */
export function relativeSegments(rootPath: string, filePath: string): string[] | undefined {
	const root = rootPath.endsWith('/') ? rootPath : rootPath + '/';
	const isBelow = filePath.startsWith(root)
		// Drive letters come in both cases
		|| (/^\/[a-z]:\//i.test(root) && filePath.slice(0, root.length).toLowerCase() === root.toLowerCase());
	return isBelow ? filePath.slice(root.length).split('/').filter(segment => segment !== '') : undefined;
}
