/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { IAgentCliLocation } from './agentClis.js';
import { Event } from '../../../base/common/event.js';
import { IProcessEnvironment } from '../../../base/common/platform.js';
import { LogLevel } from '../../log/common/log.js';
import { IAiCliRendererRequest, IAiCliRendererResponse } from './rendererRequests.js';
import { IAiCliOmpEvent, IAiCliOmpStart, IAiCliOmpUp } from './omp.js';
import { IAiCliFontInstallResult, IAiCliInstallableFont } from './fonts.js';
import { IWorkMapOfFolder } from './workMap.js';

/** Module the AI CLI host process runs (a utility process per window). */
export const AI_CLI_HOST_MODULE = 'vs/platform/aiCli/node/aiCliHostMain';

/** IPC channel the host serves `IAiCliHost` on. */
export const AI_CLI_HOST_CHANNEL = 'aiCliHost';

/** Renderer command the host calls to measure its round trip to the window (`measureRendererRoundTrip`) */
export const AI_CLI_RENDERER_PING = '_aiCli.ping';

export interface IAiCliHostLogMessage {
	readonly level: LogLevel;
	readonly message: string;
}

export interface IAiCliHostPong {
	readonly pid: number;
	/** PATH the host runs CLIs (claude, omp, git) with: the user's shell PATH once `setEnvironment` ran. */
	readonly path: string | undefined;
}

/** Where the Claude Code CLI was found: the setting, PATH, a well-known install location, or the SDK's own binary. */
export interface IClaudeCliLocation {
	readonly path: string;
	readonly source: 'setting' | 'path' | 'known-location' | 'bundled';
}

/** A pending file a commit changed: its content at that commit, null when the commit deleted it. */
export interface IAiCliCommittedFile {
	readonly path: string;
	readonly content: string | null;
}

/** What `git status` says of a repository (and those nested in it): see `IAiCliHost.gitStatus`. */
export interface IAiCliGitStatus {
	/** The repository's top folder */
	readonly root: string;
	/** Files whose working tree content differs from the index: modified, untracked (absolute paths) */
	readonly changed: readonly string[];
	/** Tracked files missing from the working tree (absolute paths) */
	readonly deleted: readonly string[];
}

/**
 * The AI CLI host: a Node process for what needs Node (spawning CLIs, git, `~/.claude`, `/proc`).
 * Every method must be callable over IPC (`ProxyChannel`): arguments and results are plain data.
 */
/** A protocol message for a Claude chat (`tabId`), or for every chat when `tabId` is undefined. */
export interface IAiCliClaudeUiMessage {
	readonly tabId: string | undefined;
	readonly payload: unknown;
}

/** A chat asks the window for a tab: open a new chat (`/fork`, "new conversation"), rename or focus one. */
export interface IAiCliClaudeUiTabRequest {
	/** `load`: gets a chat running that was restored but not shown yet */
	readonly kind: 'new' | 'rename' | 'focus' | 'load';
	/** `new`: the chat that asked; else: the chat to change */
	readonly tabId: string;
	readonly title?: string;
	/** `new`: first message of the new chat */
	readonly initialPrompt?: string;
	/** `new`: the new chat opens a copy of this conversation */
	readonly forkOf?: string;
	/** `new`: the id to give the new chat (a sub session, which the backend already tracks) */
	readonly newTabId?: string;
	/** `new`: the chat this one is a sub session of (opened in the background) */
	readonly parentId?: string;
}

/** Window state the Claude chat backend reads, sent by the renderer when it changes. */
export interface IAiCliClaudeUiState {
	readonly workspaceFolders: readonly { readonly name: string; readonly path: string; readonly index: number }[];
	/** Values of the settings in `CLAUDE_UI_SETTINGS`. */
	readonly settings: Readonly<Record<string, unknown>>;
}

