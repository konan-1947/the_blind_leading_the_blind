// Stand-in for the `vscode` module: only what the bundled HTML code calls.
import { host, type AgentUiUri } from './host';

export type Uri = AgentUiUri;
export interface Webview {
  asWebviewUri(uri: AgentUiUri): AgentUiUri;
  readonly cspSource: string;
}

export const Uri = {
  joinPath: (base: AgentUiUri, ...segments: string[]): AgentUiUri => host().joinPath(base, ...segments),
  file: (fsPath: string): AgentUiUri => host().file(fsPath),
};

export const workspace = {
  getWorkspaceFolder: (uri: AgentUiUri) => host().getWorkspaceFolder(uri),
  asRelativePath: (pathOrUri: string | AgentUiUri, includeWorkspaceFolder?: boolean) => host().asRelativePath(pathOrUri, includeWorkspaceFolder),
};
