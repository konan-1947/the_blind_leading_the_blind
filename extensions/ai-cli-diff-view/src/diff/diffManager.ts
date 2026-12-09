/**
 * diffManager.ts
 *
 * The pending state (baselines, attribution, accept / revert) lives in core
 * (src/vs/workbench/contrib/aiCli): this is the extension's view of it. It keeps
 * a mirror of the pending files and who wrote them, refreshed when core calls
 * `ai-cli-diff-view._onDidChangeState`, so the extension's views (Pending Files,
 * Agent mode, session rows) can read it synchronously; everything else is a
 * `_aiCli.*` command. Goes away as those views move into core (Checkpoint 6).
 */

import * as path from 'path';
import * as vscode from 'vscode';
import { calculateHunks, Hunk } from './hunkCalculator';
import { fromLf, toLf } from './eol';
import { detectLanguageId } from './language';
import { SessionKey } from './sessionKey';

function normalizePath(filePath: string): string {
  const fsPath = vscode.Uri.file(path.resolve(filePath)).fsPath;
  return process.platform === 'win32' ? fsPath.toLowerCase() : fsPath;
}

function isFileNotFound(error: unknown): boolean {
  return error instanceof vscode.FileSystemError && error.code === 'FileNotFound';
}

export interface DiffPreviewFile {
  filePath: string;
  originalContent: string;
  currentContent: string;
  language: string;
  hunks: Hunk[];
}

/** Lightweight data for navigators that must not receive file contents. */
export interface DiffPreviewMetadata {
  filePath: string;
  additions: number;
  deletions: number;
  hunks: number;
}

/** One pending file as core reports it (`_aiCli.getState`). */
interface CorePendingFile {
  readonly uri: string;
  readonly existedBefore: boolean;
  readonly writes: readonly { sessionKey: SessionKey; turn: number; at: number }[];
}

interface MirroredFile {
  /** fsPath with the case core knows the file by. */
  readonly display: string;
  readonly writes: CorePendingFile['writes'];
}

/** A session the extension runs, for core's attribution (`_aiCli.setSessions`). */
export interface SessionState {
  readonly key: SessionKey;
  readonly turn: number;
  readonly busy: boolean;
  readonly label?: string;
}

/** Core commands (src/vs/workbench/contrib/aiCli/browser/diff/aiCliBridge.ts). */
const core = {
  snapshotBefore: (uri: vscode.Uri, key: SessionKey | undefined, alreadyWritten: boolean) =>
    vscode.commands.executeCommand<void>('_aiCli.snapshotBefore', uri, key, alreadyWritten),
  recordWrite: (uri: vscode.Uri, key: SessionKey | undefined, at?: number) =>
    vscode.commands.executeCommand<void>('_aiCli.recordWrite', uri, key, at),
  reattributeWrite: (uri: vscode.Uri, key: SessionKey, near: number) =>
    vscode.commands.executeCommand<void>('_aiCli.reattributeWrite', uri, key, near),
  renameSessionKey: (from: SessionKey, to: SessionKey) =>
    vscode.commands.executeCommand<void>('_aiCli.renameSessionKey', from, to),
  setSessions: (sessions: readonly SessionState[]) =>
    vscode.commands.executeCommand<void>('_aiCli.setSessions', sessions),
  notifyContentChanged: (uri: vscode.Uri) =>
    vscode.commands.executeCommand<void>('_aiCli.notifyContentChanged', uri),
  getState: () => vscode.commands.executeCommand<CorePendingFile[]>('_aiCli.getState'),
  getBaseline: (uri: vscode.Uri) =>
    vscode.commands.executeCommand<{ content: string; existedBefore: boolean } | undefined>('_aiCli.getBaseline', uri),
  getStats: () =>
    vscode.commands.executeCommand<{ uri: string; additions: number; deletions: number; hunks: number }[]>('_aiCli.getStats'),
  importLegacyState: (snapshots: Record<string, unknown>, attribution: string | undefined) =>
    vscode.commands.executeCommand<void>('_aiCli.importLegacyState', snapshots, attribution),
  openDiff: (uri: vscode.Uri, options?: { preserveFocus?: boolean }) =>
    vscode.commands.executeCommand<boolean>('_aiCli.openDiff', uri, options),
  acceptFile: (uri: vscode.Uri, inPlace: boolean) => vscode.commands.executeCommand<void>('_aiCli.acceptFile', uri, inPlace),
  revertFile: (uri: vscode.Uri, inPlace: boolean) => vscode.commands.executeCommand<void>('_aiCli.revertFile', uri, inPlace),
  acceptHunk: (uri: vscode.Uri, newOriginal: string, newCurrent: string) =>
    vscode.commands.executeCommand<void>('_aiCli.acceptHunk', uri, newOriginal, newCurrent, true),
  rejectHunk: (uri: vscode.Uri, newOriginal: string, newCurrent: string) =>
    vscode.commands.executeCommand<void>('_aiCli.rejectHunk', uri, newOriginal, newCurrent, true),
  acceptAll: () => vscode.commands.executeCommand<number>('_aiCli.acceptAll'),
  markSeen: (uris: readonly vscode.Uri[]) => vscode.commands.executeCommand<number>('_aiCli.markSeen', uris),
  rebaseSnapshots: (entries: readonly { uri: vscode.Uri; content: string | null }[]) =>
    vscode.commands.executeCommand<number>('_aiCli.rebaseSnapshots', entries),
  getActiveDiff: () => vscode.commands.executeCommand<string | undefined>('_aiCli.getActiveDiff'),
  getOpenDiffs: () => vscode.commands.executeCommand<string[]>('_aiCli.getOpenDiffs'),
};

