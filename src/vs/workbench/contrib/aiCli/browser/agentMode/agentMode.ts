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
import { IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { IWorkspaceContextService, WorkbenchState } from '../../../../../platform/workspace/common/workspace.js';
import { IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { IEditorService, SIDE_GROUP } from '../../../../services/editor/common/editorService.js';
import { AiCliAgentModeActive } from '../../common/aiCli.js';
import { AiCliSetting } from '../../common/aiCliConfiguration.js';
import { LEGACY_EXTENSION_ID } from '../../common/legacyTabs.js';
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
 * Agent mode, CP14: the editor area is the Agent panel and is always on. Its tab bar (restyled,
 * see agentArea/) holds the terminals, chats and files; nothing hides the editor tabs any more.
 * `active` is always true, so the code written for Agent mode (Watch, the PENDING FILES view)
 * keeps working.
 *
 * The CP13 Agent page (a webview editor, `AgentPanel`) only opens on request until it is removed:
 * the hidden "Open Legacy Agent Page (debug)" command (`enter`), and the Introduce, Settings and
 * diff preview it still hosts.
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

	private readonly panelStore = this._register(new MutableDisposable<DisposableStore>());
	private panel: AgentPanel | undefined;
	private opening: Promise<AgentPanel | undefined> | undefined;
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
		@INotificationService private readonly notificationService: INotificationService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
		AiCliAgentModeActive.bindTo(contextKeyService).set(true);
		void this.cleanUpLeftovers();
	}

	get active(): boolean {
		return true;
	}

	get style(): AgentModeStyle {
		return this.configurationService.getValue<string>(AiCliSetting.AgentModeStyle) === 'review' ? 'review' : 'watch';
	}

	/** Opens the CP13 Agent page (debug, until it is removed) */
	async enter(): Promise<void> {
		const panel = await this.openPanel();
		panel?.reveal(false);
		panel?.controller.focusTerminal();
	}

	/** Closes the CP13 Agent page; the agent area itself always stays */
	async exit(): Promise<void> {
		if (this.panel) {
			this.panel = undefined;
			this.panelStore.clear();
			this._onDidChangePreviewVisibility.fire(false);
			this._onDidChangePreviewActiveFile.fire(undefined);
		}
	}

	/** Agent mode can no longer be turned off */
	async toggle(): Promise<void> { }

	private openPanel(): Promise<AgentPanel | undefined> {
		if (this.panel) {
			return Promise.resolve(this.panel);
		}
		this.opening ??= this.doOpenPanel().catch(error => {
			this.logService.error('[aiCli] Agent page: could not open', error);
			this.notificationService.error(localize('aiCli.agentPageFailed', "Could not open the Agent page: {0}", error instanceof Error ? error.message : String(error)));
			return undefined;
		}).finally(() => this.opening = undefined);
		return this.opening;
	}

	private async doOpenPanel(): Promise<AgentPanel | undefined> {
		const ui = await loadAgentUi(this.workspaceService);
		if (this._store.isDisposed) {
			return undefined;
		}
		const store = new DisposableStore();
		const panel = store.add(this.instantiationService.createInstance(AgentPanel, ui));
		store.add(panel.onDidChangePreviewActiveFile(file => this._onDidChangePreviewActiveFile.fire(file)));
		store.add(panel.onDidChangePreviewVisibility(open => this._onDidChangePreviewVisibility.fire(open)));
		store.add(panel.onDidRequestOpenBeside(file => this.openBeside(file).catch(error => {
			this.notificationService.error(localize('aiCli.openBesideFailed', "Could not open file beside: {0}", error instanceof Error ? error.message : String(error)));
		})));
		store.add(panel.onDidClose(() => {
			if (this.panel === panel) {
				void this.exit();
			}
		}));
		this.panel = panel;
		this.panelStore.value = store;
		return panel;
	}

	focusAgent(): void {
		this.panel?.focusTerminal();
	}

	revealPanel(preserveFocus: boolean): void {
		this.panel?.reveal(preserveFocus);
	}

	// The Agent page still hosts these (native popups replace them later)

	toggleDiffPreview(): void {
		void this.openPanel().then(panel => panel?.toggleDiffPreview());
	}

	showIntroduce(): void {
		void this.openPanel().then(panel => panel?.showIntroduce());
	}

	showSettings(): void {
		void this.openPanel().then(panel => panel?.showSettings());
	}

	openFileInAgent(file: URI): boolean {
		return !!this.panel?.openFileInAgent(file);
	}

	openPendingFileInAgent(file: URI): boolean {
		return !!this.panel?.openPendingFileInAgent(file);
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

