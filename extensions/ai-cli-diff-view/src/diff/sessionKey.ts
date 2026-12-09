/**
 * sessionKey.ts
 *
 * Who wrote a pending file (Agent mode kiểu Watch). The ledger itself lives in
 * core (src/vs/workbench/contrib/aiCli/common/attributionLedger.ts).
 */

/**
 * Id ổn định của một session: id tab terminal (Claude UI / OMP / terminal),
 * `ext:<claudeSessionId>` cho session `claude` ngoài cửa sổ này, `runner` cho built-in runner,
 * hoặc UNKNOWN_SESSION khi không biết ai ghi.
 */
export type SessionKey = string;
export const UNKNOWN_SESSION: SessionKey = 'unknown';

/** Key of a Claude UI conversation whose tab is not known yet (renamed to the tab id once it is). */
export function claudeSessionKey(sessionId: string): SessionKey {
  return 'claude-sid:' + sessionId;
}
