/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../base/browser/dom.js';
import { StandardMouseEvent } from '../../../../../base/browser/mouseEvent.js';
import { mainWindow } from '../../../../../base/browser/window.js';
import { Emitter } from '../../../../../base/common/event.js';
import { Disposable, DisposableStore, IDisposable, MutableDisposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { FileAccess } from '../../../../../base/common/network.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { URI } from '../../../../../base/common/uri.js';
import { localize } from '../../../../../nls.js';
import { TitleEventSource } from '../../../../../platform/terminal/common/terminal.js';
import { IEditorGroupView, IEditorTabLabelOverride, IEditorTabsBarDecoration, setEditorTabsHook } from '../../../../browser/parts/editor/editor.js';
import { EditorPartMultipleEditorGroupsContext, IsTopRightEditorGroupContext } from '../../../../common/contextkeys.js';
import { EditorResourceAccessor, EditorsOrder } from '../../../../common/editor.js';
import { EditorInput } from '../../../../common/editor/editorInput.js';
import { GroupDirection, GroupsOrder } from '../../../../services/editor/common/editorGroupsService.js';
import { ITerminalInstance, ITerminalService } from '../../../terminal/browser/terminal.js';
import { TerminalEditorInput } from '../../../terminal/browser/terminalEditorInput.js';
import { WebviewInput } from '../../../webviewPanel/browser/webviewEditorInput.js';
import { CLAUDE_CHAT_VIEW_TYPE } from '../claudeUi/claudeChats.js';
import { svg } from './popupParts.js';
import { refreshTerminalTabLabels, TAB_STATUS_CLASS } from './tabStatus.js';

/**
 * The agent area's tab strip behaves as the extension's (terminal/terminalHtml.ts and
 * res/webview/paneLayout.js), through the fork's `editorTabsHook`:
 * - tab icons: the Clawd mark, the OMP mark, a file or a terminal (a terminal running Claude Code
 *   shows the Clawd mark), 14px;
 * - terminal tab titles: the program's (OSC) title cut to 60 characters, a name the user gave
 *   winning, the hover the raw title;
 * - right click: Split Right/Down/Left/Up, Move to Next Group and Join All Groups (2+ groups), Close;
 * - no middle click close, no double click action;
 * - a narrow group: the tab row gives way to a Tabs button whose menu lists the tabs.
 *
 * Not the extension's: Claude UI chats have no tab while the side bar's Sessions view shows them.
 */

/** The extension's `CLAUDE_CLI_TITLE`: Claude Code titles its terminal "✳ Claude Code" / "<spinner> <topic>" */
const CLAUDE_CLI_TITLE = /^[·✢✳✶✻✽]\s|claude code/i;

const ICON_CLAWD = FileAccess.asBrowserUri('vs/workbench/contrib/aiCli/browser/claudeUi/media/claude.svg');

/** The terminal and file marks are painted by agentArea.css (a mask in the text colour): any image will do */
const MASKED_ICON = URI.parse('data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');
const TERMINAL_ICON_CLASS = 'aicli-tab-icon-terminal';
const FILE_ICON_CLASS = 'aicli-tab-icon-file';

/** Class of a group's title while its tab row gives way to the Tabs button (agentArea.css) */
const NARROW_CLASS = 'aicli-tabs-narrow';

const DONE_CLASS = `${TAB_STATUS_CLASS}-doneUnseen`;

let terminalService: ITerminalService | undefined;

/** The agent each terminal was launched with from the "+" menu (until it sets its first title) */
const launchedAgents = new WeakMap<ITerminalInstance, string>();

export function rememberLaunchedAgent(instance: ITerminalInstance, agentId: string): void {
	launchedAgents.set(instance, agentId);
}

/** The extension's `shortTitle`: no control characters, at most 60 characters */
export function shortTitle(text: string | undefined): string {
	const clean = Array.from(String(text || '')).filter(ch => ch.charCodeAt(0) > 31 && ch.charCodeAt(0) !== 127).join('').trim();
	return clean.length > 60 ? clean.slice(0, 59) + '…' : clean;
}

/** The title the program in the terminal set last (OSC 0/2), '' before it set one */
function rawTitle(instance: ITerminalInstance): string {
	return instance.sequence ?? (instance.titleSource === TitleEventSource.Sequence ? instance.title : '');
}

/** The extension's `terminalRunsClaude` */
export function terminalRunsClaude(raw: string, launchedAgent: string | undefined): boolean {
	return raw ? CLAUDE_CLI_TITLE.test(raw) : launchedAgent === 'claude';
}

function terminalOf(editor: EditorInput): ITerminalInstance | undefined {
	return editor instanceof TerminalEditorInput ? terminalService?.getInstanceFromResource(editor.resource) : undefined;
}

/** The Sessions view is in sight: it lists the Claude UI chats, their tabs would repeat it */
let chatTabsHidden = false;
const onDidChangeHiddenTabs = new Emitter<void>();

/** Hides the tabs of the Claude UI chats, or brings them back. The chats stay open in their groups. */
export function setChatTabsHidden(hidden: boolean): void {
	if (hidden !== chatTabsHidden) {
		chatTabsHidden = hidden;
		onDidChangeHiddenTabs.fire();
	}
}

/** Editor windows of their own keep the chats' tabs: the side bar is not beside them */
export function isTabHidden(group: IEditorGroupView, editor: EditorInput): boolean {
	return chatTabsHidden && editor instanceof WebviewInput && editor.viewType === CLAUDE_CHAT_VIEW_TYPE && group.groupsView.windowId === mainWindow.vscodeWindowId;
}

type TabKind = 'clawd' | 'terminal' | 'file' | undefined;

/** The extension's `sessionIconHtml`; undefined keeps core's icon (Claude UI and OMP tabs have theirs) */
function tabKind(editor: EditorInput): TabKind {
	if (editor instanceof TerminalEditorInput) {
		const instance = terminalOf(editor);
		return instance && terminalRunsClaude(rawTitle(instance), launchedAgents.get(instance)) ? 'clawd' : 'terminal';
	}
	if (editor instanceof WebviewInput || editor.getIcon() !== undefined) {
		return undefined;
	}
	return EditorResourceAccessor.getOriginalUri(editor) ? 'file' : undefined;
}

/** The extension's `applySessionTitle` for terminals: the name and the hover of the tab */
function terminalTitles(instance: ITerminalInstance, fallback: string): { readonly name: string; readonly title: string } {
	const raw = rawTitle(instance);
	const defaultTitle = instance.title || fallback;
	const userTitle = instance.titleSource === TitleEventSource.Api ? instance.staticTitle : undefined;
	return { name: userTitle || shortTitle(raw) || defaultTitle, title: raw || defaultTitle };
}

function tabLabel(editor: EditorInput): IEditorTabLabelOverride | undefined {
	const kind = tabKind(editor);
	const icon = kind === 'clawd' ? { icon: ICON_CLAWD } : kind === 'terminal' ? { icon: MASKED_ICON, extraClasses: [TERMINAL_ICON_CLASS] } : kind === 'file' ? { icon: MASKED_ICON, extraClasses: [FILE_ICON_CLASS] } : undefined;
	const instance = terminalOf(editor);
	if (!instance) {
		return icon;
	}
	return { ...icon, ...terminalTitles(instance, editor.getName()), description: '' };
}

function tabName(editor: EditorInput): string {
	return tabLabel(editor)?.name ?? editor.getName();
}

// --- Icons of the menus (the extension's svgs)

/** The extension's `ICON_TERMINAL` */
function terminalIcon(): SVGElement {
	return svg('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
		svg('path', { d: 'M3 4.5l3.5 3.5L3 11.5' }), svg('path', { d: 'M8.5 12h4.5' }));
}

const TAB_ICON_ATTRS = { viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };

/** The extension's `TAB_ICON_FILE` */
function fileIcon(): SVGElement {
	return svg('svg', TAB_ICON_ATTRS, svg('path', { d: 'M14 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8z' }), svg('path', { d: 'M14 3.5V8h4.5' }));
}

/** The extension's `TAB_ICON_TABS` */
function tabsIcon(): SVGElement {
	return svg('svg', TAB_ICON_ATTRS, svg('rect', { x: 3, y: 7.5, width: 14, height: 12.5, rx: 3 }), svg('path', { d: 'M7.5 4h10.5a3 3 0 0 1 3 3v9' }));
}

function menuIcon(editor: EditorInput): Element {
	const kind = tabKind(editor);
	if (kind === 'clawd') {
		return dom.$('img', { src: ICON_CLAWD.toString(true), width: 16, height: 16, alt: '' });
	}
	if (kind === 'file') {
		return fileIcon();
	}
	const icon = kind === 'terminal' ? undefined : editor.getIcon();
	if (URI.isUri(icon)) {
		return dom.$('img', { src: FileAccess.uriToBrowserUri(icon).toString(true), width: 16, height: 16, alt: '' });
	}
	if (ThemeIcon.isThemeIcon(icon)) {
		return dom.$(`span${ThemeIcon.asCSSSelector(icon)}`);
	}
	return terminalIcon();
}

// --- Menus (the extension's `.agent-menu`)

let openMenu: IDisposable | undefined;

/**
 * Shows `element` (an `.aicli-agent-menu`) over the workbench of `anchor` until a press outside
 * it, the window losing focus, Escape or `close`.
 */
function showMenu(anchor: HTMLElement, element: HTMLElement, onClose: (refocus: boolean) => void, keepOpenOn?: HTMLElement): (refocus: boolean) => void {
	openMenu?.dispose();
	const targetWindow = dom.getWindow(anchor);
	const store = new DisposableStore();
	let closed = false;
	const close = (refocus: boolean) => {
		if (closed) {
			return;
		}
		closed = true;
		store.dispose();
		if (openMenu === store) {
			openMenu = undefined;
		}
		onClose(refocus);
	};
	store.add(toDisposable(() => {
		element.remove();
		closed = true;
	}));
	(anchor.closest<HTMLElement>('.monaco-workbench') ?? targetWindow.document.body).appendChild(element);
	store.add(dom.addDisposableListener(targetWindow.document, dom.EventType.MOUSE_DOWN, (e: MouseEvent) => {
		const node = e.target as Node | null;
		if (node && (element.contains(node) || keepOpenOn?.contains(node))) {
			return;
		}
		close(false);
	}, true));
	store.add(dom.addDisposableListener(targetWindow, dom.EventType.BLUR, () => close(false)));
	store.add(dom.addDisposableListener(targetWindow, dom.EventType.KEY_DOWN, (e: KeyboardEvent) => {
		if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			close(true);
		}
	}, true));
	openMenu = store;
	return close;
}

