/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter } from '../../../../../base/common/event.js';
import { Disposable, DisposableStore, MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { ResourceSet } from '../../../../../base/common/map.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize } from '../../../../../nls.js';
import { ConfigurationTarget, IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IContextKey, IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { IWorkspaceContextService, WorkbenchState } from '../../../../../platform/workspace/common/workspace.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { IEditorService, SIDE_GROUP } from '../../../../services/editor/common/editorService.js';
import { ILifecycleService } from '../../../../services/lifecycle/common/lifecycle.js';
import { IViewsService } from '../../../../services/views/common/viewsService.js';
import { IWorkbenchLayoutService, Parts } from '../../../../services/layout/browser/layoutService.js';
import { IViewDescriptorService, ViewContainerLocation } from '../../../../common/views.js';
import { AiCliAgentModeActive } from '../../common/aiCli.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { LEGACY_EXTENSION_ID } from '../../common/legacyTabs.js';
import { AI_CLI_TERMINAL_VIEW_ID } from '../agentPage/agentChats.js';
import { AgentPanel } from '../agentPage/agentPanel.js';
import { loadAgentUi } from '../agentPage/agentUi.js';
import { AgentModeStyle, IAiCliAgentModeService } from './agentModeService.js';

const SHOW_TABS = 'workbench.editor.showTabs';

/** Storage of an earlier version: Agent mode came back when the window closed with it on (now it always starts on) */
const WAS_ACTIVE_KEY = 'aiCli.agentMode.wasActive';
/** Storage of an earlier version: the editor group its Agent mode locked */
const LOCKED_GROUP_KEY = 'aiCli.agentMode.lockedGroup';
/** The extension's workspace state key for the `showTabs` value its Agent mode replaced */
const LEGACY_TABS_STATE_KEY = 'ai-cli-diff-view.agentMode.editorTabsState';

/**
 * Agent mode (the extension's `enterAgentMode` / `exitAgentMode`): the Agent page opens in an
 * editor, the editor tabs are hidden while it is on, and the "AI CLI" side view gives way to the
 * PENDING FILES view (their `when` clauses). Closing the panel ends Agent mode.
 *
 * The tabs are hidden with an in-memory value of `workbench.editor.showTabs`, so the user's
 * settings files are never written and nothing is left behind by a crash; the extension wrote
 * the workspace (or user) setting, which `cleanUpLeftovers` puts back.
 */
export class AiCliAgentModeService extends Disposable implements IAiCliAgentModeService {
	declare readonly _serviceBrand: undefined;

	private readonly _onDidChange = this._register(new Emitter<boolean>());
	readonly onDidChange = this._onDidChange.event;
	private readonly _onDidChangePreviewActiveFile = this._register(new Emitter<string | undefined>());
	readonly onDidChangePreviewActiveFile = this._onDidChangePreviewActiveFile.event;
	private readonly _onDidChangePreviewVisibility = this._register(new Emitter<boolean>());
	readonly onDidChangePreviewVisibility = this._onDidChangePreviewVisibility.event;
	private readonly _onDidChangeOpenedBeside = this._register(new Emitter<void>());
	readonly onDidChangeOpenedBeside = this._onDidChangeOpenedBeside.event;

	private _active = false;
	private readonly activeContext: IContextKey<boolean>;
	private readonly panelStore = this._register(new MutableDisposable<DisposableStore>());
	private panel: AgentPanel | undefined;
	/** Bumped by every enter / exit: a panel still loading its UI is dropped when Agent mode changed meanwhile */
	private generation = 0;
	/** Keyed without case, as the extension did (paths from the page and the editors may differ in case) */
	private readonly openedBeside = new ResourceSet(uri => uri.toString().toLowerCase());

	constructor(
		@IContextKeyService contextKeyService: IContextKeyService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IStorageService private readonly storageService: IStorageService,
		@IEditorGroupsService private readonly editorGroupsService: IEditorGroupsService,
		@IEditorService private readonly editorService: IEditorService,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IWorkspaceContextService private readonly workspaceService: IWorkspaceContextService,
		@IViewsService private readonly viewsService: IViewsService,
		@ILifecycleService private readonly lifecycleService: ILifecycleService,
		@INotificationService private readonly notificationService: INotificationService,
		@ILogService private readonly logService: ILogService,
		@IWorkbenchLayoutService private readonly layoutService: IWorkbenchLayoutService,
		@IViewDescriptorService private readonly viewDescriptorService: IViewDescriptorService,
	) {
		super();
		this.activeContext = AiCliAgentModeActive.bindTo(contextKeyService);
		// The panel in front gets the tabs hidden again (the extension's onDidChangeViewState)
		this._register(editorService.onDidActiveEditorChange(() => {
			if (this._active && this.panel?.isFront()) {
				void this.hideEditorTabs();
			}
		}));
		this._register({ dispose: () => void this.restoreEditorTabs() });
		void this.cleanUpLeftovers();
	}

	get active(): boolean {
		return this._active;
	}

	get style(): AgentModeStyle {
		return this.configurationService.getValue<string>(AiCliSetting.AgentModeStyle) === 'review' ? 'review' : 'watch';
	}

	async enter(): Promise<void> {
		if (this._active) {
			return;
		}
		this._active = true;
		const generation = ++this.generation;
		this.activeContext.set(true);
		this._onDidChange.fire(true);
		try {
			await this.hideEditorTabs();
			this.closeEmptySideBar();
			await this.openPanel(generation);
		} catch (error) {
			this.logService.error('[aiCli] Agent mode: could not be turned on', error);
			await this.exit();
			this.notificationService.error(localize('aiCli.agentModeFailed', "Could not enable Agent mode: {0}", error instanceof Error ? error.message : String(error)));
		}
	}

	async exit(panelClosed = false): Promise<void> {
		if (!this._active) {
			return;
		}
		this._active = false;
		this.generation++;
		this.activeContext.set(false);
		const hadPanel = panelClosed || this.panel !== undefined;
		this.panel = undefined;
		this.panelStore.clear();
		this._onDidChangePreviewVisibility.fire(false);
		this._onDidChangePreviewActiveFile.fire(undefined);
		this._onDidChange.fire(false);
		// The setting first: a failure below must never leave the editor tabs hidden
		await this.restoreEditorTabs();
		if (hadPanel && !this.lifecycleService.willShutdown) {
			// The "AI CLI" side view is back (its `when`): show it with the cursor in its terminal
			void this.viewsService.openView(AI_CLI_TERMINAL_VIEW_ID, true).catch(() => { /* not registered */ });
		}
	}

	toggle(): Promise<void> {
		return this._active ? this.exit() : this.enter();
	}

	private async openPanel(generation: number): Promise<void> {
		if (this.panel) {
			this.panel.reveal(false);
			return;
		}
		const ui = await loadAgentUi(this.workspaceService);
		if (generation !== this.generation || !this._active) {
			return;
		}
		const store = new DisposableStore();
		const panel = store.add(this.instantiationService.createInstance(AgentPanel, ui));
		store.add(panel.onDidChangePreviewActiveFile(file => this._onDidChangePreviewActiveFile.fire(file)));
		store.add(panel.onDidChangePreviewVisibility(open => this._onDidChangePreviewVisibility.fire(open)));
		store.add(panel.onDidRequestOpenBeside(file => this.openBeside(file).catch(error => {
			this.notificationService.error(localize('aiCli.openBesideFailed', "Could not open file beside: {0}", error instanceof Error ? error.message : String(error)));
		})));
		store.add(panel.onDidClose(() => {
			if (this.panel !== panel) {
				return;
			}
			// The user closed the Agent panel: Agent mode ends with it, and its tabs go back to the side view
			this.panel = undefined;
			void this.exit(true);
		}));
		this.panel = panel;
		this.panelStore.value = store;
		panel.controller.focusTerminal();
	}

	focusAgent(): void {
		if (!this._active || !this.panel) {
			return;
		}
		this.panel.focusTerminal();
		void this.hideEditorTabs();
	}

	revealPanel(preserveFocus: boolean): void {
		this.panel?.reveal(preserveFocus);
	}

	toggleDiffPreview(): void {
		this.panel?.toggleDiffPreview();
	}

	showIntroduce(): void {
		this.panel?.showIntroduce();
	}

	showSettings(): void {
		this.panel?.showSettings();
	}

	openFileInAgent(file: URI): boolean {
		return this._active && !!this.panel?.openFileInAgent(file);
	}

	openPendingFileInAgent(file: URI): boolean {
		return this._active && !!this.panel?.openPendingFileInAgent(file);
	}

	// --- Files opened beside the panel (the extension's preview/openBeside.ts)

	async openBeside(file: URI): Promise<void> {
		this.openedBeside.add(file);
		this._onDidChangeOpenedBeside.fire();
		try {
			await this.editorService.openEditor({ resource: file, options: { preserveFocus: true } }, SIDE_GROUP);
		} catch (error) {
			this.forgetOpenedBeside(file);
			throw error;
		}
	}

	isOpenedBeside(file: URI): boolean {
		return this.openedBeside.has(file);
	}

	forgetOpenedBeside(file: URI): void {
		if (this.openedBeside.delete(file)) {
			this._onDidChangeOpenedBeside.fire();
		}
	}

	hasOpenedBeside(): boolean {
		return this.openedBeside.size > 0;
	}

	async closeBesideEditors(): Promise<void> {
		for (const group of this.editorGroupsService.groups) {
			const editors = group.editors.filter(editor => editor.resource && editor !== this.panel?.input && this.isOpenedBeside(editor.resource));
			if (editors.length) {
				await group.closeEditors(editors);
			}
		}
		this.panel?.controller.focusTerminal();
	}

	// --- Editor tabs

	/**
	 * The "AI CLI" view hides in Agent mode (its page is the panel now). The extension's view left
	 * its side bar empty, which VS Code then closed: when it sits alone in the secondary side bar, close it.
	 */
	private closeEmptySideBar(): void {
		const container = this.viewDescriptorService.getViewContainerByViewId(AI_CLI_TERMINAL_VIEW_ID);
		if (!container || this.viewDescriptorService.getViewContainerLocation(container) !== ViewContainerLocation.AuxiliaryBar) {
			return;
		}
		const shown = this.viewDescriptorService.getViewContainerModel(container).visibleViewDescriptors;
		if (shown.every(view => view.id === AI_CLI_TERMINAL_VIEW_ID) && this.viewsService.isViewContainerVisible(container.id)) {
			this.layoutService.setPartHidden(true, Parts.AUXILIARYBAR_PART);
		}
	}

	private async hideEditorTabs(): Promise<void> {
		if (this.configurationService.getValue(SHOW_TABS) !== 'none') {
			await this.configurationService.updateValue(SHOW_TABS, 'none', ConfigurationTarget.MEMORY);
		}
	}

	private async restoreEditorTabs(): Promise<void> {
		if (this.configurationService.inspect(SHOW_TABS).memoryValue !== undefined) {
			await this.configurationService.updateValue(SHOW_TABS, undefined, ConfigurationTarget.MEMORY);
		}
	}

	// --- Leftovers of earlier versions

	private async cleanUpLeftovers(): Promise<void> {
		this.storageService.remove(WAS_ACTIVE_KEY, StorageScope.WORKSPACE);
		await this.restoreLegacyEditorTabs();
		await this.editorGroupsService.mainPart.whenReady;
		this.unlockLeftoverGroup();
	}

	/** The native Agent mode of an earlier version locked a group, and the lock was saved with the layout */
	private unlockLeftoverGroup(): void {
		const id = this.storageService.getNumber(LOCKED_GROUP_KEY, StorageScope.WORKSPACE);
		if (id === undefined) {
			return;
		}
		this.storageService.remove(LOCKED_GROUP_KEY, StorageScope.WORKSPACE);
		this.editorGroupsService.getGroup(id)?.lock(false);
	}

	/**
	 * The extension saved the `showTabs` value its Agent mode replaced, and put it back on exit;
	 * a window closed (or crashed) in Agent mode left `none` in the settings. Puts the saved value back.
	 */
	private async restoreLegacyEditorTabs(): Promise<void> {
		const raw = this.storageService.get(LEGACY_EXTENSION_ID, StorageScope.WORKSPACE);
		let state: Record<string, unknown> | undefined;
		try {
			state = raw ? JSON.parse(raw) : undefined;
		} catch {
			return;
		}
		const saved = state?.[LEGACY_TABS_STATE_KEY] as { target?: unknown; value?: unknown } | undefined;
		if (!state || !saved || typeof saved !== 'object') {
			return;
		}
		// vscode.ConfigurationTarget: 1 Global, 2 Workspace, 3 WorkspaceFolder
		const target = saved.target === 1 || this.workspaceService.getWorkbenchState() === WorkbenchState.EMPTY ? ConfigurationTarget.USER : ConfigurationTarget.WORKSPACE;
		const value = saved.value === 'multiple' || saved.value === 'single' || saved.value === 'none' ? saved.value : undefined;
		try {
			await this.configurationService.updateValue(SHOW_TABS, value, target);
			delete state[LEGACY_TABS_STATE_KEY];
			this.storageService.store(LEGACY_EXTENSION_ID, JSON.stringify(state), StorageScope.WORKSPACE, StorageTarget.MACHINE);
			this.logService.info('[aiCli] Agent mode: put back the editor tabs setting the extension left hidden');
		} catch (error) {
			this.logService.error('[aiCli] Agent mode: could not put back the editor tabs setting', error);
		}
	}
}

/**
 * Every window starts in Agent mode, whether or not it was on when the window last closed.
 * Created before the editors are restored (BlockRestore), so the window does not first show the
 * files of last time and only then switch: the editor tabs are hidden at once, the page's bundle
 * loads while the workbench restores, and the panel opens as soon as the editor groups exist.
 */
export class AiCliAgentModeStartup implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.agentModeStartup';

	constructor(
		@IAiCliAgentModeService agentModeService: IAiCliAgentModeService,
		@IEditorGroupsService editorGroupsService: IEditorGroupsService,
		@IWorkspaceContextService workspaceService: IWorkspaceContextService,
		@IConfigurationService configurationService: IConfigurationService,
		@ILogService logService: ILogService,
	) {
		loadAgentUi(workspaceService, configurationService).catch(error => logService.error('[aiCli] Agent mode: could not load the page', error));
		void editorGroupsService.mainPart.whenReady.then(() => agentModeService.enter());
	}
}
