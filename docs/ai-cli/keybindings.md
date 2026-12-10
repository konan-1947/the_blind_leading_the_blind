# Phím tắt AI CLI

Task 6.1 trong [kế hoạch](../superpowers/plans/2026-12-09-ai-cli-diff-view-native-port.md).
Mọi lệnh ở category "AI CLI" trong Command Palette. Bảng này cần người dùng chốt trước khi gộp PR.

## Phím đang gán

| Phím | Lệnh | Khi nào (`when`) | Bản cũ (extension) |
|---|---|---|---|
| Ctrl+Shift+Y | `aiCli.acceptFile` | đang ở diff AI CLI, **hoặc** Agent mode + có pending + không focus editor chữ/ô nhập/OMP | `acceptAllHunks`, không có `when` |
| Ctrl+Shift+Z | `aiCli.revertFile` | như trên | `revertAllHunks`, không có `when` |
| Ctrl+Y / Ctrl+N | `aiCli.acceptHunk` / `aiCli.rejectHunk` | diff AI CLI + focus editor | (webview cũ) |
| F7 / Shift+F7 | `aiCli.nextHunk` / `aiCli.previousHunk` | diff AI CLI | |
| Alt+L / Alt+H | `aiCli.nextFile` / `aiCli.previousFile` | `aiCli.hasPending && !ai-cli-diff-view.ompFocused` | `nextFile` / `prevFile`, cùng `when` |
| (không) | `ai-cli-diff-view.startSession` | | Ctrl+Shift+A, **bỏ** |

Lệnh không có phím: `aiCli.acceptAll`, `aiCli.revertAll` (hỏi xác nhận), `aiCli.openPendingFile` (quick pick),
`aiCli.viewAllChanges`, `aiCli.markAllSeen` (Watch).

Trong Agent mode, Ctrl+Shift+Y/Z áp dụng cho diff đang mở, không có thì diff mở đầu tiên, không có nữa thì file pending đầu tiên
(như `getActiveDiffFilePath` của bản cũ).

## Trùng với phím mặc định của core

| Phím | Core dùng cho | Hệ quả |
|---|---|---|
| Ctrl+Shift+A | Block comment (Linux), Accept primary action của thông báo (chế độ trợ năng) | Bản cũ đè cả hai ở mọi nơi. Đã bỏ phím của `startSession`. |
| Ctrl+Shift+Y | Mở Debug Console | Chỉ đè trong diff AI CLI và Agent mode (ngoài editor). Bản cũ đè ở mọi nơi. |
| Ctrl+Shift+Z | Redo (Linux/Windows) | Chỉ đè trong diff AI CLI và trong Agent mode khi **không** focus editor chữ hay ô nhập. Bản cũ đè redo ở mọi nơi. |
| Ctrl+Y / Ctrl+N | Redo (Windows/Linux) / New File | Chỉ trong diff AI CLI có focus editor. |
| Alt+H | Mở Accessible View | Đè khi có file pending. |
| Alt+L | "Find in Selection" trong find widget; "Toggle Context Lines" trong search editor | Đè khi có file pending (giữ như bản cũ). |

## Cần chốt

1. Ctrl+Shift+Y/Z trong Agent mode ngoài editor: giữ (đề xuất) hay chỉ trong diff AI CLI?
2. Bỏ Ctrl+Shift+A của `startSession`: đồng ý (đề xuất)?
3. Alt+H/L đè Accessible View và find toggles khi có pending: giữ như bản cũ (đề xuất), hay chỉ khi focus diff AI CLI / Agent mode?
4. Redo trong diff AI CLI: Ctrl+Shift+Z và Ctrl+Y đều đã gán cho AI CLI, redo chỉ còn qua menu Edit. Có cần đổi?
