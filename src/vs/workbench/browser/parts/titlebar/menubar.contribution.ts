/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../../nls.js';
import { ICommandAction } from '../../../../platform/action/common/action.js';
import { MenuId, MenuRegistry } from '../../../../platform/actions/common/actions.js';
import { ContextKeyExpr, ContextKeyExpression } from '../../../../platform/contextkey/common/contextkey.js';
import { IsMacNativeContext, IsWebContext } from '../../../../platform/contextkey/common/contextkeys.js';
import { DirtyWorkingCopiesContext, IsMainWindowFullscreenContext, OpenFolderWorkspaceSupportContext, PanelVisibleContext, SideBarVisibleContext } from '../../../common/contextkeys.js';

MenuRegistry.appendMenuItem(MenuId.MenubarMainMenu, {
	submenu: MenuId.MenubarFileMenu,
	title: {
		value: 'File',
		original: 'File',
		mnemonicTitle: localize({ key: 'mFile', comment: ['&& denotes a mnemonic'] }, "&&File"),
	},
	order: 1
});

MenuRegistry.appendMenuItem(MenuId.MenubarMainMenu, {
	submenu: MenuId.MenubarEditMenu,
	title: {
		value: 'Edit',
		original: 'Edit',
		mnemonicTitle: localize({ key: 'mEdit', comment: ['&& denotes a mnemonic'] }, "&&Edit")
	},
	order: 2
});

MenuRegistry.appendMenuItem(MenuId.MenubarMainMenu, {
	submenu: MenuId.MenubarSelectionMenu,
	title: {
		value: 'Selection',
		original: 'Selection',
		mnemonicTitle: localize({ key: 'mSelection', comment: ['&& denotes a mnemonic'] }, "&&Selection")
	},
	order: 3
});

MenuRegistry.appendMenuItem(MenuId.MenubarMainMenu, {
	submenu: MenuId.MenubarViewMenu,
	title: {
		value: 'View',
		original: 'View',
		mnemonicTitle: localize({ key: 'mView', comment: ['&& denotes a mnemonic'] }, "&&View")
	},
	order: 4
});

MenuRegistry.appendMenuItem(MenuId.MenubarMainMenu, {
	submenu: MenuId.MenubarGoMenu,
	title: {
		value: 'Go',
		original: 'Go',
		mnemonicTitle: localize({ key: 'mGoto', comment: ['&& denotes a mnemonic'] }, "&&Go")
	},
	order: 5
});

MenuRegistry.appendMenuItem(MenuId.MenubarMainMenu, {
	submenu: MenuId.MenubarTerminalMenu,
	title: {
		value: 'Terminal',
		original: 'Terminal',
		mnemonicTitle: localize({ key: 'mTerminal', comment: ['&& denotes a mnemonic'] }, "&&Terminal")
	},
	order: 7
});

MenuRegistry.appendMenuItem(MenuId.MenubarMainMenu, {
	submenu: MenuId.MenubarHelpMenu,
	title: {
		value: 'Help',
		original: 'Help',
		mnemonicTitle: localize({ key: 'mHelp', comment: ['&& denotes a mnemonic'] }, "&&Help")
	},
	order: 8
});

MenuRegistry.appendMenuItem(MenuId.MenubarMainMenu, {
	submenu: MenuId.MenubarPreferencesMenu,
	title: {
		value: 'Preferences',
		original: 'Preferences',
		mnemonicTitle: localize({ key: 'mPreferences', comment: ['&& denotes a mnemonic'] }, "&&Preferences")
	},
	when: IsMacNativeContext,
	order: 9
});

// --- Compact menu: the short menu behind the menu button in the title bar (`window.menuBarVisibility: compact`).
// The commands are listed here by id, rather than by the features that own them, to keep the menu short and
// free of what other features and extensions add to the menus above. Mnemonics must be unique in each menu.

function registerCompactMenuGroups(menuId: MenuId, groups: ({ command: ICommandAction; when?: ContextKeyExpression } | { submenu: MenuId; title: string })[][]): void {
	groups.forEach((items, groupIndex) => {
		items.forEach((item, order) => {
			MenuRegistry.appendMenuItem(menuId, { ...item, group: `${groupIndex + 1}_compact`, order });
		});
	});
}

