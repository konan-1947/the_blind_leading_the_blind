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
  /** Settings as core has them (the diff webview's skeleton reads `editor.*`). */
  getConfiguration: (section: string): WorkspaceConfiguration => ({
    get: <T>(key: string, defaultValue: T): T => {
      const value = host().getConfiguration?.(`${section}.${key}`);
      return value === undefined ? defaultValue : value as T;
    },
  }),
  onDidChangeTextDocument: unavailableEvent as Event<{ readonly document: TextDocument }>,
  onDidChangeConfiguration: unavailableEvent as Event<{ affectsConfiguration(section: string): boolean }>,
  applyEdit: (_edit: WorkspaceEdit): Promise<boolean> => unavailable(),
};

// --- diffWebviewPanel.ts (the extension's diff editor). Only its HTML builder runs in core;
// the provider around it is core's AiCliDiffWebview, so the rest is typed here but never called.

function unavailable(): never {
  throw new Error('vscode: not available in the agent UI bundle');
}
function unavailableEvent(): Disposable {
  return unavailable();
}

export interface Disposable {
  dispose(): unknown;
}
export type Event<T> = (listener: (e: T) => unknown) => Disposable;
export interface CancellationToken {
  readonly isCancellationRequested: boolean;
}
export interface WorkspaceConfiguration {
  get<T>(key: string, defaultValue: T): T;
}

export enum EndOfLine { LF = 1, CRLF = 2 }
export enum ColorThemeKind { Light = 1, Dark = 2, HighContrast = 3, HighContrastLight = 4 }

export class Position {
  constructor(readonly line: number, readonly character: number) { }
}
export class Range {
  constructor(readonly start: Position, readonly end: Position) { }
}
export class WorkspaceEdit {
  replace(_uri: Uri, _range: Range, _newText: string): void {
    unavailable();
  }
}

export interface TextDocument {
  readonly uri: Uri;
  readonly eol: EndOfLine;
  readonly lineCount: number;
  getText(): string;
  lineAt(line: number): { readonly range: Range };
  save(): Promise<boolean>;
}

export interface WebviewPanel {
  readonly webview: Webview & {
    options: { enableScripts?: boolean; localResourceRoots?: Uri[] };
    html: string;
    postMessage(message: unknown): Promise<boolean>;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    readonly onDidReceiveMessage: Event<any>;
  };
  readonly onDidDispose: Event<void>;
  dispose(): void;
}

export interface CustomTextEditorProvider {
  resolveCustomTextEditor(document: TextDocument, webviewPanel: WebviewPanel, token: CancellationToken): void | Promise<void>;
}

export const window = {
  get activeColorTheme(): { readonly kind: ColorThemeKind } {
    return unavailable();
  },
  onDidChangeActiveColorTheme: unavailableEvent as Event<unknown>,
};

export const commands = {
  executeCommand: (_command: string, ..._args: unknown[]): Promise<unknown> => unavailable(),
};
