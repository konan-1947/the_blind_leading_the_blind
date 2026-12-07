# Smoke test IDE (chạy thử và tương tác thật)

- Ngày: 2026-12-07. Người chạy: Claude Code (model `claude-opus-5-5`).
- Bản build: `out/` từ `npm run compile`, Electron ở `.build/electron/code-oss` (tiêu đề cửa sổ "Code - OSS Dev").
- Cách chạy: `env -u ELECTRON_RUN_AS_NODE -u VSCODE_* VSCODE_SKIP_PRELAUNCH=1 ./scripts/code.sh --user-data-dir <S>/ide-test/data --extensions-dir <S>/ide-test/ext --remote-debugging-port=9229 --skip-welcome --disable-workspace-trust <S>/ws`
  - `VSCODE_SKIP_PRELAUNCH=1` để bỏ qua `build/lib/preLaunch.ts`, vì bước này có thể tải built-in extension từ mạng.
  - Điều khiển cửa sổ bằng `playwright-core` qua CDP (`connectOverCDP`). Riêng nội dung webview của extension (iframe chạy tiến trình riêng) thì điều khiển bằng CDP thô tới target `vscode-webview://…`, vì chuột và bàn phím gửi từ page chính không tới được webview.
- `<S>` = `/tmp/claude-1000/s/445714400483/scratchpad` (scratchpad của phiên này, khác đường dẫn ghi trong đề bài). Ảnh chụp nằm ở `<S>/ide-test/shots/`, log ở `<S>/ide-test/data/logs/20261207T170759/` và `<S>/ide-test/stdout.log`.
- Workspace thử: `<S>/ws`, là repo git có 2 commit, 1 file sửa (`app.py`) và 1 file chưa track (`notes.txt`).
- Không sửa file nào trong repo (ngoài báo cáo này), không chạy npm install, không git commit trong repo.

## Kết quả

