/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import './media/workMap.css';
import { asCSSUrl } from '../../../../../base/browser/cssValue.js';
import * as dom from '../../../../../base/browser/dom.js';
import { MutableDisposable } from '../../../../../base/common/lifecycle.js';
import { FileAccess } from '../../../../../base/common/network.js';
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
import { IContextMenuService } from '../../../../../platform/contextview/browser/contextView.js';
import { IHoverService } from '../../../../../platform/hover/browser/hover.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { IKeybindingService } from '../../../../../platform/keybinding/common/keybinding.js';
import { IOpenerService } from '../../../../../platform/opener/common/opener.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../../platform/storage/common/storage.js';
import { IThemeService } from '../../../../../platform/theme/common/themeService.js';
import { IViewPaneOptions, ViewPane } from '../../../../browser/parts/views/viewPane.js';
import { IViewDescriptorService, ViewContainerLocation } from '../../../../common/views.js';
import { IWorkbenchLayoutService, Parts } from '../../../../services/layout/browser/layoutService.js';
import { WorkMapColumns } from '../../common/workMapModel.js';
import { IAiCliWorkMapService } from '../../common/workMapService.js';
import { NEW_CLAUDE_UI_COMMAND_ID } from '../agentArea/agentTerminals.js';
import { TEXT } from './workMapStrings.js';
import { WorkMapWidget } from './workMapWidget.js';

/** Widths of the side bar per columns shown, as the user last left them */
const LOGO = FileAccess.asBrowserUri('vs/workbench/contrib/aiCli/browser/agentArea/media/agent-view.svg');
const WIDTHS_KEY = 'aiCli.workMap.widths';
const PREFERRED_WIDTHS: Readonly<Record<WorkMapColumns, number>> = { both: 600, goals: 420, sessions: 280 };
/** The chat beside it keeps this much of the window */
const MAX_WINDOW_PART = 0.55;

/** The work map in the side bar (workMapWidget.ts), with its two buttons in the view's header */
export class WorkMapView extends ViewPane {
	private readonly widget = this._register(new MutableDisposable<WorkMapWidget>());
	private menuButton: HTMLButtonElement | undefined;

	constructor(
		options: IViewPaneOptions,
		@IKeybindingService keybindingService: IKeybindingService,
		@IContextMenuService contextMenuService: IContextMenuService,
		@IConfigurationService configurationService: IConfigurationService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@IViewDescriptorService viewDescriptorService: IViewDescriptorService,
		@IInstantiationService instantiationService: IInstantiationService,
		@IOpenerService openerService: IOpenerService,
		@IThemeService themeService: IThemeService,
		@IHoverService hoverService: IHoverService,
		@IAiCliWorkMapService private readonly workMapService: IAiCliWorkMapService,
		@ICommandService private readonly commandService: ICommandService,
		@IWorkbenchLayoutService private readonly layoutService: IWorkbenchLayoutService,
		@IStorageService private readonly storageService: IStorageService,
	) {
		super(options, keybindingService, contextMenuService, configurationService, contextKeyService, viewDescriptorService, instantiationService, openerService, themeService, hoverService);
		this._register(this.onDidChangeBodyVisibility(visible => {
			this.widget.value?.setVisible(visible);
			if (visible) {
				void this.workMapService.load();
				this.widget.value?.showEnd();
			}
		}));
	}

