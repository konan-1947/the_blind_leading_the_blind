# Smoke test AI CLI

Task 12.2 trong [kế hoạch](../superpowers/plans/2026-12-09-ai-cli-diff-view-native-port.md), lấy từ Phụ lục A.
Mỗi dòng một tính năng; cột nền tảng ghi ngày chạy và kết quả (✓ chạy được, ✗ lỗi, để trống: chưa chạy).
Chạy trong bản dev (`./scripts/code.sh`) với profile riêng. Trước CP11 chạy với extension AI CLI Diff View
tắt (`--disable-extension tbltb.ai-cli-diff-view`); từ CP11 extension không còn trong app.

## Luồng chính

| # | Bước | Mong đợi | Linux | macOS | Windows |
|---|---|---|---|---|---|
| S1 | Một tiến trình ngoài (shell) sửa file đã theo dõi | File hiện trong AI Changes ("Unknown session", +/−) | ✓ 2026-12-10 | | |
| S2 | Mở diff từ AI Changes ("Show AI Changes in File") | Tab `<file> (AI)`, dòng xoá trên dòng thêm | ✓ 2026-12-10 | | |
| S3 | Reload cửa sổ khi còn pending | Pending còn nguyên trong AI Changes | ✓ 2026-12-10 | | |
| S4 | Reject All Changes in File | File về đúng nội dung trước khi sửa (`git diff` rỗng) | ✓ 2026-12-10 | | |
| S5 | Accept/reject từng hunk, cả file, tất cả | Nội dung đúng theo lựa chọn | ✓ (test `hunkParity`, CP4/CP6) | | |
| S6 | Đổi branch (Watch) khi có pending | Pending bị xoá, thông báo "Git branch changed — cleared 1 pending diff" | ✓ 2026-12-10 | | |
| S7 | Preview mermaid (`.mmd`) | Sơ đồ vẽ được trong tab Preview | ✓ 2026-12-10 | | |
| S8 | Giết tiến trình aiCliHost (`kill -9`) | "Check AI CLI Host Process" báo pid mới | ✓ 2026-12-10 | | |
| S9 | Claude chat: mở tab mới | Màn chào hiện phiên bản `claude` và model | ✓ 2026-12-10 (cả bản đóng gói) | | |
| S10 | Claude chat: một lượt sửa file | File vào diff, dòng session trong Sessions | ✓ (CP8, CP10) | | |
| S11 | `claude` CLI trong terminal editor sửa file | Ghi nhận theo session của terminal | ✓ (CP10) | | |
| S12 | OMP (bật `aiCli.omp.enabled`): mở, một lượt ghi file, reload | Ghi file vào diff; reload chạy `omp --resume` | ✓ (CP10) | | |
| S13 | OMP: màn chào Full/Gọn, theme, cỡ chữ, `/exit` → Restart, bật/tắt Agent mode | Như mô tả trong Task 10.3 | ✓ 2026-12-10 | | |
| S14 | Menu "+" của group agent: Claude Chat, CLI tìm thấy, Other..., OMP | Agent CLI chạy trong terminal của group agent | ✓ 2026-12-10 | | |
| S15 | Profile terminal của agent CLI (dropdown terminal) | Chọn trong panel thì panel mở, agent chạy | ✓ 2026-12-10 | | |
| S16 | Dán nhiều file đã copy vào terminal | Các đường dẫn, mỗi cái được quote theo shell | ✓ 2026-12-10 (wl-copy) | | |
| S17 | Đổi font từ extension cũ (khi extension không còn) | Hỏi một lần; Apply ghi vào setting người dùng | ✓ 2026-12-10 | | |
| S18 | Sửa phía mới trong diff AI, Ctrl+S, Ctrl+Z | Lưu đúng nội dung đã sửa; undo bỏ được (redo chỉ qua menu Edit, xem [keybindings.md](keybindings.md) câu 4) | ✓ 2026-12-10 | | |
| S19 | "View All AI Changes" với 2 file pending | Tab "All AI Changes (2 files)", accept/reject từng file | ✓ 2026-12-10 | | |
| S20 | AI ghi file đang có sửa chưa lưu, rồi Ctrl+S | Lỗi lưu của core "The content of the file is newer" (Compare / Overwrite); Compare → "Discard your changes and revert to file contents" lấy bản của AI, pending còn đúng | ✓ 2026-12-10 | | |
| S21 | Agent mode: "Back to Agent" khi focus ở file bên cạnh | Focus về editor đang active của group agent | ✓ 2026-12-10 | | |
| S22 | Alt+F1 trong diff AI | Trợ giúp trợ năng liệt kê phím tắt `aiCli.*` | ✓ 2026-12-10 | | |

## Bản đóng gói

| # | Bước | Mong đợi | Linux | macOS | Windows |
|---|---|---|---|---|---|
| P1 | `npm run gulp vscode-linux-x64`, chạy `../VSCode-linux-x64/tbltb` | aiCliHost chạy ("Check AI CLI Host Process") | ✓ 2026-12-10 | | |
| P2 | Tài nguyên | `out/vs/workbench/contrib/aiCli/browser/media/claude-ui/{main.js,style.css,chunks}` có trong `resources/app` | ✓ 2026-12-10 | | |
| P3 | Agent SDK (Q1: đóng gói) | `@anthropic-ai/claude-agent-sdk` trong `node_modules.asar`; tab Claude chat khởi động được | ✓ 2026-12-10 | | |
| P4 | Sau CP11 | Không còn `ai-cli-diff-view` trong `resources/app/extensions`; P1–P3 vẫn đúng | ✓ 2026-12-10 | | |

## Chưa chạy

- macOS, Windows: toàn bộ (TSP qua OSC 877, clipboard `osascript`/PowerShell chưa từng chạy).
- Alt+Tab thật (Wayland không có công cụ điều khiển cửa sổ); đã thử chuyển sang một cửa sổ khác của app rồi quay lại.
- Dán file khi clipboard không có chữ (đọc danh sách file của OS qua host).
- `vscode-reh-linux-x64`: không cần (Q4 = chỉ local).
