/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '../../../../nls.js';
import { ConfigurationScope, Extensions as ConfigurationExtensions, IConfigurationRegistry } from '../../../../platform/configuration/common/configurationRegistry.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { Extensions as WorkbenchExtensions, IConfigurationMigrationRegistry } from '../../../common/configuration.js';
import { CLAUDE_CHAT_APPEARANCE_DEFAULTS, CLAUDE_CHAT_APPEARANCE_LIMITS } from './claudeChatAppearance.js';
import { LEGACY_INCLUDE_KEYS, legacyToPattern, stringList } from './pathRules.js';

export const enum AiCliSetting {
	SupportedFileDetectionMode = 'aiCli.supportedFileDetectionMode',
	IncludedPaths = 'aiCli.includedPaths',
	ExcludedPaths = 'aiCli.excludedPaths',
	RespectGitignore = 'aiCli.respectGitignore',
	MaxFileLines = 'aiCli.maxFileLines',
	MaxAutoOpenDiffs = 'aiCli.maxAutoOpenDiffs',
	BaselineScanConcurrency = 'aiCli.baselineScanConcurrency',
	BurstDetectionEnabled = 'aiCli.burstDetection.enabled',
	BurstDetectionWindowMs = 'aiCli.burstDetection.windowMs',
	BurstDetectionThreshold = 'aiCli.burstDetection.threshold',
	BurstDetectionHoldMs = 'aiCli.burstDetection.holdMs',
	AgentModeStyle = 'aiCli.agentMode.style',
	RevealInExplorer = 'aiCli.revealInExplorer',
	ClaudeCliPath = 'aiCli.claude.cliPath',
	ClaudeAllowBypassPermissions = 'aiCli.claude.allowBypassPermissions',
	SessionsRecap = 'aiCli.sessions.recap',
	AgentTerminalsRunInShell = 'aiCli.agentTerminals.runInShell',
	SoundNotifications = 'aiCli.soundNotifications',
	OmpEnabled = 'aiCli.omp.enabled',
	OmpCliPath = 'aiCli.omp.cliPath',
}

/** Prefix of the `IClaudeChatAppearance` settings (`aiCli.claude.chat.fontSize`, ...) */
export const CLAUDE_CHAT_APPEARANCE_SECTION = 'aiCli.claude.chat';

