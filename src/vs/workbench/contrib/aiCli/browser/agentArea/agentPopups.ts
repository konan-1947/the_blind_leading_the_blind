/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/agentPopups.css';
import * as dom from '../../../../../base/browser/dom.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable, DisposableStore, IDisposable, MutableDisposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { isIMenuItem, MenuId, MenuRegistry } from '../../../../../platform/actions/common/actions.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { ContextKeyExpr } from '../../../../../platform/contextkey/common/contextkey.js';
import { createDecorator, IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { IStorageService, StorageScope } from '../../../../../platform/storage/common/storage.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IsTopRightEditorGroupContext } from '../../../../common/contextkeys.js';
import { IEditorGroupsService } from '../../../../services/editor/common/editorGroupsService.js';
import { IEditorService } from '../../../../services/editor/common/editorService.js';
import { IWorkbenchLayoutService, Parts } from '../../../../services/layout/browser/layoutService.js';
import { XtermTerminal } from '../../../terminal/browser/xterm/xtermTerminal.js';
import { AiCliAgentModeActive } from '../../common/aiCli.js';
import { sessionsBadge, sessionsButtonLabel } from '../../common/pendingFileTree.js';
import { terminalThemeOverride } from '../../common/agentSettingsData.js';
import { IAiCliSessionsService } from '../sessions/aiCliCoreSessions.js';
import { AgentSettings, TERMINAL_SETTINGS_KEY } from './agentSettings.js';

/** The extension's tab strip height (agentArea.ts): the area popups start below it */
const TAB_STRIP_HEIGHT = 38;
const SESSIONS_MENU_WIDTH = 360;

export type AgentPopupKind = 'sessions' | 'pending' | 'settings' | 'introduce';

/**
 * Where a popup goes: under its tab bar button (`anchor`), over the editor area below the tab
 * strip (`area`), or over the whole editor area (`modal`).
 */
export type AgentPopupPlacement = 'anchor' | 'area' | 'modal';

/** What a popup shows; it asks to be closed through `onDidRequestClose` */
export interface IAgentPopupContent extends IDisposable {
	readonly element: HTMLElement;
	readonly placement: AgentPopupPlacement;
	readonly onDidRequestClose: Event<void>;
	/** After it is shown */
	focus(): void;
	/** An anchored popup closes when the window loses focus, unless this says it opened what took it */
	keepOpenOnBlur?(): boolean;
}

/** The codicon class of each popup's tab bar button (agentArea.ts) */
const ANCHOR_ICON: Record<AgentPopupKind, string> = {
	sessions: 'codicon-aicli-tab-sessions',
	pending: 'codicon-aicli-tab-pending',
	introduce: 'codicon-aicli-tab-introduce',
	settings: 'codicon-aicli-tab-settings',
};

export const IAiCliAgentPopups = createDecorator<IAiCliAgentPopups>('aiCliAgentPopups');

/** The popups of the agent area's tab bar buttons, one at a time. */
export interface IAiCliAgentPopups {
	readonly _serviceBrand: undefined;
	/** The popup shown, if any */
	readonly visible: AgentPopupKind | undefined;
	readonly onDidChangeVisible: Event<AgentPopupKind | undefined>;
	/** Shows the popup, or closes it when it is the one shown */
	toggle(kind: AgentPopupKind): void;
	show(kind: AgentPopupKind): void;
	close(): void;
}

/** Builds the content of a popup; the popups register themselves (sessionsPopup.ts, ...) */
export type AgentPopupFactory = (instantiationService: IInstantiationService) => IAgentPopupContent;

const factories = new Map<AgentPopupKind, AgentPopupFactory>();

export function registerAgentPopup(kind: AgentPopupKind, factory: AgentPopupFactory): IDisposable {
	factories.set(kind, factory);
	return toDisposable(() => factories.delete(kind));
}

/** Elements outside a popup whose clicks do not close it: menus, hovers and inputs it opened */
const KEEP_OPEN_SELECTOR = '.context-view, .monaco-menu-container, .quick-input-widget, .monaco-hover, .workbench-hover-container, .ss-ctx';

export class AiCliAgentPopups extends Disposable implements IAiCliAgentPopups {
	declare readonly _serviceBrand: undefined;

	private readonly _onDidChangeVisible = this._register(new Emitter<AgentPopupKind | undefined>());
	readonly onDidChangeVisible = this._onDidChangeVisible.event;

	private current: { readonly kind: AgentPopupKind; readonly store: DisposableStore } | undefined;

	constructor(
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IWorkbenchLayoutService private readonly layoutService: IWorkbenchLayoutService,
		@IEditorGroupsService private readonly editorGroupsService: IEditorGroupsService,
		@IEditorService private readonly editorService: IEditorService,
	) {
		super();
		this._register(toDisposable(() => this.close()));
	}

	get visible(): AgentPopupKind | undefined {
		return this.current?.kind;
	}

	toggle(kind: AgentPopupKind): void {
		if (this.current?.kind === kind) {
			this.close();
		} else {
			this.show(kind);
		}
	}

	show(kind: AgentPopupKind): void {
		if (this.current?.kind === kind) {
			return;
		}
		const factory = factories.get(kind);
		if (!factory) {
			return;
		}
		this.close(false);
		const store = new DisposableStore();
		this.current = { kind, store };
		const content = store.add(factory(this.instantiationService));
		const element = content.element;
		element.classList.add('aicli-popup');
		const container = this.layoutService.activeContainer;
		const targetWindow = dom.getWindow(container);
		container.appendChild(element);
		store.add(toDisposable(() => element.remove()));

		const layout = () => this.layout(kind, content, container, targetWindow);
		layout();
		store.add(this.layoutService.onDidLayoutContainer(layout));
		store.add(dom.addDisposableListener(targetWindow, dom.EventType.RESIZE, layout));
		store.add(content.onDidRequestClose(() => this.close()));
		store.add(dom.addDisposableListener(element, dom.EventType.KEY_DOWN, (e: KeyboardEvent) => {
			if (e.key === 'Escape' && !e.defaultPrevented) {
				e.preventDefault();
				e.stopPropagation();
				this.close();
			}
		}));
		if (content.placement === 'anchor') {
			// A click outside the menu (but not on its button, which toggles it) closes it
			store.add(dom.addDisposableListener(targetWindow.document, dom.EventType.MOUSE_DOWN, (e: MouseEvent) => {
				const node = e.target as Element | null;
				if (!node || typeof node.closest !== 'function') {
					return;
				}
				if (element.contains(node) || this.anchorOf(kind, container)?.contains(node) || node.closest(KEEP_OPEN_SELECTOR)) {
					return;
				}
				this.close(false);
			}, true));
			// As the extension's menu: the window losing focus closes it
			store.add(dom.addDisposableListener(targetWindow, dom.EventType.BLUR, () => {
				if (!content.keepOpenOnBlur?.()) {
					this.close(false);
				}
			}));
		} else if (content.placement === 'area') {
			// Another tab picked (or a file opened from the popup): the editor shows again
			store.add(this.editorService.onDidActiveEditorChange(() => this.close(false)));
		}
		this.anchorOf(kind, container)?.setAttribute('aria-expanded', 'true');
		store.add(toDisposable(() => this.anchorOf(kind, container)?.setAttribute('aria-expanded', 'false')));
		this._onDidChangeVisible.fire(kind);
		content.focus();
	}

	/** Closes the popup shown; `refocus`: the editor gets the keyboard back when the popup had it */
	close(refocus = true): void {
		const current = this.current;
		if (!current) {
			return;
		}
		this.current = undefined;
		const hadFocus = this.popupHasFocus();
		current.store.dispose();
		if (refocus && hadFocus) {
			this.editorGroupsService.activeGroup.focus();
		}
		this._onDidChangeVisible.fire(undefined);
	}

	private popupHasFocus(): boolean {
		const active = dom.getActiveElement();
		return !!active && !!active.closest?.('.aicli-popup:not(.aicli-in-view)');
	}

	/** The popup's button in the tab bar of the window, when shown */
	private anchorOf(kind: AgentPopupKind, container: HTMLElement): HTMLElement | undefined {
		// eslint-disable-next-line no-restricted-syntax
		const icon = container.querySelector<HTMLElement>(`.part.editor .editor-actions .action-label.${ANCHOR_ICON[kind]}`);
		return icon?.closest<HTMLElement>('.action-item') ?? icon ?? undefined;
	}

	private layout(kind: AgentPopupKind, content: IAgentPopupContent, container: HTMLElement, targetWindow: Window): void {
		const style = content.element.style;
		const part = this.layoutService.getContainer(targetWindow, Parts.EDITOR_PART);
		const area = (part ?? container).getBoundingClientRect();
		if (content.placement === 'anchor') {
			const anchor = this.anchorOf(kind, container)?.getBoundingClientRect();
			const width = Math.min(SESSIONS_MENU_WIDTH, targetWindow.innerWidth - 16);
			const top = anchor && anchor.width > 0 ? anchor.bottom + 4 : area.top + TAB_STRIP_HEIGHT;
			const right = anchor && anchor.width > 0 ? anchor.right : area.right - 8;
			style.top = `${Math.round(top)}px`;
			style.left = `${Math.round(Math.max(8, Math.min(right - width, targetWindow.innerWidth - width - 8)))}px`;
			style.maxHeight = `${Math.max(120, Math.round(targetWindow.innerHeight - top - 12))}px`;
			return;
		}
		const top = content.placement === 'area' ? Math.min(area.top + TAB_STRIP_HEIGHT, area.bottom) : area.top;
		style.top = `${Math.round(top)}px`;
		style.left = `${Math.round(area.left)}px`;
		style.width = `${Math.round(area.width)}px`;
		style.height = `${Math.round(Math.max(0, area.bottom - top))}px`;
	}
}

/** `AGENT_AREA_SESSIONS_COMMAND_ID` and the icon of agentArea.ts (not imported: it imports this file) */
const SESSIONS_COMMAND_ID = 'aiCli.agentArea.sessions';
const SESSIONS_ICON = ThemeIcon.fromId('aicli-tab-sessions');

/**
 * The Sessions button's badge, as the extension's: an orange count of the sessions that need the
 * user, else a green dot while one finished unseen. Drawn by agentPopups.css from classes (and the
 * count) on the window containers, so it needs no view item of its own.
 * Its tooltip and accessible name say the same ("Sessions: 2 need you"): the button's menu item is
 * registered here with that title, unless the Sessions action still brings its own (agentArea.ts).
 */
export class AiCliSessionsBadge extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.sessionsBadge';

	constructor(
		@IAiCliSessionsService private readonly sessionsService: IAiCliSessionsService,
		@IWorkbenchLayoutService private readonly layoutService: IWorkbenchLayoutService,
	) {
		super();
		this._register(sessionsService.onDidChange(() => this.update()));
		this._register(layoutService.onDidAddContainer(({ container }) => this.apply(container)));
		this._register(toDisposable(() => {
			for (const container of layoutService.containers) {
				applySessionsBadge(container, 0, false);
			}
		}));
		this.update();
	}

	private badge = { needs: 0, unseen: 0 };
	private readonly menuItem = this._register(new MutableDisposable());
	private label: string | undefined;

	private update(): void {
		this.badge = sessionsBadge(this.sessionsService.rows());
		for (const container of this.layoutService.containers) {
			this.apply(container);
		}
		this.updateMenuItem();
	}

	private apply(container: HTMLElement): void {
		applySessionsBadge(container, this.badge.needs, this.badge.unseen > 0);
	}

	/** The button with the badge's words as its tooltip (a new title re-renders the button) */
	private updateMenuItem(): void {
		const label = sessionsButtonLabel(this.badge.needs, this.badge.unseen);
		if (label === this.label) {
			return;
		}
		this.label = label;
		this.menuItem.clear();
		if (MenuRegistry.getMenuItems(MenuId.EditorTitle).some(item => isIMenuItem(item) && item.command.id === SESSIONS_COMMAND_ID)) {
			// The action still has its own menu item: keep it (no second button)
			return;
		}
		this.menuItem.value = MenuRegistry.appendMenuItem(MenuId.EditorTitle, {
			command: { id: SESSIONS_COMMAND_ID, title: label, icon: SESSIONS_ICON },
			group: 'navigation',
			order: 1000,
			when: ContextKeyExpr.and(AiCliAgentModeActive, IsTopRightEditorGroupContext),
		});
	}
}

