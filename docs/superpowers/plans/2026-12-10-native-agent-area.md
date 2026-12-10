# CP14 — Vùng editor native chính là "Agent panel" của bạn

## Bối cảnh
Hiện tại (CP13) panel Agent là **một trang webview** (iframe chạy bundle `agentUi.js`). Vì vậy:
- panel load sau workbench;
- file tab chỉ là Monaco trong iframe, nên **không có** Go to Definition, IntelliSense, hover hay lỗi;
- dữ liệu phải gửi qua lại bằng postMessage, dễ có lỗi lúc khởi động.

Chủ dự án muốn **làm giàu editor của mình và đặt làm mặc định**, coi như viết lại phần xem file của VS Code:
- một hàng tab duy nhất chứa terminal, Claude UI, OMP và file, nhìn như extension;
- file có đủ tính năng native (Go to Definition…), dù ở kiểu Watch hay Review;
- kiểu Review (Accept/Reject từng hunk) vẫn giữ, nhưng **không** mặc định (mặc định là Watch);
- terminal dùng **terminal native** của VS Code;
- không cần "chế độ xem thường" nữa;
- Settings và merge editor chỉ là các tab trong cùng vùng editor.

Hướng làm: **sửa thẳng vùng editor native của fork** (thanh tab, CSS, menu) để nó trở thành panel Agent, rồi bỏ trang webview Agent.

## Kiến trúc
- **Vùng editor = panel Agent, luôn bật.** Không còn bật/tắt Agent mode: `toggleAgentMode`, `exit`, nút "Agent mode" và view "AI CLI" cũ đều bỏ.
- **Thanh tab.** Dùng thanh tab editor của core, thêm class `aicli-agent-area` lên các container theo mẫu `contrib/modernUI/browser/modernUI.contribution.ts:103-232`. CSS chép số đo của extension (`ai-cli-ui/agent/src/terminal/terminalHtml.ts:264-359`):
  - strip cao 38px; tab cao 26px, rộng 72–180px, bo góc 7px, độ mờ .7, tab active có nền editor kèm viền và bóng;
  - nút × hiện khi hover;
  - nút "+" ngay sau tab cuối.
- **Nút "+".** Dùng `IEditorGroupMenuIds.tabsBarAddTab`, có sẵn trong core (`multiEditorTabsControl.ts:289-295`); truyền `menuIds` qua `EditorPart.getGroupViewOptions()` (`editorPart.ts:680`). Menu gồm:
  - Terminal, Claude UI, OMP (experimental);
  - "Start an agent" với các CLI tìm thấy, có phím 1–9.
- **Nút bên phải** (Sessions có badge, Pending, Introduce, Settings): `MenuId.EditorTitle` với `when` theo Agent area. Ẩn breadcrumbs và các nút editor không cần, ví dụ split.
- **Chấm trạng thái trên tab** (working / needs / doneUnseen / idle / error, kèm màu và nhịp nháy như `sessionRowsHtml.ts:34-38`):
  - lấy từ `IAiCliSessionsService.rows()` (`sessions/aiCliCoreSessions.ts`) theo `key` / `tabId`;
  - hiện bằng `getLabelExtraClasses()` của input cộng CSS;
  - riêng `TerminalEditorInput` thêm một hook nhỏ trong fork: class phụ lấy từ một registry, tại `terminalEditorInput.ts:205-219`.
- **Tab terminal = terminal editor native.** Tạo bằng `terminalService.createTerminal({config, location:{viewColumn: editorGroupToColumn(...)}})`.
  - Khôi phục sau reload: dùng persistent sessions sẵn có của core.
  - Agent CLI: hồi sinh `lookupAgents` / `createAgentTerminal` / profile từ `agentTerminals.ts` (`git show 09587f7^:…/agentTerminals/agentTerminals.ts`).
  - Session `claude` trong terminal: key `terminal:<instanceId>`, đã có từ CP10 (`claudeTerminals.ts`).