/** Where the extension kept its state before core owned it (handed to core once). */
const LEGACY_SNAPSHOTS_KEY = 'ai-cli-diff.snapshots';
const LEGACY_ATTRIBUTION_KEY = 'ai-cli-diff.attribution';
/** Also kept by the extension's git watcher, now core's `aiCli.lastHeadByFolder`. */
const LEGACY_HEAD_KEY = 'ai-cli-diff.lastHeadByFolder';

export class DiffManager implements vscode.Disposable {
  private readonly _onDidChangeDiffs = new vscode.EventEmitter<void>();
  /** Pending files or their content changed (coalesced in core). */
  public readonly onDidChangeDiffs = this._onDidChangeDiffs.event;
  private readonly _onDidChangeAttribution = new vscode.EventEmitter<void>();
  /** Who wrote which pending file changed (coalesced in core). */
  public readonly onDidChangeAttribution = this._onDidChangeAttribution.event;

  /** normalized path -> pending file, in Pending Files tree order (core's order). */
  private mirror = new Map<string, MirroredFile>();
  private index = new Map<string, number>();
  private refreshing: Promise<void> | undefined;
  private refreshAgain = false;
  private readonly disposables: vscode.Disposable[] = [];

  constructor(private readonly context: vscode.ExtensionContext) {
    this.disposables.push(
      this._onDidChangeDiffs,
      this._onDidChangeAttribution,
      vscode.commands.registerCommand('ai-cli-diff-view._onDidChangeState', (kind: 'diffs' | 'attribution') => this.onCoreChanged(kind)),
    );
  }

  /** Hands the state an older version kept in this extension to core, then loads the mirror. */
  async start(): Promise<void> {
    const state = this.context.workspaceState;
    const snapshots = state.get<Record<string, unknown>>(LEGACY_SNAPSHOTS_KEY);
    const attribution = state.get<Record<string, unknown>>(LEGACY_ATTRIBUTION_KEY);
    if (snapshots !== undefined || attribution !== undefined) {
      try {
        await core.importLegacyState(snapshots ?? {}, attribution && JSON.stringify(attribution));
        await state.update(LEGACY_SNAPSHOTS_KEY, undefined);
        await state.update(LEGACY_ATTRIBUTION_KEY, undefined);
      } catch (err) {
        console.error('[ai-cli-diff] handing the pending state to core failed:', err);
      }
    }
    if (state.get(LEGACY_HEAD_KEY) !== undefined) {
      await state.update(LEGACY_HEAD_KEY, undefined);
    }
    await this.refresh();
    this._onDidChangeDiffs.fire();
  }

  dispose(): void {
    for (const d of this.disposables) { d.dispose(); }
    this.disposables.length = 0;
  }

  private async onCoreChanged(kind: 'diffs' | 'attribution'): Promise<void> {
    await this.refresh();
    if (kind === 'diffs') {
      this._onDidChangeDiffs.fire();
    } else {
      this._onDidChangeAttribution.fire();
    }
  }

  /** Reloads the mirror; calls made while one runs are merged into one more. */
  private refresh(): Promise<void> {
    if (this.refreshing) {
      this.refreshAgain = true;
      return this.refreshing;
    }
    this.refreshing = (async () => {
      do {
        this.refreshAgain = false;
        let state: CorePendingFile[] = [];
        try {
          state = (await core.getState()) ?? [];
        } catch (err) {
          console.error('[ai-cli-diff] reading the pending state failed:', err);
        }
        const mirror = new Map<string, MirroredFile>();
        for (const file of state) {
          const uri = vscode.Uri.parse(file.uri);
          if (uri.scheme !== 'file') { continue; }
          mirror.set(normalizePath(uri.fsPath), { display: uri.fsPath, writes: file.writes ?? [] });
        }
        this.mirror = mirror;
        this.index = new Map([...mirror.keys()].map((key, i): [string, number] => [key, i]));
      } while (this.refreshAgain);
    })().finally(() => { this.refreshing = undefined; });
    return this.refreshing;
  }

