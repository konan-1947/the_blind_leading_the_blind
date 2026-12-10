/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

// OMP tabs: the omp TUI in the AI CLI host speaking the Tern Surface Protocol (node/omp/tspEngine.ts),
// its document drawn by the chat app's `omp` page (ai-cli-ui/src/omp/) in a window editor.

export interface TspNode { k: string; p: Record<string, unknown>; c: string[]; parent: string | null }

/** Whole document, sent to a newly attached webview. */
export interface TspSnapshot {
	sf: string | null;
	nodes: Record<string, TspNode>;
	focus: string | null;
	blobs: Record<string, { mime: string; data: string }>;
}

/** What the webview of this tab hears. */
export type TspMessage =
	| { t: 'reset'; snap: TspSnapshot }
	| { t: 'ops'; ops: unknown[][] }
	| { t: 'blob'; id: string; mime: string; data: string };

/** What an OMP tab is doing (TspEngine.onActivity). */
export type OmpActivity =
	| { kind: 'user' }
	| { kind: 'turnEnd'; text: string }
	| { kind: 'tool'; text: string }
	| { kind: 'ask'; text: string | undefined };

/** What a tab's page is sent: a TSP message, or omp exited */
export type OmpDown = TspMessage | { t: 'exit'; code: number };

/** Starting the omp of a tab */
export interface IAiCliOmpStart {
	/** The editor's id */
	readonly id: string;
	readonly cwd: string;
	readonly cols: number;
	readonly rows: number;
	/** omp session to reopen (`omp --resume`) */
	readonly resume?: string;
	/** The window's theme is dark */
	readonly dark: boolean;
	/** `aiCli.omp.cliPath`; else omp on PATH or in a usual install folder */
	readonly cliPath?: string;
}

/** Messages of a tab's page the host handles (ai-cli-ui/src/omp/bridge.ts) */
export type IAiCliOmpUp =
	| { readonly type: 'input'; readonly data: string }
	| { readonly type: 'tspEvent'; readonly event: Record<string, unknown> }
	| { readonly type: 'resize'; readonly cols: number; readonly rows: number }
	| { readonly type: 'image'; readonly mime: string; readonly data: string }
	| { readonly type: 'file'; readonly name: string; readonly data: string }
	| { readonly type: 'dropFiles'; readonly paths: readonly string[] }
	| { readonly type: 'pasteClipboard' }
	| { readonly type: 'restart' };

/** What a tab's omp did */
export type IAiCliOmpEvent = { readonly id: string } & (
	| { readonly kind: 'tsp'; readonly msg: OmpDown }
	| { readonly kind: 'title'; readonly title: string }
	/** idle / working / done (OSC 7501) */
	| { readonly kind: 'state'; readonly state: string }
	| { readonly kind: 'activity'; readonly activity: OmpActivity }
	/** The omp session it is in (found, or changed by /resume, /new) */
	| { readonly kind: 'session'; readonly sessionId: string }
	| { readonly kind: 'error'; readonly message: string }
);