function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(value, max));
}

/** The extension's tab context menu (paneLayout.js `openTabMenu`) */
function showTabContextMenu(group: IEditorGroupView, editor: EditorInput, anchor: HTMLElement | StandardMouseEvent): boolean {
	const groupsView = group.groupsView;
	const anchorElement = anchor instanceof StandardMouseEvent ? anchor.target : anchor;
	const targetWindow = dom.getWindow(anchorElement);
	const element = dom.$('.aicli-agent-menu.aicli-tab-context-menu', { role: 'menu' });
	const close = showMenu(anchorElement, element, () => { });

	const items: HTMLButtonElement[] = [];
	const item = (label: string, enabled: boolean, run: () => void) => {
		const button = dom.append(element, dom.$<HTMLButtonElement>('button.agent-item', { type: 'button', role: 'menuitem' }));
		button.disabled = !enabled;
		items.push(button);
		dom.append(button, dom.$('span.agent-name', undefined, label));
		button.addEventListener('click', () => {
			close(false);
			run();
		});
	};

	// The extension's `splitTab`: the tab moves to a new group beside its own (never its last tab)
	const canSplit = group.count > 1;
	const split = (direction: GroupDirection) => {
		const target = groupsView.addGroup(group, direction);
		group.moveEditor(editor, target);
		groupsView.activateGroup(target);
		target.focus();
	};
	item(localize('aiCli.tab.splitRight', "Split Right"), canSplit, () => split(GroupDirection.RIGHT));
	item(localize('aiCli.tab.splitDown', "Split Down"), canSplit, () => split(GroupDirection.DOWN));
	item(localize('aiCli.tab.splitLeft', "Split Left"), canSplit, () => split(GroupDirection.LEFT));
	item(localize('aiCli.tab.splitUp', "Split Up"), canSplit, () => split(GroupDirection.UP));
	const groups = groupsView.getGroups(GroupsOrder.GRID_APPEARANCE);
	if (groups.length > 1) {
		dom.append(element, dom.$('.agent-menu-sep'));
		const next = groups[(groups.indexOf(group) + 1) % groups.length];
		item(localize('aiCli.tab.moveToNextGroup', "Move to Next Group"), true, () => {
			group.moveEditor(editor, next);
			groupsView.activateGroup(next);
			next.focus();
		});
		item(localize('aiCli.tab.joinAllGroups', "Join All Groups"), true, () => {
			// Into the group being worked in, as the extension's `joinAll`
			const target = groupsView.activeGroup;
			for (const other of groupsView.getGroups(GroupsOrder.GRID_APPEARANCE)) {
				if (other !== target) {
					groupsView.mergeGroup(other, target);
				}
			}
		});
	}
	dom.append(element, dom.$('.agent-menu-sep'));
	item(localize('aiCli.tab.close', "Close"), true, () => void group.closeEditor(editor));

	const x = anchor instanceof StandardMouseEvent ? anchor.posx : anchorElement.getBoundingClientRect().left;
	const y = anchor instanceof StandardMouseEvent ? anchor.posy : anchorElement.getBoundingClientRect().bottom;
	element.style.left = `${clamp(x, 8, targetWindow.innerWidth - element.offsetWidth - 8)}px`;
	element.style.top = `${clamp(y, 8, targetWindow.innerHeight - element.offsetHeight - 8)}px`;
	items.find(button => !button.disabled)?.focus();
	return true;
}

