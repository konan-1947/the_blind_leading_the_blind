/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { IMarkdownString } from '../../../../../base/common/htmlContent.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { TestConfigurationService } from '../../../../../platform/configuration/test/common/testConfigurationService.js';
import { MockContextKeyService } from '../../../../../platform/keybinding/test/common/mockKeybindingService.js';
import { InMemoryStorageService } from '../../../../../platform/storage/common/storage.js';
import { IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { IFilesConfigurationService } from '../../../../services/filesConfiguration/common/filesConfigurationService.js';
import { ILifecycleService } from '../../../../services/lifecycle/common/lifecycle.js';
import { ITextFileService } from '../../../../services/textfile/common/textfiles.js';
import { IAiCliAgentModeService } from '../../browser/agentMode/agentModeService.js';
import { AiCliWatchFileTabs } from '../../browser/agentMode/watchFileTabs.js';
import { IAiCliDiffService, IAiCliSessionState } from '../../browser/diff/aiCliDiffService.js';

suite('AiCli Watch file tabs: read-only while busy', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	const file = URI.file('/ws/a.ts');
	const other = URI.file('/ws/b.ts');

	function setup(style: 'watch' | 'review') {
		const disposables = store.add(new DisposableStore());
		const agentChanged = disposables.add(new Emitter<void>());
		const sessionsChanged = disposables.add(new Emitter<void>());
		const agent = { active: true, style, onDidChange: agentChanged.event };
		let sessions: IAiCliSessionState[] = [];
		const writers = new Map<string, string[]>([[file.toString(), ['s1']], [other.toString(), ['s2']]]);
		const diff = {
			onDidChangeDiffs: Event.None,
			onDidChangeAttribution: Event.None,
			onDidChangeSessions: sessionsChanged.event,
			sessions: () => sessions,
			files: () => [file, other],
			sessionsOf: (uri: URI) => writers.get(uri.toString()) ?? [],
			has: () => true,
			markSeen: () => { },
		};
		const readonly = new Map<string, string>();
		const filesConfig = {
			updateReadonly: async (uri: URI, value: true | false | 'toggle' | 'reset' | IMarkdownString) => {
				if (value === 'reset') {
					readonly.delete(uri.toString());
				} else {
					readonly.set(uri.toString(), typeof value === 'object' ? value.value : String(value));
				}
			},
		};
		const editorService = { onDidActiveEditorChange: Event.None, activeEditor: undefined };
		const textFiles = { files: { onDidChangeDirty: Event.None } };
		const lifecycle = { when: () => new Promise<void>(() => { }) };
		const tabs = disposables.add(new AiCliWatchFileTabs(
			agent as unknown as IAiCliAgentModeService,
			diff as unknown as IAiCliDiffService,
			editorService as unknown as IEditorService,
			{ groups: [] } as unknown as IEditorGroupsService,
			filesConfig as unknown as IFilesConfigurationService,
			textFiles as unknown as ITextFileService,
			disposables.add(new InMemoryStorageService()),
			new TestConfigurationService(),
			new MockContextKeyService(),
			lifecycle as unknown as ILifecycleService,
		));
		const setSessions = (next: IAiCliSessionState[]) => {
			sessions = next;
			sessionsChanged.fire();
		};
		return { tabs, agent, agentChanged, readonly, setSessions };
	}

	test('locks the files a busy session wrote, with its name, and unlocks when it is idle', () => {
		const { readonly, setSessions } = setup('watch');
		setSessions([{ key: 's1', turn: 1, busy: true, label: 'Claude 1' }, { key: 's2', turn: 1, busy: false }]);
		assert.deepStrictEqual([...readonly.keys()], [file.toString()]);
		assert.ok(readonly.get(file.toString())!.includes('Claude 1'));

		setSessions([{ key: 's1', turn: 2, busy: false, label: 'Claude 1' }]);
		assert.strictEqual(readonly.size, 0);
	});

	test('Review style never locks', () => {
		const { readonly, setSessions } = setup('review');
		setSessions([{ key: 's1', turn: 1, busy: true }]);
		assert.strictEqual(readonly.size, 0);
	});

	test('leaving Watch gives the files back', () => {
		const { readonly, setSessions, agent, agentChanged } = setup('watch');
		setSessions([{ key: 's1', turn: 1, busy: true }, { key: 's2', turn: 1, busy: true }]);
		assert.strictEqual(readonly.size, 2);
		agent.active = false;
		agentChanged.fire();
		assert.strictEqual(readonly.size, 0);
	});
});
