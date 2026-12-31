# Phím tắt AI CLI

Task 6.1 trong [kế hoạch](../superpowers/plans/2026-12-09-ai-cli-diff-view-native-port.md), cập nhật cho CP14
([kế hoạch CP14](../superpowers/plans/2026-12-10-native-agent-area.md)).
Mọi lệnh ở category "AI CLI" trong Command Palette. Bảng đã được chủ dự án duyệt.

Từ CP14 file mở bằng editor chữ native (không còn trang diff webview của CP13), nên mọi phím dưới đây là lệnh của
workbench, khai báo ở `contrib/aiCli/browser/diff/aiCliDiffActions.ts` và chạy trên editor đang focus (không có thì editor
đang active) khi file của nó còn pending.

## Phím đang gán

| Phím | Lệnh | Khi nào (`when`) | Bản cũ (extension) |
|---|---|---|---|
| Ctrl+Y / Ctrl+N | `aiCli.acceptHunk` / `aiCli.rejectHunk` | kiểu Review, focus trong editor của file pending (`aiCli.editorPending`) | trong trang diff Monaco |
| F7 / Shift+F7 | `aiCli.nextHunk` / `aiCli.previousHunk` | focus trong editor của file pending (cả Watch lẫn Review) | trong trang diff Monaco |
| Ctrl+Shift+Y | `aiCli.acceptFile` | kiểu Review trong editor của file pending, **hoặc** có pending và không focus editor chữ/ô nhập/OMP | `acceptAllHunks`, không có `when` |
| Ctrl+Shift+Z | `aiCli.revertFile` | như trên | `revertAllHunks`, không có `when` |
| Alt+L / Alt+H | `aiCli.nextFile` / `aiCli.previousFile` | `aiCli.hasPending && !aiCli.ompFocused` | `nextFile` / `prevFile`, cùng `when` |
| (không) | `ai-cli-diff-view.startSession` | | Ctrl+Shift+A, **bỏ** |

Lệnh không có phím: `aiCli.acceptAll` (nút "Accept All Changes" của popup Pending), `aiCli.openPendingFile` (quick pick,
mở file pending bằng editor chữ), `aiCli.agentArea.pendingFiles`
(nút bên phải hàng tab), `aiCli.agentArea.sessions`, `aiCli.agentArea.settings`, `aiCli.agentArea.introduce`,
`aiCli.agentArea.splitDown` (trong menu ⋯ của hàng tab), `aiCli.claudeUi.new`, `aiCli.omp.new` (mục của nút "+").

Ctrl+Shift+Y/Z ngoài editor chữ áp dụng cho file pending đang active, không có thì file pending đang mở, không có nữa thì
file pending đầu tiên (như `getActiveDiffFilePath` của bản cũ). Ctrl+S, Ctrl+Z, Ctrl+Shift+Z trong editor là của core
như mọi file.

Đã bỏ ở CP14 E (cùng trang Agent webview): `aiCli.toggleAgentMode`, `aiCli.focusAgentTerminal` ("Back to Agent"),
`aiCli.closeBesideEditors`, `aiCli.openLegacyAgentPage`.

## Trùng với phím mặc định của core

| Phím | Core dùng cho | Hệ quả |
|---|---|---|
| Ctrl+Shift+A | Block comment (Linux), Accept primary action của thông báo (chế độ trợ năng) | Bản cũ đè cả hai ở mọi nơi. Đã bỏ phím của `startSession`. |
| Ctrl+Shift+Y | Mở Debug Console | Chỉ đè trong editor của file pending (Review) và khi có pending mà không focus editor chữ. Bản cũ đè ở mọi nơi. |
| Ctrl+Shift+Z | Redo (Linux/Windows) | Chỉ đè trong editor của file pending ở kiểu Review, và khi **không** focus editor chữ hay ô nhập. Bản cũ đè redo ở mọi nơi. |
| Ctrl+Y / Ctrl+N | Redo (Windows/Linux) / New File | Chỉ đè trong editor của file pending ở kiểu Review. |
| F7 / Shift+F7 | Đi tới chỗ tô kế / trước (word highlight) trong editor chữ; thay đổi kế / trước trong diff editor | Chỉ đè trong editor của file pending. |
| Alt+H | Mở Accessible View | Đè khi có file pending. |
| Alt+L | "Find in Selection" trong find widget; "Toggle Context Lines" trong search editor | Đè khi có file pending (giữ như bản cũ). |

## Đã chốt

1. Ctrl+Shift+Y/Z ngoài editor: giữ.
2. Bỏ Ctrl+Shift+A của `startSession`: đồng ý.
3. Alt+H/L đè Accessible View và find toggles khi có pending: giữ như bản cũ.
4. Redo trong file pending ở kiểu Review: Ctrl+Shift+Z là "Reject All Changes in File"; làm lại dùng Ctrl+Y ngoài Review
   hoặc menu Edit.
