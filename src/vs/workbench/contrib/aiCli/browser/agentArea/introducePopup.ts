/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../base/browser/dom.js';
import { Emitter } from '../../../../../base/common/event.js';
import { Disposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { FileAccess } from '../../../../../base/common/network.js';
import { localize } from '../../../../../nls.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { IStorageService } from '../../../../../platform/storage/common/storage.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { IAgentPopupContent, IAiCliAgentPopups } from './agentPopups.js';
import { AgentSettings } from './agentSettings.js';
import { closeButton } from './popupParts.js';

const SLIDES_DIR = 'vs/workbench/contrib/aiCli/browser/agentArea/media/introduce';

/** The slides and their captions (the extension's `introSlides`) */
export const INTRODUCE_SLIDES: readonly { readonly image: string; readonly caption: string }[] = [
	{ image: 'sidebar-inline-diff.png', caption: localize('aiCli.intro.1', "Welcome to AI CLI Diff — every AI edit becomes a diff you accept or reject block by block.") },
	{ image: 'sidebar-pending-files.png', caption: localize('aiCli.intro.2', "See every changed file in its real folder structure, with +/- line counts.") },
	{ image: 'agent-mode.png', caption: localize('aiCli.intro.3', "Agent mode: the terminal takes the editor area, with changed files beside it.") },
	{ image: 'agent-aggregate-diff.png', caption: localize('aiCli.intro.4', "Review all changes on one page, and accept or reject whole files.") },
	{ image: 'agent-file-diff.png', caption: localize('aiCli.intro.5', "Click a file in the tree to jump straight to its changes.") },
	{ image: 'agent-preview-csv.png', caption: localize('aiCli.intro.6', "Preview CSV, Markdown, images and code without leaving the terminal.") },
	{ image: 'agent-preview-mermaid.png', caption: localize('aiCli.intro.7', "Mermaid diagrams render right in the panel.") },
	{ image: 'sidebar-settings.png', caption: localize('aiCli.intro.8', "Choose which files are tracked and customize the terminal from Settings.") },
];

/**
 * Introduce (the extension's overlay): a 520px card over the editor area, a slide and its caption,
 * Prev / Next and the counter. Closing it counts the slides as seen.
 */
export class IntroducePopup extends Disposable implements IAgentPopupContent {
	readonly placement = 'modal';
	readonly element: HTMLElement;
	private readonly card: HTMLElement;
	private readonly image: HTMLImageElement;
	private readonly caption: HTMLElement;
	private readonly counter: HTMLElement;
	private readonly prev: HTMLButtonElement;
	private readonly next: HTMLButtonElement;
	private index = 0;

	private readonly _onDidRequestClose = this._register(new Emitter<void>());
	readonly onDidRequestClose = this._onDidRequestClose.event;

	constructor(
		@IStorageService storageService: IStorageService,
		@IConfigurationService configurationService: IConfigurationService,
	) {
		super();
		this.element = dom.$('.aicli-introduce');
		const title = localize('aiCli.intro.title', "Introduction");
		this.card = dom.append(this.element, dom.$('.intro-card', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title, tabindex: -1 }));
		this.image = dom.$<HTMLImageElement>('img.intro-img', { alt: '' });
		this.caption = dom.$('p.intro-caption', { 'aria-live': 'polite' });
		this.counter = dom.$('span.intro-counter');
		this.prev = dom.$<HTMLButtonElement>('button.btn.btn-secondary', { type: 'button' }, localize('aiCli.intro.prev', "Prev"));
		this.next = dom.$<HTMLButtonElement>('button.btn.btn-primary', { type: 'button' }, localize('aiCli.intro.next', "Next"));
		this.card.append(
			dom.$('.aicli-popup-head', undefined, dom.$('h2', undefined, title), closeButton(() => this._onDidRequestClose.fire())),
			dom.$('.intro-body', undefined, this.image, this.caption),
			dom.$('.intro-footer', undefined, this.counter, dom.$('.intro-nav', undefined, this.prev, this.next)));
		this._register(dom.addDisposableListener(this.prev, dom.EventType.CLICK, () => this.go(this.index - 1)));
		this._register(dom.addDisposableListener(this.next, dom.EventType.CLICK, () => this.index === INTRODUCE_SLIDES.length - 1 ? this._onDidRequestClose.fire() : this.go(this.index + 1)));
		this._register(dom.addDisposableListener(this.card, dom.EventType.KEY_DOWN, (e: KeyboardEvent) => {
			if (e.key === 'ArrowLeft') {
				this.go(this.index - 1);
			} else if (e.key === 'ArrowRight') {
				this.go(this.index + 1);
			}
		}));
		// Seen once shown and closed, however it closes
		this._register(toDisposable(() => new AgentSettings(storageService, configurationService).setIntroduceSeen()));
		this.go(0);
	}

	get slide(): number {
		return this.index;
	}

	go(index: number): void {
		this.index = Math.max(0, Math.min(INTRODUCE_SLIDES.length - 1, index));
		const slide = INTRODUCE_SLIDES[this.index];
		this.image.src = FileAccess.asBrowserUri(`${SLIDES_DIR}/${slide.image}`).toString(true);
		this.caption.textContent = slide.caption;
		this.counter.textContent = `${this.index + 1} / ${INTRODUCE_SLIDES.length}`;
		this.prev.disabled = this.index === 0;
		this.next.textContent = this.index === INTRODUCE_SLIDES.length - 1 ? localize('aiCli.intro.done', "Done") : localize('aiCli.intro.next', "Next");
	}

	focus(): void {
		this.next.focus();
	}
}

/** The slides open by themselves once, at the first start of a profile */
export class AiCliIntroduceStartup implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.introduceStartup';

	constructor(
		@IStorageService storageService: IStorageService,
		@IConfigurationService configurationService: IConfigurationService,
		@IAiCliAgentPopups popups: IAiCliAgentPopups,
	) {
		if (!new AgentSettings(storageService, configurationService).introduceSeen()) {
			popups.show('introduce');
		}
	}
}
