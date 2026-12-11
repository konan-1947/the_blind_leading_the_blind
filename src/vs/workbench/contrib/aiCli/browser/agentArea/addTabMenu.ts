/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../base/browser/dom.js';
import { IContextMenuDelegate } from '../../../../../base/browser/contextmenu.js';
import { IAction } from '../../../../../base/common/actions.js';
import { DisposableStore, IDisposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { FileAccess } from '../../../../../base/common/network.js';
import { localize } from '../../../../../nls.js';
import { AGENT_CLIS } from '../../../../../platform/aiCli/common/agentClis.js';
import { setEditorAddTabMenuRenderer } from '../../../../browser/parts/editor/editorAddTabControl.js';
import { NEW_CLAUDE_UI_COMMAND_ID, NEW_OMP_COMMAND_ID, NEW_TERMINAL_COMMAND_ID, notifyAgentMenuWillShow, START_AGENT_COMMAND_PREFIX } from './agentTerminals.js';
import { svg } from './popupParts.js';

/**
 * The agent area's "+" menu, ported from the extension's launcher menu (`terminalHtml.ts`
 * `renderAgentMenu` / `addMenuItem` / `agentIconHtml` and its keyboard handling): Terminal, Claude
 * UI, OMP (when enabled), then "Start an agent" with each CLI's coloured initial, a 1–9 hint for
 * those installed and "not installed" for the others. The items are the "+" menu's own actions.
 */

const ICON_CLAWD = FileAccess.asBrowserUri('vs/workbench/contrib/aiCli/browser/claudeUi/media/claude.svg').toString(true);
const ICON_OMP = FileAccess.asBrowserUri('vs/workbench/contrib/aiCli/browser/claudeUi/media/omp.svg').toString(true);

/** The extension's `AGENT_COLORS` */
const AGENT_COLORS: Record<string, string> = { claude: '#d97757', opencode: '#8b8b8b', copilot: '#6e56cf', codex: '#10a37f', pi: '#c9a227' };

/** The extension's `ICON_TERMINAL` */
function terminalIcon(): SVGElement {
	return svg('svg', { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
		svg('path', { d: 'M3 4.5l3.5 3.5L3 11.5' }), svg('path', { d: 'M8.5 12h4.5' }));
}

/** The extension's `agentIconHtml`: a rounded square in the agent's colour with its initial */
function agentIcon(id: string, label: string): SVGElement {
	const text = svg('text', { x: 8, y: 11.2, 'text-anchor': 'middle', 'font-size': 9, 'font-weight': 700, fill: '#fff', 'font-family': 'sans-serif' });
	text.textContent = (label || id).charAt(0).toUpperCase();
	return svg('svg', { width: 16, height: 16, viewBox: '0 0 16 16', 'aria-hidden': 'true' },
		svg('rect', { x: 1, y: 1, width: 14, height: 14, rx: 4, fill: AGENT_COLORS[id] ?? 'currentColor' }), text);
}

function imageIcon(src: string): HTMLElement {
	return dom.$('img', { src, width: 16, height: 16, alt: '' });
}

interface IMenuEntry {
	readonly icon: Element;
	readonly name: string;
	readonly hint: string;
	readonly action: IAction;
}

/** The menu's entries from the "+" menu's actions; undefined when it is not the agent area's menu */
function entries(actions: readonly IAction[]): { readonly top: IMenuEntry[]; readonly agents: IMenuEntry[] } | undefined {
	const byId = new Map(actions.map(action => [action.id, action]));
	const terminal = byId.get(NEW_TERMINAL_COMMAND_ID);
	if (!terminal) {
		return undefined;
	}
	const top: IMenuEntry[] = [{ icon: terminalIcon(), name: localize('aiCli.addTab.terminal', "Terminal"), hint: '', action: terminal }];
	const claudeUi = byId.get(NEW_CLAUDE_UI_COMMAND_ID);
	if (claudeUi) {
		top.push({ icon: imageIcon(ICON_CLAWD), name: localize('aiCli.addTab.claudeUi', "Claude UI"), hint: '', action: claudeUi });
	}
	const omp = byId.get(NEW_OMP_COMMAND_ID);
	if (omp) {
		top.push({ icon: imageIcon(ICON_OMP), name: localize('aiCli.addTab.omp', "OMP (experimental)"), hint: '', action: omp });
	}
	const agents: IMenuEntry[] = [];
	let shortcut = 0;
	for (const agent of AGENT_CLIS) {
		// Two menu items per CLI (found / not found), one visible: the action of either
		const action = byId.get(`${START_AGENT_COMMAND_PREFIX}${agent.id}`);
		if (!action) {
			continue;
		}
		agents.push({ icon: agentIcon(agent.id, agent.label), name: agent.label, hint: action.enabled ? String(++shortcut) : localize('aiCli.addTab.notInstalledHint', "not installed"), action });
	}
	return { top, agents };
}

let current: IDisposable | undefined;

function showMenu(delegate: IContextMenuDelegate): boolean {
	const menu = entries(delegate.getActions());
	if (!menu) {
		return false;
	}
	// Agent CLIs installed or removed since the last look show from the next time
	notifyAgentMenuWillShow();
	current?.dispose();
	const anchor = delegate.getAnchor();
	const anchorElement = dom.isHTMLElement(anchor) ? anchor : undefined;
	const targetWindow = anchorElement ? dom.getWindow(anchorElement) : dom.getActiveWindow();
	const context = delegate.getActionsContext?.();
	const store = new DisposableStore();
	const element = dom.$('.aicli-agent-menu', { role: 'menu' });

	let closed = false;
	const close = (refocus: boolean) => {
		if (closed) {
			return;
		}
		closed = true;
		store.dispose();
		if (current === store) {
			current = undefined;
		}
		delegate.onHide?.(false);
		if (refocus) {
			anchorElement?.focus();
		}
	};
	const pick = (action: IAction) => {
		close(false);
		void action.run(context);
	};

	const items: HTMLButtonElement[] = [];
	// The extension's `addMenuItem`
	const addItem = (entry: IMenuEntry) => {
		const item = dom.append(element, dom.$<HTMLButtonElement>('button.agent-item', { type: 'button', role: 'menuitem' }));
		item.disabled = !entry.action.enabled;
		items.push(item);
		const icon = dom.append(item, dom.$('span.agent-icon'));
		icon.append(entry.icon);
		dom.append(item, dom.$('span.agent-name', undefined, entry.name));
		if (entry.hint) {
			dom.append(item, dom.$('span.agent-hint', undefined, entry.hint));
		}
		if (!item.disabled) {
			store.add(dom.addDisposableListener(item, dom.EventType.CLICK, () => pick(entry.action)));
		}
	};
	menu.top.forEach(addItem);
	if (menu.agents.length) {
		dom.append(element, dom.$('.agent-menu-sep'));
		dom.append(element, dom.$('.agent-menu-label', undefined, localize('aiCli.addTab.startAgent', "Start an agent")));
		menu.agents.forEach(addItem);
	}

	const container = anchorElement?.closest<HTMLElement>('.monaco-workbench') ?? targetWindow.document.body;
	container.appendChild(element);
	store.add(toDisposable(() => element.remove()));

	// The extension's `positionAgentMenu`: under the button, kept in the window
	const rect = anchorElement?.getBoundingClientRect();
	const width = element.offsetWidth;
	element.style.left = `${Math.max(8, Math.min(rect?.left ?? 8, targetWindow.innerWidth - width - 8))}px`;
	element.style.top = `${(rect?.bottom ?? 40) + 4}px`;

	const enabledItems = () => items.filter(item => !item.disabled);
	enabledItems()[0]?.focus();

	store.add(dom.addDisposableListener(targetWindow.document, dom.EventType.MOUSE_DOWN, (e: MouseEvent) => {
		const node = e.target as Node | null;
		if (node && element.contains(node)) {
			return;
		}
		if (node && anchorElement?.contains(node)) {
			// The "+" again closes the menu (and must not reach the dropdown, which would open it again)
			e.preventDefault();
			e.stopPropagation();
		}
		close(false);
	}, true));
	store.add(dom.addDisposableListener(targetWindow, dom.EventType.BLUR, () => close(false)));
	store.add(dom.addDisposableListener(element, dom.EventType.KEY_DOWN, (e: KeyboardEvent) => {
		if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			close(true);
			return;
		}
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			const enabled = enabledItems();
			if (!enabled.length) {
				return;
			}
			const at = enabled.indexOf(dom.getActiveElement() as HTMLButtonElement);
			const next = e.key === 'ArrowDown' ? (at + 1) % enabled.length : (at - 1 + enabled.length) % enabled.length;
			enabled[next].focus();
			return;
		}
		// Number keys start the matching installed agent, as the hints in the menu show
		if (/^[1-9]$/.test(e.key)) {
			const agent = menu.agents.filter(entry => entry.action.enabled)[Number(e.key) - 1];
			if (agent) {
				e.preventDefault();
				pick(agent.action);
			}
		}
	}));

	current = store;
	return true;
}

export function registerAgentAreaAddTabMenuRenderer(): IDisposable {
	setEditorAddTabMenuRenderer(showMenu);
	return toDisposable(() => {
		setEditorAddTabMenuRenderer(undefined);
		current?.dispose();
	});
}
