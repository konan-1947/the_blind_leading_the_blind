/**
 * coreDiff.ts
 *
 * Bridge to the native AI CLI diff editor in the app core
 * (src/vs/workbench/contrib/aiCli/browser/diff). The extension still owns the
 * pending state: it mirrors every baseline into the core and opens/closes the
 * diff editors through these internal commands. Goes away once the state
 * moves into the core (Checkpoint 5).
 */

import * as vscode from 'vscode';

/** Scheme of the left side of a native AI CLI diff. */
export const BASELINE_SCHEME = 'ai-cli-baseline';

function run<T>(command: string, ...args: unknown[]): Thenable<T | undefined> {
  return vscode.commands.executeCommand<T>(command, ...args).then(undefined, (err) => {
    console.error(`[ai-cli-diff] ${command} failed:`, err);
    return undefined;
  });
}

export const coreDiff = {
  setBaseline(file: vscode.Uri, content: string, existedBefore: boolean): void {
    void run('_aiCli.setBaseline', file.toString(), content, existedBefore);
  },
  setBaselines(entries: readonly { uri: vscode.Uri; content: string; existedBefore: boolean }[]): void {
    if (entries.length === 0) { return; }
    void run('_aiCli.setBaselines', entries.map((e) => ({ uri: e.uri.toString(), content: e.content, existedBefore: e.existedBefore })));
  },
  clearBaseline(file: vscode.Uri): void {
    void run('_aiCli.clearBaseline', file.toString());
  },
  clearAll(): void {
    void run('_aiCli.clearAll');
  },
  async openDiff(file: vscode.Uri, options?: { preserveFocus?: boolean }): Promise<boolean> {
    return (await run<boolean>('_aiCli.openDiff', file.toString(), options)) === true;
  },
  /** With `reopenAsText` each diff tab of the file becomes its text editor, in place. */
  async closeDiff(file: vscode.Uri, reopenAsText: boolean): Promise<void> {
    await run('_aiCli.closeDiff', file.toString(), reopenAsText);
  },
  async closeAllDiffs(): Promise<void> {
    await run('_aiCli.closeAllDiffs');
  },
};

/** The file shown by a native AI CLI diff tab, if `tab` is one. */
export function diffTabFile(tab: vscode.Tab | undefined): vscode.Uri | undefined {
  const input = tab?.input;
  return input instanceof vscode.TabInputTextDiff && input.original.scheme === BASELINE_SCHEME
    ? input.modified
    : undefined;
}

/** Files with a native AI CLI diff tab open, in tab order. */
export function openDiffTabFiles(): vscode.Uri[] {
  const files: vscode.Uri[] = [];
  for (const group of vscode.window.tabGroups.all) {
    for (const tab of group.tabs) {
      const file = diffTabFile(tab);
      if (file) { files.push(file); }
    }
  }
  return files;
}
