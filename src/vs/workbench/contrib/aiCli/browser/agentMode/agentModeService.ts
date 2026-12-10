/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { CommandsRegistry, ICommandService } from '../../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IContextKey, IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { EditorCloseContext, GroupIdentifier, GroupModelChangeKind } from '../../../../common/editor.js';
import { EditorInput } from '../../../../common/editor/editorInput.js';
import { GroupDirection, GroupsOrder, IEditorGroup, IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { ILifecycleService, LifecyclePhase } from '../../../../services/lifecycle/common/lifecycle.js';
import { AiCliAgentModeActive } from '../../common/aiCli.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';

/** The extension's agent terminal panel (`createWebviewPanel('ai-cli-diff-view.terminalPanel')`), until it is removed. */
export const AGENT_PANEL_VIEW_TYPE = 'mainThreadWebview-ai-cli-diff-view.terminalPanel';
/** Claude chats (`browser/claudeUi/claudeChats.ts`, not imported: it lives in electron-browser's reach) */
const CLAUDE_CHAT_VIEW_TYPE = 'aiCli.claudeChat';
const OMP_VIEW_TYPE = 'aiCli.omp';
const WEBVIEW_INPUT_TYPE_ID = 'workbench.editors.webviewInput';
/** `TerminalEditorInput.ID` */
const TERMINAL_EDITOR_TYPE_ID = 'workbench.editors.terminal';

/** The extension opens / closes its agent panel when told (guarded: absent until it activates). */
const EXTENSION_ON_DID_CHANGE = 'ai-cli-diff-view._onDidChangeAgentMode';

const WAS_ACTIVE_KEY = 'aiCli.agentMode.wasActive';
/** The group Agent mode locked: the lock is saved with the editor layout and must not outlive Agent mode. */
const LOCKED_GROUP_KEY = 'aiCli.agentMode.lockedGroup';

export type AgentModeStyle = 'review' | 'watch';

export const IAiCliAgentModeService = createDecorator<IAiCliAgentModeService>('aiCliAgentModeService');

export interface IAiCliAgentModeService {
	readonly _serviceBrand: undefined;

	readonly active: boolean;
	readonly style: AgentModeStyle;
	/** Fires with the new `active`. */
	readonly onDidChange: Event<boolean>;
	/** The group of the agent editors while Agent mode is on (once one opened). */
	readonly agentGroup: GroupIdentifier | undefined;
	/** Fires when the editors beside the agent panel change. */
	readonly onDidChangeSideEditors: Event<void>;

	enter(): Promise<void>;
	exit(): Promise<void>;
	toggle(): Promise<void>;

	/** Editors in groups other than the agent panel's, while Agent mode is on. */
	sideEditors(): { group: IEditorGroup; editor: EditorInput }[];
	closeSideEditors(): Promise<void>;
}

function viewTypeOf(editor: EditorInput): string | undefined {
	return editor.typeId === WEBVIEW_INPUT_TYPE_ID ? (editor as EditorInput & { viewType?: string }).viewType : undefined;
}

export function isAgentPanel(editor: EditorInput): boolean {
	return viewTypeOf(editor) === AGENT_PANEL_VIEW_TYPE;
}

/** What Agent mode keeps in its group: the extension's panel, terminal editors, Claude chats and OMP tabs. */
export function isAgentEditor(editor: EditorInput): boolean {
	return editor.typeId === TERMINAL_EDITOR_TYPE_ID || isAgentPanel(editor) || viewTypeOf(editor) === CLAUDE_CHAT_VIEW_TYPE || viewTypeOf(editor) === OMP_VIEW_TYPE;
}

/**
 * Agent mode: the agent editors (terminals, Claude chats, the extension's panel) fill a locked
 * editor group, so files opened meanwhile go to a group beside it (the core's locked-group
 * routing). While the extension's panel is alone there the tab bars are hidden (it has tabs of
 * its own); nothing is written to the user's settings: `enforcePartOptions` ends with it.
 */
export class AiCliAgentModeService extends Disposable implements IAiCliAgentModeService {
	declare readonly _serviceBrand: undefined;

	private readonly _onDidChange = this._register(new Emitter<boolean>());
	readonly onDidChange = this._onDidChange.event;

	private readonly _onDidChangeSideEditors = this._register(new Emitter<void>());
	readonly onDidChangeSideEditors = this._onDidChangeSideEditors.event;

	private _active = false;
	private readonly activeContext: IContextKey<boolean>;
	private _agentGroup: GroupIdentifier | undefined;
	private readonly layout = this._register(new MutableDisposable());
	private readonly hiddenTabs = this._register(new MutableDisposable());

	constructor(
		@IContextKeyService contextKeyService: IContextKeyService,
		@IStorageService private readonly storageService: IStorageService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IEditorGroupsService private readonly editorGroupsService: IEditorGroupsService,
		@IEditorService editorService: IEditorService,
		@ICommandService private readonly commandService: ICommandService,
		@ILifecycleService private readonly lifecycleService: ILifecycleService,
	) {
		super();
		this.activeContext = AiCliAgentModeActive.bindTo(contextKeyService);

		this._register(editorService.onDidEditorsChange(({ groupId, event }) => {
			if (!this._active) {
				return;
			}
			// The first agent editor makes its group the agent group (the panel always does)
			if (event.kind === GroupModelChangeKind.EDITOR_OPEN && event.editor && (isAgentPanel(event.editor) || (this._agentGroup === undefined && isAgentEditor(event.editor)))) {
				this.adoptAgentGroup(groupId);
			}
			if (event.kind === GroupModelChangeKind.EDITOR_OPEN || event.kind === GroupModelChangeKind.EDITOR_CLOSE) {
				if (groupId === this._agentGroup) {
					this.updateTabs();
				}
				this._onDidChangeSideEditors.fire();
			}
		}));
		this._register(editorService.onDidCloseEditor(({ editor, context }) => {
			// The user closed the last agent editor: Agent mode ends with it. A window closing keeps it for the next launch.
			if (this._active && isAgentEditor(editor) && context !== EditorCloseContext.MOVE && context !== EditorCloseContext.REPLACE && !this.lifecycleService.willShutdown) {
				const group = this._agentGroup !== undefined ? this.editorGroupsService.getGroup(this._agentGroup) : undefined;
				if (!group?.editors.some(isAgentEditor)) {
					void this.exit();
				}
			}
		}));

		void this.restore();
	}

	private async restore(): Promise<void> {
		await this.editorGroupsService.mainPart.whenReady;
		this.unlockLeftoverGroup();
		if (this.storageService.getBoolean(WAS_ACTIVE_KEY, StorageScope.WORKSPACE, false)) {
			await this.lifecycleService.when(LifecyclePhase.Restored);
			await this.enter();
		}
	}

	/** The agent panel does not come back with the layout, so neither does the lock of its group. */
	private unlockLeftoverGroup(): void {
		const id = this.storageService.getNumber(LOCKED_GROUP_KEY, StorageScope.WORKSPACE);
		if (id === undefined) {
			return;
		}
		this.storageService.remove(LOCKED_GROUP_KEY, StorageScope.WORKSPACE);
		if (this._agentGroup !== id) {
			this.editorGroupsService.getGroup(id)?.lock(false);
		}
	}

	get agentGroup(): GroupIdentifier | undefined {
		return this._agentGroup;
	}

	get active(): boolean {
		return this._active;
	}

	get style(): AgentModeStyle {
		return this.configurationService.getValue<string>(AiCliSetting.AgentModeStyle) === 'watch' ? 'watch' : 'review';
	}

	async enter(): Promise<void> {
		if (this._active) {
			return;
		}
		this._active = true;
		this.activeContext.set(true);
		this.storageService.store(WAS_ACTIVE_KEY, true, StorageScope.WORKSPACE, StorageTarget.MACHINE);
		// The extension opens its panel in the active group: make that the first one.
		const first = this.editorGroupsService.mainPart.getGroups(GroupsOrder.GRID_APPEARANCE)[0];
		if (first) {
			this.editorGroupsService.activateGroup(first);
		}
		const existing = this.findAgentPanelGroup();
		if (existing !== undefined) {
			this.adoptAgentGroup(existing);
		}
		this._onDidChange.fire(true);
		await this.notifyExtension(true);
	}

	async exit(): Promise<void> {
		if (!this._active) {
			return;
		}
		this._active = false;
		this.activeContext.set(false);
		this.storageService.store(WAS_ACTIVE_KEY, false, StorageScope.WORKSPACE, StorageTarget.MACHINE);
		this.releaseAgentGroup();
		this._onDidChange.fire(false);
		this._onDidChangeSideEditors.fire();
		await this.notifyExtension(false);
	}

	toggle(): Promise<void> {
		return this._active ? this.exit() : this.enter();
	}

	sideEditors(): { group: IEditorGroup; editor: EditorInput }[] {
		if (!this._active || this._agentGroup === undefined) {
			return [];
		}
		return this.editorGroupsService.groups
			.filter(group => group.id !== this._agentGroup)
			.flatMap(group => group.editors.map(editor => ({ group, editor })));
	}

	async closeSideEditors(): Promise<void> {
		for (const group of this.editorGroupsService.groups) {
			if (group.id !== this._agentGroup && !group.isEmpty) {
				await group.closeAllEditors();
			}
		}
		const agent = this._agentGroup !== undefined ? this.editorGroupsService.getGroup(this._agentGroup) : undefined;
		if (agent) {
			this.editorGroupsService.activateGroup(agent);
		}
	}

	private findAgentPanelGroup(): GroupIdentifier | undefined {
		return (this.editorGroupsService.groups.find(group => group.editors.some(isAgentPanel)) ?? this.editorGroupsService.groups.find(group => group.editors.some(isAgentEditor)))?.id;
	}

	/** Locks the agent editors' group (editors opened later go beside it). */
	private adoptAgentGroup(groupId: GroupIdentifier): void {
		if (this._agentGroup === groupId) {
			return;
		}
		this.releaseAgentGroup();
		const group = this.editorGroupsService.getGroup(groupId);
		if (!group) {
			return;
		}
		group.lock(true);
		this.storageService.store(LOCKED_GROUP_KEY, groupId, StorageScope.WORKSPACE, StorageTarget.MACHINE);
		// Set before moving editors: the moves below open agent editors here, which comes back to this method
		this._agentGroup = groupId;
		this.layout.value = {
			dispose: () => {
				this.hiddenTabs.clear();
				this.editorGroupsService.getGroup(groupId)?.lock(false);
				this.storageService.remove(LOCKED_GROUP_KEY, StorageScope.WORKSPACE);
			},
		};
		// Other editors already in the group would be reused there: move them beside.
		const others = group.editors.filter(editor => !isAgentEditor(editor));
		if (others.length) {
			const side = this.editorGroupsService.groups.find(other => other.id !== groupId) ?? this.editorGroupsService.addGroup(group, GroupDirection.RIGHT);
			group.moveEditors(others.map(editor => ({ editor, options: { preserveFocus: true, inactive: true } })), side);
		}
		// Agents open elsewhere join it.
		for (const other of this.editorGroupsService.groups) {
			const agents = other.id !== groupId ? other.editors.filter(isAgentEditor) : [];
			if (agents.length) {
				other.moveEditors(agents.map(editor => ({ editor, options: { preserveFocus: true, inactive: true } })), group);
			}
		}
		// Empty groups left from the layout would only take room from the agent.
		for (const other of this.editorGroupsService.groups) {
			if (other.id !== groupId && other.isEmpty) {
				this.editorGroupsService.removeGroup(other);
			}
		}
		this.updateTabs();
	}

	/** The extension's panel alone has tabs of its own: then the tab bars are hidden. */
	private updateTabs(): void {
		const group = this._agentGroup !== undefined ? this.editorGroupsService.getGroup(this._agentGroup) : undefined;
		const panelAlone = !!group && group.count === 1 && isAgentPanel(group.editors[0]);
		if (panelAlone && !this.hiddenTabs.value) {
			this.hiddenTabs.value = this.editorGroupsService.mainPart.enforcePartOptions({ showTabs: 'none' });
		} else if (!panelAlone) {
			this.hiddenTabs.clear();
		}
	}

	private releaseAgentGroup(): void {
		this.layout.clear();
		this._agentGroup = undefined;
	}

	private async notifyExtension(active: boolean): Promise<void> {
		if (CommandsRegistry.getCommand(EXTENSION_ON_DID_CHANGE)) {
			try {
				await this.commandService.executeCommand(EXTENSION_ON_DID_CHANGE, active);
			} catch {
				// The extension host may be restarting; it asks for the state when it comes back.
			}
		}
	}
}