export function registerAiCliConfiguration(): void {
	Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration).registerConfiguration({
		id: 'aiCli',
		order: 200,
		title: localize('aiCliConfigurationTitle', "AI CLI"),
		type: 'object',
		scope: ConfigurationScope.RESOURCE,
		properties: {
			[AiCliSetting.SupportedFileDetectionMode]: {
				type: 'string',
				enum: ['defaultAndCustom', 'customOnly'],
				default: 'defaultAndCustom',
				markdownDescription: localize('aiCli.supportedFileDetectionMode', "Controls whether AI CLI Diff View uses its built-in text file rules together with `#aiCli.includedPaths#`, or only includedPaths."),
			},
			[AiCliSetting.IncludedPaths]: {
				type: 'array',
				items: { type: 'string' },
				default: [],
				markdownDescription: localize('aiCli.includedPaths', "Extra files to track for AI edits — a baseline is kept and edits open a diff — on top of the built-in list (`.ts`, `.py`, `.md`, `Dockerfile`, …). Uses `.gitignore` syntax, one pattern per entry, matched relative to each workspace folder's root:\n\n- `*.prisma` — every `.prisma` file, at any depth\n- `Jenkinsfile` — every file named exactly `Jenkinsfile`\n- `config.*.local` — `config.dev.local`, `config.prod.local` (`*` = any characters, `?` = exactly one)\n- `templates/**/*.tpl` — `.tpl` files only inside `templates`\n- `/scripts/*` — files directly in `scripts` at the repo root\n- `!*.lock` — stop tracking `.lock` files, even though they are on the built-in list\n\n`.prisma` on its own only matches a file named exactly `.prisma` — use `*.prisma`. `excludedPaths` and `.gitignore` always win, and binary files are skipped even if a pattern matches them."),
			},
			[AiCliSetting.ExcludedPaths]: {
				type: 'array',
				items: { type: 'string' },
				default: [],
				markdownDescription: localize('aiCli.excludedPaths', "Paths that are never tracked — no baseline, no diff. Uses `.gitignore` syntax, one pattern per entry, matched relative to each workspace folder's root (never against folders outside the repo):\n\n- `generated` — any file or folder named `generated`, at any depth\n- `/generated` — only `generated` at the repo root\n- `generated/` — only folders named `generated`\n- `*.log`, `src/gen/**` — `*` stays within one folder, `**` spans folders\n- `!keep.log` — re-include something an earlier entry excluded\n\nAdds to the built-in list (`node_modules`, `.git`, `build`, `dist`, `out`, …), which cannot be re-included. Diffs already open for a newly excluded file stay until you resolve them."),
			},
			[AiCliSetting.RespectGitignore]: {
				type: 'boolean',
				default: true,
				markdownDescription: localize('aiCli.respectGitignore', "Never track files ignored by git — no baseline, no diff. Uses the `.gitignore` files of the repo that contains each file (every folder level, nested repos included) plus `.git/info/exclude`, so build output, generated files and unpacked packages an agent writes in bulk don't open diff tabs.\n\nTurn it off to review AI edits to ignored files such as `.env.local`. The global `core.excludesFile` is not read. Diffs already open for a newly ignored file stay until you resolve them."),
			},
			[AiCliSetting.MaxFileLines]: {
				type: 'number',
				default: 5000,
				minimum: 0,
				markdownDescription: localize('aiCli.maxFileLines', "Advanced: ignore files longer than this many lines — no baseline is kept and no diff tab ever opens for them. Set to `0` to disable the limit.\n\nDiff cost grows with the **square** of how many lines differ, so a large file that gets largely rewritten can block VS Code for seconds. Files that big are also almost always generated code, bundles or lock files rather than something reviewed hunk by hunk.\n\nWhy 5000: measured across `microsoft/vscode`, 99.8% of source files fall under it (median ~112 lines, p99 ~1980). Raise it if you genuinely review very large hand-written files — the TypeScript compiler's `checker.ts` is 54,433 lines — and accept that opening such a diff may stall the editor."),
			},
			[AiCliSetting.MaxAutoOpenDiffs]: {
				type: 'number',
				default: 50,
				minimum: 0,
				maximum: 1000,
				markdownDescription: localize('aiCli.maxAutoOpenDiffs', "Advanced: most diff tabs opened automatically for AI edits. Once this many diff tabs are open, further changed files only appear in Pending Files (open them from there or with Alt+H / Alt+L) and a notification says how many were left out. Files are picked in Pending Files order. `0` turns the limit off."),
			},
			[AiCliSetting.BaselineScanConcurrency]: {
				type: 'number',
				default: 4,
				minimum: 1,
				maximum: 16,
				description: localize('aiCli.baselineScanConcurrency', "Advanced: maximum number of files read concurrently during the initial baseline scan. Lower this for very large or remote workspaces."),
			},
			[AiCliSetting.BurstDetectionEnabled]: {
				type: 'boolean',
				default: true,
				description: localize('aiCli.burstDetection.enabled', "Advanced: when many files change within a short window (e.g. git checkout, branch switch), hold files beyond the threshold to confirm whether it's really a git operation before opening a diff, instead of opening one immediately."),
			},
			[AiCliSetting.BurstDetectionWindowMs]: {
				type: 'number',
				default: 300,
				minimum: 50,
				maximum: 5000,
				description: localize('aiCli.burstDetection.windowMs', "Advanced: sliding time window (ms) used to count how many files changed in quick succession for burst detection."),
			},
			[AiCliSetting.BurstDetectionThreshold]: {
				type: 'number',
				default: 8,
				minimum: 2,
				maximum: 500,
				description: localize('aiCli.burstDetection.threshold', "Advanced: number of distinct files changed within the burst window that counts as a batch operation (e.g. git checkout) rather than an AI tool edit."),
			},
			[AiCliSetting.BurstDetectionHoldMs]: {
				type: 'number',
				default: 2000,
				minimum: 500,
				maximum: 10000,
				description: localize('aiCli.burstDetection.holdMs', "Advanced: how long (ms) to hold files beyond the burst threshold before opening their diff, if no git branch change gets confirmed in that time."),
			},
			[AiCliSetting.AgentModeStyle]: {
				type: 'string',
				enum: ['review', 'watch'],
				enumDescriptions: [
					localize('aiCli.agentMode.style.review', "Review each change: diffs open as you work and every hunk is accepted or reverted."),
					localize('aiCli.agentMode.style.watch', "Watch: diffs never open by themselves and have no per-hunk accept. Each change is tied to the session that made it and counts as seen once you send that session a new message, commit the file or mark it seen. Files open as editors beside the Agent panel (read only while the session that wrote them is working; your first edit marks the AI's changes to that file seen). The side bar opens on the Sessions list."),
				],
				default: 'review',
				description: localize('aiCli.agentMode.style', "How Agent mode shows the AI's changes. Has no effect outside Agent mode."),
			},
			[AiCliSetting.RevealInExplorer]: {
				type: 'boolean',
				default: false,
				description: localize('aiCli.revealInExplorer', "Agent mode: clicking a pending file also selects it in Explorer. When the AI CLI view shares a side bar with Explorer, this switches the side bar to Explorer."),
			},
			[AiCliSetting.ClaudeCliPath]: {
				type: 'string',
				default: '',
				scope: ConfigurationScope.MACHINE,
				description: localize('aiCli.claude.cliPath', "Full path to the `claude` executable used by Claude chats. Leave empty to use the `claude` found on PATH or in a well-known install location."),
			},
			[AiCliSetting.ClaudeAllowBypassPermissions]: {
				type: 'boolean',
				default: false,
				scope: ConfigurationScope.MACHINE,
				markdownDescription: localize('aiCli.claude.allowBypassPermissions', "Offer **Bypass permissions** in the mode picker of Claude chats (Claude runs every tool without asking). Only use it in isolated environments. Takes effect for conversations started after the change."),
			},
			[AiCliSetting.SessionsRecap]: {
				type: 'boolean',
				default: true,
				scope: ConfigurationScope.MACHINE,
				markdownDescription: localize('aiCli.sessions.recap', "After each finished turn of a Claude session, show the CLI's own `/recap` of the conversation (the goal, where it stands, the next step) in the Sessions view instead of its last message. Each recap is one short request on the conversation's warm prompt cache, billed like any other."),
			},
			[AiCliSetting.AgentTerminalsRunInShell]: {
				type: 'boolean',
				default: false,
				scope: ConfigurationScope.MACHINE,
				description: localize('aiCli.agentTerminals.runInShell', "Run agent CLIs started from the agent group's \"+\" menu or the terminal profiles inside your shell, which stays open when the agent exits. Off: the agent runs on its own and its terminal ends with it."),
			},
			[AiCliSetting.SoundNotifications]: {
				type: 'boolean',
				default: false,
				description: localize('aiCli.soundNotifications', "Play a sound when an agent session (a Claude chat, `claude` in a terminal, an OMP tab) finishes its turn or needs your input."),
			},
			[AiCliSetting.OmpEnabled]: {
				type: 'boolean',
				default: false,
				scope: ConfigurationScope.MACHINE,
				markdownDescription: localize('aiCli.omp.enabled', "Offer **New OMP Tab (Experimental)**: the `omp` coding agent's TUI drawn as a page (its Tern Surface Protocol), its file writes tracked like those of Claude."),
			},
			[AiCliSetting.OmpCliPath]: {
				type: 'string',
				default: '',
				scope: ConfigurationScope.MACHINE,
				description: localize('aiCli.omp.cliPath', "Full path to the `omp` executable used by OMP tabs. Leave empty to use the `omp` found on PATH or in a well-known install location."),
			},
			[`${CLAUDE_CHAT_APPEARANCE_SECTION}.fontSize`]: {
				type: 'number',
				default: CLAUDE_CHAT_APPEARANCE_DEFAULTS.fontSize,
				minimum: CLAUDE_CHAT_APPEARANCE_LIMITS.fontSize.min,
				maximum: CLAUDE_CHAT_APPEARANCE_LIMITS.fontSize.max,
				description: localize('aiCli.claude.chat.fontSize', "Text size of Claude chats, in pixels. The whole chat is scaled."),
			},
			[`${CLAUDE_CHAT_APPEARANCE_SECTION}.fontFamily`]: {
				type: 'string',
				default: CLAUDE_CHAT_APPEARANCE_DEFAULTS.fontFamily,
				description: localize('aiCli.claude.chat.fontFamily', "Font of the text in Claude chats. Leave empty to use the workbench font."),
			},
			[`${CLAUDE_CHAT_APPEARANCE_SECTION}.codeFontFamily`]: {
				type: 'string',
				default: CLAUDE_CHAT_APPEARANCE_DEFAULTS.codeFontFamily,
				markdownDescription: localize('aiCli.claude.chat.codeFontFamily', "Font of commands and code in Claude chats. Leave empty to use `#editor.fontFamily#`."),
			},
			[`${CLAUDE_CHAT_APPEARANCE_SECTION}.lineHeight`]: {
				type: 'number',
				default: CLAUDE_CHAT_APPEARANCE_DEFAULTS.lineHeight,
				minimum: CLAUDE_CHAT_APPEARANCE_LIMITS.lineHeight.min,
				maximum: CLAUDE_CHAT_APPEARANCE_LIMITS.lineHeight.max,
				description: localize('aiCli.claude.chat.lineHeight', "Line height of Claude chats, in pixels."),
			},
			[`${CLAUDE_CHAT_APPEARANCE_SECTION}.rowGap`]: {
				type: 'number',
				default: CLAUDE_CHAT_APPEARANCE_DEFAULTS.rowGap,
				minimum: CLAUDE_CHAT_APPEARANCE_LIMITS.rowGap.min,
				maximum: CLAUDE_CHAT_APPEARANCE_LIMITS.rowGap.max,
				description: localize('aiCli.claude.chat.rowGap', "Space between the messages of Claude chats, in pixels."),
			},
			[`${CLAUDE_CHAT_APPEARANCE_SECTION}.columnMaxWidth`]: {
				type: 'number',
				default: CLAUDE_CHAT_APPEARANCE_DEFAULTS.columnMaxWidth,
				minimum: CLAUDE_CHAT_APPEARANCE_LIMITS.columnMaxWidth.min,
				maximum: CLAUDE_CHAT_APPEARANCE_LIMITS.columnMaxWidth.max,
				description: localize('aiCli.claude.chat.columnMaxWidth', "Widest the conversation column of Claude chats gets, in pixels. 0 uses the full width."),
			},
		},
	});

	Registry.as<IConfigurationMigrationRegistry>(WorkbenchExtensions.ConfigurationMigration).registerConfigurationMigrations([
		// Settings of the AI CLI Diff View extension, now built in.
		...RENAMED.map(([from, to]) => ({
			key: from,
			migrateFn: (value: unknown) => [[from, { value: undefined }], [to, { value }]] as [string, { value: unknown }][],
		})),
		// Deprecated text file lists: merged into includedPaths as .gitignore patterns.
		...LEGACY_INCLUDE_KEYS.map(key => ({
			key: `ai-cli-diff-view.${key}`,
			migrateFn: (value: unknown, valueAccessor: (key: string) => unknown) => {
				const included = [
					...stringList(valueAccessor(AiCliSetting.IncludedPaths)),
					...stringList(valueAccessor('ai-cli-diff-view.includedPaths')),
				];
				for (const pattern of stringList(value).map(v => legacyToPattern(key, v))) {
					if (!included.includes(pattern)) {
						included.push(pattern);
					}
				}
				return [[`ai-cli-diff-view.${key}`, { value: undefined }], [AiCliSetting.IncludedPaths, { value: included }]] as [string, { value: unknown }][];
			},
		})),
	]);
}

