# Smoke test IDE lần 2 (sau các đợt dọn AI leftovers, telemetry UI, deps, build junk, dead code, telemetry contribs, CDN/alert/devdeps)

- Ngày: 2026-12-08. Người chạy: Claude Code (model `claude-opus-5-5`).
- Bản build: `out/` từ `npm run compile` (mới chạy trước đó), Electron ở `.build/electron/code-oss`. Help: About báo `Code - OSS Dev 1.143.1`, Electron 43.7.7, Chromium 150.0.7871.250, Node 24.21.0.
- Cách chạy:
  `env -u ELECTRON_RUN_AS_NODE -u VSCODE_* VSCODE_SKIP_PRELAUNCH=1 ./scripts/code.sh --user-data-dir <S>/ide/data --extensions-dir <S>/ide/ext --remote-debugging-port=9339 --skip-welcome <S>/ws`
  - **Không** truyền `--disable-workspace-trust` (khác lần 1) để thử được mục j.
  - Cổng CDP đổi từ 9229 sang **9339**, vì 9229 đang bị `workerd` (Cloudflare worker dev) của máy chiếm. Lần chạy đầu ở 9229 báo `Cannot start http server for devtools`; tôi đã tắt phiên đó (SIGTERM), xoá user-data-dir thử và chạy lại.
  - Settings thử: `window.dialogStyle: custom`, `files.simpleDialog.enable: true` (để CDP thao tác được hộp thoại lưu/mở file), `workbench.startupEditor: none`, `extensions.autoUpdate: off`, `extensions.autoCheckUpdates: false`, `update.mode: none`. Thêm `editor.fontSize: 15` và `git.path` (scope `machine`) để thử settingsMerge khi export profile.
  - Điều khiển bằng `playwright-core` (`connectOverCDP`). Nội dung webview (AI CLI Diff, Markdown preview) đọc và bấm bằng CDP thô tới target `iframe` `vscode-webview://…`, chạy JS trong `#active-frame`.
- `<S>` = `/tmp/claude-1000/s/397115864580/scratchpad`. Ảnh ở `<S>/ide/shots/`, log ở `<S>/ide/data/logs/20261208T111431/`, stdout ở `<S>/ide/stdout.log`, script điều khiển ở `<S>/ide/run.cjs`, `<S>/ide/wv.mjs`, `<S>/ide/steps/`.
- Workspace thử: `<S>/ws` (repo git riêng, 2 commit ban đầu, `app.py` sửa, `notes.txt` chưa track, kèm `index.ts`, `tsconfig.json`, `debug.js`, `math.md`, `nb.ipynb`). Thư mục chưa trust: `<S>/untrusted`, `<S>/extra`.
- Không sửa mã nguồn, không chạy lệnh git ghi nào trong repo fork. File duy nhất được tạo trong repo là báo cáo này.

## Kết quả