// --- The narrow group's Tabs button (terminalHtml.ts `syncTabsButton` / `renderTabsMenu`)

class TabsButton extends Disposable implements IEditorTabsBarDecoration {

	private readonly button: HTMLButtonElement;
	private readonly count: HTMLElement;
	private width = 0;
	private readonly syncScheduled = this._register(new MutableDisposable());
	private menu: { readonly element: HTMLElement; readonly close: (refocus: boolean) => void; items: HTMLButtonElement[] } | undefined;

	constructor(
		private readonly group: IEditorGroupView,
		private readonly titleContainer: HTMLElement,
		tabsAndActionsContainer: HTMLElement,
	) {
		super();
		const label = localize('aiCli.tabs', "Tabs");
		this.button = dom.$<HTMLButtonElement>('button.aicli-tabs-btn', { type: 'button', title: label, 'aria-label': label, 'aria-haspopup': 'menu', 'aria-expanded': 'false' });
		this.button.append(tabsIcon());
		this.count = dom.append(this.button, dom.$('span.tabs-count', { 'aria-hidden': 'true' }));
		tabsAndActionsContainer.prepend(this.button);
		this._register(toDisposable(() => {
			this.closeMenu(false);
			this.button.remove();
			titleContainer.classList.remove(NARROW_CLASS);
		}));

		this._register(dom.addDisposableListener(this.button, dom.EventType.CLICK, () => {
			group.groupsView.activateGroup(group);
			this.toggleMenu();
		}));
		this._register(group.onDidModelChange(() => this.scheduleSync()));
		this._register(onDidChangeHiddenTabs.event(() => this.scheduleSync()));
		const keys = new Set([IsTopRightEditorGroupContext.key, EditorPartMultipleEditorGroupsContext.key]);
		this._register(group.scopedContextKeyService.onDidChangeContext(e => {
			if (e.affectsSome(keys)) {
				this.updateNarrow();
			}
		}));
		this.sync();
	}