  private uriOf(filePath: string): vscode.Uri {
    return vscode.Uri.file(this.getDisplayPath(path.resolve(filePath)));
  }

  // ---- Writes reported by the CLIs this extension runs ----

  /**
   * A known writer is about to write `filePath` (PreToolUse hook, runner), or
   * just did (`alreadyWritten`: OMP does not wait). Core records `key` as the
   * writer and takes the baseline: the watcher's copy, else the disk.
   */
  async snapshotBefore(filePath: string, key?: SessionKey, alreadyWritten = false): Promise<void> {
    await core.snapshotBefore(this.uriOf(filePath), key, alreadyWritten);
  }

  /** `key` undefined: core asks which session is the only busy one (see setSessions). */
  recordWrite(filePath: string, key: SessionKey | undefined, at = Date.now()): void {
    void core.recordWrite(this.uriOf(filePath), key, at);
  }

  /** A late source (transcript) says `key` wrote the file around `near`. */
  reattributeWrite(filePath: string, key: SessionKey, near: number): void {
    void core.reattributeWrite(this.uriOf(filePath), key, near);
  }

  renameSessionKey(from: SessionKey, to: SessionKey): void {
    void core.renameSessionKey(from, to);
  }

  /** The sessions and their turns, for writes whose writer the source does not know. */
  setSessions(sessions: readonly SessionState[]): void {
    void core.setSessions(sessions);
  }

  notifyPendingContentChanged(filePath: string): void {
    if (this.hasPendingDiff(filePath)) {
      void core.notifyContentChanged(this.uriOf(filePath));
    }
  }

  // ---- Reading the mirror ----

  hasPendingDiff(filePath: string): boolean {
    return this.mirror.has(normalizePath(filePath));
  }

  /** Pending files with core's case, in Pending Files tree order; compare with normalizePath. */
  getPendingFiles(): string[] {
    return [...this.mirror.values()].map((file) => file.display);
  }

  getPendingIndex(filePath: string): number {
    return this.index.get(normalizePath(filePath)) ?? -1;
  }

  /** The path to show for a file: core's spelling of a pending file, else the input. */
  getDisplayPath(filePath: string): string {
    return this.mirror.get(normalizePath(filePath))?.display ?? filePath;
  }

  /** Sessions that wrote a pending file, latest write first. */
  sessionsOf(filePath: string): SessionKey[] {
    return [...(this.mirror.get(normalizePath(filePath))?.writes ?? [])]
      .sort((a, b) => b.at - a.at)
      .map((e) => e.sessionKey);
  }

  /** Pending files `key` wrote, in Pending Files order. */
  pendingFilesOf(key: SessionKey): string[] {
    return [...this.mirror.values()]
      .filter((file) => file.writes.some((e) => e.sessionKey === key))
      .map((file) => file.display);
  }

  /** Pending files whose latest write by `key` was before `before`. */
  pendingFilesWrittenBefore(key: SessionKey, before: number): string[] {
    return [...this.mirror.values()]
      .filter((file) => file.writes.some((e) => e.sessionKey === key && e.at < before))
      .map((file) => file.display);
  }

  /** The file of the active diff editor, else of the first open one. */
  async getActiveFilePath(): Promise<string | undefined> {
    const active = (await core.getActiveDiff()) ?? (await core.getOpenDiffs())?.[0];
    return active ? vscode.Uri.parse(active).fsPath : undefined;
  }

  // ---- Resolving ----

  async openDiff(filePath: string, options?: { preserveFocus?: boolean }): Promise<void> {
    await core.openDiff(this.uriOf(filePath), options);
  }

  /** Keeps the file as it is; the next pending file opens. */
  async accept(filePath: string): Promise<void> {
    await core.acceptFile(this.uriOf(filePath), false);
    await this.refresh();
  }

  /** Writes the baseline back (deletes a created file); the next pending file opens. */
  async revert(filePath: string): Promise<void> {
    await core.revertFile(this.uriOf(filePath), false);
    await this.refresh();
  }

  async acceptAllPending(): Promise<number> {
    const count = await core.acceptAll();
    await this.refresh();
    return count ?? 0;
  }

