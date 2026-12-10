/**
 * The per-file diff editor's page, from the extension's diffWebviewPanel.ts (verbatim). Its HTML
 * builder is a private method of the extension's CustomTextEditorProvider; core's AiCliDiffWebview
 * does the provider's work, so only the builder is called, on a provider that is never resolved.
 */
import type * as vscode from 'vscode';
import { DiffEditorProvider } from './src/diff/diffWebviewPanel';

export function buildDiffEditorHtml(args: { webview: vscode.Webview; extensionUri: vscode.Uri }): string {
  const provider = new DiffEditorProvider(args.extensionUri, undefined as never) as unknown as {
    buildHtml(webview: vscode.Webview): string;
  };
  return provider.buildHtml(args.webview);
}
