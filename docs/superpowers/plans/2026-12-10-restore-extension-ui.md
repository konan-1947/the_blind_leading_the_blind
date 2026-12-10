# CP13 — Đưa lại nguyên giao diện của extension AI CLI Diff View, chạy trong core

## Bối cảnh
Đợt port CP3–CP11 đã đưa phần logic vào core, nhưng **thay giao diện** của extension bằng giao diện native:
- diff editor native và multi-diff;
- các view "AI Changes" và "Sessions";
- chat và OMP thành editor riêng;
- terminal của core có menu "+";
- Agent mode chuyển thành group bị khoá;
- walkthrough thay cho slideshow Introduce.

Rồi extension bị xoá (PR #53). Chủ dự án muốn **giữ nguyên y hệt giao diện cũ, chỉ chuyển nó thành chức năng của core**.

Đã chốt:
- Xoá các UI native thay thế, chỉ còn UI cũ.
- Mỗi lần mở cửa sổ đều vào Agent mode, kể cả khi lần trước đã thoát.
- `aiCli.agentMode.style` mặc định là `watch` ("Watch (view only)").

Phần backend của core đã chạy và có test, nên **giữ nguyên**:
- `IAiCliDiffService`, watcher và git HEAD watcher;
- `AiCliSessionMonitor`, `IAiCliSessionsService`, tabLinks;
- các bước nhận dữ liệu cũ, âm thanh;
- host AI CLI (Agent SDK, OMP, findAgentClis, readClipboardFiles, claudeProcesses).

Giao diện cũ (webview, HTML, JS, CSS, ảnh) lấy **nguyên văn** từ commit `ec7d421` (bản 6.3.1 đã gỡ khoá lộ R1 và đoạn trích R2). Chỉ phần "keo" dùng `vscode.*` được viết lại bằng service của core.

## Cách làm
- **Tài nguyên giữ nguyên văn** đặt ở `ai-cli-ui/agent/`. Thư mục này đã nằm ngoài hygiene và eslint, giống `ai-cli-ui`.
  - Gồm `res/webview/**` (paneLayout, sessionsMenu, fileTab, aggregateDiff, claudeFrame, monacoColorize, diff.monaco.*, preview/*) và `media/**` (xterm, icons, introduce, file-icons, ảnh mèo, svg).
  - Các bộ dựng HTML cũ (`terminalHtml.ts`, `brandIcons`, `terminalThemes`, `terminalTypes`, CSS/JS client của `sessionRowsHtml` và `pendingTree`, HTML của `agentChangesPanel`, `diffWebviewPanel.buildHtml`) chỉ sửa dòng import, nhờ một shim `vscode` thay URI, CSP và nonce bằng `{{RES}}`, `{{CSP}}`, `{{NONCE}}`.
- **`ai-cli-ui/agent/build.mts`** chạy trong `npm --prefix ai-cli-ui run build`:
  - dựng sẵn các template `agentPage.html`, `pendingFiles.html`, `diffEditor.html`;
  - chép tài nguyên và thư viện: monaco-editor 0.49 `min`, marked UMD, dompurify, mermaid, codicons;
  - kết quả ra `src/vs/workbench/contrib/aiCli/browser/media/agent/` (gitignore, đóng gói qua `build/next/resources.ts`).
- **Lúc chạy**, core đọc template rồi điền `asWebviewUri`, `webviewGenericCspSource` và nonce.
- **Những gì render HTML lúc chạy** được port sang TS của core ở `common/agentPage/`: `renderPendingTree`, `renderSessionList`, `buildSessionRows`. Bộ tính hunk cũ cũng port sang (`hunkCalculator` cùng Myers `diffArrays` của jsdiff), để diff hiện **đúng y** như cũ.
- **pty chạy trong host AI CLI**: API pty chung, mirror qua `@xterm/headless` + serialize để dựng lại màn hình.
- **Phía renderer** có kho tab `IAiCliAgentTabs` và một controller cho mỗi trang (port `TerminalPanelProvider`), dịch giao thức tin nhắn cũ sang service của core.
- **Giữ interface `IAiCliDiffEditorService`**, chỉ thay phần cài đặt, nên watcher và test của nó không đổi.

## Các PR (mỗi PR một nhánh, tự duyệt và merge; sau mỗi PR app vẫn chạy)
1. **`aicli/cp13-plan`** — chỉ tài liệu.
   - Kế hoạch `docs/superpowers/plans/2026-12-10-restore-extension-ui.md`.
   - ROADMAP thêm CP13.
   - Kế hoạch cũ ghi rõ các quyết định UI của CP4–CP10 đã bị thay.
2. **`aicli/cp13-assets`** — đường dẫn tài nguyên, chưa đổi gì nhìn thấy được.
   - Chép tài nguyên và template.
   - Sửa `ai-cli-ui/package.json` (monaco-editor 0.49.0, bước build agent), `.gitignore`, `build/next/resources.ts`, `checkCyclicDependencies` `BUNDLED_DIRS`, `.eslint-ignore`.
   - Thêm mục vào cgmanifest và ThirdPartyNotices.
   - `browser/agentPage/agentAssets.ts` cùng test.
3. **`aicli/cp13-host-pty`** — pty trong host.
   - Thêm `platform/aiCli/common/pty.ts` và `node/pty/{ptySession,ptySessions,freshEnv}.ts`, `node/fontInstaller.ts`.
   - `IAiCliHost` thêm `createPty`, `writePty`, `resizePty`, `restartPty`, `closePty`, `snapshotPtys`, `installFont` cùng các sự kiện; dữ liệu gửi theo lô.
   - Pid của shell được thêm vào gốc của `claudeProcesses`, để `claude` chạy trong tab terminal vẫn được nhận là session.
   - Test node.
4. **`aicli/cp13-agent-page`** — view "AI CLI" ở thanh bên (`WebviewViewPane` + `IWebviewViewService`).
   - Có: tab terminal, chia pane, settings (font, theme terminal lưu storage APPLICATION `aiCli.agentTerminal.settings`, còn lại vào setting `aiCli.*`), cài font, Introduce (`aiCli.introduce.seen`), `preventAltMenuFocus`.
   - Test cho kho tab và controller, dùng host và webview giả.
5. **`aicli/cp13-chat-omp-tabs`** — tab Claude và OMP là iframe trong trang, như cũ.
   - Trả 55 file `ai-cli-ui/src` về bản `ec7d421`: transport `{__claudeUi}`, vite build một chunk.
   - Chuyển tiếp tin nhắn sang `sendClaudeUiMessage`, `onClaudeUiTabRequest`, `startOmp`, `sendOmpMessage`.
   - Lưu tab vào storage `aiCli.agentTabs`.
   - Chuyển một lần các editor `aiCli.claudeChat` / `aiCli.omp` đang được khôi phục thành tab trong trang.
   - `legacyTabsImport` ghi vào kho tab mới.
   - Xoá `claudeChats.ts`, `claudeUiHtml.ts`, `claudeUiCommands.ts`, `omp/ompTabs.ts`.
6. **`aicli/cp13-page-features`** — menu Sessions, lớp phủ Pending, file tab của Watch, diff tổng hợp, preview file.
   - Port `sessionRows`, `sessionListHtml`, `pendingTreeHtml`, `previewKind` và `legacyHunks`, kèm test golden lấy từ hàm cũ.
   - `_aiCli.openWatchFile` mở file tab trong trang.
   - Xoá `watchFileTabs.ts` và `aiCliSessionsView.ts`.
7. **`aicli/cp13-agent-mode`** — panel Agent cũ.
   - Agent mode mở webview editor `aiCli.agentPage` "Agent Terminal", đặt `workbench.editor.showTabs` = none rồi trả lại khi thoát, và dọn giá trị sót lại lúc khởi động.
   - Port `autoRouteTab`, theo dõi file mở bên cạnh, `revealInExplorer`.
   - View "PENDING FILES" (`aiCli.agentChanges`).
   - **Khởi động luôn vào Agent mode**: bỏ `WAS_ACTIVE_KEY`, gỡ khoá group sót lại.
   - Đổi mặc định `aiCli.agentMode.style` thành `watch`.
   - Xoá `aiCliChangesView.ts`, `aiCliViews.ts`, `agentTerminals.ts` (menu "+" và profile; setting `runInShell`), `auxiliaryBarAutoHide.ts`, walkthrough `aiCli`.
8. **`aicli/cp13-diff-webview`** — diff Monaco từng file như cũ.
   - Thêm `AiCliDiffWebviewInput` (dirty, save, revert theo model) và `aiCliDiffWebviewService` cài đặt `IAiCliDiffEditorService`.
   - Hunk lấy từ `legacyHunks`.
   - Tin nhắn `acceptHunk`, `rejectHunk`, `editModified`, `acceptAll`, `rejectAll`, `next`, `prev`, `save`, `undo`, `redo`.
   - Phím tắt: Ctrl+Y/N/F7 nằm trong webview. Ctrl+Shift+Y/Z và Alt+H/L giữ đúng bảng trong `docs/ai-cli/keybindings.md` mà bạn đã duyệt (không đè Redo ở mọi nơi). Ctrl+Shift+A vẫn bỏ, vì `startSession` đã xoá.
   - Xoá `aiCliDiffEditor*`, `aiCliMultiDiffSource.ts`, `aiCliHunkActions.ts` và các context key liên quan.
9. **`aicli/cp13-docs`** — README, ROADMAP, SMOKE (viết lại theo luồng cũ), keybindings, hunk-differences; smoke trên Linux và kiểm bản đóng gói.

## File chính
- `src/vs/workbench/contrib/aiCli/electron-browser/aiCli.contribution.ts`
- `src/vs/platform/aiCli/common/aiCliHost.ts`, `src/vs/platform/aiCli/node/aiCliHost.ts`
- `src/vs/workbench/contrib/aiCli/browser/agentMode/agentModeService.ts`
- `src/vs/workbench/contrib/aiCli/browser/sessions/aiCliCoreSessions.ts`
- `src/vs/workbench/contrib/aiCli/common/aiCliConfiguration.ts`
- `ai-cli-ui/` (`package.json`, `vite.config.mts`, `agent/`), `build/next/resources.ts`

## Kiểm tra
- **Mỗi PR:**
  - `env -u ELECTRON_RUN_AS_NODE ./scripts/test.sh --grep AiCli`;
  - test node của `platform/aiCli`;
  - `npx tsc -p src/tsconfig.json --noEmit`, `npm run valid-layers-check`;
  - eslint và hygiene trên các file đã đổi;
  - `npm run compile-ai-cli-ui`, `check-ai-cli-ui`.
- **Chạy app dev** với profile riêng (dựng lại bộ script e2e qua cổng debug, vì thư mục scratchpad cũ đã mất) và chụp màn hình để so với bản extension cũ:
  - side view, panel Agent, tab và pane;
  - chat Claude, OMP;
  - lớp phủ Pending, menu Sessions, Settings ("Watch (view only)"), Introduce;
  - diff Monaco với nút Accept/Reject;
  - diff tổng hợp, file tab của Watch;
  - reload giữ tab;
  - mở app là vào Agent mode.
- **Cuối CP13:** đóng gói `vscode-linux-x64` (dự kiến nặng thêm khoảng 20–25 MB vì Monaco và mermaid) rồi chạy benchmark `bench-diff.mts`.

## Rủi ro
- `WebviewViewPane` chạy không cần extension, và `retainContextWhenHidden` cho view: nếu thiếu thì dựng lại trang từ snapshot, như extension cũ đã làm.
- iframe srcdoc/blob và fetch tài nguyên dưới CSP của webview core: kiểm ở PR 5.
- Phím bị webview nuốt mất (Alt+H/L, Ctrl+Shift+Y): kiểm tay.
- pty phải qua hai chặng IPC: gửi theo lô, và đo bằng lệnh `yes`.
- Quy mô: khoảng 9k dòng tài nguyên chép nguyên văn, khoảng +7k dòng TS mới, khoảng −5k dòng UI native. PR 5–7 lớn nhất.
