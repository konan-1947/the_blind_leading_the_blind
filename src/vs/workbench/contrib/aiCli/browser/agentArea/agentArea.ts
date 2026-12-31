/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/agentArea.css';
import * as dom from '../../../../../base/browser/dom.js';
import { mainWindow } from '../../../../../base/browser/window.js';
import { Codicon } from '../../../../../base/common/codicons.js';
import { Event } from '../../../../../base/common/event.js';
import { Disposable, DisposableStore, IDisposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { localize, localize2 } from '../../../../../nls.js';
import { Action2, MenuId, registerAction2 } from '../../../../../platform/actions/common/actions.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { ContextKeyExpr, IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { registerIcon } from '../../../../../platform/theme/common/iconRegistry.js';
import { EditorTabsControl } from '../../../../browser/parts/editor/editorTabsControl.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { AuxiliaryBarVisibleContext, EditorPartMultipleEditorGroupsContext, IsTopRightEditorGroupContext } from '../../../../common/contextkeys.js';
import { IViewDescriptorService, ViewContainerLocation } from '../../../../common/views.js';
import { GroupDirection, IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { IExtensionService } from '../../../../services/extensions/common/extensions.js';
import { IHostService } from '../../../../services/host/browser/host.js';
import { ILifecycleService, LifecyclePhase } from '../../../../services/lifecycle/common/lifecycle.js';
import { IWorkbenchLayoutService, Parts } from '../../../../services/layout/browser/layoutService.js';
import { IPaneCompositePartService } from '../../../../services/panecomposite/browser/panecomposite.js';
import { ITerminalService } from '../../../terminal/browser/terminal.js';
import { AiCliAgentModeActive } from '../../common/aiCli.js';
import { IAiCliClaudeChats } from '../claudeUi/claudeChats.js';
import { AGENT_AREA_MENU_GROUP, IAiCliAgentPopups, registerAgentPopup } from './agentPopups.js';
import { contextGroup, createShellTerminal, NEW_CLAUDE_UI_COMMAND_ID } from './agentTerminals.js';
import { IntroducePopup } from './introducePopup.js';
import { PendingPopup } from './pendingPopup.js';
import { SessionsPopup } from './sessionsPopup.js';
import { SettingsPopup } from './settingsPopup.js';
import { ISplitArguments, SPLIT_CHAT_COMMAND_ID, splitTab } from './splitChat.js';
import { alwaysShownEditorActionIds } from '../../../../browser/parts/editor/editor.js';
import { registerAgentAreaTabStrip, setTabStripTerminalService } from './tabStrip.js';

/** On every workbench container: the editor area is the Agent panel, its tab bar styled as the extension's (agentArea.css) */
export const AGENT_AREA_CLASS = 'aicli-agent-area';

/** The extension's tab strip height (its tabs are 26px, see agentArea.css) */
const TAB_STRIP_HEIGHT = 38;

/** Sizes the editor tab bars as the agent area's tab strip. Called before the editor part is created. */
export function registerAgentAreaLayout(): void {
	EditorTabsControl.multiTabTitleHeight = TAB_STRIP_HEIGHT;
	// The extension's tab icons, titles, menus and mouse behaviour (tabStrip.ts)
	registerAgentAreaTabStrip();
}

/**
 * Every window starts with the agent area: the class on its containers (and on those of the
 * windows opened later), `aiCli.agentModeActive` on, and a terminal tab when no editor came back
 * from last time (opened once the window is idle and focused, not during startup). Created before the editors are restored (BlockRestore), so the tab bar never
 * shows its old look. A secondary side bar left with nothing to show (the CP13 "AI CLI" view it
 * held is gone) is closed.
 */
export class AiCliAgentAreaStartup extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.agentModeStartup';

	constructor(
		@IContextKeyService contextKeyService: IContextKeyService,
		@IWorkbenchLayoutService private readonly layoutService: IWorkbenchLayoutService,
		@IEditorGroupsService private readonly editorGroupsService: IEditorGroupsService,
		@ITerminalService private readonly terminalService: ITerminalService,
		@IPaneCompositePartService private readonly paneCompositeService: IPaneCompositePartService,
		@IViewDescriptorService private readonly viewDescriptorService: IViewDescriptorService,
		@IExtensionService extensionService: IExtensionService,
		@ILogService private readonly logService: ILogService,
		@ILifecycleService private readonly lifecycleService: ILifecycleService,
		@IHostService private readonly hostService: IHostService,
	) {
		super();
		// The editor area is always the Agent panel (Watch, the keys and the buttons check it)
		AiCliAgentModeActive.bindTo(contextKeyService).set(true);
		for (const container of layoutService.containers) {
			container.classList.add(AGENT_AREA_CLASS);
		}
		this._register(layoutService.onDidAddContainer(({ container }) => container.classList.add(AGENT_AREA_CLASS)));
		this._register(toDisposable(() => {
			for (const container of layoutService.containers) {
				container.classList.remove(AGENT_AREA_CLASS);
			}
		}));
		// The terminal tabs' names and icons follow their terminals
		setTabStripTerminalService(terminalService);
		this._register(toDisposable(() => setTabStripTerminalService(undefined)));
		void editorGroupsService.mainPart.whenRestored.then(() => this.openTerminalWhenEmpty());
		// Once every view is known (extensions contribute some)
		void Promise.all([layoutService.whenRestored, extensionService.whenInstalledExtensionsRegistered()]).then(() => this.closeEmptyAuxiliaryBar());
	}

	/** The secondary side bar is open on a container without views (or on none): it would show an empty "User View Container" */
	private closeEmptyAuxiliaryBar(): void {
		if (this._store.isDisposed || !this.layoutService.isVisible(Parts.AUXILIARYBAR_PART)) {
			return;
		}
		const hasViews = (id: string) => {
			const container = this.viewDescriptorService.getViewContainerById(id);
			return !!container && this.viewDescriptorService.getViewContainerModel(container).activeViewDescriptors.length > 0;
		};
		const active = this.paneCompositeService.getActivePaneComposite(ViewContainerLocation.AuxiliaryBar);
		const empty = active
			? !hasViews(active.getId())
			: !this.viewDescriptorService.getViewContainersByLocation(ViewContainerLocation.AuxiliaryBar).some(container => hasViews(container.id));
		if (empty) {
			this.logService.info('[aiCli] Agent area: closing the empty secondary side bar');
			this.layoutService.setPartHidden(true, Parts.AUXILIARYBAR_PART);
		}
	}

	/**
	 * Resolves once the window is focused or used. The window's own focus event is not enough:
	 * after a reload (a folder opened in it) the page can start without focus while the OS
	 * window keeps it, so no focus event comes and a click only focuses the page.
	 */
	private whenUsed(): Promise<void> {
		return new Promise<void>(resolve => {
			const store = this._register(new DisposableStore());
			const done = () => {
				this._store.delete(store);
				resolve();
			};
			store.add(Event.filter(this.hostService.onDidChangeFocus, focused => focused)(done));
			store.add(dom.addDisposableListener(mainWindow, dom.EventType.FOCUS, done));
			store.add(dom.addDisposableListener(mainWindow, dom.EventType.POINTER_DOWN, done, true));
			store.add(dom.addDisposableListener(mainWindow, dom.EventType.KEY_DOWN, done, true));
		});
	}

	/**
	 * The area is not left empty: a terminal tab when no editor was restored. Its shell (and the
	 * pty host) start once startup is over and the window has focus, so they do not compete with
	 * startup, and a window opened in the background starts none until it is used.
	 */
	private async openTerminalWhenEmpty(): Promise<void> {
		if (this._store.isDisposed || this.editorGroupsService.groups.some(group => !group.isEmpty)) {
			return;
		}
		await this.lifecycleService.when(LifecyclePhase.Eventually);
		if (!this.hostService.hasFocus) {
			await this.whenUsed();
		}
		if (this._store.isDisposed || this.editorGroupsService.groups.some(group => !group.isEmpty)) {
			return;
		}
		try {
			await this.terminalService.whenConnected;
			if (!this._store.isDisposed && this.editorGroupsService.groups.every(group => group.isEmpty)) {
				await createShellTerminal(this.terminalService, this.editorGroupsService, this.editorGroupsService.activeGroup);
			}
		} catch (error) {
			this.logService.error('[aiCli] Agent area: could not open a terminal', error);
		}
	}
}

// --- The buttons right of the tabs (the extension's header buttons), the ones used less in their "⋯" menu

const splitIcon = registerIcon('aicli-tab-split', Codicon.splitHorizontal, localize('aiCli.splitIcon', "Icon of the agent area's Split button."));
const joinIcon = registerIcon('aicli-tab-join', Codicon.combine, localize('aiCli.joinIcon', "Icon of the agent area's Join All Groups button."));
const pendingIcon = registerIcon('aicli-tab-pending', Codicon.diffMultiple, localize('aiCli.pendingIcon', "Icon of the agent area's Pending files button."));
const sideBarIcon = registerIcon('aicli-tab-side-bar', Codicon.layoutSidebarRightOff, localize('aiCli.sideBarIcon', "Icon of the agent area's button that shows the secondary side bar."));
const sideBarShownIcon = registerIcon('aicli-tab-side-bar-shown', Codicon.layoutSidebarRight, localize('aiCli.sideBarShownIcon', "Icon of the agent area's button that hides the secondary side bar."));

/** Once per tab bar row: in the top right editor group */
const tabBarButtons = ContextKeyExpr.and(AiCliAgentModeActive, IsTopRightEditorGroupContext);
const category = localize2('aiCli', "AI CLI");

/** Splits the tab in front (or the chat of the arguments), as the tab menu's Split does */
function split(accessor: ServicesAccessor, context: ISplitArguments | undefined, direction: GroupDirection): void {
	const groups = accessor.get(IEditorGroupsService);
	const commandService = accessor.get(ICommandService);
	const chat = context?.chat !== undefined ? accessor.get(IAiCliClaudeChats).editorOf(context.chat) : undefined;
	const group = chat?.group !== undefined ? groups.getGroup(chat.group) : undefined;
	splitTab(groups, group ?? contextGroup(groups, context), chat, direction, groupId => void commandService.executeCommand(NEW_CLAUDE_UI_COMMAND_ID, { groupId }));
}

export const AGENT_AREA_SESSIONS_COMMAND_ID = 'aiCli.agentArea.sessions';
export const AGENT_AREA_SPLIT_DOWN_COMMAND_ID = 'aiCli.agentArea.splitDown';
export const AGENT_AREA_JOIN_COMMAND_ID = 'aiCli.agentArea.joinGroups';
export const AGENT_AREA_PENDING_COMMAND_ID = 'aiCli.agentArea.pendingFiles';
export const AGENT_AREA_INTRODUCE_COMMAND_ID = 'aiCli.agentArea.introduce';
export const AGENT_AREA_SETTINGS_COMMAND_ID = 'aiCli.agentArea.settings';
export const AGENT_AREA_SIDE_BAR_COMMAND_ID = 'aiCli.agentArea.toggleSecondarySideBar';

/** The popups of the buttons (agentPopups.ts) */
export function registerAgentAreaPopups(): void {
	registerAgentPopup('sessions', instantiationService => instantiationService.createInstance(SessionsPopup));
	registerAgentPopup('pending', instantiationService => instantiationService.createInstance(PendingPopup));
	registerAgentPopup('settings', instantiationService => instantiationService.createInstance(SettingsPopup));
	registerAgentPopup('introduce', instantiationService => instantiationService.createInstance(IntroducePopup));
}

export function registerAgentAreaButtons(): IDisposable {
	const store = new DisposableStore();
	// The buttons stay when another group is active (the top right group carries them for the whole tab bar), and never move into "⋯"
	for (const id of [AGENT_AREA_PENDING_COMMAND_ID, AGENT_AREA_SIDE_BAR_COMMAND_ID, SPLIT_CHAT_COMMAND_ID, AGENT_AREA_JOIN_COMMAND_ID]) {
		alwaysShownEditorActionIds.add(id);
		store.add(toDisposable(() => alwaysShownEditorActionIds.delete(id)));
	}
	// In "⋯": AiCliSessionsBadge (agentPopups.ts) adds its menu item, whose title says how many sessions wait
	store.add(registerAction2(class extends Action2 {
		constructor() {
			super({
				id: AGENT_AREA_SESSIONS_COMMAND_ID,
				title: localize2('aiCli.agentArea.sessions', "Sessions"),
				category,
				f1: true,
			});
		}
		run(accessor: ServicesAccessor): void {
			accessor.get(IAiCliAgentPopups).toggle('sessions');
		}
	}));
	store.add(registerAction2(class extends Action2 {
		constructor() {
			super({
				id: SPLIT_CHAT_COMMAND_ID,
				title: localize2('aiCli.agentArea.split', "Split Right"),
				category,
				icon: splitIcon,
				f1: true,
				menu: { id: MenuId.EditorTitle, group: 'navigation', order: 999, when: AiCliAgentModeActive },
			});
		}
		run(accessor: ServicesAccessor, context?: ISplitArguments): void {
			split(accessor, context, context?.down ? GroupDirection.DOWN : GroupDirection.RIGHT);
		}
	}));
	store.add(registerAction2(class extends Action2 {
		constructor() {
			super({
				id: AGENT_AREA_SPLIT_DOWN_COMMAND_ID,
				title: localize2('aiCli.agentArea.splitDown', "Split Down"),
				category,
				f1: true,
				menu: { id: MenuId.EditorTitle, group: '0_split', order: 1, when: AiCliAgentModeActive },
			});
		}
		run(accessor: ServicesAccessor, context?: ISplitArguments): void {
			split(accessor, context, GroupDirection.DOWN);
		}
	}));
	store.add(registerAction2(class extends Action2 {
		constructor() {
			super({
				id: AGENT_AREA_JOIN_COMMAND_ID,
				title: localize2('aiCli.agentArea.joinGroups', "Join All Groups"),
				category,
				icon: joinIcon,
				f1: true,
				menu: { id: MenuId.EditorTitle, group: 'navigation', order: 1000, when: ContextKeyExpr.and(tabBarButtons, EditorPartMultipleEditorGroupsContext) },
			});
		}
		run(accessor: ServicesAccessor): void {
			const groups = accessor.get(IEditorGroupsService);
			groups.mergeAllGroups(groups.activeGroup);
		}
	}));
	store.add(registerAction2(class extends Action2 {
		constructor() {
			super({
				id: AGENT_AREA_PENDING_COMMAND_ID,
				title: localize2('aiCli.agentArea.pendingFiles', "Pending Files"),
				category,
				icon: pendingIcon,
				f1: true,
				menu: { id: MenuId.EditorTitle, group: 'navigation', order: 1001, when: tabBarButtons },
			});
		}
		run(accessor: ServicesAccessor): void {
			accessor.get(IAiCliAgentPopups).toggle('pending');
		}
	}));
	store.add(registerAction2(class extends Action2 {
		constructor() {
			super({
				id: AGENT_AREA_INTRODUCE_COMMAND_ID,
				title: localize2('aiCli.agentArea.introduce', "Introduce"),
				category,
				f1: true,
				menu: { id: MenuId.EditorTitle, group: AGENT_AREA_MENU_GROUP, order: 3, when: tabBarButtons },
			});
		}
		run(accessor: ServicesAccessor): void {
			accessor.get(IAiCliAgentPopups).toggle('introduce');
		}
	}));
	store.add(registerAction2(class extends Action2 {
		constructor() {
			super({
				id: AGENT_AREA_SETTINGS_COMMAND_ID,
				title: localize2('aiCli.agentArea.settings', "Agent Settings"),
				category,
				f1: true,
				menu: { id: MenuId.EditorTitle, group: AGENT_AREA_MENU_GROUP, order: 2, when: tabBarButtons },
			});
		}
		run(accessor: ServicesAccessor): void {
			accessor.get(IAiCliAgentPopups).toggle('settings');
		}
	}));
	// Not in the Command Palette: "Toggle Secondary Side Bar Visibility" is there
	store.add(registerAction2(class extends Action2 {
		constructor() {
			super({
				id: AGENT_AREA_SIDE_BAR_COMMAND_ID,
				title: localize2('aiCli.agentArea.showSideBar', "Show Files, Search and Source Control"),
				category,
				icon: sideBarIcon,
				toggled: { condition: AuxiliaryBarVisibleContext, icon: sideBarShownIcon, title: localize('aiCli.agentArea.hideSideBar', "Hide Files, Search and Source Control") },
				f1: false,
				menu: { id: MenuId.EditorTitle, group: 'navigation', order: 1002, when: tabBarButtons },
			});
		}
		run(accessor: ServicesAccessor): void {
			const layoutService = accessor.get(IWorkbenchLayoutService);
			layoutService.setPartHidden(layoutService.isVisible(Parts.AUXILIARYBAR_PART), Parts.AUXILIARYBAR_PART);
		}
	}));
	return store;
}
