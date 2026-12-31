/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { TestInstantiationService } from '../../../../../platform/instantiation/test/common/instantiationServiceMock.js';
import { IUntypedEditorInput } from '../../../../common/editor.js';
import { ITextFileService } from '../../../../services/textfile/common/textfiles.js';
import { ISCMService } from '../../../scm/common/scm.js';
import { opensAsText } from '../../browser/previewByDefault.js';

suite('CustomEditor - previews by default', () => {
	const MARKDOWN = 'vscode.markdown.preview.editor';
	const HTML = 'htmlPreview.editor';
	const IMAGE = 'imagePreview.previewEditor';

	const store = ensureNoDisposablesAreLeakedInTestSuite();
	let instantiationService: TestInstantiationService;

	setup(() => {
		instantiationService = store.add(new TestInstantiationService());
		instantiationService.stub(ITextFileService, { isDirty: (resource: URI) => resource.path === '/dirty.md' } as Partial<ITextFileService>);
		instantiationService.stub(ISCMService, {
			repositories: [{
				provider: {
					groups: [
						{ id: 'merge', resources: [{ sourceUri: URI.file('/conflict.md') }] },
						{ id: 'workingTree', resources: [{ sourceUri: URI.file('/changed.md') }] },
					]
				}
			}]
		} as unknown as ISCMService);
	});

	function asText(resource: URI | string, viewType: string, options?: IUntypedEditorInput['options']): boolean {
		const editor = { resource: typeof resource === 'string' ? URI.file(resource) : resource, options };
		return instantiationService.invokeFunction(opensAsText, editor, viewType);
	}

	test('files open as a preview', () => {
		assert.strictEqual(asText('/a.md', MARKDOWN), false);
		assert.strictEqual(asText('/a.html', HTML, { pinned: true, preserveFocus: true }), false);
		assert.strictEqual(asText('/a.svg', IMAGE), false);
		assert.strictEqual(asText('/changed.md', MARKDOWN), false);
		assert.strictEqual(asText(URI.parse('vscode-remote://host/a.md'), MARKDOWN), false);
	});

	test('a place in the text, or the state of a text editor', () => {
		const selection = { startLineNumber: 3, startColumn: 1 };
		for (const [file, viewType] of [['/a.md', MARKDOWN], ['/a.html', HTML], ['/a.svg', IMAGE]]) {
			assert.strictEqual(asText(file, viewType, { selection } as IUntypedEditorInput['options']), true, file);
			assert.strictEqual(asText(file, viewType, { viewState: {} } as IUntypedEditorInput['options']), true, file);
		}
	});

	test('unsaved files, old versions and merge conflicts', () => {
		assert.strictEqual(asText('/dirty.md', MARKDOWN), true);
		assert.strictEqual(asText('/conflict.md', MARKDOWN), true);
		assert.strictEqual(asText(URI.parse('untitled:a.md'), MARKDOWN), true);
		assert.strictEqual(asText(URI.parse('git:/a.html'), HTML), true);
		assert.strictEqual(asText(URI.parse('git:/a.svg'), IMAGE), false);
	});

	test('other custom editors are left alone', () => {
		const options = { selection: { startLineNumber: 3, startColumn: 1 } } as IUntypedEditorInput['options'];
		assert.strictEqual(asText('/a.png', IMAGE, options), false);
		assert.strictEqual(asText('/a.md', 'other.editor', options), false);
	});
});