| # | Mục | Kết quả | Ghi chú | Ảnh |
|---|-----|---------|---------|-----|
| a | Khởi động, log | **Đạt** | Cửa sổ mở bình thường, không toast lỗi. Activity Bar: Explorer, Search, Source Control, Run and Debug, Extensions, Manage. `main.log`, `sharedprocess.log`, `window1/renderer.log`: **0 dòng [error], 0 dòng [warning]**. Không có "service not registered", "command not found", "Cannot find module" hay "depends on UNKNOWN service" ở log nào và cả stdout. Cửa sổ vào thẳng Restricted Mode (banner + mục status bar), không hiện hộp thoại trust. Đây là hành vi upstream: `workspace.trust.startupPrompt` mặc định `never` cả ở HEAD. | `01-startup.png` |
| b | Editor, tìm kiếm, terminal | **Đạt** | Mở README.md qua Ctrl+P, gõ dòng mới, Ctrl+S ghi ra đĩa. Tìm "hello" ra 5 kết quả trong app.py. Terminal: `echo ok-$((40+2)); pwd` in `ok-42` và đúng thư mục. | `05-editor.png`, `06-search.png`, `07-terminal.png` |
| c | Source Control | **Đạt** | Thấy app.py (M), notes.txt (U). Click app.py mở diff "app.py (Working Tree)". "Git: Stage All Changes", nhập message, Ctrl+Enter: commit `smoke test 2 commit` được tạo (đã kiểm tra bằng `git log`). Log **không còn** `_chat.editSessions` (Lỗi 1 lần trước đã hết). | `08-scm-diff.png`, `09-scm-commit.png` |
| d | Extensions / Open VSX | **Đạt** | Tìm "prettier": đứng đầu "Prettier - Code formatter" 10.1M. Mở trang chi tiết (10,124,813 lượt tải, nút Install). Cài "TODO Highlight" (wayou): hiện hộp "Trust Publisher & Install", bấm đồng ý, cài xong và kích hoạt (1ms). | `10-ext-search.png`, `11-ext-detail.png`, `12-ext-installed.png` |
| e | Settings và Profiles | **Đạt** | TOC Settings: Commonly Used, Text Editor, Workbench, Window, Features, Application, Security, Extensions, **không còn nhóm Telemetry**. Tìm "telemetry" ra 6 kết quả, trong đó chỉ `editor.experimental.treeSitterTelemetry` là setting telemetry thật (5 kết quả còn lại khớp mờ chữ "Tree Sitter"/"Experimental"). Mở settings.json được (dạng modal). **Profiles:** tạo profile "SmokeP" được. Export profile Default ra file local: file có `settings`, `extensions`, `globalState`; `git.path` (machine) **bị loại**, `editor.fontSize` **được giữ**, nghĩa là `updateIgnoredSettings` ở chỗ mới chạy đúng. Import lại file này (New Profile ▸ Import Profile… ▸ đường dẫn file) tạo profile "DefaultExport": `settings.json` đúng nội dung, extension TODO Highlight được cài vào profile. Không có lỗi trong log. | `13-settings.png`, `14-settings-telemetry.png`, `15-settings-json.png`, `16`–`26-*.png` |
| f | Command Palette | **Đạt** | "chat", "copilot", "sign in", "tunnel", "Report Issue", "issue", "telemetry", "agent", "experiment", "alert" đều ra "No matching commands". "Sync Account Policy" và "Show Telemetry" chỉ khớp mờ với lệnh khác. Đã chạy được: Help: About, Interactive Editor Playground, Welcome, Get Started with Accessibility Features, List Signal Sounds, List Signal Announcements, Developer: Policy Diagnostics, Accounts: Manage Accounts ("There are no active accounts"). Không chạy Help: View License và Help: Profiles vì hai lệnh này mở trình duyệt ngoài. | `27-help-0..7.png` |
| g | Debug Node (js-debug) | **Đạt** | Đặt breakpoint dòng 3 của debug.js, F5, chọn "Node.js": dừng đúng chỗ ("Paused on breakpoint"), Variables hiện `i = 4` sau vài lần Continue, Call Stack đúng. Bỏ breakpoint và Continue: Debug Console in `total=15`, phiên kết thúc. | `31-debug-stopped.png`, `32-debug-done.png` |
| h | Extension TypeScript | **Đạt** | Mở index.ts: status bar hiện "TypeScript", tsconfig.json, TS 6.0.3. Problems: `Type 'string' is not assignable to type 'number'` ở dòng 7. Hover `greet` ra `function greet(u: User): string`. Gõ `u.` gợi ý `age`, `name`. Không có lỗi kích hoạt nào (đã gỡ tas-client). `out/experimentationService.js` không còn trong `out/`. | `28-ts-problems.png`, `29-ts-hover.png`, `30-ts-suggest.png` |
| i | Markdown preview và KaTeX | **Đạt** | Preview math.md: 2 phần tử `.katex` (1 display), 0 `.katex-error`, nạp `markdown-math/notebook-out/katex.min.css`. Đã thử thêm notebook `nb.ipynb` có ô markdown chứa công thức, vì đây là renderer do `esbuild.notebook.mts` build ra: hiển thị đúng 2 công thức. | `33-md-preview.png`, `34-nb-math.png` |
| j | Workspace trust | **Đạt** | Khởi động ở Restricted Mode, banner "Restricted Mode is intended for safe code browsing…". "Workspaces: Manage Workspace Trust" ▸ Trust: hết Restricted Mode, Git kích hoạt. "Add Folder to Workspace" với `<S>/untrusted`: hiện hộp "Do you trust the authors of the files in this folder?". Chọn Yes: workspace vẫn trusted, explorer có cả 2 folder. Thêm `<S>/extra` và chọn No: workspace chuyển sang Restricted Mode và banner hiện lại. | `03-trust-editor.png`, `04-trusted.png`, `35-add-folder-trust.png`, `36-after-add-folder.png`, `41-add-folder-no.png` |
| k | AI CLI Diff View | **Đạt** | Cài VSIX bằng `scripts/code-cli.sh --install-extension …` báo "successfully installed". Cửa sổ đang chạy tự nhận extension (icon "AI CLI"). Log extension chạy hết từ `activate:start` tới `activate:complete`, không lỗi. Sửa `util.py` (`printf >>`) và `app.py` (`sed`) từ shell: extension tự mở tab "AI CLI Diff" cho cả 2 file. Diff util.py đúng, có Accept/Reject theo hunk và theo file, điều hướng "2 / 2". Bấm Accept (file): util.py giữ thay đổi, extension tự chuyển sang app.py. Diff app.py hiện đúng dòng đỏ/xanh. Bấm Reject (file): app.py trở về bản đã commit. **Lần này không gặp tab trắng** (Lỗi 3 lần trước). Không chạy "Start Claude Session". | `37-aicli-installed.png`, `38-aicli-diff.png`, `39-aicli-app-diff.png`, `40-aicli-reject.png` |

