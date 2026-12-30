/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * ClaudeSessionService - loading and management of session history
 *
 * Responsibilities:
 * 1. Load session history from the ~/.claude/projects/ directory
 * 2. Parse .jsonl files (one JSON object per line)
 * 3. Organize session messages and generate summaries
 * 4. Support session list queries and message retrieval
 *
 * Dependencies:
 * - ILogService: logging service
 */

import * as fs from 'fs/promises';
import * as path from '../../../../../../base/common/path.js';
import * as os from 'os';
import { createDecorator } from '../../../../../instantiation/common/instantiation.js';
import { ILogService } from '../logService.js';
import type { SessionSettings } from '../../shared/messages.js';
import { sweepProject } from './resumeVisibility.js';
import { readTranscript, withoutToolImages } from './transcriptReader.js';

export const IClaudeSessionService = createDecorator<IClaudeSessionService>('claudeUi.claudeSessionService');

// ============================================================================
// Type definitions
// ============================================================================

/**
 * Session message type
 */
interface SessionMessage {
	uuid: string;
	sessionId: string;
	parentUuid?: string;
	/** Set on a compact_boundary: the last message before compaction (parentUuid is null there) */
	logicalParentUuid?: string;
	timestamp: string;
	type: 'user' | 'assistant' | 'attachment' | 'system' | 'summary' | 'ai-title' | 'custom-title';
	message?: any;
	isMeta?: boolean;
	/** Who produced a user message: `human`, `task-notification`, `peer`, ... */
	origin?: { kind?: string };
	/** The synthetic summary message written right after a compact_boundary */
	isCompactSummary?: boolean;
	subtype?: string;
	compactMetadata?: { trigger?: string; preTokens?: number; postTokens?: number };
	isSidechain?: boolean;
	leafUuid?: string;
	summary?: string;
	aiTitle?: string;
	customTitle?: string;
	toolUseResult?: any;
	gitBranch?: string;
	cwd?: string;

}

/**
 * Session info
 */
export interface SessionInfo {
	id: string;
	lastModified: number;
	messageCount: number;
	summary: string;
	isSidechain?: boolean;
	worktree?: string;
	isCurrentWorkspace: boolean;
}

/** Sessions of the transcripts read; hasMore: older transcript files were left unread */
export interface SessionList {
	sessions: SessionInfo[];
	hasMore: boolean;
}

/** A session as the chat page gets it */
export interface SessionContent {
	messages: any[];
	settings: SessionSettings;
}

/**
 * Session service interface
 */
export interface IClaudeSessionService {
	readonly _serviceBrand: undefined;

	/**
	 * List all sessions for a working directory
	 */
	listSessions(cwd: string, limit?: number): Promise<SessionList>;

	/**
	 * All messages of a session, and the model / effort / permission mode it last ran with
	 */
	getSession(sessionId: string, cwd: string): Promise<SessionContent>;

	/**
	 * Transcript entry just before a user message (its parentUuid): where a
	 * rewind resumes the conversation. null = it was the first entry.
	 */
	getRewindPoint(sessionId: string, userMessageId: string, cwd: string): Promise<{ found: boolean; parentUuid: string | null }>;
}

// ============================================================================
// Path helpers
// ============================================================================

/**
 * Get the Claude config directory
 */
function getConfigDir(): string {
	return process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude');
}

/**
 * Get the projects history directory
 */
function getProjectsDir(): string {
	return path.join(getConfigDir(), 'projects');
}

/**
 * Get the history directory of a specific project
 */
function getProjectHistoryDir(cwd: string): string {
	return path.join(getProjectsDir(), cwd.replace(/[^a-zA-Z0-9]/g, '-'));
}

/**
 * UUID regular expression
 */
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Validate a UUID
 */
function validateSessionId(id: string): string | null {
	return typeof id !== 'string' ? null : UUID_REGEX.test(id) ? id : null;
}

