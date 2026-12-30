/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * ClaudeSdkService - thin wrapper around the Claude Agent SDK
 *
 * Responsibilities:
 * 1. Wrap the query() call of @anthropic-ai/claude-agent-sdk
 * 2. Build the SDK Options object
 * 3. Handle parameter conversion and environment setup
 * 4. Provide interrupt() to abort a query
 *
 * Dependencies:
 * - ILogService: logging service
 * - IConfigurationService: configuration service
 */

import { raceTimeout } from '../../../../../../base/common/async.js';
import * as path from '../../../../../../base/common/path.js';
import * as os from 'os';
import { createDecorator } from '../../../../../instantiation/common/instantiation.js';
import { ILogService } from '../logService.js';
import { IConfigurationService } from '../configurationService.js';
import { IFileSystemService } from '../fileSystemService.js';
import { AsyncStream } from './transport/index.js';
import { loadClaudeSdk } from '../../sdkLoader.js';
import { homedir } from 'os';
import { dirname, join } from '../../../../../../base/common/path.js';
import { locateClaudeCli } from '../../../claudeCliLocator.js';
import { IClaudeUiHost } from '../claudeUiHost.js';
import { ConfigProbe } from './configProbe.js';
import { fileCheckpointingEnabled } from './configValues.js';
import { claudeConfigDir } from './resumeVisibility.js';
import { IWorkMapSubGoal } from '../../../../common/workMap.js';
import { AgentStartedSessions } from '../../../workMap/workMapAgentSessions.js';
import { WorkMapHistory } from '../../../workMap/workMapHistory.js';
import { workMapOpener } from '../../../workMap/workMapLocation.js';
import { WORK_MAP_HISTORY_SERVER, WORK_MAP_SERVER, WORK_MAP_SETTING, WORK_MAP_TOOL_MATCHER, WorkMapServer, workMapSubGoalSchema } from '../../../workMap/workMapServer.js';

// SDK type imports
import type {
	Options,
	Query,
	CanUseTool,
	PermissionMode,
	SDKUserMessage,
	HookCallbackMatcher,
	ThinkingConfig,
	EffortLevel,
} from '@anthropic-ai/claude-agent-sdk';

/**
 * `aiCli.claude.allowBypassPermissions`: offer "Bypass permissions"
 * in Claude chats (passed to the CLI as allowDangerouslySkipPermissions).
 */
export function allowBypassPermissions(host: IClaudeUiHost): boolean {
	return host.getSetting<boolean>(CLAUDE_ALLOW_BYPASS_SETTING) === true;
}

export const CLAUDE_CLI_PATH_SETTING = 'aiCli.claude.cliPath';
export const CLAUDE_ALLOW_BYPASS_SETTING = 'aiCli.claude.allowBypassPermissions';

function describeMissingCli(configured: string): string {
	if (configured) {
		return `Claude CLI was not found at the configured path: ${configured}. Set "${CLAUDE_CLI_PATH_SETTING}" to the full path of the claude executable (on Windows: claude.exe or cli.js, not a .cmd shim).`;
	}
	return `Claude CLI was not found. Install Claude Code (npm install -g @anthropic-ai/claude-code, or the native installer) and sign in once with \`claude\`, or set "${CLAUDE_CLI_PATH_SETTING}".`;
}

export const IClaudeSdkService = createDecorator<IClaudeSdkService>('claudeUi.claudeSdkService');

/**
 * SDK query parameters
 */
/**
 * Fatal error parsed from stderr
 */
export interface LLMRequestError {
	statusCode: string;    // HTTP status code (e.g. "401", "503")
	message: string;       // human-readable error description
	type: string;          // upstream error type (e.g. "authentication_error", "new_api_error")
	raw: string;           // raw stderr line
}

export interface SdkQueryParams {
	inputStream: AsyncStream<SDKUserMessage>;
	resume: string | null;
	canUseTool: CanUseTool;
	model: string | null;  // ← accepts null, converted internally
	cwd: string;
	/** undefined = let the CLI pick (settings `permissions.defaultMode`) */
	permissionMode?: PermissionMode | string;
	/** undefined = the CLI's default (adaptive where the model supports it) */
	thinking?: ThinkingConfig;
	/** undefined = the model's default effort */
	effort?: EffortLevel;
	/** Callback invoked when stderr shows a fatal error (streaming request fallback failed) */
	onStderrError?: (error: LLMRequestError) => void;
	/** Extra working directories (`/add-dir` for this session only), absolute paths */
	additionalDirectories?: string[];
	/** Rewind: resume the conversation only up to this transcript entry */
	resumeSessionAt?: string;
	/** With `resume`: continue in a new session id (the original stays untouched) */
	forkSession?: boolean;
	/** The uic channel this query serves (its tab owns it), for the `tabs` tools */
	channelId?: string;
}

/**
 * `session_spawn` (tool of the in-process `tabs` MCP server): opens a Claude UI tab that runs
 * `prompt` as its first message, next to the tab of `channelId`, and resolves with that tab's
 * final answer once its first turn ends (src/sessions/subSessions.ts).
 */