## Danh sách lỗi và cảnh báo trong log

Log: `<S>/ide/data/logs/20261208T111431/`. Trong phiên, cửa sổ tải lại 2 lần: khi workspace chuyển sang multi-root (Untitled Workspace) và khi thêm folder thứ hai. Cả hai lần đều ghi vào cùng `window1/`.

| File | [error] | [warning] |
|------|---------|-----------|
| `main.log` | 0 | 0 |
| `sharedprocess.log` | 0 | 0 |
| `window1/renderer.log` | 0 | 0 |
| `window1/exthost/exthost.log` | 1 | 82 |
| `window1/exthost/vscode.git/Git.log` | 0 | 4 |
| `…/{CSS,HTML,JSON} Language Server.log`, `1-Markdown Language Server.log` | 9 cặp "Debugger listening…" | 0 |
| `terminal.log`, `ptyhost.log`, `extHostTelemetry.log` (0 byte) | 0 | 0 |

Chi tiết:

1. **`exthost.log` [error] `Unable to refresh tree view npm: Canceled`** (11:29:37.594). Dòng này xuất hiện ngay sau `Extension host terminating: received terminate message from renderer`, khi cửa sổ reload do thêm folder. Nguyên nhân là tree view npm đang refresh thì extension host bị huỷ. Lỗi vô hại, upstream cũng có, không liên quan đến đợt dọn.
2. **`[error] Debugger listening on ws://127.0.0.1:…` / `For help, see: https://nodejs.org/…`** (9 cặp, trong log của các language server CSS/HTML/JSON/Markdown). Đây là stderr của server con được chạy với `--inspect` vì đang ở chế độ dev (thấy trong `pgrep`: `code-oss --nolazy --inspect=…`). Output channel ghi stderr ở mức error. Không phải lỗi thật, bản build đóng gói sẽ không có.
3. **82 [warning] dạng "Accessing a resource/window scoped configuration …"** (`search.useIgnoreFiles` ×30, `files.watcherExclude` ×22, `git.blame.ignoreWhitespace` ×8, của typescript/ipynb/markdown-math/js-debug…). Đây là cảnh báo chỉ có ở chế độ dev của upstream, không liên quan đến đợt dọn.
4. **`Git.log` [warning] `[Git][config] git config failed: Failed to execute git`** ×4. Git extension đọc một khoá config không tồn tại (git trả mã khác 0). Upstream cũng có cảnh báo này.

