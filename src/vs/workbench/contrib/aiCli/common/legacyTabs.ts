/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/** The extension id of the AI CLI Diff View extension, whose workspace state is read once */
export const LEGACY_EXTENSION_ID = 'tbltb.ai-cli-diff-view';
/** Its key for the Claude UI and OMP tabs of its panel (`{ v: 1, tabs }`) */
const CHAT_TABS_KEY = 'ai-cli-diff-view.chatTabs';
/** Its key for the sub session mailboxes */
const MAIL_KEY = 'ai-cli-diff-view.subSessionMail';
/** Its keys for the pending files' baselines and who wrote them, from before core kept them */
const SNAPSHOTS_KEY = 'ai-cli-diff.snapshots';
const ATTRIBUTION_KEY = 'ai-cli-diff.attribution';

/** A tab of the extension's panel to open again as a core editor */
export type LegacyTab =
	| { readonly kind: 'claude'; readonly id: string; readonly title?: string; readonly userTitle: boolean; readonly resume?: string; readonly fork: boolean; readonly parentId?: string }
	| { readonly kind: 'omp'; readonly title?: string; readonly userTitle: boolean; readonly resume?: string };

export interface ILegacyState {
	readonly tabs: readonly LegacyTab[];
	readonly mail?: Record<string, unknown>;
	/** Pending files' baselines (file path to snapshot), for `IAiCliDiffService.importLegacyState` */
	readonly snapshots?: Record<string, unknown>;
	/** Their attribution, as JSON */
	readonly attribution?: string;
}

const str = (value: unknown) => typeof value === 'string' && value ? value : undefined;

/**
 * What the extension's workspace state (its memento: one JSON object under its id) holds that core
 * takes over: its chat and OMP tabs, parents before their sub sessions, its mailboxes, and the
 * pending files an older version kept itself.
 */
export function readLegacyState(raw: string | undefined): ILegacyState | undefined {
	let state: Record<string, unknown>;
	try {
		state = raw ? JSON.parse(raw) : undefined;
	} catch {
		return undefined;
	}
	if (!state || typeof state !== 'object') {
		return undefined;
	}
	const saved = state[CHAT_TABS_KEY] as { tabs?: unknown } | undefined;
	const tabs: LegacyTab[] = [];
	for (const tab of Array.isArray(saved?.tabs) ? saved.tabs as Record<string, unknown>[] : []) {
		if (!tab || typeof tab !== 'object') {
			continue;
		}
		const userTitle = tab.userTitle === true;
		if (tab.kind === 'claude' && str(tab.id)) {
			const sessionId = str(tab.sessionId);
			const forkOf = str(tab.forkOf);
			tabs.push({ kind: 'claude', id: tab.id as string, title: str(tab.title), userTitle, resume: sessionId ?? forkOf, fork: !sessionId && !!forkOf, parentId: str(tab.parentId) });
		} else if (tab.kind === 'ompv' || tab.kind === 'omp2') {
			// "OMP: <omp's title>" (OMP2 before the renderer was replaced): the part omp gave
			const title = userTitle ? str(tab.title) : str(String(tab.title ?? '').replace(/^OMP2?(?::\s*|$)/, '').trim());
			tabs.push({ kind: 'omp', title, userTitle, resume: str(tab.ompSessionId) });
		}
	}
	// Parents first: a sub session's row nests under a chat that is already open
	const ids = new Set(tabs.map(tab => tab.kind === 'claude' ? tab.id : undefined));
	const parentOf = (tab: LegacyTab) => tab.kind === 'claude' && tab.parentId && ids.has(tab.parentId) ? 1 : 0;
	tabs.sort((a, b) => parentOf(a) - parentOf(b));
	const mail = state[MAIL_KEY];
	const snapshots = state[SNAPSHOTS_KEY];
	const attribution = state[ATTRIBUTION_KEY];
	return {
		tabs,
		mail: mail && typeof mail === 'object' ? mail as Record<string, unknown> : undefined,
		snapshots: snapshots && typeof snapshots === 'object' && !Array.isArray(snapshots) ? snapshots as Record<string, unknown> : undefined,
		attribution: attribution && typeof attribution === 'object' ? JSON.stringify(attribution) : undefined,
	};
}
