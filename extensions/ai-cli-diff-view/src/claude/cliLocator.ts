/**
 * cliLocator.ts
 *
 * Finds the Claude Code CLI that backs the SDK. The search runs in core's AI CLI host
 * (src/vs/platform/aiCli/node/claudeCliLocator.ts, with the user's shell PATH); the
 * setting is core's `aiCli.claude.cliPath`.
 */

import * as vscode from 'vscode';

export type ClaudeCliSource = 'setting' | 'path' | 'known-location' | 'bundled';

export interface ClaudeCliLocation {
  path: string;
  source: ClaudeCliSource;
}

export const CLAUDE_CLI_SETTING = 'aiCli.claude.cliPath';

export async function locateClaudeCli(): Promise<ClaudeCliLocation | undefined> {
  try {
    return await vscode.commands.executeCommand<ClaudeCliLocation | undefined>('_aiCli.host.locateClaudeCli');
  } catch {
    return undefined;
  }
}

export function configuredClaudeCli(): string {
  const value = vscode.workspace.getConfiguration().get<string>(CLAUDE_CLI_SETTING, '');
  return typeof value === 'string' ? value.trim() : '';
}

export function describeMissingCli(configured?: string): string {
  if (configured) {
    return `Claude CLI was not found at the configured path: ${configured}. Set "${CLAUDE_CLI_SETTING}" to the full path of the claude executable (on Windows: claude.exe or cli.js, not a .cmd shim).`;
  }
  return `Claude CLI was not found. Install Claude Code (npm install -g @anthropic-ai/claude-code, or the native installer) and sign in once with \`claude\`, or set "${CLAUDE_CLI_SETTING}".`;
}
