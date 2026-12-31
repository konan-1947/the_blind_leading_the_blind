/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Schemas } from '../../../../base/common/network.js';
import { extname, isEqual } from '../../../../base/common/resources.js';
import { URI } from '../../../../base/common/uri.js';
import { ITextEditorOptions } from '../../../../platform/editor/common/editor.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { EditorResourceAccessor, IUntypedEditorInput, SideBySideEditor } from '../../../common/editor.js';
import { ITextFileService } from '../../../services/textfile/common/textfiles.js';
import { ISCMService } from '../../scm/common/scm.js';

/** Previews of Markdown and HTML files, which open by default (`priority` in the package.json of their extensions) */
const DOCUMENT_PREVIEWS = new Set(['vscode.markdown.preview.editor', 'htmlPreview.editor']);
const IMAGE_PREVIEW = 'imagePreview.previewEditor';

/** Whether the editor is a built-in preview of a file that is also edited as text */
export function isPreviewOfText(viewType: string, resource: URI): boolean {
	return DOCUMENT_PREVIEWS.has(viewType) || (viewType === IMAGE_PREVIEW && extname(resource).toLowerCase() === '.svg');
}

/**
 * Whether a file whose default editor is the preview `viewType` has to open as text this time. Not
 * asked when the user chose the preview: in "Reopen Editor With", or in `workbench.editorAssociations`.
 */
export function opensAsText(accessor: ServicesAccessor, editor: IUntypedEditorInput, viewType: string): boolean {
	const resource = EditorResourceAccessor.getCanonicalUri(editor, { supportSideBySide: SideBySideEditor.PRIMARY });
	if (!resource || !isPreviewOfText(viewType, resource)) {
		return false;
	}

	// To a place in the text (search, definitions, problems, links with a line), or from a text editor
	// whose state comes along ("Save As", a tab dragged to another window)
	const options = editor.options as ITextEditorOptions | undefined;
	if (options?.selection || options?.viewState) {
		return true;
	}

	// Never saved, or an old version (Git, Local History)
	if (resource.scheme === Schemas.untitled || (DOCUMENT_PREVIEWS.has(viewType) && resource.scheme !== Schemas.file && resource.scheme !== Schemas.vscodeRemote)) {
		return true;
	}

	return accessor.get(ITextFileService).isDirty(resource) || hasMergeConflict(accessor.get(ISCMService), resource);
}

function hasMergeConflict(scmService: ISCMService, resource: URI): boolean {
	for (const { provider } of scmService.repositories) {
		for (const group of provider.groups) {
			// The group of the Git extension for files with conflicts
			if (group.id === 'merge' && group.resources.some(({ sourceUri }) => isEqual(sourceUri, resource))) {
				return true;
			}
		}
	}
	return false;
}