/**
 * Convert the message format (for returning to the frontend)
 */
function convertMessage(msg: SessionMessage): any | undefined {
	if (msg.isMeta || isTaskNotification(msg)) {
		return undefined;
	}

	// Epoch ms of the original message, so a reloaded turn shows its real
	// duration and age instead of the moment it was loaded.
	const parsed = Date.parse(msg.timestamp);
	const timestamp = Number.isNaN(parsed) ? undefined : parsed;

	if (msg.type === 'user') {
		return {
			type: 'user',
			message: msg.message,
			session_id: msg.uuid,
			// Transcript id of the message: what rewind (code and conversation) points at
			uuid: msg.uuid,
			parent_tool_use_id: null,
			toolUseResult: msg.toolUseResult,
			// Same flag the live stream sets on the summary (isSynthetic): not shown
			...(msg.isCompactSummary ? { isCompactSummary: true } : {}),
			timestamp
		};
	}

	// Shaped like the live SDK message, so history shows the same marker
	if (msg.type === 'system' && msg.subtype === 'compact_boundary') {
		return {
			type: 'system',
			subtype: 'compact_boundary',
			compact_metadata: {
				trigger: msg.compactMetadata?.trigger,
				pre_tokens: msg.compactMetadata?.preTokens,
				post_tokens: msg.compactMetadata?.postTokens
			},
			timestamp
		};
	}

	if (msg.type === 'assistant') {
		return {
			type: 'assistant',
			message: msg.message,
			session_id: msg.uuid,
			parent_tool_use_id: null,
			uuid: msg.message?.id,
			timestamp
		};
	}

	// A hook's error or message (the CLI stores these as attachments), shaped
	// like the live `system/hook_response` so both render the same line. A
	// blocking PreToolUse hook leaves no attachment: its error is the tool result.
	if (msg.type === 'attachment') {
		const queued = queuedPrompt((msg as any).attachment);
		if (queued !== undefined) {
			return {
				type: 'user',
				message: { role: 'user', content: queued },
				session_id: msg.uuid,
				parent_tool_use_id: null,
				// Shown inside the turn it was folded into, as live
				midTurn: true,
				timestamp
			};
		}
		const hook = hookAttachment((msg as any).attachment);
		return hook ? { ...hook, timestamp } : undefined;
	}

	// Output of a local slash command (/usage, /model…). Live it arrives as a
	// `<synthetic>` assistant text, so history gets the same shape.
	if (msg.type === 'system' && msg.subtype === 'local_command') {
		const content = (msg as any).content;
		const text = typeof content === 'string'
			? content.replace(/<\/?local-command-(?:stdout|stderr)>/g, '').trim()
			: '';
		if (!text) {
			return undefined;
		}
		return {
			type: 'assistant',
			message: { role: 'assistant', model: '<synthetic>', content: [{ type: 'text', text }] },
			session_id: msg.uuid,
			parent_tool_use_id: null,
			uuid: msg.uuid,
			timestamp
		};
	}

	if (msg.type === 'system') {
		return undefined;
	}

	return undefined;
}

/**
 * The `<task-notification>` the CLI writes into the transcript as a user
 * message when a background task/subagent finishes. Live it arrives as
 * `system/task_notification` (LiveActivity) and is never shown as a prompt,
 * so a reloaded session drops it too. Not flagged isMeta, hence this check.
 */
function isTaskNotification(msg: SessionMessage): boolean {
	if (msg.type !== 'user') {
		return false;
	}
	if (msg.origin?.kind === 'task-notification') {
		return true;
	}
	const content = msg.message?.content;
	return typeof content === 'string' && content.trimStart().startsWith('<task-notification>');
}

/**
 * Text injected by the CLI rather than typed by the user (slash-command echo,
 * local command output, caveats, system reminders). Never usable as a title.
 */
