import * as vscode from 'vscode';
import { DiffManager } from '../diff/diffManager';
import { IAiRunner } from '../runner/aiRunner';
import { createRunner } from '../runner/runnerFactory';
import { notify } from '../util/notify';

export interface CommandDeps {
  diffManager: DiffManager;
  context: vscode.ExtensionContext;
  getRunner(): IAiRunner | undefined;
  setRunner(runner: IAiRunner): void;
  openPendingFileInAgent?(filePath: string): boolean;
}

export function registerAllCommands(deps: CommandDeps): void {
  const { diffManager, context } = deps;

  async function ensureRunner(): Promise<IAiRunner | undefined> {
    if (deps.getRunner()) {
      return deps.getRunner();
    }

    try {
      const result = await createRunner(diffManager);
      deps.setRunner(result.runner);
      return result.runner;
    } catch (err: unknown) {
      vscode.window.showErrorMessage(err instanceof Error ? err.message : String(err));
      return undefined;
    }
  }

  context.subscriptions.push(
    vscode.commands.registerCommand('ai-cli-diff-view.startSession', async () => {
      const workingDir = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
      const runner = await ensureRunner();
      if (!runner) {
        return;
      }

      const toolLabel = runner.toolName.charAt(0).toUpperCase() + runner.toolName.slice(1);
      const prompt = await vscode.window.showInputBox({
        title: `AI CLI Diff: Start ${toolLabel} Session`,
        prompt: `Enter a prompt for ${toolLabel}`,
        placeHolder: 'e.g. "Add JSDoc comments to all functions"',
        ignoreFocusOut: true,
      });
      if (!prompt) {
        return;
      }

      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `AI CLI Diff (${toolLabel})`, cancellable: false },
        async (progress) => {
          progress.report({ message: 'Starting session...' });
          const onProgress = (step: string): void => {
            progress.report({ message: step });
          };

          try {
            await runner.run(prompt, workingDir, () => {}, onProgress);
            notify(`${toolLabel} session complete.`);
          } catch (err: unknown) {
            const message = err instanceof Error ? err.message : String(err);
            vscode.window.showErrorMessage(`${toolLabel} session failed: ${message}`);
          }
        }
      );
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('ai-cli-diff-view.openPendingFile', async (filePath?: string) => {
      if (!filePath || typeof filePath !== 'string') {
        return;
      }

      try {
        if (deps.openPendingFileInAgent?.(filePath)) {
          return;
        }
        await diffManager.openDiff(filePath);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        vscode.window.showErrorMessage(`AI CLI Diff: could not open file - ${message}`);
      }
    })
  );
}
