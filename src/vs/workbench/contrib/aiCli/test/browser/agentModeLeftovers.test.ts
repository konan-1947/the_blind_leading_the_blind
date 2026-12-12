/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { Emitter } from '../../../../../base/common/event.js';
import { DisposableStore } from '../../../../../base/common/lifecycle.js';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { ConfigurationTarget, IConfigurationChangeEvent, IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { ILogService, NullLogService } from '../../../../../platform/log/common/log.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { InMemoryStorageService, IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { TestInstantiationService } from '../../../../../platform/instantiation/test/common/instantiationServiceMock.js';
import { IWorkspaceContextService, WorkbenchState } from '../../../../../platform/workspace/common/workspace.js';
import { IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { AiCliAgentModeLeftovers, LOCKED_GROUP_KEY, MOVED_RIGHT_KEY, WAS_ACTIVE_KEY } from '../../browser/legacy/agentModeLeftovers.js';
import { AGENT_TABS_KEY, AGENT_TABS_MIGRATED_KEY, AiCliChatTabsMigration } from '../../browser/claudeUi/chatTabsMigration.js';
import { IAiCliClaudeChats } from '../../browser/claudeUi/claudeChats.js';
import { IAiCliOmpTabs } from '../../browser/omp/ompTabs.js';

suite('AiCli Agent mode leftovers', () => {
	const store = ensureNoDisposablesAreLeakedInTestSuite();

	function setup(fill?: (storage: InMemoryStorageService) => void, showTabs: { userLocalValue?: string; workspaceValue?: string } = {}) {
		const disposables = store.add(new DisposableStore());
		const storage = disposables.add(new InMemoryStorageService());
		fill?.(storage);
		const updates: [string, unknown, ConfigurationTarget | undefined][] = [];
		const onDidChangeConfiguration = disposables.add(new Emitter<IConfigurationChangeEvent>());
		const config = {
			onDidChangeConfiguration: onDidChangeConfiguration.event,
			getValue: () => undefined,
			inspect: () => showTabs,
			updateValue: async (key: string, value: unknown, target?: ConfigurationTarget) => {
				updates.push([key, value, target]);
				if (target === ConfigurationTarget.USER_LOCAL) { showTabs.userLocalValue = undefined; }
				if (target === ConfigurationTarget.WORKSPACE) { showTabs.workspaceValue = undefined; }
			},
		};
		const unlocked: number[] = [];
		const groups = {
			mainPart: { whenReady: Promise.resolve() },
			getGroup: (id: number) => ({ lock: (locked: boolean) => { if (!locked) { unlocked.push(id); } } }),
		};
		const instantiation = disposables.add(new TestInstantiationService());
		instantiation.stub(IConfigurationService, config as unknown as IConfigurationService);
		instantiation.stub(IStorageService, storage);
		instantiation.stub(IEditorGroupsService, groups as unknown as IEditorGroupsService);
		instantiation.stub(IWorkspaceContextService, { getWorkbenchState: () => WorkbenchState.FOLDER } as unknown as IWorkspaceContextService);
		instantiation.stub(ILogService, new NullLogService());
		const notices: string[] = [];
		instantiation.stub(INotificationService, { info: (message: string) => notices.push(message) } as unknown as INotificationService);
		const changeShowTabs = (values: { userLocalValue?: string; workspaceValue?: string }) => {
			Object.assign(showTabs, values);
			onDidChangeConfiguration.fire({ affectsConfiguration: (key: string) => key === 'workbench.editor.showTabs' } as unknown as IConfigurationChangeEvent);
		};
		return { instantiation, storage, updates, unlocked, notices, disposables, changeShowTabs };
	}

	test('cleans up what earlier versions left: the extension\'s hidden tabs, the remembered state, the locked group, the moved view', async () => {
		const { instantiation, storage, updates, unlocked, disposables } = setup(storage => {
			storage.store('tbltb.ai-cli-diff-view', JSON.stringify({ 'ai-cli-diff-view.agentMode.editorTabsState': { target: 2, value: 'single' }, other: 1 }), StorageScope.WORKSPACE, StorageTarget.MACHINE);
			storage.store(WAS_ACTIVE_KEY, true, StorageScope.WORKSPACE, StorageTarget.MACHINE);
			storage.store(LOCKED_GROUP_KEY, 3, StorageScope.WORKSPACE, StorageTarget.MACHINE);
			storage.store(MOVED_RIGHT_KEY, true, StorageScope.PROFILE, StorageTarget.USER);
		});
		await disposables.add(instantiation.createInstance(AiCliAgentModeLeftovers)).done;
		assert.deepStrictEqual(updates, [['workbench.editor.showTabs', 'single', ConfigurationTarget.WORKSPACE]]);
		assert.deepStrictEqual(JSON.parse(storage.get('tbltb.ai-cli-diff-view', StorageScope.WORKSPACE)!), { other: 1 });
		assert.strictEqual(storage.getBoolean(WAS_ACTIVE_KEY, StorageScope.WORKSPACE), undefined);
		assert.strictEqual(storage.getNumber(LOCKED_GROUP_KEY, StorageScope.WORKSPACE), undefined);
		assert.strictEqual(storage.getBoolean(MOVED_RIGHT_KEY, StorageScope.PROFILE), undefined);
		assert.deepStrictEqual(unlocked, [3]);
	});

	test('a tabs value the extension saved as unset (user scope) is removed', async () => {
		const { instantiation, updates, disposables } = setup(storage => storage.store('tbltb.ai-cli-diff-view', JSON.stringify({ 'ai-cli-diff-view.agentMode.editorTabsState': { target: 1 } }), StorageScope.WORKSPACE, StorageTarget.MACHINE));
		await disposables.add(instantiation.createInstance(AiCliAgentModeLeftovers)).done;
		assert.deepStrictEqual(updates, [['workbench.editor.showTabs', undefined, ConfigurationTarget.USER]]);
	});

	test('nothing to clean up: no setting is written', async () => {
		const { instantiation, updates, unlocked, notices, disposables } = setup(undefined, { userLocalValue: 'single', workspaceValue: 'multiple' });
		await disposables.add(instantiation.createInstance(AiCliAgentModeLeftovers)).done;
		assert.deepStrictEqual(updates, []);
		assert.deepStrictEqual(unlocked, []);
		assert.deepStrictEqual(notices, []);
	});

	test('showTabs none with no saved value (a workspace\'s settings file) is removed, with a notice', async () => {
		const { instantiation, updates, notices, disposables } = setup(undefined, { workspaceValue: 'none' });
		await disposables.add(instantiation.createInstance(AiCliAgentModeLeftovers)).done;
		assert.deepStrictEqual(updates, [['workbench.editor.showTabs', undefined, ConfigurationTarget.WORKSPACE]]);
		assert.strictEqual(notices.length, 1);
		assert.ok(notices[0].includes('workspace'));
	});

	test('showTabs none in both user and workspace settings is removed from both', async () => {
		const { instantiation, updates, notices, disposables } = setup(undefined, { userLocalValue: 'none', workspaceValue: 'none' });
		await disposables.add(instantiation.createInstance(AiCliAgentModeLeftovers)).done;
		assert.deepStrictEqual(updates, [
			['workbench.editor.showTabs', undefined, ConfigurationTarget.USER_LOCAL],
			['workbench.editor.showTabs', undefined, ConfigurationTarget.WORKSPACE],
		]);
		assert.ok(notices[0].includes('user and workspace'));
	});

	test('showTabs none that comes back later (a branch switch restores a committed settings file) is removed again', async () => {
		const { instantiation, updates, notices, disposables, changeShowTabs } = setup();
		const leftovers = disposables.add(instantiation.createInstance(AiCliAgentModeLeftovers));
		await leftovers.done;
		assert.deepStrictEqual(updates, []);
		changeShowTabs({ workspaceValue: 'none' });
		changeShowTabs({ workspaceValue: 'none' });
		await leftovers.done;
		assert.deepStrictEqual(updates, [['workbench.editor.showTabs', undefined, ConfigurationTarget.WORKSPACE]]);
		assert.strictEqual(notices.length, 1);
		changeShowTabs({ workspaceValue: 'single' });
		await leftovers.done;
		assert.strictEqual(updates.length, 1);
	});

	test('the CP13 Agent page\'s terminal tabs are dropped: nothing opens, the key is removed once', () => {
		const { instantiation, storage, disposables } = setup(storage => storage.store(AGENT_TABS_KEY, JSON.stringify({
			v: 1, activeId: 's1',
			tabs: [{ id: 's1', kind: 'terminal', title: 'zsh' }, { id: 's2', kind: 'terminal', title: 'claude' }],
			layout: { type: 'group', tabs: ['s1', 's2'] },
		}), StorageScope.WORKSPACE, StorageTarget.MACHINE));
		const opened: unknown[] = [];
		instantiation.stub(IAiCliClaudeChats, { open: (start: unknown) => opened.push(start) } as unknown as IAiCliClaudeChats);
		instantiation.stub(IAiCliOmpTabs, { open: (start: unknown) => opened.push(start) } as unknown as IAiCliOmpTabs);
		disposables.add(instantiation.createInstance(AiCliChatTabsMigration));
		assert.deepStrictEqual(opened, []);
		assert.strictEqual(storage.get(AGENT_TABS_KEY, StorageScope.WORKSPACE), undefined);
		assert.strictEqual(storage.getBoolean(AGENT_TABS_MIGRATED_KEY, StorageScope.WORKSPACE), true);
	});
});
