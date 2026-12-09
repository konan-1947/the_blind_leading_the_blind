import * as vscode from 'vscode';
import { aiCliConfig, AiCliKey } from './aiCliConfig';

/**
 * Agent mode có hai kiểu: `review` (accept/revert từng hunk, như Cursor) và `watch` (chỉ xem diff,
 * gắn với session; xem docs/superpowers/specs/2026-12-03-agent-mode-watch-design.md).
 */
export type AgentModeStyle = 'review' | 'watch';

export function getAgentModeStyle(): AgentModeStyle {
  const value = aiCliConfig().get<string>(AiCliKey.agentModeStyle, 'review');
  return value === 'watch' ? 'watch' : 'review';
}