export type SubSessionSpawner = (request: {
	channelId: string;
	title: string;
	prompt: string;
	/** It works in a git worktree of its own */
	worktree?: boolean;
	/** Its goal on the work map */
	goal?: IWorkMapSubGoal;
	signal?: AbortSignal;
}) => Promise<{ text: string; isError?: boolean }>;

/**
 * The `tabs` tools of Claude UI sessions (src/sessions/subSessions.ts). A sub session's tab gets
 * `send_to_parent` / `call_parent`; any other tab `session_spawn` / `read_sub_sessions`, plus a
 * UserPromptSubmit note about unread messages from its sub sessions. The methods taking a
 * channel throw an Error whose message is the tool's error text.
 */
export interface SubSessionHost {
	spawn: SubSessionSpawner;
	/** Sends `text` to the open sub session titled `to`; resolves with its answer once that turn ends */
	message(channelId: string, to: string, text: string, signal?: AbortSignal): Promise<{ text: string; isError?: boolean }>;
	isSubSession(channelId: string): boolean;
	/** The goal the sub session was started for; only the first call gets it */
	takeGoal(channelId: string): IWorkMapSubGoal | undefined;
	/** Leaves `text` in the parent's mailbox (the parent is not started) */
	sendToParent(channelId: string, text: string): string;
	/** Sends `text` into the parent's chat (the parent runs a turn, or queues it) */
	callParent(channelId: string, text: string): string;
	/** Unread messages of the channel's tab, dropped once read */
	readInbox(channelId: string, from?: string): string;
	/** One line for the next user prompt when new messages came, else undefined */
	promptNote(channelId: string): string | undefined;
}

/** How to start the `claude` CLI for a subcommand (`claude plugin list`, `claude auth login`) */
export interface CliInvocation {
	command: string;
	/** Arguments to put before the subcommand's (the script, when the CLI is a `cli.js`) */
	prefixArgs: string[];
	env: Record<string, string>;
}

export interface SdkProbeParams {
	capabilities: string[];
	cwd: string;
	timeoutMs?: number;
}

export interface SdkProbeResult {
	data: Record<string, any>;
	errors?: Record<string, string>;
}

/** What `readConfig` asks the CLI for */
const CONFIG_CAPABILITIES = ['supportedCommands', 'supportedModels', 'accountInfo'];
const CONFIG_TIMEOUT_MS = 60_000;
export type CliConfig = Record<string, any>;

/**
 * SDK service interface
 */
export interface IClaudeSdkService {
	readonly _serviceBrand: undefined;

	/**
	 * Query Claude through the SDK
	 */
	query(params: SdkQueryParams): Promise<Query>;

	/**
	 * Probe SDK capabilities once and release immediately
	 */
	probe(params: SdkProbeParams): Promise<SdkProbeResult>;

	/** Commands, models and account of the CLI in `cwd`, asked once while its settings stay the same */
	readConfig(cwd: string): Promise<CliConfig>;

	/** The CLI's configuration changed: ask it again next time */
	forgetConfig(): void;

	/**
	 * Run one local slash command (e.g. bare `/config`) in a throwaway CLI
	 * process and return its text output. No session is saved and no model is
	 * called; meant for reading what the CLI prints, not for changing state.
	 */
	runLocalCommand(cwd: string, command: string, timeoutMs?: number): Promise<string>;

	/**
	 * Interrupt the running query
	 */
	interrupt(query: Query): Promise<void>;

	/**
	 * Called before Claude writes a file (PreToolUse), so the diff view has the
	 * file's content from before the edit.
	 */
	setBeforeFileWrite(callback: BeforeFileWrite | undefined): void;

	/**
	 * Called after Claude wrote a file (PostToolUse), so the diff view refreshes
	 * even for files the workspace watcher does not see.
	 */
	setAfterFileWrite(callback: ((filePath: string) => void) | undefined): void;

	/** Gives every Claude UI session the `tabs` tools (undefined: no such tools) */
	setSubSessions(host: SubSessionHost | undefined): void;

	/** The CLI the SDK runs, to start it directly for a subcommand */
	getCliInvocation(): Promise<CliInvocation>;
}

/**
 * Called before Claude writes a file. `sessionId` is the conversation's (a subagent's write
 * carries its parent's), so the write can be attributed to the Claude UI tab.
 */
export type BeforeFileWrite = (filePath: string, ctx: { sessionId?: string; agentId?: string }) => Promise<void> | void;

/** file_path (Edit/Write/MultiEdit) or notebook_path (NotebookEdit) of a hook's tool input. */
function toolFilePath(input: unknown): string | undefined {
	const toolInput = (input as { tool_input?: Record<string, unknown> } | undefined)?.tool_input;
	const filePath = toolInput?.file_path ?? toolInput?.notebook_path;
	return typeof filePath === 'string' && filePath ? filePath : undefined;
}

/** CLI flag-settings overlay, passed with --settings (profile switching writes here). */
const FLAG_SETTINGS_PATH = path.join(os.homedir(), '.claude', 'ai-cli-diff-view-settings.json');

