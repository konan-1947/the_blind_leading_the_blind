# Agent UI (old extension webviews)

The UI of the AI CLI Diff View extension, kept as it was and hosted by core (CP13,
`docs/superpowers/plans/2026-12-10-restore-extension-ui.md`).

Copied verbatim from the extension at commit `ec7d421` (`extensions/ai-cli-diff-view/`):

- `res/webview/**`: the scripts and styles the webviews load by URL.
- `media/**`: xterm build, icons, Introduce slides, file icons, images.
- `src/**`: the extension's HTML code (Agent page, pending tree, sessions list, hunk calculator,
  the per-file diff editor's `diffWebviewPanel.ts` with its `eol.ts` and `language.ts`).

Changes against the extension, all marked `tbltb:` in the code:

- `src/terminal/terminalTypes.ts`: `agentModeStyle` defaults to `watch`.
- `src/diff/diffManager.ts`, `src/omp2/tspEngine.ts`: type stubs only (the real code is in core).

`diffEditorHtml.ts` exports the diff editor's page builder (a private method of the extension's
`DiffEditorProvider`); core's `AiCliDiffWebview` does the provider's other work. The renderer has no
`process`: `vite.config.mts` imports the one in `shims/node.ts` into the modules that read
`process.platform`.

`vite.config.mts` bundles `index.ts` (which re-exports `src/`) into `agentUi.js`, resolving
`vscode` and `path` to `shims/`, which forward to functions core passes in through `configure()`.
It also copies `res/`, `media/` and the libraries listed in `VENDOR` to
`src/vs/workbench/contrib/aiCli/browser/media/agent/` (gitignored).

Build: `npm run compile-ai-cli-ui` from the repository root.

## Third-party code

| Library | Version | License | Used by |
|---|---|---|---|
| monaco-editor (`min/vs`) | 0.49.0 | MIT | diff editor, aggregate diff, code preview |
| marked (UMD) | see `package-lock.json` | MIT | Markdown preview |
| dompurify | see `package-lock.json` | MPL-2.0 OR Apache-2.0 | Markdown preview |
| mermaid | see `package-lock.json` | MIT | Mermaid preview |
| diff (bundled into `agentUi.js`) | 9.0.0 | BSD-3-Clause | hunk calculator |
| xterm.js (`media/xterm`, committed build) | as in the extension | MIT | Agent page terminals |

The build copies each library's license file next to it under `vendor/<lib>/`.
