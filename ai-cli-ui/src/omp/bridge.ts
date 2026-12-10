/**
 * OMP2 UI: messages between this iframe and the terminal webview around it.
 *
 * Up: `acquireVsCodeApi().postMessage({ omp: message })`: the editor turns these into OMP host
 * messages; they never reach the Claude agent.
 * Down: `{ type: 'omp', msg }`, msg being a TSP message or `{ t: 'exit' }`.
 */
import type { TspMessage } from './doc';
import { vscodeApi } from '../vscodeApi';

export type OmpUp =
  | { type: 'hello' }
  | { type: 'input'; data: string }
  | { type: 'tspEvent'; event: Record<string, unknown> }
  | { type: 'image'; mime: string; data: string }
  | { type: 'focus'; focused: boolean }
  | { type: 'open'; href: string }
  | { type: 'dropFiles'; paths: string[] }
  /** a file that has no path here (dropped from outside, pasted): the host saves it */
  | { type: 'file'; name: string; data: string }
  /** Ctrl+V with no text the page can read: the host reads the OS clipboard's file list */
  | { type: 'pasteClipboard' }
  | { type: 'restart' }
  /** the page's size in omp's cells (8x17 px, as the hello reply says) */
  | { type: 'resize'; cols: number; rows: number };

export function sendUp(message: OmpUp): void {
  vscodeApi().postMessage({ omp: message });
}

let lastSize = '';

/** Tells the editor the page's size in cells, when it changed */
export function reportSize(): void {
  const cols = Math.max(20, Math.floor(window.innerWidth / 8));
  const rows = Math.max(5, Math.floor(window.innerHeight / 17));
  if (!window.innerWidth || `${cols}x${rows}` === lastSize) return;
  lastSize = `${cols}x${rows}`;
  sendUp({ type: 'resize', cols, rows });
}

/** Listens for the parent's TSP messages; returns the disposer. */
export function onDown(handler: (msg: TspMessage) => void): () => void {
  const listen = (event: MessageEvent) => {
    const data = event.data;
    if (!data || data.type !== 'omp' || !data.msg) return;
    handler(data.msg as TspMessage);
  };
  window.addEventListener('message', listen);
  return () => window.removeEventListener('message', listen);
}