/*
 * Server instructions of the `tabs` MCP server. Sub sessions are this extension's own idea:
 * Claude knows of them only through what we put in the prompt, and MCP tools are deferred
 * behind tool search (always in Code Mode), so a bare tool description is not enough — Claude
 * would reach for the visible Agent tool when the user says "sub session". `alwaysLoad` keeps
 * the tools in the prompt; these lines say when to use them.
 */
const PARENT_INSTRUCTIONS =
	'Sub sessions are separate Claude Code conversations in their own Claude UI tabs, next to this one. '
	+ 'When the user asks for a sub session (also written sub-session, subsession, "sub session" in any '
	+ 'language) or a separate tab / session for some work, start it with mcp__tabs__session_spawn - '
	+ 'NEVER the Agent tool, whose subagents have no tab. Several session_spawn calls in one message run '
	+ 'in parallel; give each that changes files `worktree: true`, else they overwrite each other\'s work. To '
	+ 'answer or redirect one that is open, use mcp__tabs__message_sub_session, not a new one. Messages your '
	+ 'sub sessions leave you are read with mcp__tabs__read_sub_sessions.';
const SUB_SESSION_INSTRUCTIONS =
	'You are a sub session: another Claude UI tab (your parent) started you. To report to it without '
	+ 'interrupting it, use mcp__tabs__send_to_parent; to make it act now, use mcp__tabs__call_parent. '
	+ 'You cannot start sub sessions of your own.';

// Same text as the CLI's IDE prompt; every non-empty line is indented by two spaces
const VS_CODE_APPEND_PROMPT = '\n' + [
	'# VSCode Extension Context',
	'',
	'You are running inside a VSCode native extension environment.',
	'',
	'## Code References in Text',
	'IMPORTANT: When referencing files or code locations, use markdown link syntax to make them clickable:',
	'- For files: [filename.ts](src/filename.ts)',
	'- For specific lines: [filename.ts:42](src/filename.ts#L42)',
	'- For a range of lines: [filename.ts:42-51](src/filename.ts#L42-L51)',
	'- For folders: [src/utils/](src/utils/)',
	'Unless explicitly asked for by the user, DO NOT USE backtickets ` or HTML tags like code for file references - always use markdown [text](link) format.',
	'The URL links should be relative paths from the root of  the user\'s workspace.',
	'',
	'## User Selection Context',
	'The user\'s IDE selection (if any) is included in the conversation context and marked with ide_selection tags. This represents code or text the user has highlighted in their editor and may or may not be relevant to their request.',
].map(line => line ? `  ${line}` : line).join('\n');

const SDK_PROBE_CAPABILITIES: Record<string, (query: Query) => Promise<any>> = {
	supportedCommands: (query) => query.supportedCommands?.(),
	supportedModels: (query) => query.supportedModels?.(),
	mcpServerStatus: (query) => query.mcpServerStatus?.(),
	accountInfo: (query) => query.accountInfo?.()
};

/**
 * ClaudeSdkService implementation
 */
export class ClaudeSdkService implements IClaudeSdkService {
	readonly _serviceBrand: undefined;

	private beforeFileWrite?: BeforeFileWrite;
	private afterFileWrite?: (filePath: string) => void;
	private subSessions?: SubSessionHost;
	private readonly config = new ConfigProbe<CliConfig>(async cwd => {
		const { data, errors } = await this.probeNow({ capabilities: CONFIG_CAPABILITIES, cwd, timeoutMs: CONFIG_TIMEOUT_MS });
		if (errors) {
			throw new Error(Object.values(errors)[0]);
		}
		return data;
	});

	constructor(
		@IClaudeUiHost private readonly host: IClaudeUiHost,
		@ILogService private readonly logService: ILogService,
		@IConfigurationService private readonly configService: IConfigurationService,
		@IFileSystemService private readonly fileSystemService: IFileSystemService
	) {
		this.logService.info('[ClaudeSdkService] Initialized');
	}

