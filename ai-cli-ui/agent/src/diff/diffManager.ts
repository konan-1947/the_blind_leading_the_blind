// tbltb: type stub. The extension's DiffManager lives in core now (IAiCliDiffService); the bundled
// HTML code only needs this shape (copied from the extension's diffManager.ts).
import type * as vscode from 'vscode';

export interface DiffPreviewMetadata {
  filePath: string;
  additions: number;
  deletions: number;
  hunks: number;
}

/** What diffWebviewPanel.ts calls; core's AiCliDiffWebview does that work, so none of it runs here. */
export interface DiffManager {
  readonly onDidChangeDiffs: (listener: () => void) => vscode.Disposable;
  registerPanel(filePath: string, panel: vscode.WebviewPanel): void;
  unregisterPanel(filePath: string, panel: vscode.WebviewPanel): void;
  getSnapshotContent(filePath: string): string | undefined;
  applyHunkAcceptFromWebview(filePath: string, newOriginal: string, newCurrent: string): Promise<void>;
  applyHunkRejectFromWebview(filePath: string, newOriginal: string, newCurrent: string): Promise<void>;
  accept(filePath: string): Promise<void>;
  revert(filePath: string): Promise<void>;
  setLastCursor(filePath: string, line: number, column: number, topLine?: number): void;
  getPendingCount(): number;
  getPendingIndex(filePath: string): number;
  getPendingFileAt(index: number): string | undefined;
  openDiff(filePath: string, options?: { preserveFocus?: boolean }): Promise<void>;
}