const RENAMED: readonly [string, AiCliSetting][] = [
	['ai-cli-diff-view.supportedFileDetectionMode', AiCliSetting.SupportedFileDetectionMode],
	['ai-cli-diff-view.includedPaths', AiCliSetting.IncludedPaths],
	['ai-cli-diff-view.excludedPaths', AiCliSetting.ExcludedPaths],
	['ai-cli-diff-view.respectGitignore', AiCliSetting.RespectGitignore],
	['ai-cli-diff-view.maxFileLines', AiCliSetting.MaxFileLines],
	['ai-cli-diff-view.maxAutoOpenDiffs', AiCliSetting.MaxAutoOpenDiffs],
	['ai-cli-diff-view.baselineScanConcurrency', AiCliSetting.BaselineScanConcurrency],
	['ai-cli-diff-view.burstDetectionEnabled', AiCliSetting.BurstDetectionEnabled],
	['ai-cli-diff-view.burstDetectionWindowMs', AiCliSetting.BurstDetectionWindowMs],
	['ai-cli-diff-view.burstDetectionThreshold', AiCliSetting.BurstDetectionThreshold],
	['ai-cli-diff-view.burstDetectionHoldMs', AiCliSetting.BurstDetectionHoldMs],
	['ai-cli-diff-view.agentModeStyle', AiCliSetting.AgentModeStyle],
	['ai-cli-diff-view.revealInExplorer', AiCliSetting.RevealInExplorer],
	['ai-cli-diff-view.claudeCliPath', AiCliSetting.ClaudeCliPath],
	['ai-cli-diff-view.claudeAllowBypassPermissions', AiCliSetting.ClaudeAllowBypassPermissions],
	['ai-cli-diff-view.ompCliPath', AiCliSetting.OmpCliPath],
	['ai-cli-diff-view.soundNotificationsEnabled', AiCliSetting.SoundNotifications],
];
