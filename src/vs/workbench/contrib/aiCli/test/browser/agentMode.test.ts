/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { IViewDescriptorService } from '../../../../common/views.js';
import { IWorkbenchLayoutService } from '../../../../services/layout/browser/layoutService.js';
import { Event } from '../../../../../base/common/event.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { ConfigurationTarget, IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { MockContextKeyService } from '../../../../../platform/keybinding/test/common/mockKeybindingService.js';
import { NullLogService } from '../../../../../platform/log/common/log.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { InMemoryStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { IWorkspaceContextService, WorkbenchState } from '../../../../../platform/workspace/common/workspace.js';
import { IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { ILifecycleService } from '../../../../services/lifecycle/common/lifecycle.js';
import { IViewsService } from '../../../../services/views/common/viewsService.js';
import { AiCliAgentModeService } from '../../browser/agentMode/agentMode.js';
import { AgentRoute, agentRoute } from '../../browser/agentMode/agentModeRouting.js';

suite('AiCli Agent mode', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	function setup(options: { storage?: (storage: InMemoryStorageService) => void; openEditor?: () => Promise<unknown> } = {}) {
		const disposables = store.add(new DisposableStore());
		const storage = disposables.add(new InMemoryStorageService());
		options.storage?.(storage);
		const updates: [string, unknown, ConfigurationTarget | undefined][] = [];
		const config = {
			onDidChangeConfiguration: Event.None,
			getValue: () => undefined,
			inspect: () => ({}),
			updateValue: async (key: string, value: unknown, target?: ConfigurationTarget) => { updates.push([key, value, target]); },
		};
		const unlocked: number[] = [];
		const groups = {
			mainPart: { whenReady: Promise.resolve() },
			groups: [],
			getGroup: (id: number) => ({ lock: (locked: boolean) => { if (!locked) { unlocked.push(id); } } }),
		};
		const opened: URI[] = [];
		const editorService = {
			onDidActiveEditorChange: Event.None,
			openEditor: async (input: { resource: URI }) => { opened.push(input.resource); return options.openEditor?.(); },
		};
		const service = disposables.add(new AiCliAgentModeService(
			disposables.add(new MockContextKeyService()),
			config as unknown as IConfigurationService,
			storage,
			groups as unknown as IEditorGroupsService,
			editorService as unknown as IEditorService,
			{} as IInstantiationService,
			{ getWorkbenchState: () => WorkbenchState.FOLDER } as unknown as IWorkspaceContextService,
			{} as IViewsService,
			{ willShutdown: false } as ILifecycleService,
			{} as INotificationService,
			new NullLogService(),
			{} as IWorkbenchLayoutService,
			{} as IViewDescriptorService,
		));
		return { service, storage, updates, unlocked, opened };
	}

	const tick = () => new Promise(resolve => setTimeout(resolve, 0));

	test('cleans up what earlier versions left: the extension\'s hidden tabs, the remembered state, the locked group', async () => {
		const { storage, updates, unlocked } = setup({
			storage: storage => {
				storage.store('tbltb.ai-cli-diff-view', JSON.stringify({ 'ai-cli-diff-view.agentMode.editorTabsState': { target: 2, value: 'single' }, other: 1 }), StorageScope.WORKSPACE, StorageTarget.MACHINE);
				storage.store('aiCli.agentMode.wasActive', true, StorageScope.WORKSPACE, StorageTarget.MACHINE);
				storage.store('aiCli.agentMode.lockedGroup', 3, StorageScope.WORKSPACE, StorageTarget.MACHINE);
			},
		});
		await tick();
		assert.deepStrictEqual(updates, [['workbench.editor.showTabs', 'single', ConfigurationTarget.WORKSPACE]]);
		assert.deepStrictEqual(JSON.parse(storage.get('tbltb.ai-cli-diff-view', StorageScope.WORKSPACE)!), { other: 1 });
		assert.strictEqual(storage.getBoolean('aiCli.agentMode.wasActive', StorageScope.WORKSPACE), undefined);
		assert.strictEqual(storage.getNumber('aiCli.agentMode.lockedGroup', StorageScope.WORKSPACE), undefined);
		assert.deepStrictEqual(unlocked, [3]);
	});

	test('a tabs value the extension saved as unset (user scope) is removed', async () => {
		const { updates } = setup({
			storage: storage => storage.store('tbltb.ai-cli-diff-view', JSON.stringify({ 'ai-cli-diff-view.agentMode.editorTabsState': { target: 1 } }), StorageScope.WORKSPACE, StorageTarget.MACHINE),
		});
		await tick();
		assert.deepStrictEqual(updates, [['workbench.editor.showTabs', undefined, ConfigurationTarget.USER]]);
	});

	test('nothing to clean up: no setting is written', async () => {
		const { updates, unlocked, service } = setup();
		await tick();
		assert.deepStrictEqual(updates, []);
		assert.deepStrictEqual(unlocked, []);
		assert.strictEqual(service.active, false);
		// Exiting while off does nothing
		await service.exit();
		assert.deepStrictEqual(updates, []);
	});

	test('files opened beside are remembered (without case) until forgotten', async () => {
		const { service, opened } = setup();
		let changes = 0;
		store.add(service.onDidChangeOpenedBeside(() => changes++));
		await service.openBeside(URI.file('/ws/Readme.md'));
		assert.deepStrictEqual(opened.map(uri => uri.path), ['/ws/Readme.md']);
		assert.ok(service.isOpenedBeside(URI.file('/ws/readme.md')));
		assert.ok(service.hasOpenedBeside());
		service.forgetOpenedBeside(URI.file('/ws/README.md'));
		assert.ok(!service.hasOpenedBeside());
		assert.strictEqual(changes, 2);
	});

	test('a file that could not open beside is not remembered', async () => {
		const { service } = setup({ openEditor: () => Promise.reject(new Error('nope')) });
		await assert.rejects(service.openBeside(URI.file('/ws/a.ts')));
		assert.ok(!service.hasOpenedBeside());
	});

	test('outside Agent mode nothing opens in the panel', () => {
		const { service } = setup();
		assert.strictEqual(service.openFileInAgent(URI.file('/ws/a.ts')), false);
		assert.strictEqual(service.openPendingFileInAgent(URI.file('/ws/a.ts')), false);
	});

	test('the router sends file editors into the panel, as the extension\'s autoRouteTab', () => {
		const editor = (typeId: string, scheme = 'file', dirty = false, viewType?: string) => ({ typeId, resource: { scheme }, viewType, isDirty: () => dirty });
		const text = 'workbench.editors.files.fileEditorInput';
		const custom = 'workbench.editors.webviewEditor';
		assert.strictEqual(agentRoute(editor(text), false), AgentRoute.IntoPanel);
		assert.strictEqual(agentRoute(editor(custom, 'file', false, 'imagePreview.previewEditor'), false), AgentRoute.IntoPanel);
		// Sent beside on purpose, unsaved edits, not a file, AI CLI's own editors, anything else
		assert.strictEqual(agentRoute(editor(text), true), AgentRoute.Keep);
		assert.strictEqual(agentRoute(editor(text, 'file', true), false), AgentRoute.Keep);
		assert.strictEqual(agentRoute(editor(text, 'untitled'), false), AgentRoute.Keep);
		assert.strictEqual(agentRoute(editor(custom, 'file', false, 'aiCli.diffEditor'), false), AgentRoute.Keep);
		assert.strictEqual(agentRoute(editor('workbench.editors.diffEditorInput'), false), AgentRoute.Keep);
		assert.strictEqual(agentRoute({ ...editor(text), resource: undefined }, false), AgentRoute.Keep);
	});
});