/** Settings the renderer sends with `IAiCliClaudeUiState`. */
export const CLAUDE_UI_SETTINGS: readonly string[] = [
	'aiCli.claude.cliPath',
	'aiCli.claude.allowBypassPermissions',
	'aiCli.claude.closeIdleAfterMinutes',
	'aiCli.claude.verboseLog',
	'aiCli.workMap.enabled',
	'search.exclude',
	'files.exclude',
	'search.useIgnoreFiles',
	'search.useGlobalIgnoreFiles',
	'search.useParentIgnoreFiles',
];

/** Unread messages sub sessions left for their parent chats, by the parent's conversation id. */
export type IClaudeSubSessionMail = Record<string, readonly { readonly from: string; readonly text: string; readonly at: number; readonly noted?: boolean; readonly pending?: string }[]>;

/** A `claude` CLI running in one of the window's terminals (see `setClaudeProcessRoots`). */
export interface IClaudeProcessSession {
	readonly pid: number;
	readonly sessionId: string;
	readonly cwd: string;
	/** As Claude Code registers it: 'busy', 'idle', 'waiting', 'blocked' */
	readonly status?: string;
	readonly name?: string;
	/** The terminal shell it runs under; undefined for a CLI outside the window (in one of its folders) */
	readonly rootPid?: number;
}

/** A scan of the `claude` CLIs: those running now, and the transcript lines they wrote since the last scan. */
export interface IClaudeProcessUpdate {
	readonly sessions: readonly IClaudeProcessSession[];
	readonly entries: readonly { readonly sessionId: string; readonly entries: readonly unknown[] }[];
}

/** A protocol message of a chat: `in` from the chat, `out` to it. */
export interface IAiCliClaudeUiTabActivity {
	readonly tabId: string;
	readonly dir: 'in' | 'out';
	readonly message: unknown;
}

export interface IAiCliHost {
	/** Log lines of the host, written by the renderer to the "AI CLI Host" output. */
	readonly onLog: Event<IAiCliHostLogMessage>;

	/**
	 * Calls from the host to the renderer: the renderer runs the `_aiCli.*` command `method` with
	 * `args` and answers with `respondToRenderer`.
	 */
	readonly onRendererRequest: Event<IAiCliRendererRequest>;

	respondToRenderer(response: IAiCliRendererResponse): Promise<void>;

	/** Average ms of `count` host → renderer → host round trips (Task 7.4 budget: < 20 ms). */
	measureRendererRoundTrip(count: number): Promise<number>;

	/**
	 * The environment to run CLIs with: the user's resolved shell environment, so `claude`, `omp`
	 * and `git` are found on PATH also when the app starts from a GUI launcher.
	 */
	setEnvironment(env: IProcessEnvironment): Promise<void>;

	ping(): Promise<IAiCliHostPong>;

	/**
	 * The files of `only` (absolute paths) that commit `sha` changed, in the repository holding
	 * `folder`, with their content at that commit. Rejects when git fails.
	 */
	readCommit(folder: string, sha: string, only: readonly string[]): Promise<IAiCliCommittedFile[]>;

	/**
	 * The files of the repository holding `folder` (and those nested in it) whose working tree
	 * differs from the index; undefined when it is not a git repository or git fails.
	 */
	gitStatus(folder: string): Promise<IAiCliGitStatus | undefined>;

	/**
	 * Each file's content in the index of its repository as git checks it out (absolute paths);
	 * null for a file not in an index.
	 */
	readGitIndex(files: readonly string[]): Promise<(string | null)[]>;

	/** The Claude Code CLI to run; `configured` is the `aiCli.claude.cliPath` setting. */
	locateClaudeCli(configured: string): Promise<IClaudeCliLocation | undefined>;

	/** The CLIs of `AGENT_CLIS` found on the PATH of the environment set by `setEnvironment`. */
	findAgentClis(): Promise<IAgentCliLocation[]>;