	layout(width: number): void {
		this.width = width;
		this.updateNarrow();
	}

	/**
	 * The extension's breakpoints: the group holding the header buttons gives up its tab row at
	 * 560px (400px when the area is split), the others at 220px.
	 */
	private updateNarrow(): void {
		const contextKeys = this.group.scopedContextKeyService;
		const hasActions = !!contextKeys.getContextKeyValue<boolean>(IsTopRightEditorGroupContext.key);
		const multi = !!contextKeys.getContextKeyValue<boolean>(EditorPartMultipleEditorGroupsContext.key);
		const narrow = this.width > 0 && (this.width <= 220 || (hasActions && this.width <= (multi ? 400 : 560)));
		this.titleContainer.classList.toggle(NARROW_CLASS, narrow);
		if (!narrow) {
			// Widened past the breakpoint: the button is gone, so is its menu
			this.closeMenu(false);
		}
	}

	private scheduleSync(): void {
		if (!this.syncScheduled.value) {
			this.syncScheduled.value = dom.scheduleAtNextAnimationFrame(dom.getWindow(this.button), () => {
				this.syncScheduled.clear();
				this.sync();
			});
		}
	}

	/** The editors that have a tab */
	private editors(): readonly EditorInput[] {
		return this.group.getEditors(EditorsOrder.SEQUENTIAL).filter(editor => !isTabHidden(this.group, editor));
	}

