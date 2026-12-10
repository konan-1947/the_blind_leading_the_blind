// tbltb: type stub. The extension's DiffManager lives in core now (IAiCliDiffService); the bundled
// HTML code only needs this shape (copied from the extension's diffManager.ts).
export interface DiffPreviewMetadata {
  filePath: string;
  additions: number;
  deletions: number;
  hunks: number;
}