- **Tab Claude UI / OMP = webview editor.**
  - Hồi sinh `claudeUi/claudeChats.ts`, `claudeUiHtml.ts` và `omp/ompTabs.ts` (`git show b642f3c^:…`), có resolver và `webview.state` để giữ qua reload.
  - Giữ nguyên interface `IAiCliClaudeChats` / `IAiCliOmpTabs`.
  - Chuyển một lần các tab chat trong storage `aiCli.agentTabs` thành editor.
  - Bỏ `chatEditorsMigration.ts`.
- **Tab file = editor chữ native**, có Go to Definition, IntelliSense, lỗi, Ctrl+S.
  - **Watch (mặc định):**
    - dòng AI thêm tô xanh; dòng AI xoá hiện bằng view zone đỏ (mẫu `notebook/browser/diff/inlineDiff/notebookCellDiffDecorator.ts`, `renderLines`);
    - thanh header gồm: người sửa, ↑↓ hunk, Mark seen, ⋯ (Revert file). Đây là overlay widget, thay cho header của `fileTab.js`;
    - khi AI đang sửa file thì hiện thanh lock "X is changing this file".
  - **Review:** cùng editor đó, thêm nút Accept/Reject trên từng hunk (mẫu `mergeEditor/browser/view/conflictActions.ts`: view zone cộng content widget).
    - Phím: Ctrl+Y/N, F7/Shift+F7, Ctrl+Shift+Y/Z (cả file), Alt+H/L (đổi file).
    - Hunk tính bằng `linesDiffComputers.getDefault()`; hồi sinh `common/hunks.ts` cùng test (`git show 4dca527^:…`). Hành động gọi `IAiCliDiffService.acceptHunk` / `rejectHunk` / `accept` / `revert`.
- **Chia pane và kéo tab:** dùng editor group của core. Mở file luôn vào group đang active, "Open to side" thì tách group. Go to Definition, Explorer, Search, Quick Open và link trong terminal đều tự thành tab, không cần route thêm.
- **Popup native** (giữ giao diện của trang cũ, mở dạng ContextView hoặc modal trong workbench):
  - **Sessions menu:** dòng session giống `sessionRowsHtml.ts`. Dữ liệu từ `common/agentPage/sessionRows.ts`. Hành động: focus tab, rename, close, send/wait result, Mark seen.
  - **Pending:** cây file pending (`common/treeOrder.ts`, `sessionGroups.ts`), ảnh mèo, Accept All (ẩn ở Watch).
  - **Settings:** form như trang cũ, lưu bằng logic payload/save của `agentPageSettings.ts`. Font và theme terminal ghi vào `terminal.integrated.*`; bảng màu terminal áp qua hook mới trong `xtermTerminal.ts` `getXtermTheme` (fork).
  - **Introduce:** slideshow 8 ảnh từ `media/introduce/`, tự mở ở lần đầu (`aiCli.introduce.seen`).
- **Bỏ** (ở PR cuối):
  - `agentPage/{agentPanel,agentPageController,agentPageFeatures,agentPages,agentViews,agentUi}` và `agentMode/agentMode*` dạng panel;
  - trang diff webview (`aiCliDiffWebview*`, `AiCliDiffEditorInput` webview);
  - `ai-cli-ui/agent/` và bước build `media/agent`;
  - API pty trong host (CP13 PR 3) nếu không còn dùng;
  - các test tương ứng.
  - `IAiCliDiffEditorService` giữ interface, đổi cài đặt sang editor native.

## Chia việc cho sub agent (mỗi agent một worktree, một nhánh, một PR; tôi review, merge, kiểm trên app dev)
**Đợt 1 (song song, ít đụng nhau):**
1. **A — Thanh tab và "+":**
   - class `aicli-agent-area` cùng CSS thanh tab, `getGroupViewOptions` với `tabsBarAddTab`;
   - menu "+" (terminal native, agent CLI, Claude UI, OMP qua command);
   - nút phải trên EditorTitle (tạm gọi command cũ);
   - chấm trạng thái (registry class phụ, hook `TerminalEditorInput`);
   - luôn bật lúc khởi động (BlockRestore), ẩn breadcrumbs.