	/** Messages from the Claude chat backend to the chats. */
	readonly onClaudeUiMessage: Event<IAiCliClaudeUiMessage>;
	readonly onClaudeUiTabRequest: Event<IAiCliClaudeUiTabRequest>;
	/**
	 * The title of a chat's conversation: the one its transcript has (the CLI's `ai-title`, a
	 * `/rename`), else one Haiku gives from its first prompt, as the TUI does (written to the
	 * transcript). Undefined for a sub session, when nothing was typed yet, or no CLI was found.
	 * `configuredCli`: the `aiCli.claude.cliPath` setting.
	 */
	nameClaudeChat(tabId: string, configuredCli: string): Promise<string | undefined>;

	/**
	 * The CLI's `/recap` of a conversation (a chat's, or a `sessionId` of a CLI in a terminal), on a
	 * fork that leaves it untouched. Undefined when its transcript is unknown or no CLI was found.
	 */
	recapClaude(target: { readonly tabId?: string; readonly sessionId?: string }, configuredCli: string): Promise<string | undefined>;

	/**
	 * Sends `body` into the chat `toTabId` as a `<tab-result>` block (queued by the CLI while a turn
	 * runs): the result of another session, sent or waited for from the Sessions view.
	 */
	sendClaudeTabResult(toTabId: string, fromTitle: string, reason: 'send' | 'watch', body: string): Promise<void>;

	/** The sub sessions' mailboxes changed: all of them (the window keeps them for the next start) */
	readonly onClaudeSubSessionMail: Event<IClaudeSubSessionMail>;
	/** Mailboxes the window kept, added to the ones the host has */
	restoreClaudeSubSessionMail(mail: IClaudeSubSessionMail): Promise<void>;

	/**
	 * The shell pids of the window's terminals and its folders: the `claude` CLIs under those shells,
	 * or running elsewhere in those folders, are reported; not those under `excluded` processes.
	 */
	setClaudeProcessRoots(pids: readonly number[], folders?: readonly string[], excluded?: readonly number[]): Promise<void>;
	readonly onClaudeProcessUpdate: Event<IClaudeProcessUpdate>;

	/**
	 * Removes the Notification/Stop sound hooks the AI CLI Diff View extension wrote to Claude's
	 * settings.json (Windows); whether there were some
	 */
	removeLegacySoundHooks(): Promise<boolean>;

	/** Files copied in the OS file manager (absolute paths); empty when there are none */
	readClipboardFiles(): Promise<string[]>;

	/** Starts the omp of an OMP tab (an open one sends its document again) */
	startOmp(options: IAiCliOmpStart): Promise<void>;
	/** A message of an OMP tab's page */
	sendOmpMessage(id: string, message: IAiCliOmpUp): Promise<void>;
	/** Stops the omp of an OMP tab */
	closeOmp(id: string): Promise<void>;
	/** The window's theme changed (omp asks the terminal's colours) */
	setOmpDark(dark: boolean): Promise<void>;
	readonly onOmpEvent: Event<IAiCliOmpEvent>;

	/** What the chats do: their protocol messages, only those and what of them the sessions list reads (see `sessionActivity`). */
	readonly onClaudeUiTabActivity: Event<IAiCliClaudeUiTabActivity>;
	setClaudeUiState(state: IAiCliClaudeUiState): Promise<void>;
	/** A message from the chat `tabId` to the backend. */
	sendClaudeUiMessage(tabId: string, message: unknown): Promise<void>;
	/** The chat `tabId` closed: its running sessions stop. */
	releaseClaudeUiTab(tabId: string): Promise<void>;
	/** What the window knows of a chat (a restored one's title and parent). */
	updateClaudeUiTab(tabId: string, info: { readonly title?: string; readonly parentId?: string }): Promise<void>;

	/** Downloads and installs a font for the current user (Settings popover); progress in `onFontInstallProgress` */
	installFont(font: IAiCliInstallableFont): Promise<IAiCliFontInstallResult>;
	readonly onFontInstallProgress: Event<string>;

	/** The work map of the project `folder` belongs to, with its conversations and those of `sessionIds`; follows that map from then on */
	readWorkMap(folder: string, sessionIds: readonly string[]): Promise<IWorkMapOfFolder>;
	/** The map read last changed, whichever window's agent wrote it (coalesced) */
	readonly onDidChangeWorkMap: Event<void>;
}