const SYNTHETIC_PROMPT_REGEX =
	/^\s*(<command-name>|<command-message>|<command-args>|<local-command-|<bash-|<system-reminder>|<task-notification>|<ide_|Caveat: The messages below were generated)/;

/**
 * Extract the user-typed text of a message, or "" when there is none
 */
function extractUserText(msg: SessionMessage): string {
	const content = msg.message?.content;
	let text = '';

	if (typeof content === 'string') {
		text = content;
	} else if (Array.isArray(content)) {
		// Last text item (earlier ones are usually injected context)
		const textItems = content.filter((item: any) => item.type === 'text' && item.text);
		text = textItems.length > 0 ? textItems[textItems.length - 1].text : '';
	}

	return SYNTHETIC_PROMPT_REGEX.test(text) ? '' : text.trim();
}

/** The first real user prompt as a list row's title */
function summaryOf(prompt: string): string {
	// Strip newlines and truncate
	const text = prompt.replace(/\s*\n\s*/g, ' ');
	return text.length > 45 ? text.slice(0, 45) + '...' : text;
}

// ============================================================================
// ClaudeSessionService implementation
// ============================================================================

/** A transcript entry of a conversation: what links it to the others, and what the page gets of it */
interface TranscriptNode {
	readonly uuid: string;
	readonly parent: string | undefined;
	readonly time: number;
	readonly shown: any | undefined;
}

/**
 * Transcript files of a project, newest first. Only stats them: reading is
 * what costs (a project can hold GBs of transcripts).
 */
async function listTranscriptFiles(cwd: string): Promise<string[]> {
	const projectDir = getProjectHistoryDir(cwd);

	let files: string[];
	try {
		files = await fs.readdir(projectDir);
	} catch {
		return [];
	}

	const fileStats = await Promise.all(
		files
			.filter(file => file.endsWith('.jsonl'))
			.map(async file => {
				const filePath = path.join(projectDir, file);
				try {
					return { name: filePath, stat: await fs.stat(filePath) };
				} catch {
					return undefined;
				}
			})
	);

	return fileStats
		.filter((file): file is NonNullable<typeof file> => !!file && file.stat.isFile())
		.sort((a, b) => b.stat.mtime.getTime() - a.stat.mtime.getTime())
		.map(file => file.name);
}

const MESSAGE_TYPES = new Set(['user', 'assistant', 'attachment', 'system']);

/** Adds the messages of a transcript to `nodes`; answers the uuid of its newest one, and its settings */
async function loadTranscript(file: string, nodes: Map<string, TranscriptNode>): Promise<{ newest?: string; settings: SessionSettings }> {
	const settings: SessionSettings = {};
	let newest: TranscriptNode | undefined;
	await readTranscript(file, (entry: SessionMessage) => {
		noteSettings(settings, entry);
		if (!MESSAGE_TYPES.has(entry.type) || typeof entry.uuid !== 'string') {
			return;
		}
		// Converted right away: the line itself (image data, attachments) is let go
		const node: TranscriptNode = {
			uuid: entry.uuid,
			// A compact_boundary has no parentUuid, only logicalParentUuid
			parent: entry.parentUuid ?? entry.logicalParentUuid ?? undefined,
			time: new Date(entry.timestamp).getTime(),
			shown: convertMessage(withoutToolImages(entry))
		};
		nodes.set(node.uuid, node);
		if (!newest || node.time > newest.time) {
			newest = node;
		}
	});
	return { newest: newest?.uuid, settings };
}

/**
 * The conversation chain ending at `uuid`, oldest first. Crosses compactions, so a resumed
 * conversation still shows what came before /compact, as the CLI's transcript does.
 */
function chainTo(uuid: string, nodes: ReadonlyMap<string, TranscriptNode>): TranscriptNode[] {
	const chain: TranscriptNode[] = [];
	const seen = new Set<string>();
	for (let node = nodes.get(uuid); node && !seen.has(node.uuid); node = node.parent ? nodes.get(node.parent) : undefined) {
		seen.add(node.uuid);
		chain.push(node);
	}
	return chain.reverse();
}

