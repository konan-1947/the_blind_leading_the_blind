/**
 * aiCliConfig.ts
 *
 * The baseline / diff / Agent mode settings are registered by the app core as
 * `aiCli.*` (src/vs/workbench/contrib/aiCli/common/aiCliConfiguration.ts),
 * which migrates the old `ai-cli-diff-view.*` values. Keys here are relative
 * to the `aiCli` section.
 */

import * as vscode from 'vscode';

export const AI_CLI_SECTION = 'aiCli';

export const AiCliKey = {
  supportedFileDetectionMode: 'supportedFileDetectionMode',
  includedPaths: 'includedPaths',
  excludedPaths: 'excludedPaths',
  respectGitignore: 'respectGitignore',
  maxFileLines: 'maxFileLines',
  maxAutoOpenDiffs: 'maxAutoOpenDiffs',
  baselineScanConcurrency: 'baselineScanConcurrency',
  burstDetectionEnabled: 'burstDetection.enabled',
  burstDetectionWindowMs: 'burstDetection.windowMs',
  burstDetectionThreshold: 'burstDetection.threshold',
  burstDetectionHoldMs: 'burstDetection.holdMs',
  agentModeStyle: 'agentMode.style',
  revealInExplorer: 'revealInExplorer',
} as const;

export function aiCliConfig(): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration(AI_CLI_SECTION);
}

/** Whether a configuration change touches one of the given `aiCli` keys. */
export function affectsAiCli(e: vscode.ConfigurationChangeEvent, ...keys: (keyof typeof AiCliKey)[]): boolean {
  return keys.some((key) => e.affectsConfiguration(`${AI_CLI_SECTION}.${AiCliKey[key]}`));
}
