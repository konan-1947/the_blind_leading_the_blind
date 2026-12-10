/**
 * The old extension's HTML code runs unchanged in core's renderer. Where it called the `vscode`
 * extension API or Node's `path`, the bundle resolves those imports to the shims in this folder,
 * which forward to functions core passes in through `configure()` before the first call.
 */

export interface AgentUiUri {
  readonly fsPath: string;
  toString(): string;
}

export interface AgentUiHost {
  /** `vscode.Uri.joinPath`. */
  joinPath(base: AgentUiUri, ...segments: string[]): AgentUiUri;
  /** `vscode.Uri.file`. */
  file(fsPath: string): AgentUiUri;
  /** `vscode.workspace.getWorkspaceFolder`. */
  getWorkspaceFolder(uri: AgentUiUri): { uri: AgentUiUri; name: string } | undefined;
  /** `vscode.workspace.asRelativePath`. */
  asRelativePath(pathOrUri: string | AgentUiUri, includeWorkspaceFolder?: boolean): string;
  /** A setting's value (`vscode.workspace.getConfiguration(section).get(key)` asks for `section.key`). */
  getConfiguration?(key: string): unknown;
  /** Node's `process.platform`: the renderer has no `process` (see vite.config.mts). */
  readonly platform: string;
  /** Node's `path` for the platform (core's `vs/base/common/path`). */
  path: {
    sep: string;
    basename(p: string, ext?: string): string;
    extname(p: string): string;
    relative(from: string, to: string): string;
    join(...paths: string[]): string;
    dirname(p: string): string;
  };
}

import { setSep } from './path';

let current: AgentUiHost | undefined;

export function configure(host: AgentUiHost): void {
  current = host;
  setSep(host.path.sep);
}

export function host(): AgentUiHost {
  if (!current) {
    throw new Error('agentUi: configure() was not called');
  }
  return current;
}