	/**
	 * Query Claude through the SDK
	 */
	async query(params: SdkQueryParams): Promise<Query> {
		const { inputStream, resume, canUseTool, model, cwd, permissionMode, thinking, effort, onStderrError, additionalDirectories, resumeSessionAt, forkSession, channelId } = params;

		this.logService.info('========================================');
		this.logService.info('ClaudeSdkService.query() called');
		this.logService.info('========================================');
		this.logService.info(`Input parameters:`);
		this.logService.info(`  - model: ${model}`);
		this.logService.info(`  - cwd: ${cwd}`);
		this.logService.info(`  - permissionMode: ${permissionMode}`);
		this.logService.info(`  - resume: ${resume}`);
		this.logService.info(`  - thinking: ${thinking ? JSON.stringify(thinking) : 'CLI default'}`);
		this.logService.info(`  - effort: ${effort ?? 'model default'}`);

		// Parameter conversion
		const modelParam = model === null ? 'default' : model;
		const permissionModeParam = permissionMode as PermissionMode | undefined;
		const cwdParam = cwd;

		this.logService.info(`Converted parameters:`);
		this.logService.info(`  - modelParam: ${modelParam}`);
		this.logService.info(`  - permissionModeParam: ${permissionModeParam}`);
		this.logService.info(`  - cwdParam: ${cwdParam}`);

		// Get the CLI path (avoids a TypeScript type inference issue)
		const cliPath = await this.getClaudeExecutablePath();

		// Get environment variables
		const env = await this.getMergedEnvironmentVariables();

		await this.prepareCliSettings(env);

		// Values are never logged: the environment carries API keys and tokens.
		this.logService.info(`Environment variables: ${Object.keys(env).length} entries`);

		// Log the CLI path
		this.logService.info(`CLI executable and config:`);
		this.logService.info(`  - CLI Path: ${cliPath}`);
		this.logService.info(`  - Settings Path: ${FLAG_SETTINGS_PATH}`);

		// Check that the CLI exists
		if (!(await this.fileSystemService.pathExists(cliPath))) {
			this.logService.error(`Claude CLI not found at: ${cliPath}`);
			throw new Error(`Claude CLI not found at: ${cliPath}`);
		}
		this.logService.info(`  CLI file exists`);

		// Check file permissions
		try {
			const stats = await this.fileSystemService.stat(cliPath);
			const isExec = await this.fileSystemService.isExecutable(cliPath);
			this.logService.info(`  - File size: ${stats.size} bytes`);
			this.logService.info(`  - Is executable: ${isExec}`);
		} catch (e) {
			this.logService.warn(`Could not check file stats: ${e}`);
		}

		// Build SDK Options
		const options: Options = {
			// Basic parameters
			cwd: cwdParam,
			resume: resume || undefined,
			resumeSessionAt: resume && resumeSessionAt ? resumeSessionAt : undefined,
			forkSession: resume && forkSession ? true : undefined,
			// Backups taken before each edit, so Esc Esc can restore the code (rewindFiles)
			enableFileCheckpointing: await fileCheckpointingEnabled(),
			model: modelParam,
			permissionMode: permissionModeParam,
			// Without this the CLI refuses a later switch to bypassPermissions.
			allowDangerouslySkipPermissions: allowBypassPermissions(this.host),
			thinking,
			effort,
			additionalDirectories: additionalDirectories?.length ? additionalDirectories : undefined,

			// CanUseTool callback
			canUseTool,

			// Log callback - captures all stderr output of the SDK process
			stderr: (data: string) => {
				const timestamp = new Date().toLocaleTimeString('zh-CN', { hour12: false });
				const lines = data.trim().split('\n');

				for (const line of lines) {
					if (!line.trim()) { continue; }

					// Detect the error level
					const lowerLine = line.toLowerCase();
					let level = 'INFO';

					if (lowerLine.includes('error') || lowerLine.includes('failed') || lowerLine.includes('exception')) {
						level = 'ERROR';
					} else if (lowerLine.includes('warn') || lowerLine.includes('warning')) {
						level = 'WARN';
					} else if (lowerLine.includes('exit') || lowerLine.includes('terminated')) {
						level = 'EXIT';
					}

					this.logService.info(`[${timestamp}] [SDK ${level}] ${line}`);

					// Detect streaming request fallback errors:
					// "Error streaming, falling back to non-streaming mode: {statusCode} {json}"
					if (onStderrError) {
						const streamingErrorMatch = line.match(
							/Error streaming, falling back to non-streaming mode:\s*(\d+)\s*(.*)/
						);
						if (streamingErrorMatch) {
							const statusCode = streamingErrorMatch[1];
							const rest = streamingErrorMatch[2];

							let message = `HTTP ${statusCode}`;
							let errorType = 'unknown';
							try {
								const jsonMatch = rest.match(/(\{[\s\S]*\})/);
								if (jsonMatch) {
									const parsed = JSON.parse(jsonMatch[1]);
									const err = parsed.error || parsed;
									message = err.message || err.msg || message;
									errorType = err.type || err.code || errorType;
								}
							} catch { /* non-JSON tail, use statusCode as message */ }

							onStderrError({ statusCode, message, type: errorType, raw: line });
						}
					}
				}
			},

			// Environment variables
			env,

			// Appended system prompt
			systemPrompt: {
				type: 'preset',
				preset: 'claude_code',
				append: VS_CODE_APPEND_PROMPT
			},

			// hook_started / hook_response for the user's command hooks, so the
			// transcript can show a failed or blocking hook as the CLI does
			// (the callback hooks below emit no such events).
			includeHookEvents: true,

			// Hooks
			hooks: {
				// PreToolUse: before a tool runs
				PreToolUse: [{
					matcher: 'Edit|Write|MultiEdit|NotebookEdit',
					hooks: [async (input, toolUseID, options) => {
						if ('tool_name' in input) {
							this.logService.info(`[Hook] PreToolUse: ${input.tool_name}`);
						}
						await this.snapshotBeforeWrite(input);
						return { continue: true };
					}]
				}] as HookCallbackMatcher[],
				// PostToolUse: after a tool runs
				PostToolUse: [{
					matcher: 'Edit|Write|MultiEdit|NotebookEdit',
					hooks: [async (input, toolUseID, options) => {
						if ('tool_name' in input) {
							this.logService.info(`[Hook] PostToolUse: ${input.tool_name}`);
						}
						this.notifyAfterWrite(input);
						return { continue: true };
					}]
				}] as HookCallbackMatcher[],
				// UserPromptSubmit: tell a parent tab its sub sessions left messages (one line;
				// it reads them with read_sub_sessions if it wants)
				UserPromptSubmit: [{
					hooks: [async (input) => {
						const host = this.subSessions;
						const prompt = 'prompt' in input && typeof input.prompt === 'string' ? input.prompt : '';
						if (!host || !channelId || prompt.trimStart().startsWith('<tab-result')) {
							return { continue: true };
						}
						const note = host.promptNote(channelId);
						return note
							? { continue: true, hookSpecificOutput: { hookEventName: 'UserPromptSubmit' as const, additionalContext: note } }
							: { continue: true };
					}]
				}] as HookCallbackMatcher[]
			},

			// CLI executable path
			pathToClaudeCodeExecutable: cliPath,

			// Extra arguments
			// --settings points to ai-cli-diff-view-settings.json; Profile switches sync content into this file via ConfigurationService
			// The CLI watches this file for changes, giving hot reload
			extraArgs: {
				// (hundreds of lines per turn, for the CLI to write and this process to read)
				...(this.logService.isVerbose() ? { 'debug': null, 'debug-to-stderr': null } : {}),
				// 'enable-auth-status': null,
				'settings': FLAG_SETTINGS_PATH,
			} satisfies Record<string, string | null>,

			// Setting sources (control loading of CLAUDE.md and settings.json)
			// 'user': ~/.claude/settings.json, ~/.claude/CLAUDE.md
			// 'project': .claude/settings.json, .claude/CLAUDE.md
			// 'local': .claude/settings.local.json, CLAUDE.local.md
			// Note: ai-cli-diff-view-settings.json is passed via extraArgs.settings and, as flagSettings, has the highest priority
			settingSources: ['user', 'project', 'local'],

			includePartialMessages: true
		};

		// Chats only: a query without a channel just reads the CLI's config
		const workMap = channelId ? this.workMapServer(channelId, cwd, resume) : undefined;
		if (workMap) {
			options.canUseTool = workMap.withoutAsking(canUseTool);
			options.hooks!.PreToolUse!.push({ matcher: WORK_MAP_TOOL_MATCHER, hooks: [workMap.beforeTool] });
			options.hooks!.UserPromptSubmit!.push({ hooks: [workMap.beforePrompt] });
		}

		// Call the SDK
		this.logService.info('');
		this.logService.info('Preparing to call the Claude Agent SDK');
		this.logService.info('----------------------------------------');

		this.logService.info(`Environment variables:`);
		this.logService.info(`  - CLAUDE_CODE_ENTRYPOINT: ${env.CLAUDE_CODE_ENTRYPOINT}`);

		this.logService.info('');
		this.logService.info('Importing SDK...');

		try {
			// Call the SDK query() function
			const sdk = await loadClaudeSdk();
			const { query } = sdk;
			if (this.subSessions && channelId) {
				options.mcpServers = { ...options.mcpServers, tabs: this.tabsServer(sdk, (await import('zod')).z, channelId, this.subSessions, workMap) };
			}
			if (workMap) {
				const { z } = await import('zod');
				options.mcpServers = { ...options.mcpServers, [WORK_MAP_SERVER]: workMap.create(sdk, z), [WORK_MAP_HISTORY_SERVER]: workMap.createHistory(sdk, z) };
			}

			this.logService.info(`  - Options: [configured: ${Object.keys(options).join(', ')}]`);

			const result = query({ prompt: inputStream, options });
			return result;
		} catch (error) {
			this.logService.error('');
			this.logService.error('SDK call failed');
			this.logService.error(`Error: ${error}`);
			if (error instanceof Error) {
				this.logService.error(`Message: ${error.message}`);
				this.logService.error(`Stack: ${error.stack}`);
			}
			this.logService.error('========================================');
			throw error;
		}
	}