	private sync(): void {
		const editors = this.editors();
		// Only chats, shown in the side bar: nothing to list
		this.button.classList.toggle('no-tabs', !editors.length);
		this.count.textContent = editors.length > 1 ? String(editors.length) : '';
		this.button.classList.toggle('has-done', editors.some(editor => editor.getLabelExtraClasses().includes(DONE_CLASS)));
		const active = this.group.activeEditor;
		const title = active && editors.includes(active) ? tabName(active) : '';
		this.button.title = title ? localize('aiCli.tabsOf', "Tabs: {0}", title) : localize('aiCli.tabs', "Tabs");
		if (this.menu) {
			if (editors.length) {
				this.renderMenu();
			} else {
				this.closeMenu(false);
			}
		}
	}

	private toggleMenu(): void {
		if (this.menu) {
			this.closeMenu(false);
			return;
		}
		const element = dom.$('.aicli-agent-menu.aicli-tabs-menu', { role: 'menu' });
		const close = showMenu(this.button, element, refocus => {
			this.menu = undefined;
			this.button.setAttribute('aria-expanded', 'false');
			if (refocus) {
				this.button.focus();
			}
		}, this.button);
		const menu = this.menu = { element, close, items: [] as HTMLButtonElement[] };
		this.button.setAttribute('aria-expanded', 'true');
		element.addEventListener('keydown', e => {
			if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
				e.preventDefault();
				const items = menu.items;
				if (!items.length) {
					return;
				}
				const at = items.indexOf(dom.getActiveElement() as HTMLButtonElement);
				const next = e.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
				items[next].focus();
			}
		});
		this.renderMenu();
		(menu.items.find(item => item.classList.contains('active')) ?? menu.items[0])?.focus();
	}

	private closeMenu(refocus: boolean): void {
		this.menu?.close(refocus);
	}

	private renderMenu(): void {
		if (!this.menu) {
			return;
		}
		const menu = this.menu;
		const { element, close } = menu;
		const editors = this.editors();
		const focusedIndex = menu.items.indexOf(dom.getActiveElement() as HTMLButtonElement);
		dom.clearNode(element);
		menu.items = editors.map(editor => {
			const item = dom.append(element, dom.$<HTMLButtonElement>('button.agent-item', { type: 'button', role: 'menuitem' }));
			item.classList.toggle('active', editor === this.group.activeEditor);
			item.classList.toggle('done', editor.getLabelExtraClasses().includes(DONE_CLASS));
			dom.append(item, dom.$('span.agent-icon')).append(menuIcon(editor));
			const override = tabLabel(editor);
			const name = dom.append(item, dom.$('span.agent-name', undefined, override?.name ?? editor.getName()));
			name.title = override?.title ?? name.textContent ?? '';
			const closeLabel = localize('aiCli.closeTab', "Close tab");
			const closeButton = dom.append(item, dom.$('span.tab-menu-close', { title: closeLabel }, '×'));
			closeButton.addEventListener('click', e => {
				e.stopPropagation();
				void this.group.closeEditor(editor);
			});
			item.addEventListener('click', () => {
				close(false);
				void this.group.openEditor(editor).then(() => this.group.focus());
			});
			return item;
		});
		if (focusedIndex >= 0) {
			menu.items[Math.min(focusedIndex, menu.items.length - 1)]?.focus();
		}
		// The extension's `positionTabsMenu`: under the button, kept in the window
		const rect = this.button.getBoundingClientRect();
		const targetWindow = dom.getWindow(this.button);
		element.style.left = `${Math.max(8, Math.min(rect.left, targetWindow.innerWidth - element.offsetWidth - 8))}px`;
		element.style.top = `${rect.bottom + 4}px`;
	}
}

/** The agent area's tab strip. Called before the editor part is created. */
export function registerAgentAreaTabStrip(): IDisposable {
	setEditorTabsHook({
		plainMouse: true,
		tabLabel,
		showTabContextMenu,
		isTabHidden,
		onDidChangeHiddenTabs: onDidChangeHiddenTabs.event,
		decorateTabsBar: (group, titleContainer, tabsAndActionsContainer) => new TabsButton(group, titleContainer, tabsAndActionsContainer),
	});
	return toDisposable(() => setEditorTabsHook(undefined));
}

/**
 * The terminal tabs' names and icons come from their terminals: set once the window's services
 * are up, then the terminal tabs drawn before are drawn again.
 */
export function setTabStripTerminalService(service: ITerminalService | undefined): void {
	terminalService = service;
	refreshTerminalTabLabels();
}
