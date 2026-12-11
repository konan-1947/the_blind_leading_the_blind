/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { IWorkbenchContribution } from '../../../../common/contributions.js';
import { ITerminalInstance } from '../../../terminal/browser/terminal.js';
import { ITerminalEditorLabelClassProvider, TerminalEditorInput } from '../../../terminal/browser/terminalEditorInput.js';
import { IAiCliSessionsService } from '../sessions/aiCliCoreSessions.js';
import { terminalSessionKey } from '../sessions/claudeTerminals.js';
import { ISessionRow, SessionRowState } from '../sessions/sessionMonitor.js';

/** Class of a tab label that shows a session status dot (agentArea.css) */
export const TAB_STATUS_CLASS = 'aicli-tab-status';

/**
 * The label classes of a tab whose session is in `state` (none without a session): a 6px dot
 * before the title, colored by state, pulsing while it works or waits for the user. For the
 * `getLabelExtraClasses()` of any editor input that shows a session.
 */
export function tabStatusClasses(state: SessionRowState | undefined): string[] {
	// The same names as the Claude UI / OMP tabs (claudeUi/chatTabStatus.ts)
	return state ? [TAB_STATUS_CLASS, `${TAB_STATUS_CLASS}-${state}`] : [];
}

/** The state of each session by its key, and by its tab id when it has one */
export function sessionStates(rows: readonly Pick<ISessionRow, 'key' | 'tabId' | 'state'>[]): Map<string, SessionRowState> {
	const states = new Map<string, SessionRowState>();
	for (const row of rows) {
		states.set(row.key, row.state);
		if (row.tabId !== undefined) {
			states.set(row.tabId, row.state);
		}
	}
	return states;
}

function sameStates(a: ReadonlyMap<string, SessionRowState>, b: ReadonlyMap<string, SessionRowState>): boolean {
	if (a.size !== b.size) {
		return false;
	}
	for (const [key, state] of a) {
		if (b.get(key) !== state) {
			return false;
		}
	}
	return true;
}

export const IAiCliTabStatus = createDecorator<IAiCliTabStatus>('aiCliTabStatus');

/** The session state shown on the tabs of the agent area. */
export interface IAiCliTabStatus {
	readonly _serviceBrand: undefined;
	/** Some state changed */
	readonly onDidChange: Event<void>;
	/** The state of the session with this key (or tab id); undefined when there is none */
	stateOf(key: string): SessionRowState | undefined;
}

/** Terminal editors' labels, through the fork's `TerminalEditorInput.extraLabelClassProvider` */
class TerminalTabStatusClasses implements ITerminalEditorLabelClassProvider {
	private readonly _onDidChange = new Emitter<void>();
	readonly onDidChange = this._onDidChange.event;
	stateOf: ((key: string) => SessionRowState | undefined) | undefined;

	getClasses(instance: ITerminalInstance): readonly string[] {
		return tabStatusClasses(this.stateOf?.(terminalSessionKey(instance)));
	}

	changed(): void {
		this._onDidChange.fire();
	}
}

const terminalTabStatus = new TerminalTabStatusClasses();

/** Terminal editors draw their tab labels again (their names and icons in the agent area changed, tabStrip.ts) */
export function refreshTerminalTabLabels(): void {
	terminalTabStatus.changed();
}

/** Lets terminal editors show the status of the session in them. Called before the editors restore. */
export function registerTerminalTabStatus(): void {
	TerminalEditorInput.extraLabelClassProvider = terminalTabStatus;
}

export class AiCliTabStatus extends Disposable implements IAiCliTabStatus {
	declare readonly _serviceBrand: undefined;

	private readonly _onDidChange = this._register(new Emitter<void>());
	readonly onDidChange = this._onDidChange.event;
	private states = new Map<string, SessionRowState>();

	constructor(
		@IAiCliSessionsService private readonly sessionsService: IAiCliSessionsService,
	) {
		super();
		this._register(sessionsService.onDidChange(() => this.update()));
		terminalTabStatus.stateOf = key => this.stateOf(key);
		this._register(toDisposable(() => terminalTabStatus.stateOf = undefined));
		this.update();
	}

	stateOf(key: string): SessionRowState | undefined {
		return this.states.get(key);
	}

	private update(): void {
		const states = sessionStates(this.sessionsService.rows());
		if (sameStates(states, this.states)) {
			return;
		}
		this.states = states;
		this._onDidChange.fire();
		terminalTabStatus.changed();
	}
}

/** Starts the tab status with the window */
export class AiCliTabStatusContribution implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.aiCli.tabStatus';

	constructor(@IAiCliTabStatus _tabStatus: IAiCliTabStatus) { }
}