	/**
	 * Probe SDK capabilities once and release immediately (lightweight version)
	 */
	async probe(params: SdkProbeParams): Promise<SdkProbeResult> {
		const { capabilities } = params;
		if (!capabilities?.length || !capabilities.every(capability => CONFIG_CAPABILITIES.includes(capability))) {
			return this.probeNow(params);
		}
		let late = false;
		const config = await raceTimeout(this.readConfig(params.cwd), Math.max(1000, params.timeoutMs ?? 10000), () => late = true);
		if (late || !config) {
			throw new Error('SDK probe timed out');
		}
		return { data: Object.fromEntries(capabilities.map(capability => [capability, config[capability]])) };
	}

	readConfig(cwd: string): Promise<CliConfig> {
		const projectDir = path.join(cwd, '.claude');
		return this.config.get(cwd, [
			FLAG_SETTINGS_PATH,
			path.join(claudeConfigDir(), '.credentials.json'),
			...[claudeConfigDir(), projectDir].flatMap(dir => ['settings.json', 'settings.local.json', 'commands', 'skills'].map(name => path.join(dir, name))),
		]);
	}

	forgetConfig(): void {
		this.config.forget();
	}

	private async probeNow(params: SdkProbeParams): Promise<SdkProbeResult> {
		const capabilities = Array.from(new Set(params.capabilities ?? [])).filter(Boolean);
		if (capabilities.length === 0) {
			return { data: {} };
		}

		const timeoutMs = Math.max(1000, params.timeoutMs ?? 10000);
		const data: Record<string, any> = {};
		const errors: Record<string, string> = {};

		let query: Query | undefined;
		let timeoutId: ReturnType<typeof setTimeout> | undefined;

		try {
			await Promise.race([
				(async () => {
					// Use a lightweight query
					query = await this.queryLite(params.cwd);

					for (const capability of capabilities) {
						const handler = SDK_PROBE_CAPABILITIES[capability];
						if (!handler) {
							errors[capability] = 'Unsupported capability';
							continue;
						}

						try {
							data[capability] = await handler(query);
						} catch (error) {
							errors[capability] = error instanceof Error ? error.message : String(error);
						}
					}
				})(),
				new Promise<void>((_, reject) => {
					timeoutId = setTimeout(() => {
						reject(new Error('SDK probe timed out'));
					}, timeoutMs);
				})
			]);
		} catch (error) {
			if (query) {
				try {
					await this.interrupt(query);
				} catch {
					// Silently ignore interrupt errors
				}
			}
			throw error;
		} finally {
			if (timeoutId) {
				clearTimeout(timeoutId);
			}
			if (query?.return) {
				try {
					await query.return();
				} catch {
					// Silently ignore close errors
				}
			}
		}

		// Print the probe result
		// this.logService.info(`[Probe] Result: ${JSON.stringify(data, null, 2)}`);

		return {
			data,
			errors: Object.keys(errors).length ? errors : undefined
		};
	}