2. **B — Claude UI và OMP thành webview editor:** hồi sinh `claudeChats` / `ompTabs` / `claudeUiHtml` theo bundle `claude-ui` hiện tại (một chunk), resolver và persistence, chuyển dữ liệu từ `aiCli.agentTabs`, nối sessions (`tabId`) và tab links.
3. **C — Thay đổi của AI trong editor native:**
   - `common/hunks.ts`;
   - editor contribution cho file pending: decoration và view zone (Watch), header (Mark seen, ↑↓, Revert), thanh lock;
   - kiểu Review với nút Accept/Reject từng hunk, các phím tắt;
   - `IAiCliDiffEditorService` cài lại theo hướng native.

**Đợt 2 (sau khi A, B, C vào main):**

4. **D — Popup native:** Sessions, Pending, Settings (kèm hook theme và font terminal), Introduce.
5. **E — Dọn dẹp:** bỏ trang webview Agent, trang diff webview, `ai-cli-ui/agent`, Agent mode bật/tắt, view cũ và các API không còn dùng; cập nhật README, ROADMAP (CP14), SMOKE, keybindings; đóng gói; đo lại RAM.

**Mỗi agent phải:**
- đọc báo cáo khám phá (tôi dán phần liên quan vào prompt);
- tạo symlink `node_modules`, `ai-cli-ui/node_modules`, `.build`, `build/node_modules`;
- không commit `out` / `node_modules`;
- không gửi prompt cho Claude;
- không đụng `~/.claude` và `~/.omp`;
- nếu chạy app thì dùng profile riêng và cổng 9335 trở lên, và chỉ tắt tiến trình của chính mình;
- commit kèm dòng Co-Authored-By, PR kèm dòng Generated with Claude Code;
- không force-push, không tự merge (tôi merge).

## File chính
- `src/vs/workbench/browser/parts/editor/{editorPart.ts,multiEditorTabsControl.ts,media/*.css}`
- `src/vs/workbench/contrib/terminal/browser/{terminalEditorInput.ts,xterm/xtermTerminal.ts}` (hook nhỏ)
- `src/vs/workbench/contrib/aiCli/browser/` thêm thư mục mới `agentArea/` (thanh tab, menu, popup), `claudeUi/`, `omp/`, `diff/` (decorations, hunk widgets, actions)
- `src/vs/workbench/contrib/aiCli/{browser,electron-browser}/aiCli.contribution.ts`, `common/{aiCli.ts,aiCliConfiguration.ts,hunks.ts}`
- Tài liệu: `docs/superpowers/plans/2026-12-10-native-agent-area.md` (bản sao kế hoạch này), `ROADMAP.md` (CP14)

## Kiểm tra
- **Mỗi PR:** `npx tsc -p src/tsconfig.json --noEmit`, `npm run valid-layers-check`, eslint và hygiene trên các file đổi, `./scripts/test.sh --runGlob "**/aiCli/**/*.test.js"` (cộng test mới cho hunks, decorations, menu, persistence).
- **Trên app dev** (cổng 9333, reload bằng "Developer: Reload Window" thật), chụp màn hình so với extension:
  - mở app là thấy hàng tab của bạn, không chớp file cũ;
  - "+" tạo terminal native, Claude UI, OMP và agent CLI;
  - chấm trạng thái đổi theo session;
  - file mở có Go to Definition, kết quả nhảy thành tab mới;
  - shell ngoài sửa file: Watch tô xanh/đỏ, Mark seen chạy; Review có Accept/Reject từng hunk và file trên đĩa đúng;
  - chia pane, kéo tab;
  - reload thì tab terminal, Claude và OMP còn nguyên;
  - các popup Sessions, Pending, Settings, Introduce;
  - Settings của VS Code và merge editor mở thành tab.
- **Cuối CP14:** đóng gói `vscode-linux-x64`, chạy smoke trên bản đóng gói, `bench-diff.mts 20 50` (mục tiêu: hết mức +3,7 GB).