| # | Mục | Kết quả | Mô tả | Ảnh |
|---|-----|---------|-------|-----|
| a | Cửa sổ mở, không lỗi; Activity Bar sạch | **Đạt** | Cửa sổ mở trong khoảng 5 giây, không có toast lỗi. Activity Bar gồm Explorer, Search, Source Control, Run and Debug, Extensions, Manage. Không còn Accounts, Chat hay Copilot. Status bar không còn mục Copilot hay chat. | `01-startup.png` |
| b | Explorer mở file, gõ phím, tìm kiếm | **Đạt** | Mở README.md từ Explorer, gõ thêm dòng và Ctrl+S: nội dung đã ghi ra đĩa. Ctrl+Shift+F tìm "hello" ra 3 kết quả trong app.py. | `02-editor.png`, `03-search.png` |
| c | Terminal tích hợp | **Đạt** | Ctrl+` mở bash. Lệnh `echo ok-$((40+2))` in ra `ok-42`. | `04-terminal.png` |
| d | Source Control: thay đổi, diff, commit, Graph | **Đạt (có lỗi log)** | Thấy app.py (M), notes.txt (U), README.md (M). Click app.py mở diff editor. Chạy "Git: Stage All Changes", nhập message rồi Ctrl+Enter: commit `smoke test commit` được tạo (đã kiểm tra bằng `git log`). Graph hiện đủ 3 commit. Lỗi log `_chat.editSessions.accept` xem mục Lỗi 1. | `05-scm-diff.png`, `06-scm-commit.png` |
| e | Secondary Side Bar (Ctrl+Alt+B) | **Đạt** | Mở được, nội dung trống ("Drag a view here to display."). Đây là kết quả hợp lý vì Chat đã bị gỡ. | `07-secondary-sidebar.png` |
| f | Extensions view / Open VSX | **Đạt** | Danh sách gợi ý tải được (Pyrefly, Python, Java…). Tìm "prettier" ra kết quả, đứng đầu là "Prettier - Code formatter" 10.1M lượt tải. `serviceUrl` = `https://open-vsx.org/vscode/gallery`. Không cài gì từ mạng. | `08-extensions-search.png` |
| g1 | Cài VSIX AI CLI Diff View | **Đạt** | Cài bằng `scripts/code-cli.sh --install-extension …/ai-cli-diff-view-6.3.1-preview.vsix`, kết quả "successfully installed". Cửa sổ đang chạy tự nhận extension mà không cần reload: icon "AI CLI" xuất hiện trên Activity Bar. | `09-after-install.png` |
| g2 | Extension kích hoạt | **Đạt** | `ExtensionService#_doActivateExtension konan1947.ai-cli-diff-view … onStartupFinished`. Log extension chạy hết từ `activate:start` tới `activate:complete`, không có lỗi. | — |
| g3 | Panel "AI CLI" ở Secondary Side Bar | **Lệch so với mô tả** | Panel hiện ở **Primary** Side Bar (bên trái), không ở Secondary Side Bar như readme của extension ghi. Nguyên nhân: `package.json` của extension khai báo `viewsContainers.activitybar`, còn fork không có cấu hình mặc định nào chuyển view sang Secondary Side Bar. Lần click đầu vào icon AI CLI chỉ làm ẩn hoặc hiện sidebar trống. Lệnh "AI CLI: Focus on AI CLI View" thì hiện panel bình thường, kèm hộp Introduction 1/8. | `10-aicli-panel.png`, `12-aicli-focus.png` |
| g4 | Terminal của extension (node-pty) | **Đạt** | **Không** gặp lỗi ABI node-pty: prebuild `linux-x64/pty.node` nạp được trên Electron của fork. Terminal hiện prompt bash, lệnh `echo aicli-$((6*7))` in ra `aicli-42`. | `13-aicli-terminal.png` (trước khi gõ), `14-aicli-terminal-echo.png` |
| g5 | Diff review khi file bị sửa từ bên ngoài | **Đạt, có 1 lỗi hiển thị** | Thêm hàm vào `util.py` bằng `printf >>` và đổi chữ trong `app.py` bằng `sed`: extension tự mở 2 tab "AI CLI Diff". Tab **util.py** hiện diff đúng, có nút Accept/Reject và điều hướng "1/1 … 2/2". Tab **app.py** mở lần đầu bị **trắng hoàn toàn** (xem Lỗi 3). Đóng rồi mở lại app.py từ Explorer thì diff hiện đúng (3 hunk). Bấm "Reject" trên thanh dưới thì app.py được hoàn nguyên về nội dung gốc (cả 3 dòng, dù bộ đếm hiện "1/3"), rồi extension tự chuyển sang file kế tiếp (1/1). | `15-external-edit.png`, `16-diff-after-wait.png`, `17-diff-util.png`, `18-diff-app.png`, `19-diff-app-reopen.png`, `20-diff-reject.png` |
| g6 | "AI CLI Diff: Start Claude Session" (Ctrl+Shift+A) | Không chạy hết | Lệnh có trong palette và mở ô nhập prompt cho Claude. Đã huỷ (Escape) để không gọi Claude thật. | `11-aicli-start.png` |
| h | Settings (Ctrl+,) và Command Palette | **Đạt** | Settings mở dạng overlay. Tìm "telemetry" ra 9 kết quả (xem Ghi chú 2). Command Palette chạy được. Gõ "chat", "copilot", "sign in", "tunnel" đều ra "No matching commands"; "mcp" chỉ khớp mờ với "Merge Conflict". Menu Manage gồm Command Palette, Profiles, Settings, Extensions, Keyboard Shortcuts, Snippets, Tasks, Themes, Layout Density; không còn Accounts hay Backup and Sync. | `21-settings.png`, `22-palette-manage.png` |

## Lỗi phát hiện

### Lỗi 1: git extension vẫn gọi lệnh chat đã bị xoá
Mỗi lần stage hoặc commit sẽ ghi 1 dòng lỗi. Lỗi không chặn commit nhưng làm bẩn log:
```
exthost.log  17:09:12.265 [error] Error: command '_chat.editSessions.accept' not found
    at CommandService._tryExecuteCommand (…/out/vs/workbench/services/commands/common/commandService.js:71:29)
exthost.log  17:09:14.503 [error] Error: command '_chat.editSessions.accept' not found
```
Nguồn gốc: `extensions/git/src/repository.ts:1279` (trong `add()`) và `:1480` (sau commit) gọi `commands.executeCommand('_chat.editSessions.accept', resources)`. Cách sửa gợi ý: xoá 2 lời gọi này.