	/**
	 * Lightweight SDK query (probe only)
	 * No logging, no hooks, minimal config
	 */
	async runLocalCommand(cwd: string, command: string, timeoutMs = 15000): Promise<string> {
		const inputStream = new AsyncStream<SDKUserMessage>();
		inputStream.enqueue({
			type: 'user',
			session_id: '',
			parent_tool_use_id: null,
			message: { role: 'user', content: [{ type: 'text', text: command }] }
		});
		inputStream.done();

		const query = await this.queryLite(cwd, inputStream, { persistSession: false });
		let timeoutId: ReturnType<typeof setTimeout> | undefined;
		try {
			return await Promise.race([
				(async () => {
					for await (const message of query) {
						if (message.type === 'result') {
							return message.subtype === 'success' ? message.result : '';
						}
					}
					return '';
				})(),
				new Promise<string>((_, reject) => {
					timeoutId = setTimeout(() => reject(new Error(`${command} timed out`)), timeoutMs);
				})
			]);
		} finally {
			if (timeoutId) {
				clearTimeout(timeoutId);
			}
			try {
				await query.return?.();
			} catch {
				// Silently ignore close errors
			}
		}
	}

	/** `inputStream` omitted: no messages (the probe), the stream is closed at once. */
	private async queryLite(
		cwd: string,
		inputStream?: AsyncStream<SDKUserMessage>,
		extra: Partial<Options> = {}
	): Promise<Query> {
		if (!inputStream) {
			inputStream = new AsyncStream<SDKUserMessage>();
			inputStream.done();
		}

		const cliPath = await this.getClaudeExecutablePath();

		// Same environment and setting sources as a real session: the model
		// list (and each model's effort/thinking/auto-mode capabilities) depends
		// on the provider, ANTHROPIC_* variables and settings such as
		// `availableModels`, so a bare probe could describe different models.
		const env = await this.getMergedEnvironmentVariables();

		await this.prepareCliSettings(env);

		const options: Options = {
			// Minimal config
			cwd,
			env,

			// Permission callback (always deny)
			canUseTool: async () => ({
				behavior: 'deny' as const,
				message: 'SDK probe only'
			}),

			settingSources: ['user', 'project', 'local'],

			// No stderr output
			stderr: () => { },

			// CLI path
			pathToClaudeCodeExecutable: cliPath,

			// Profile overlay, as for a real session (no debug flags)
			extraArgs: { 'settings': FLAG_SETTINGS_PATH } satisfies Record<string, string | null>,

			// No partial messages
			includePartialMessages: false,

			// No hooks
			hooks: {},

			...extra
		};

		const { query } = await loadClaudeSdk();
		return query({ prompt: inputStream, options });
	}

	/**
	 * Interrupt the running query
	 */
	async interrupt(query: Query): Promise<void> {
		try {
			this.logService.info('Interrupting Claude SDK query');
			await query.interrupt();
			this.logService.info('Query interrupted');
		} catch (error) {
			this.logService.error(`Failed to interrupt query: ${error}`);
			throw error;
		}
	}

