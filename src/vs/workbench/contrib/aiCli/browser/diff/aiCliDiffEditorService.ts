/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../../base/common/uri.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';

export const IAiCliDiffEditorService = createDecorator<IAiCliDiffEditorService>('aiCliDiffEditorService');

export interface IOpenAiCliDiffOptions {
	readonly preserveFocus?: boolean;
}

/** Opens pending files (their AI changes show in the text editor, see `AiCliChangesController`) and resolves them. */
export interface IAiCliDiffEditorService {
	readonly _serviceBrand: undefined;

	/** Opens (or reveals) the diff of a pending file; false when the file has no baseline. */
	openDiff(file: URI, options?: IOpenAiCliDiffOptions): Promise<boolean>;

	/**
	 * Closes the diff editors of \`file\`. With \`reopenAsText\` (or when the file has
	 * unsaved changes) each one is replaced in place by the file's text editor,
	 * keeping cursor and scroll position.
	 */
	closeDiff(file: URI, reopenAsText: boolean): Promise<void>;

	/** Closes every AI CLI diff editor (replacing dirty ones by text editors). */
	closeAll(): Promise<void>;

	/** Files with an open diff editor. */
	openDiffFiles(): URI[];

	/** The file of the active editor when it is an AI CLI diff. */
	activeDiffFile(): URI | undefined;

	/** The file a whole-file command applies to outside a diff: the active diff, an open one, else the first pending file. */
	reviewTarget(): URI | undefined;

	// --- Review flows (state in IAiCliDiffService, tabs here)

	/**
	 * Accepts every change of a file. `inPlace` (from the multi diff): only drop
	 * it; otherwise its diff becomes the text editor (at the diff's cursor) and the
	 * next pending file's diff opens.
	 */
	acceptFile(file: URI, inPlace?: boolean): Promise<void>;
	/** Reverts a file; same `inPlace` meaning as `acceptFile`. */
	revertFile(file: URI, inPlace?: boolean): Promise<void>;
	/** `newOriginal` / `newCurrent`: both sides (LF) after accepting one hunk. */
	acceptHunk(file: URI, newOriginal: string, newCurrent: string): Promise<void>;
	/** `newOriginal` / `newCurrent`: both sides (LF) after rejecting one hunk. */
	rejectHunk(file: URI, newOriginal: string, newCurrent: string): Promise<void>;
	/** Previous / next pending file in tree order (from the active editor). */
	navigate(direction: 1 | -1): Promise<void>;
	/** Accepts all pending files; returns how many. */
	acceptAll(): Promise<number>;
	/**
	 * Forgets every pending file (git branch switch). The diff that was active
	 * (or the one active when the write burst began, see
	 * `markActiveEditorBeforeAutoOpen`) becomes a text editor.
	 */
	clearAll(): Promise<void>;
	/** Remembers the active editor before diffs open automatically for a burst of writes. */
	markActiveEditorBeforeAutoOpen(): void;
}