	protected override renderHeader(container: HTMLElement): void {
		super.renderHeader(container);
		container.classList.add('aicli-work-map-header');
		const logo = dom.$('.wm-logo', { 'aria-hidden': 'true' });
		logo.style.setProperty('--wm-logo', asCSSUrl(LOGO));
		container.insertBefore(logo, container.getElementsByClassName('title')[0] ?? null);
		const button = (label: string, title: string, run: () => void) => {
			const element = dom.$<HTMLButtonElement>('button', { type: 'button', title, 'aria-label': title }, label);
			this._register(dom.addDisposableListener(element, dom.EventType.CLICK, run));
			return element;
		};
		this.menuButton = button('⋯', TEXT.more, () => {
			this.setExpanded(true);
			this.widget.value?.toggleMenu();
		});
		this.menuButton.setAttribute('aria-haspopup', 'true');
		const buttons = dom.append(container, dom.$('.wm-header-buttons', undefined, this.menuButton, button(TEXT.newSession, TEXT.newSessionTitle, () => void this.commandService.executeCommand(NEW_CLAUDE_UI_COMMAND_ID))));
		// The header folds the view on a click or a key: not on these
		for (const event of [dom.EventType.CLICK, dom.EventType.KEY_DOWN]) {
			this._register(dom.addDisposableListener(buttons, event, e => e.stopPropagation()));
		}
	}

	protected override renderBody(container: HTMLElement): void {
		super.renderBody(container);
		const widget = this.widget.value = this.instantiationService.createInstance(WorkMapWidget);
		widget.element.classList.add('aicli-popup', 'aicli-in-view');
		dom.append(container, widget.element);
		this._register(widget.onDidChangeColumns(({ from, to }) => this.resizeSideBar(from, to)));
		this._register(widget.onDidChangeMenu(() => this.updateMenuButton()));
		this._register(dom.addDisposableListener(dom.getWindow(container).document, dom.EventType.POINTER_DOWN, e => {
			if (!this.menuButton?.contains(e.target as Node)) {
				widget.closeMenuFrom(e.target);
			}
		}, true));
		widget.setVisible(this.isBodyVisible());
		this.updateMenuButton();
		// The default side bar is too narrow for both columns: once, then the user's width counts
		if (this.storageService.get(WIDTHS_KEY, StorageScope.PROFILE) === undefined) {
			void this.layoutService.whenRestored.then(() => {
				if (!this._store.isDisposed && widget.enabled) {
					this.resizeSideBar(undefined, widget.shownColumns);
				}
			});
		}
	}

	protected override layoutBody(height: number, width: number): void {
		super.layoutBody(height, width);
		const widget = this.widget.value;
		if (widget) {
			widget.element.style.height = `${height}px`;
			widget.element.style.width = `${width}px`;
			widget.layout(width);
		}
	}

	override focus(): void {
		super.focus();
		this.widget.value?.focus();
	}

	private updateMenuButton(): void {
		this.menuButton?.setAttribute('aria-expanded', String(!!this.widget.value?.menuOpen));
		this.menuButton?.classList.toggle('on', !!this.widget.value?.filtered);
	}

	/** Other columns, another width: the user's last one for them, else the preferred. Resizing by hand is never undone. */
	private resizeSideBar(from: WorkMapColumns | undefined, to: WorkMapColumns): void {
		const location = this.viewDescriptorService.getViewLocationById(this.id);
		const part = location === ViewContainerLocation.Sidebar ? Parts.SIDEBAR_PART : location === ViewContainerLocation.AuxiliaryBar ? Parts.AUXILIARYBAR_PART : undefined;
		if (!part) {
			return;
		}
		let widths: Partial<Record<WorkMapColumns, number>> = {};
		try {
			widths = JSON.parse(this.storageService.get(WIDTHS_KEY, StorageScope.PROFILE, '{}'));
		} catch {
			// Damaged: the preferred widths
		}
		const size = this.layoutService.getSize(part);
		if (from) {
			widths[from] = size.width;
		}
		this.storageService.store(WIDTHS_KEY, JSON.stringify(widths), StorageScope.PROFILE, StorageTarget.MACHINE);
		const width = Math.min(widths[to] ?? PREFERRED_WIDTHS[to], Math.round(this.layoutService.mainContainerDimension.width * MAX_WINDOW_PART));
		if (from || width > size.width) {
			this.layoutService.setSize(part, { width, height: size.height });
		}
	}
}