	/**
	 * Get the merged environment variables (process.env + custom)
	 */
	private async getMergedEnvironmentVariables(): Promise<Record<string, string>> {
		const customVars = await this.configService.getEnvironmentVariables();

		// Safely merge process.env (filtering out undefined)
		const env: Record<string, string> = {};
		Object.entries(process.env).forEach(([key, value]) => {
			if (value !== undefined) {
				env[key] = value;
			}
		});

		return { ...env, ...customVars };
	}

	setBeforeFileWrite(callback: BeforeFileWrite | undefined): void {
		this.beforeFileWrite = callback;
	}

	setAfterFileWrite(callback: ((filePath: string) => void) | undefined): void {
		this.afterFileWrite = callback;
	}

	setSubSessions(host: SubSessionHost | undefined): void {
		this.subSessions = host;
	}

	/**
	 * The in-process `tabs` MCP server of one session: `session_spawn`, a sub session in its own
	 * Claude UI tab. The call waits for the sub session's first turn (as an Agent call waits for its
	 * subagent); MCP tool calls have no timeout by default.
	 */
	private tabsServer(sdk: typeof import('@anthropic-ai/claude-agent-sdk'), z: typeof import('zod').z, channelId: string, host: SubSessionHost, workMap: WorkMapServer | undefined) {
		const run = (fn: () => string) => {
			try {
				return { content: [{ type: 'text' as const, text: fn() }] };
			} catch (error) {
				return { content: [{ type: 'text' as const, text: error instanceof Error ? error.message : String(error) }], isError: true };
			}
		};
		if (host.isSubSession(channelId)) {
			const sendTool = sdk.tool(
				'send_to_parent',
				'You are a sub session: another Claude UI tab (your parent) started you. Leave a message in your '
				+ 'parent\'s mailbox WITHOUT starting it: a result, a finding or a note it may need later. The parent '
				+ 'reads it when it next works (it is told it has unread messages). Use it when the user asks you to '
				+ 'report to the parent, or when you finished something the parent asked for.',
				{ text: z.string().describe('The message, complete on its own: the parent does not see this conversation') },
				async (args) => run(() => host.sendToParent(channelId, args.text)),
			);
			const callTool = sdk.tool(
				'call_parent',
				'You are a sub session: another Claude UI tab (your parent) started you. Send a message into your '
				+ 'parent\'s chat AND start it: it runs a turn now (or right after the one it is running). Costs a '
				+ 'turn of the parent: use it ONLY when the user asks you to call the parent, or when the parent must '
				+ 'act now; otherwise use send_to_parent.',
				{ text: z.string().describe('The message, complete on its own: the parent does not see this conversation') },
				async (args) => run(() => host.callParent(channelId, args.text)),
			);
			return sdk.createSdkMcpServer({
				name: 'tabs', version: '1.0.0', alwaysLoad: true,
				instructions: SUB_SESSION_INSTRUCTIONS,
				tools: [sendTool, callTool],
			});
		}
		const readTool = sdk.tool(
			'read_sub_sessions',
			'Read the unread messages your sub sessions (tabs you started with session_spawn) left you with '
			+ 'send_to_parent. Messages are removed once read.',
			{ from: z.string().optional().describe('Only the messages of the sub session with this tab title') },
			async (args) => run(() => host.readInbox(channelId, args.from)),
		);
		const spawn = host.spawn;
		const spawnTool = sdk.tool(
			'session_spawn',
			'Start a sub session: a separate Claude Code conversation in its own Claude UI tab, shown to the user '
			+ 'next to this tab, where they can watch it and talk to it. Use it ONLY when the user asks for a sub '
			+ 'session (or a separate tab / session) instead of a subagent; otherwise delegate with the Agent tool as usual. '
			+ 'The sub session does not see this conversation: the prompt must be self-contained. Several calls in one '
			+ 'message run in parallel. The call returns the sub session\'s final answer when its first turn ends.',
			{
				title: z.string().describe('Short tab title (3-6 words) saying what the sub session does'),
				prompt: z.string().describe('The task, complete and self-contained: the sub session starts with no context'),
				worktree: z.boolean().optional().describe('The sub session works in its own git worktree and commits there, on a branch you then merge. Set it when it changes files while you or other sub sessions work in this folder; needs a git repository, and does not see uncommitted changes'),
				...(workMap ? { goal: workMapSubGoalSchema(z) } : {}),
			},
			async (args, extra) => {
				const signal = (extra as { signal?: AbortSignal } | undefined)?.signal;
				const goal = (args as { goal?: IWorkMapSubGoal }).goal;
				try {
					const refused = goal && await workMap?.startSubGoal(goal);
					if (refused) {
						return { content: [{ type: 'text', text: `The sub session was not started, because its goal was refused. ${refused}` }], isError: true };
					}
					const result = await spawn({ channelId, title: args.title, prompt: args.prompt, worktree: args.worktree, goal, signal });
					return { content: [{ type: 'text', text: result.text }], isError: result.isError };
				} catch (error) {
					return { content: [{ type: 'text', text: `Could not start the sub session: ${error instanceof Error ? error.message : String(error)}` }], isError: true };
				}
			},
			// The CLI runs only tools marked read-only side by side; the others wait for each other, here for
			// a whole sub session. The call itself changes nothing: the sub session asks for its own permissions.
			{ annotations: { readOnlyHint: true } },
		);
		const messageTool = sdk.tool(
			'message_sub_session',
			'Send a message to a sub session you started and that is still open: an answer to what it asked, a '
			+ 'correction, a further task. It keeps its conversation. Returns its answer when its turn ends.',
			{
				to: z.string().describe('Its title'),
				text: z.string().describe('The message'),
			},
			async (args, extra) => {
				const result = await host.message(channelId, args.to, args.text, (extra as { signal?: AbortSignal } | undefined)?.signal);
				return { content: [{ type: 'text', text: result.text }], isError: result.isError };
			},
			{ annotations: { readOnlyHint: true } },
		);
		return sdk.createSdkMcpServer({
			name: 'tabs', version: '1.0.0', alwaysLoad: true,
			instructions: PARENT_INSTRUCTIONS,
			tools: [spawnTool, messageTool, readTool],
		});
	}

