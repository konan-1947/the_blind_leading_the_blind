import * as vscode from 'vscode';

/**
 * Opens the file with its normal editor in a group beside, keeping focus where it is.
 * In Agent mode the core locks the agent group, so it never lands on top of the agent.
 */
export async function openBeside(fsPath: string): Promise<void> {
  await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(fsPath), {
    viewColumn: vscode.ViewColumn.Beside,
    preserveFocus: true,
  });
}
