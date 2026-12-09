/**
 * gitCommitted.ts
 *
 * Agent mode kiểu Watch: core's git HEAD watcher sees a commit in the reflog
 * and calls `ai-cli-diff-view._gitCommitted(folder, sha)`. The committed content
 * becomes the baseline of the committed pending files (files fully committed
 * leave pending). Reading a commit needs git, which core does not run; this
 * moves to the AI CLI host later.
 */

import * as vscode from 'vscode';
import { DiffManager } from '../diff/diffManager';
import { committedFiles, contentAt } from './gitCommitReader';

export function registerGitCommitted(diffManager: DiffManager): vscode.Disposable {
  return vscode.commands.registerCommand('ai-cli-diff-view._gitCommitted', async (folderPath: string, sha: string) => {
    try {
      const { root, files } = await committedFiles(folderPath, sha);
      const pending = files.filter((file) => diffManager.hasPendingDiff(file));
      if (pending.length === 0) { return; }
      const entries = await Promise.all(pending.map(async (filePath) => ({
        filePath,
        content: await contentAt(root, sha, filePath),
      })));
      await diffManager.rebaseSnapshots(entries);
    } catch {
      // git missing or the commit unreadable: the files simply stay pending.
    }
  });
}