### Lỗi 2: js-debug đòi API proposal không còn tồn tại
```
renderer.log 17:08:04.003 [error] Extension 'ms-vscode.js-debug' wants API proposal 'browser' but that proposal DOES NOT EXIST.
```
Đây là hệ quả của việc gỡ Integrated Browser. js-debug vẫn kích hoạt được, nhưng các tính năng dựa trên proposal `browser` sẽ không chạy. Cách xử lý: bỏ `browser` khỏi `enabledApiProposals` của js-debug, hoặc chấp nhận lỗi này.

### Lỗi 3: tab "AI CLI Diff" đầu tiên đôi khi trắng
Khi app.py đang mở sẵn trong một diff editor của SCM ("app.py (Working Tree)") và extension tự mở custom editor cho cùng file, webview host được tạo nhưng không có iframe nội dung (`#active-frame` không tồn tại, body chỉ chứa script host). Console của webview không có lỗi, chỉ có cảnh báo `Unrecognized feature: 'local-network-access'`. Đóng tab rồi mở lại thì hiện bình thường. Lỗi chỉ gặp 1 lần nên chưa rõ do fork hay do extension. Nên thử lại trên VS Code gốc để phân biệt.

## Ghi chú (không phải lỗi chặn)

1. **Panel AI CLI không nằm ở Secondary Side Bar** (mục g3). Mục tiêu sản phẩm là dùng extension này làm chức năng AI chính, vì vậy nên cân nhắc một trong hai hướng: đặt mặc định view container `ai-cli-diff-view-terminal` sang Secondary Side Bar trong fork (ví dụ qua `workbench.view.*` mặc định hoặc trạng thái view-container mặc định), hoặc sửa extension để khai báo `viewsContainers.secondarySidebar`.
2. **Settings vẫn còn mục Telemetry** (`telemetry.telemetryLevel`, `telemetry.feedback.enabled`, `editor.experimental.treeSitterTelemetry`). Mô tả còn câu "Telemetry helps us better understand…" kèm link "data we collect". Ngoài ra renderer.log cảnh báo `Settings not included in settingsLayout.ts: accessibility.signals.chatResponseReceived, accessibility.signals.chatUserActionRequired, …`, tức là còn sót setting của chat.
3. Command Palette còn lệnh **"Developer: Sync Account Policy"**. Log lặp lại `[AccountPolicyGate] apply: state=inactive`. Đây là phần còn sót của account/policy.
4. Main process ghi **shared storage ra ngoài `--user-data-dir`**, tại `~/.vscode-oss-shared/sharedStorage/state.vscdb` (thư mục này có từ trước, `wasCreated: false`). Ghi chú để cân nhắc nếu muốn tách hoàn toàn dữ liệu thử.
5. Stdout có cảnh báo Wayland và Vulkan của Chromium (`'--ozone-platform=wayland' is not compatible with Vulkan`). Cảnh báo này vô hại, không ảnh hưởng hiển thị.
6. `scripts/code.sh` (và `code-cli.sh`) chạy `build/lib/preLaunch.ts` nếu không đặt `VSCODE_SKIP_PRELAUNCH`. Script này gọi `getBuiltInExtensions()`, có thể tải extension từ mạng.
7. Hành vi của extension cần xác nhận với tác giả: nút "Reject" trên thanh hunk hoàn nguyên cả 3 thay đổi liền kề của app.py, dù bộ đếm hiện "1/3".

## Tổng hợp log lỗi (`[error]`)
- `main.log`, `sharedprocess.log`, `ptyhost.log`, `terminal.log`: không có `[error]`.
- `window1/renderer.log`: 3 dòng (1 dòng js-debug `browser` proposal và 2 dòng `_chat.editSessions.accept`).
- `window1/exthost/exthost.log`: 2 dòng (`_chat.editSessions.accept`).
- Log của extension AI CLI Diff View: không có lỗi kích hoạt.

## Dọn dẹp
Đã gửi SIGTERM tới tiến trình chính `code-oss` (PID 249226) đã mở cho phiên thử; mọi tiến trình con đã thoát. Không đụng tới VS Code nào khác đang chạy.