**Không còn** các lỗi của lần 1:
- `command '_chat.editSessions.accept' not found`: đã hết.
- `Extension 'ms-vscode.js-debug' wants API proposal 'browser' but that proposal DOES NOT EXIST`: đã hết. `extensionsProposedApi.ts` giờ hạ các proposal bị gỡ có chủ ý (`removedApiProposals`) xuống mức trace. `package.json` của js-debug vẫn khai báo `"browser"`.
- `Settings not included in settingsLayout.ts: accessibility.signals.chat…`: đã hết.
- `[AccountPolicyGate] apply: state=inactive`: đã hết.

Không tìm thấy lỗi DI ("depends on UNKNOWN service", "service not registered"), "command not found" hay "Cannot find module" ở bất kỳ log nào, kể cả `stdout.log`.

## Ghi chú, không chặn (chưa sửa, chỉ báo)

1. **Export profile vẫn còn lựa chọn "GitHub gist"** (quick pick "Export 'SmokeP' profile as… GitHub gist / Local file"). Nguồn: `extensions/configuration-editing/src/importExportProfiles.ts` (dùng `@octokit/rest` và `vscode.authentication.getSession('github', ['gist', …], { createIfNone: true })`). Thư mục `extensions/` không còn extension `github-authentication`, nên chọn gist nhiều khả năng sẽ treo hoặc báo lỗi thiếu auth provider. **Chưa thử** để tránh gọi mạng. Nếu muốn gỡ hẳn GitHub thì nên bỏ handler này cùng dependency `@octokit/rest` của configuration-editing.
2. **js-debug vẫn hiện "Web App (Integrated Browser)"** trong danh sách chọn debugger khi bấm F5. Integrated Browser đã bị gỡ nên lựa chọn này sẽ không chạy được. Mục này do `.build/builtInExtensions/ms-vscode.js-debug/package.json` (extension tải về) đóng góp, không nằm trong mã nguồn fork. Chưa thử chọn.
3. Settings còn `editor.experimental.treeSitterTelemetry` (`src/vs/editor/common/config/editorConfigurationSchema.ts:116`), mô tả "…and telemetry collected". `telemetry-ui.md` đã ghi nhận. Ngoài ra còn `workbench.settings.enableNaturalLanguageSearch` (tag usesOnlineServices, `preferencesContribution.ts:111`) và `terminal.integrated.tabs.allowAgentCliTitle` (`terminalConfiguration.ts:138`, nhắc tên GitHub Copilot CLI). Không có lỗi, chỉ là phần còn sót.
4. Command Palette còn "Developer: Policy Diagnostics" (đã thu gọn, chạy được) và nhóm "Accounts: …" (framework authentication chung). Chạy không lỗi.
5. Walkthrough "Get Started with Accessibility Features" vẫn còn chữ "chat response" trong mô tả bước "accessibility help dialog". Đây là phần chữ còn sót, không gây lỗi.
6. Main process vẫn ghi shared storage ra **ngoài** `--user-data-dir`, tại `~/.vscode-oss-shared/sharedStorage/state.vscdb` (`wasCreated: false`). Lần 1 đã ghi nhận.
7. Panel AI CLI vẫn nằm ở **Primary** Side Bar, không ở Secondary (giống lần 1, mục g3).
8. Settings, settings.json và Profiles đều mở dạng **modal overlay**. Khi overlay Settings đang focus, Ctrl+Shift+P gõ vào ô tìm kiếm của Settings chứ không mở Command Palette. Có vẻ là thiết kế upstream 1.143, không phải lỗi do dọn.
9. Không có lệnh Quit trong Command Palette (giống upstream). Đã thoát bằng Ctrl+Q.
10. Trong lúc export profile, `renderer.log` ghi `Importing Profile (SmokeP): No keybindings to apply...`. Đây là log info của luồng preview, không phải lỗi.

## Dọn dẹp

- Đóng IDE bằng Ctrl+Q (thoát êm). Main log ghi `Extension host with pid 28312 exited with code: 0`. Đã kiểm tra `pgrep`: không còn tiến trình `code-oss` hay tiến trình nào trỏ tới scratchpad.
- Phiên đầu tiên (bị trùng cổng 9229) đã được tắt bằng SIGTERM trước khi chạy lại.
- Không đụng tới tiến trình `workerd` đang giữ cổng 9229.
