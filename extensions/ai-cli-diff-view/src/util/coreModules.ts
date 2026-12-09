import * as path from 'path';
import * as vscode from 'vscode';

/**
 * Nạp một module Node có sẵn trong app (node-pty, @xterm/headless,
 * @xterm/addon-serialize) thay vì mang bản riêng trong extension.
 *
 * Thứ tự thử: `<appRoot>/node_modules` (chạy dev), rồi
 * `node_modules.asar.unpacked` (module native khi đóng gói), rồi
 * `node_modules.asar`.
 */
export function loadCoreModule<T>(name: string): T {
  const appRoot = vscode.env.appRoot;
  const candidates = [
    path.join(appRoot, 'node_modules', name),
    path.join(appRoot, 'node_modules.asar.unpacked', name),
    path.join(appRoot, 'node_modules.asar', name),
  ];
  let lastError: unknown;
  for (const candidate of candidates) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return require(candidate) as T;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`Cannot load ${name} from ${appRoot}`);
}