// ----------------------------------------------------------------------------
// Session list
// ----------------------------------------------------------------------------

/** Read from the end of a transcript for its title and last message, and from its start for its first prompt */
const TAIL_BYTES = 64 * 1024;
const HEAD_BYTES = 256 * 1024;
/** Lines can be MBs long (images): how far to look when the first read has no whole line of use */
const MAX_END_BYTES = 8 * 1024 * 1024;

/** The parsed lines of a part of a file; a line the part cuts off is left out */
async function readPart(handle: fs.FileHandle, position: number, length: number, size: number): Promise<any[]> {
	const buffer = Buffer.alloc(length);
	const { bytesRead } = await handle.read(buffer, 0, length, position);
	let text = buffer.toString('utf8', 0, bytesRead);
	if (position > 0) {
		text = text.slice(text.indexOf('\n') + 1);
	}
	if (position + bytesRead < size) {
		text = text.slice(0, text.lastIndexOf('\n') + 1);
	}
	const entries: any[] = [];
	for (const line of text.split('\n')) {
		try {
			const entry = JSON.parse(line);
			if (entry && typeof entry === 'object') {
				entries.push(entry);
			}
		} catch {
			// blank or damaged
		}
	}
	return entries;
}

const lastTitle = (entries: readonly any[], type: string, key: string): string | undefined =>
	entries.findLast(entry => entry.type === type && typeof entry[key] === 'string' && entry[key])?.[key];

/** A list row from the ends of a transcript; undefined when it holds no message */
async function readSessionRow(file: string, id: string, size: number, mtime: number): Promise<SessionInfo | undefined> {
	const handle = await fs.open(file, 'r');
	try {
		let tail: any[] = [];
		let last: any;
		for (let length = TAIL_BYTES; ; length *= 8) {
			const part = Math.min(length, size);
			tail = await readPart(handle, size - part, part, size);
			last = tail.findLast(entry => MESSAGE_TYPES.has(entry.type) && !Number.isNaN(Date.parse(entry.timestamp)));
			if (last || part === size || length >= MAX_END_BYTES) {
				if (!last && part === size) {
					return undefined;
				}
				break;
			}
		}

		// The CLI repeats the title lines as the file grows. `custom-title` (/rename) wins.
		const custom = lastTitle(tail, 'custom-title', 'customTitle');
		let title = custom ?? lastTitle(tail, 'ai-title', 'aiTitle');
		let head: any[] = [];
		if (!custom) {
			head = await readPart(handle, 0, Math.min(HEAD_BYTES, size), size);
			title = lastTitle(head, 'custom-title', 'customTitle') ?? title ?? lastTitle(head, 'ai-title', 'aiTitle')
				?? [...head, ...tail].find(entry => entry.type === 'summary' && entry.leafUuid === last?.uuid)?.summary;
		}
		if (!title) {
			const firstPrompt = (entries: readonly any[]) => entries
				.map(entry => entry.type !== 'user' || entry.isMeta || entry.isCompactSummary ? '' : extractUserText(entry)).find(Boolean);
			let prompt = firstPrompt(head);
			if (!prompt && size > HEAD_BYTES) {
				prompt = firstPrompt(await readPart(handle, 0, Math.min(MAX_END_BYTES, size), size));
			}
			title = prompt ? summaryOf(prompt) : 'No prompt';
		}
		return {
			id,
			lastModified: last ? Date.parse(last.timestamp) : mtime,
			// Only known by reading the whole transcript; no list shows it
			messageCount: 0,
			isSidechain: last?.isSidechain,
			summary: title,
			isCurrentWorkspace: true
		};
	} finally {
		await handle.close();
	}
}

// ============================================================================
// ClaudeSessionService implementation
// ============================================================================

/**
 * Claude session service implementation
 */
export class ClaudeSessionService implements IClaudeSessionService {
	readonly _serviceBrand: undefined;

