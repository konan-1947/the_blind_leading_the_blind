import * as vscode from 'vscode';
import * as path from 'path';
import { DiffManager } from './diffManager';
import { notify } from '../util/notify';

/** Normalize path helper */
function normalizePath(filePath: string): string {
  const fsPath = vscode.Uri.file(path.resolve(filePath)).fsPath;
  return process.platform === 'win32' ? fsPath.toLowerCase() : fsPath;
}

export class NavigationManager {
  constructor(private readonly diffManager: DiffManager) {}

  /**
   * Chuyển sang file tiếp theo trong danh sách pending diffs.
   */
  async nextFile(): Promise<void> {
    await this.navigate(1);
  }

  /**
   * Quay lại file trước đó trong danh sách pending diffs.
   */
  async prevFile(): Promise<void> {
    await this.navigate(-1);
  }

  private async navigate(direction: number): Promise<void> {
    const count = this.diffManager.getPendingCount();
    if (count === 0) {
      notify('No files with pending diffs.');
      return;
    }

    const currentEditor = vscode.window.activeTextEditor;
    const currentPath = currentEditor ? normalizePath(currentEditor.document.uri.fsPath) : '';

    // Nếu chỉ còn 1 file pending: nếu user đang đứng ở file khác thì mở diff đó ngay.
    if (count === 1) {
      const onlyFile = this.diffManager.getPendingFileAt(0)!;
      if (normalizePath(onlyFile) !== currentPath) {
        await this.diffManager.openDiff(onlyFile);
      }
      return;
    }

    let currentIndex = currentPath ? this.diffManager.getPendingIndex(currentPath) : -1;
    // Nếu không tìm thấy file hiện tại (đang ở file khác không có diff),
    // chọn biên phù hợp theo hướng để điều hướng không bị wrap.
    if (currentIndex === -1) {
      currentIndex = direction > 0 ? 0 : count - 1;
    } else {
      const targetIndex = currentIndex + direction;
      if (targetIndex < 0 || targetIndex >= count) {
        return;
      }
      currentIndex = targetIndex;
    }

    const targetPath = this.diffManager.getPendingFileAt(currentIndex)!;
    await this.diffManager.openDiff(targetPath);
  }

}
