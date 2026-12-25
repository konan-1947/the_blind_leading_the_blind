/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../base/browser/dom.js';
import { Emitter } from '../../../../../base/common/event.js';
import { Disposable } from '../../../../../base/common/lifecycle.js';
import { localize } from '../../../../../nls.js';
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
import { IPageSessionRow } from '../../common/sessionRows.js';
import { IAgentPopupContent } from './agentPopups.js';
import { SessionCards } from './sessionCards.js';

/**
 * The Sessions menu (the extension's `sessionsMenu.js` + `sessionRowsHtml.ts`): a card per session
 * (sessionCards.ts) in tab order, sub sessions under their parent. Live while open.
 */
export class SessionsPopup extends Disposable implements IAgentPopupContent {
	readonly placement = 'anchor';
	readonly element: HTMLElement;
	private readonly list: HTMLElement;
	private readonly cards: SessionCards;

	private readonly _onDidRequestClose = this._register(new Emitter<void>());
	readonly onDidRequestClose = this._onDidRequestClose.event;

	constructor(@IInstantiationService instantiationService: IInstantiationService) {
		super();
		this.element = dom.$('.aicli-sessions-menu.show-file-icons', { role: 'menu', 'aria-label': localize('aiCli.sessions.menu', "Sessions") });
		this.list = dom.append(this.element, dom.$('.ss-list'));
		this.cards = this._register(instantiationService.createInstance(SessionCards, this.list, { role: 'menuitem', draw: rows => this.draw(rows) }));
		this._register(this.cards.onDidOpen(() => this._onDidRequestClose.fire()));
		this.cards.start();
	}

	focus(): void {
		// eslint-disable-next-line no-restricted-syntax
		(this.list.querySelector<HTMLElement>('.ss-row[data-focus-tab]') ?? this.element).focus();
		this.cards.drawLinks();
	}

	/** The anchored menu stays open when the window loses focus to the card's (native) context menu */
	keepOpenOnBlur(): boolean {
		return this.cards.menuShown;
	}

	private draw(rows: readonly IPageSessionRow[]): void {
		const focused = this.cards.focusedCard();
		const scrollTop = this.element.scrollTop;
		const needs = rows.filter(row => row.state === 'needs').length;
		const head = dom.$('.ss-head', undefined,
			dom.$('span', undefined, localize('aiCli.sessions.title', "Sessions")),
			dom.$('span.ss-head-count', undefined, String(rows.length)));
		if (needs) {
			head.append(dom.$('span.ss-head-note', undefined, needs === 1 ? localize('aiCli.sessions.oneNeeds', "1 needs you") : localize('aiCli.sessions.manyNeed', "{0} need you", needs)));
		}
		if (rows.length === 0) {
			dom.reset(this.list, head, dom.$('.ss-note', undefined, localize('aiCli.sessions.none', "No agent sessions yet. Open Claude UI, OMP or run claude in a terminal tab.")));
			return;
		}
		dom.reset(this.list, head, ...rows.map((row, i) => this.cards.card(row, { child: childOf(rows, i) })));
		this.element.scrollTop = scrollTop;
		if (focused) {
			this.cards.focusCard(focused);
		}
	}
}

/** Whether the row is drawn as a sub session of the one above, and as its last one */
export function childOf(rows: readonly IPageSessionRow[], index: number): 'child' | 'last' | undefined {
	const parent = rows[index].parentKey;
	return !parent ? undefined : rows[index + 1]?.parentKey === parent ? 'child' : 'last';
}