	constructor(
		@ILogService private readonly logService: ILogService
	) {
		this.logService.info('[ClaudeSessionService] Initialized');
	}

	/** List rows by transcript file, valid while the file keeps its size and time */
	private readonly rows = new Map<string, { readonly size: number; readonly mtime: number; readonly row: SessionInfo | undefined }>();

	/**
	 * List all sessions for a working directory
	 */
	async listSessions(cwd: string, limit?: number): Promise<SessionList> {
		try {
			this.logService.info(`[ClaudeSessionService] Loading session list: ${cwd} (${limit === undefined ? 'all' : `newest ${limit}`} transcripts)`);

			// Conversations Claude UI made earlier: listed by `claude --resume` too
			await sweepProject(cwd);

			const files = await listTranscriptFiles(cwd);
			const picked = limit === undefined ? files : files.slice(0, limit);
			const sessions: SessionInfo[] = [];
			for (const file of picked) {
				const row = await this.sessionRow(file);
				if (row) {
					sessions.push(row);
				}
			}

			const hasMore = picked.length < files.length;
			this.logService.info(`[ClaudeSessionService] Found ${sessions.length} session(s)${hasMore ? ', older transcripts not read' : ''}`);
			return { sessions, hasMore };
		} catch (error) {
			this.logService.error(`[ClaudeSessionService] Failed to load session list:`, error);
			return { sessions: [], hasMore: false };
		}
	}

	private async sessionRow(file: string): Promise<SessionInfo | undefined> {
		const id = validateSessionId(path.basename(file, '.jsonl'));
		if (!id) {
			return undefined;
		}
		try {
			const { size, mtimeMs: mtime } = await fs.stat(file);
			const known = this.rows.get(file);
			if (known && known.size === size && known.mtime === mtime) {
				return known.row;
			}
			const row = await readSessionRow(file, id, size, mtime);
			this.rows.set(file, { size, mtime, row });
			return row;
		} catch {
			// Deleted meanwhile
			return undefined;
		}
	}

	/**
	 * Get all messages of a session, in one pass over its transcript
	 */
	async getSession(sessionId: string, cwd: string): Promise<SessionContent> {
		const id = validateSessionId(sessionId);
		if (!id) {
			return { messages: [], settings: {} };
		}
		try {
			this.logService.info(`[ClaudeSessionService] Getting session messages: ${id}`);

			const own = path.join(getProjectHistoryDir(cwd), `${id}.jsonl`);
			const nodes = new Map<string, TranscriptNode>();
			const { newest, settings } = await loadTranscript(own, nodes);
			if (!newest) {
				return { messages: [], settings };
			}

			// Its own transcript is enough, unless the conversation goes on from a message only
			// another transcript holds: then that one is added, wherever it is.
			let chain = chainTo(newest, nodes);
			if (chain[0].parent && !nodes.has(chain[0].parent)) {
				this.logService.info(`[ClaudeSessionService] ${id} continues another transcript: reading the project`);
				for (const file of await listTranscriptFiles(cwd)) {
					const missing = chain[0].parent;
					if (!missing || nodes.has(missing)) {
						break;
					}
					if (file === own) {
						continue;
					}
					const others = new Map<string, TranscriptNode>();
					await loadTranscript(file, others);
					if (others.has(missing)) {
						for (const [uuid, node] of others) {
							if (!nodes.has(uuid)) {
								nodes.set(uuid, node);
							}
						}
						chain = chainTo(newest, nodes);
					}
				}
			}

			const messages = chain.map(node => node.shown).filter(shown => !!shown);
			this.logService.info(`[ClaudeSessionService] Got ${messages.length} message(s)`);
			return { messages, settings };
		} catch (error) {
			this.logService.error(`[ClaudeSessionService] Failed to get session messages:`, error);
			return { messages: [], settings: {} };
		}
	}