export function applySessionsBadge(container: HTMLElement, needs: number, unseen: boolean): void {
	container.classList.toggle('aicli-sessions-needs', needs > 0);
	container.classList.toggle('aicli-sessions-unseen', unseen);
	if (needs > 0) {
		container.style.setProperty('--aicli-sessions-needs', JSON.stringify(needs > 99 ? '99+' : String(needs)));
	} else {
		container.style.removeProperty('--aicli-sessions-needs');
	}
}

/**
 * Settings' terminal colours on the native terminals: the preset's palette (or the custom
 * colours) over the theme's, through the fork's `XtermTerminal.setThemeOverride`.
 */
export class AiCliTerminalColors extends Disposable implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.terminalColors';

	constructor(
		@IStorageService private readonly storageService: IStorageService,
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@IWorkbenchLayoutService private readonly layoutService: IWorkbenchLayoutService,
	) {
		super();
		const store = this._register(new DisposableStore());
		this._register(storageService.onDidChangeValue(StorageScope.PROFILE, TERMINAL_SETTINGS_KEY, store)(() => this.update()));
		this._register(layoutService.onDidAddContainer(({ container }) => this.apply(container)));
		this._register(toDisposable(() => {
			XtermTerminal.setThemeOverride(undefined);
			this.background = undefined;
			for (const container of layoutService.containers) {
				this.apply(container);
			}
		}));
		this.update();
	}

	private background: string | undefined;

	private update(): void {
		const override = terminalThemeOverride(new AgentSettings(this.storageService, this.configurationService).storedTerminalSettings());
		XtermTerminal.setThemeOverride(override);
		this.background = override?.background;
		for (const container of this.layoutService.containers) {
			this.apply(container);
		}
	}

	private apply(container: HTMLElement): void {
		container.classList.toggle('aicli-terminal-colors', !!this.background);
		if (this.background) {
			container.style.setProperty('--aicli-terminal-background', this.background);
		} else {
			container.style.removeProperty('--aicli-terminal-background');
		}
	}
}