registerCompactMenuGroups(MenuId.MenubarCompactMenu, [
	[
		{ command: { id: 'workbench.action.newWindow', title: localize({ key: 'miCompactNewWindow', comment: ['&& denotes a mnemonic'] }, "New &&Window") } },
		{ command: { id: 'workbench.action.files.openFile', title: localize({ key: 'miCompactOpenFile', comment: ['&& denotes a mnemonic'] }, "&&Open File...") } },
		{ command: { id: 'workbench.action.files.openFolder', title: localize({ key: 'miCompactOpenFolder', comment: ['&& denotes a mnemonic'] }, "Open &&Folder...") }, when: OpenFolderWorkspaceSupportContext },
		{ submenu: MenuId.MenubarRecentMenu, title: localize({ key: 'miCompactOpenRecent', comment: ['&& denotes a mnemonic'] }, "Open &&Recent") },
	],
	[
		{ command: { id: 'workbench.action.files.save', title: localize({ key: 'miCompactSave', comment: ['&& denotes a mnemonic'] }, "&&Save") } },
		{ command: { id: 'workbench.action.files.saveAll', title: localize({ key: 'miCompactSaveAll', comment: ['&& denotes a mnemonic'] }, "Save A&&ll"), precondition: DirtyWorkingCopiesContext } },
	],
	[
		{ command: { id: 'workbench.action.quickOpen', title: localize({ key: 'miCompactGoToFile', comment: ['&& denotes a mnemonic'] }, "&&Go to File...") } },
		{ command: { id: 'workbench.action.findInFiles', title: localize({ key: 'miCompactFindInFiles', comment: ['&& denotes a mnemonic'] }, "Find &&in Files") } },
		{ command: { id: 'workbench.action.showCommands', title: localize({ key: 'miCompactCommandPalette', comment: ['&& denotes a mnemonic'] }, "&&Command Palette...") } },
	],
	[
		{ command: { id: 'workbench.action.terminal.new', title: localize({ key: 'miCompactNewTerminal', comment: ['&& denotes a mnemonic'] }, "New &&Terminal") } },
	],
	[
		{ submenu: MenuId.MenubarCompactAppearanceMenu, title: localize({ key: 'miCompactAppearance', comment: ['&& denotes a mnemonic'] }, "A&&ppearance") },
	],
	[
		{ command: { id: 'workbench.action.openSettings', title: localize({ key: 'miCompactSettings', comment: ['&& denotes a mnemonic'] }, "Setti&&ngs") } },
		{ command: { id: 'workbench.action.openGlobalKeybindings', title: localize({ key: 'miCompactKeyboardShortcuts', comment: ['&& denotes a mnemonic'] }, "&&Keyboard Shortcuts") } },
		{ command: { id: 'workbench.action.selectTheme', title: localize({ key: 'miCompactThemes', comment: ['&& denotes a mnemonic'] }, "The&&mes") } },
		{ command: { id: 'workbench.view.extensions', title: localize({ key: 'miCompactExtensions', comment: ['&& denotes a mnemonic'] }, "&&Extensions") } },
	],
	[
		{ command: { id: 'workbench.action.showAboutDialog', title: localize({ key: 'miCompactAbout', comment: ['&& denotes a mnemonic'] }, "&&About") } },
		{ command: { id: 'workbench.action.toggleDevTools', title: localize({ key: 'miCompactToggleDevTools', comment: ['&& denotes a mnemonic'] }, "Toggle &&Developer Tools") }, when: IsWebContext.toNegated() },
	],
	[
		{ command: { id: 'workbench.action.quit', title: localize({ key: 'miCompactExit', comment: ['&& denotes a mnemonic'] }, "E&&xit") }, when: IsWebContext.toNegated() },
	],
]);

registerCompactMenuGroups(MenuId.MenubarCompactAppearanceMenu, [
	[
		{ command: { id: 'workbench.action.toggleSidebarVisibility', title: localize({ key: 'miCompactSideBar', comment: ['&& denotes a mnemonic'] }, "&&Side Bar"), toggled: SideBarVisibleContext } },
		{ command: { id: 'workbench.action.togglePanel', title: localize({ key: 'miCompactPanel', comment: ['&& denotes a mnemonic'] }, "&&Panel"), toggled: PanelVisibleContext } },
		{ command: { id: 'workbench.action.toggleStatusbarVisibility', title: localize({ key: 'miCompactStatusBar', comment: ['&& denotes a mnemonic'] }, "S&&tatus Bar"), toggled: ContextKeyExpr.equals('config.workbench.statusBar.visible', true) } },
		{ command: { id: 'workbench.action.toggleFullScreen', title: localize({ key: 'miCompactFullScreen', comment: ['&& denotes a mnemonic'] }, "&&Full Screen"), toggled: IsMainWindowFullscreenContext } },
	],
	[
		{ command: { id: 'workbench.action.zoomIn', title: localize({ key: 'miCompactZoomIn', comment: ['&& denotes a mnemonic'] }, "&&Zoom In") }, when: IsWebContext.toNegated() },
		{ command: { id: 'workbench.action.zoomOut', title: localize({ key: 'miCompactZoomOut', comment: ['&& denotes a mnemonic'] }, "Zoom &&Out") }, when: IsWebContext.toNegated() },
		{ command: { id: 'workbench.action.zoomReset', title: localize({ key: 'miCompactZoomReset', comment: ['&& denotes a mnemonic'] }, "&&Reset Zoom") }, when: IsWebContext.toNegated() },
	],
]);