	/** The work map tools of one chat; undefined when the user turned the work map off. */
	private workMapServer(channelId: string, cwd: string, resume: string | null): WorkMapServer | undefined {
		if (this.host.getSetting<boolean>(WORK_MAP_SETTING) === false) {
			return undefined;
		}
		return new WorkMapServer({
			store: workMapOpener(cwd, this.host.env),
			isSubSession: () => this.subSessions?.isSubSession(channelId) ?? false,
			takeGoal: () => this.subSessions?.takeGoal(channelId),
			resumed: resume ?? undefined,
			agentStarted: new AgentStartedSessions(),
			history: new WorkMapHistory(cwd, () => this.host.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')),
			logError: message => this.logService.error(message),
		});
	}

	async getCliInvocation(): Promise<CliInvocation> {
		const cliPath = await this.getClaudeExecutablePath();
		const env = await this.getMergedEnvironmentVariables();
		// A `cli.js` (npm install) is run by node, as the SDK does
		return /\.(c|m)?js$/i.test(cliPath)
			? { command: 'node', prefixArgs: [cliPath], env }
			: { command: cliPath, prefixArgs: [], env };
	}

	/**
	 * Before the CLI starts: brings FLAG_SETTINGS_PATH up to date (profile
	 * overlay + the Code Mode switch from settings.json; `claude -p` / SDK
	 * sessions only enable Code Mode from the env block of `--settings`) and
	 * picks the entrypoint. The CLI refuses Code Mode for the `claude-vscode`
	 * entrypoint ("only works in the terminal, with claude -p, and in Agent SDK
	 * apps"), so a Code Mode session runs as the SDK's own `sdk-ts`.
	 */
	private async prepareCliSettings(env: Record<string, string>): Promise<void> {
		try {
			await this.configService.syncFlagSettings();
		} catch (e) {
			this.logService.warn(`[ClaudeSdkService] Could not sync ${FLAG_SETTINGS_PATH}: ${e}`);
		}
		const codeMode = await this.configService.isCodeModeOn().catch(() => false);
		env.CLAUDE_CODE_ENTRYPOINT = codeMode ? 'sdk-ts' : 'claude-vscode';
	}

	private notifyAfterWrite(input: unknown): void {
		const filePath = toolFilePath(input);
		if (!this.afterFileWrite || !filePath) {
			return;
		}
		try {
			this.afterFileWrite(filePath);
		} catch {
			// A missed refresh only leaves the pending list stale, never breaks the edit.
		}
	}

	private async snapshotBeforeWrite(input: unknown): Promise<void> {
		if (!this.beforeFileWrite) {
			return;
		}
		const filePath = toolFilePath(input);
		if (!filePath) {
			return;
		}
		const hookInput = input as { session_id?: unknown; agent_id?: unknown };
		const ctx = {
			sessionId: typeof hookInput.session_id === 'string' ? hookInput.session_id : undefined,
			agentId: typeof hookInput.agent_id === 'string' ? hookInput.agent_id : undefined,
		};
		try {
			await this.beforeFileWrite(filePath, ctx);
		} catch {
			// A missing baseline only degrades the diff, never the edit itself.
		}
	}

	/**
	 * Claude CLI used by the SDK: the `aiCli.claude.cliPath` setting, then `claude` on
	 * PATH, then well-known install locations (see claudeCliLocator.ts).
	 */
	private async getClaudeExecutablePath(): Promise<string> {
		const configured = this.host.getSetting<string>(CLAUDE_CLI_PATH_SETTING);
		const location = await locateClaudeCli({
			configured: typeof configured === 'string' ? configured : '',
			env: this.host.env,
			home: homedir(),
			nodeModules: join(dirname(this.host.appOut), 'node_modules'),
		});
		if (!location) {
			throw new Error(describeMissingCli(typeof configured === 'string' ? configured.trim() : ''));
		}
		return location.path;
	}
}