	async getRewindPoint(sessionId: string, userMessageId: string, cwd: string): Promise<{ found: boolean; parentUuid: string | null }> {
		const id = validateSessionId(sessionId);
		let point: { found: boolean; parentUuid: string | null } = { found: false, parentUuid: null };
		if (id) {
			await readTranscript(path.join(getProjectHistoryDir(cwd), `${id}.jsonl`), entry => {
				if (entry.uuid === userMessageId) {
					point = { found: true, parentUuid: entry.parentUuid ?? null };
					return false;
				}
				return true;
			});
		}
		return point;
	}
}

/**
 * A prompt the user typed into the CLI while a turn was running: the CLI hands
 * it to the model mid-turn and stores it only as a `queued_command`
 * attachment, never as a user message, so without this a reloaded session
 * loses it. Same for a prompt Claude UI sent mid-turn through the SDK. Task notifications and subagent hand-backs travel the same way
 * (other `commandMode` / `origin`) and stay hidden. Returned without a uuid:
 * there is no file-history snapshot at that point, so no rewind/restore.
 */
function queuedPrompt(att: any): string | any[] | undefined {
	if (att?.type !== 'queued_command' || att.commandMode !== 'prompt' || att.isMeta) {
		return undefined;
	}
	// A prompt the SDK sent mid-turn (Claude UI) carries no origin at all, only
	// rowSource "local": that one is the user's too. Any other origin (peer,
	// subagent hand-back...) is not.
	const kind = att.origin?.kind;
	if (kind !== undefined && kind !== 'human' && att.humanTurn !== true) {
		return undefined;
	}
	const prompt = att.prompt;
	if (typeof prompt === 'string') {
		return prompt.trim() ? prompt : undefined;
	}
	return Array.isArray(prompt) && prompt.length > 0 ? prompt : undefined;
}

/**
 * A transcript hook attachment → the live `system/hook_response` shape, with
 * `hook_kind` already decided (the live event leaves that to the webview).
 * Only what the CLI prints in its transcript: errors, blocks, stops and a
 * hook's `systemMessage`; successful runs and injected context stay hidden.
 */
function hookAttachment(att: any): Record<string, unknown> | undefined {
	if (!att || typeof att.type !== 'string') { return undefined; }
	const kinds: Record<string, string> = {
		hook_non_blocking_error: 'error',
		hook_error_during_execution: 'error',
		hook_blocking_error: 'blocked',
		hook_stopped_continuation: 'stopped',
		hook_system_message: 'message',
	};
	const kind = kinds[att.type];
	if (!kind) { return undefined; }
	const text = [
		att.content,
		att.message,
		att.blockingError?.blockingError,
		att.stderr,
		att.stdout,
	].find((v) => typeof v === 'string' && v.trim());
	return {
		type: 'system',
		subtype: 'hook_response',
		hook_kind: kind,
		hook_name: att.hookName ?? att.hookEvent ?? 'hook',
		hook_event: att.hookEvent,
		exit_code: att.exitCode,
		command: att.command ?? att.blockingError?.command,
		output: text ?? '',
	};
}

/**
 * Last model / effort / permission mode of the main conversation (subagent
 * entries are sidechains and may run another model). `<synthetic>` is the
 * model the CLI writes on messages it made up (an interrupted turn).
 */
function noteSettings(settings: SessionSettings, entry: any): void {
	if (entry.isSidechain) { return; }
	if (entry.type === 'assistant') {
		const model = typeof entry.requestedModel === 'string' && entry.requestedModel
			? entry.requestedModel
			: entry.message?.model;
		if (typeof model === 'string' && model && model !== '<synthetic>') {
			settings.model = model;
		}
		if (typeof entry.effort === 'string' && entry.effort) {
			settings.effort = entry.effort;
		}
	} else if (entry.type === 'user' && typeof entry.permissionMode === 'string' && entry.permissionMode) {
		settings.permissionMode = entry.permissionMode;
	}
}