  /** Agent mode Watch: the files count as seen and leave pending. */
  async markSeen(filePaths: readonly string[]): Promise<number> {
    const uris = filePaths.filter((p) => this.hasPendingDiff(p)).map((p) => this.uriOf(p));
    if (uris.length === 0) { return 0; }
    const count = await core.markSeen(uris);
    await this.refresh();
    return count ?? 0;
  }

  /** Watch: a commit's content becomes the baseline (`content` null = not in the commit). */
  async rebaseSnapshots(entries: readonly { filePath: string; content: string | null }[]): Promise<number> {
    const pending = entries.filter((e) => this.hasPendingDiff(e.filePath));
    if (pending.length === 0) { return 0; }
    const count = await core.rebaseSnapshots(pending.map((e) => ({ uri: this.uriOf(e.filePath), content: e.content })));
    await this.refresh();
    return count ?? 0;
  }

  // ---- Agent mode preview (terminal panel) ----

  /** Both sides in LF for the aggregate Agent preview: the baseline and the current content. */
  async getDiffPreviewFile(filePath: string): Promise<DiffPreviewFile | undefined> {
    if (!this.hasPendingDiff(filePath)) { return undefined; }
    const uri = this.uriOf(filePath);
    const baseline = await core.getBaseline(uri);
    if (!baseline) { return undefined; }

    let currentContent = '';
    const key = normalizePath(filePath);
    const document = vscode.workspace.textDocuments.find((d) => d.uri.scheme === 'file' && normalizePath(d.uri.fsPath) === key);
    if (document) {
      currentContent = document.getText();
    } else {
      try {
        currentContent = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
      } catch (err) {
        if (!isFileNotFound(err)) { return undefined; }
      }
    }

    const originalLf = toLf(baseline.content);
    const currentLf = toLf(currentContent);
    const hunks = calculateHunks(originalLf, currentLf);
    if (hunks.length === 0 && baseline.existedBefore) { return undefined; }
    return {
      filePath: uri.fsPath,
      originalContent: originalLf,
      currentContent: currentLf,
      language: detectLanguageId(uri.fsPath),
      hunks,
    };
  }

  /** Counters of every pending file, in Pending Files order (computed and cached in core). */
  async getDiffPreviewMetadata(): Promise<DiffPreviewMetadata[]> {
    const stats = (await core.getStats()) ?? [];
    const result: DiffPreviewMetadata[] = [];
    for (const s of stats) {
      const uri = vscode.Uri.parse(s.uri);
      if (uri.scheme === 'file') {
        result.push({ filePath: uri.fsPath, additions: s.additions, deletions: s.deletions, hunks: s.hunks });
      }
    }
    return result;
  }

  /** Apply a manual edit made in the aggregate preview to the workspace document. */
  async applyPreviewEdit(filePath: string, newCurrent: string): Promise<void> {
    const document = await vscode.workspace.openTextDocument(this.uriOf(filePath));
    const expanded = fromLf(newCurrent, document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n');
    if (document.getText() === expanded) { return; }
    const edit = new vscode.WorkspaceEdit();
    const fullRange = new vscode.Range(new vscode.Position(0, 0), document.lineAt(document.lineCount - 1).range.end);
    edit.replace(document.uri, fullRange, expanded);
    await vscode.workspace.applyEdit(edit);
  }

  async savePreviewFile(filePath: string): Promise<void> {
    const document = await vscode.workspace.openTextDocument(this.uriOf(filePath));
    await document.save();
  }

  /** Accept a complete file without opening a native editor tab. */
  async acceptFromPreview(filePath: string): Promise<void> {
    if (!this.hasPendingDiff(filePath)) { return; }
    await core.acceptFile(this.uriOf(filePath), true);
    await this.refresh();
  }

  /** Revert a complete file without opening a native editor tab. */
  async revertFromPreview(filePath: string): Promise<void> {
    if (!this.hasPendingDiff(filePath)) { return; }
    await core.revertFile(this.uriOf(filePath), true);
    await this.refresh();
  }

  /** Both sides in LF, as the preview computed them after accepting one hunk. */
  async acceptHunkFromPreview(filePath: string, newOriginal: string, newCurrent: string): Promise<void> {
    if (!this.hasPendingDiff(filePath)) { return; }
    await core.acceptHunk(this.uriOf(filePath), newOriginal, newCurrent);
    await this.refresh();
  }

  async rejectHunkFromPreview(filePath: string, newOriginal: string, newCurrent: string): Promise<void> {
    if (!this.hasPendingDiff(filePath)) { return; }
    await core.rejectHunk(this.uriOf(filePath), newOriginal, newCurrent);
    await this.refresh();
  }
}
