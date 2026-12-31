# Smoke test AI CLI

Task 12.2 trong [kế hoạch](../superpowers/plans/2026-12-09-ai-cli-diff-view-native-port.md), lấy từ Phụ lục A.
Mỗi dòng một tính năng; cột nền tảng ghi ngày chạy và kết quả (✓ chạy được, ✗ lỗi, để trống: chưa chạy).
Chạy trong bản dev (`./scripts/code.sh`) với profile riêng. Trước CP11 chạy với extension AI CLI Diff View
tắt (`--disable-extension tbltb.ai-cli-diff-view`); từ CP11 extension không còn trong app.

## CP14: vùng editor native là panel Agent (2026-12-10)

Từ CP14 (PR #70–#73 và PR E) vùng editor là panel Agent: một hàng tab gồm terminal native, Claude UI, OMP và file (editor chữ
native), nút "+" và các popup native. Trang Agent webview của CP13, view "AI CLI", PENDING FILES và trang diff Monaco đã bỏ;
bảng C1–C8 bên dưới giữ làm lịch sử. Chạy bằng `./scripts/code.sh` với profile riêng, `aiCli.omp.cliPath` giả, không gửi
prompt cho Claude.

| # | Bước | Mong đợi | Linux | macOS | Windows |
|---|---|---|---|---|---|
| N1 | Mở cửa sổ với profile mới | Hàng tab kiểu extension (cao 38px), một tab terminal native; thanh bên phải đóng; Introduce tự mở lần đầu | ✓ 2026-12-10 | | |
| N2 | Nút "+" sau tab cuối | Menu Terminal, Claude UI, (OMP nếu bật), "Start an agent" với các CLI tìm thấy, CLI thiếu ghi "(not installed)" | ✓ 2026-12-10 | | |
| N3 | "+" → Claude UI | Tab Claude Code có chấm trạng thái, màn chào hiện phiên bản `claude` và model; mermaid tải được (`frame/mermaid.js`, `vendor/mermaid`) | ✓ 2026-12-10 | | |
| N4 | Reload cửa sổ ("Developer: Reload Window") | Tab terminal và Claude Code còn nguyên | ✓ 2026-12-10 | | |
| N5 | Bên phải hàng tab: nút Pending Files; Sessions, Agent Settings, Introduce trong menu ⋯ | Popup mở/đóng; Sessions liệt kê tab Claude Code; Pending trống có ảnh mèo ngủ; Settings đủ các nhóm | ✓ 2026-12-31 | | |
| N6 | Profile của CP13: storage `aiCli.agentTabs` chỉ có terminal, thanh bên phải mở trên container "AI CLI" cũ | Không lỗi; không tab nào mở lại; `aiCli.agentTabs`, `aiCli.agentMode.wasActive`, `aiCli.terminal.movedToRight` bị xoá; thanh bên phải trống được đóng một lần | ✓ 2026-12-10 | | |
| N7 | Một shell ngoài sửa file đã theo dõi (Watch), mở bằng "AI CLI: Open Pending File" | Dòng thêm tô xanh, dòng xoá hiện đỏ phía trên; header "Changed by Unknown session", "1 of 1", Mark Seen; Mark Seen bỏ tô và hết pending | ✓ 2026-12-10 | | |
| N8 | Kiểu Review: Accept/Reject trên từng hunk, Ctrl+Y/N, F7/Shift+F7, Ctrl+Shift+Y/Z, Alt+L/H | File trên đĩa đúng theo lựa chọn | | | |
| N9 | Go to Definition trong file pending | Kết quả mở thành tab mới trong cùng hàng | | | |
| N10 | Chia pane, kéo tab giữa các group | Như editor của core; mỗi group có hàng tab và "+" riêng | | | |
| N11 | Icon "Agent" trên activity bar | Cây tiến độ ở thanh bên, mở ra là ở cuối (việc mới nhất); bấm session thì tab của nó lên trước; không có khung Pending Files (chỉ còn popup của N5); badge đếm file pending, cập nhật ngay | | | |
| N12 | Hai group, reload, rồi bấm vào group bên trái | Nút Pending Files, nút thanh phải và menu ⋯ (Sessions, Agent Settings, Introduce) vẫn ở group trên cùng bên phải và bấm được | ✓ 2026-12-31 | | |
| N13 | Nút "+": menu, phím 1–9, mũi tên, Esc, bấm "+" lần nữa; nhiều tab tràn hàng | Menu giống extension (icon terminal/Clawd, ô chữ màu của agent, số 1–9, "not installed" mờ bên phải); phím số mở agent; "+" luôn ở mép phải khi tab tràn | ✓ 2026-12-11 | | |
| N14 | Nhiều tab tràn hàng; chuyển sang tab ở cuối, rồi tab đầu | Hàng tab tự cuộn tới tab đang active | ✓ 2026-12-11 | | |
| N15 | Chuột phải lên tab; thu hẹp group (≤ 400px khi chia đôi) | Menu như extension (Split Right/Down/Left/Up, Move to Next Group, Join All Groups, Close); group hẹp thì có nút Tabs (số tab, menu tab) thay cho hàng tab, "+" vẫn còn | ✓ 2026-12-11 | | |
| N16 | Mở một file pending ở chế độ Review | Header: đường dẫn đậm + session mờ, bộ đếm "n / N", Accept file/Reject file xanh/đỏ, ⋯ chỉ có Revert file/Open in editor; thanh Accept/Reject chữ ở góc phải dưới khối đang trỏ; dòng xoá chữ đỏ | ✓ 2026-12-11 | | |
| N17 | Settings: Font family, ⓘ của Included files | Font chưa cài có " — not installed"; bảng Pattern/Tracks và dòng "Watch out"; Edit…/Delete mờ khi chưa chọn dòng | ✓ 2026-12-11 | | |

## CP13: giao diện cũ của extension (chạy lại 2026-12-10, đã bỏ ở CP14)

Từ CP13 giao diện là trang webview của extension (panel Agent, view "AI CLI", trang diff Monaco). Các dòng S1–S22 bên dưới
ghi lại giao diện native của CP3–CP12; những dòng nói tới "AI Changes", "Sessions", menu "+", multi-diff hay group agent bị khoá
không còn áp dụng.

| # | Bước | Mong đợi | Linux | macOS | Windows |
|---|---|---|---|---|---|
| C1 | Mở cửa sổ (kể cả lần trước đã thoát Agent mode) | Vào Agent mode: panel "Agent Terminal" phủ vùng editor, ẩn tab editor, thanh bên phải đóng | ✓ 2026-12-10 | | |
| C2 | Reload cửa sổ | Tab terminal, Claude Code, OMP trở lại | ✓ 2026-12-10 | | |
| C3 | Tab Claude Code trong panel | Màn chào hiện phiên bản `claude` và model | ✓ 2026-12-10 | | |
| C4 | Một shell ngoài sửa file đã theo dõi (kiểu Watch) | File tab trong panel, diff "Unknown session", nút Mark seen | ✓ 2026-12-10 | | |
| C5 | Thoát Agent mode | View "AI CLI" quay lại thanh bên với nút "Agent mode" | ✓ 2026-12-10 | | |
| C6 | Ngoài Agent mode: "AI CLI: Open Pending File" | Trang diff Monaco cũ: Accept/Reject trên hunk, thanh dưới đếm hunk và file | ✓ 2026-12-10 | | |
| C7 | Accept hunk ở file mới; Reject hunk ở file đã sửa | File mới được giữ, trang sang file kế; file sửa về đúng nội dung trước; hết pending thì trang đóng, file mở lại dạng chữ | ✓ 2026-12-10 | | |
| C8 | Bản đóng gói `vscode-linux-x64`, profile mới | Vào Agent mode, slideshow Introduce ở lần đầu, xterm tải được, tab Claude Code chạy | ✓ 2026-12-10 | | |

## Luồng chính (CP12, giao diện native đã bỏ ở CP13)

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
| P5 | Sau CP14 E | `media/claude-ui/{main.js,style.css,frame/*.js,vendor/mermaid/dist/mermaid.min.js,vendor/mermaid/LICENSE}` có trong `resources/app`; không còn `media/agent` | ✓ 2026-12-10 (hồ sơ mới: tab terminal, Introduce, Watch trên file sửa từ shell) | | |

## Chưa chạy

- N8–N10 chưa chạy lại sau PR E (mỗi PR #70, #72 tự kiểm trên app dev lúc làm).
- Đo lại RAM sau CP14: hết mức +3,7 GB của CP13 (xem ROADMAP).
- OMP thật (bản thử dùng đường dẫn `omp` giả), một lượt Claude thật sửa file (test e2e không gửi prompt cho Claude).

- macOS, Windows: toàn bộ (TSP qua OSC 877, clipboard `osascript`/PowerShell chưa từng chạy).
- Alt+Tab thật (Wayland không có công cụ điều khiển cửa sổ); đã thử chuyển sang một cửa sổ khác của app rồi quay lại.
- Dán file khi clipboard không có chữ (đọc danh sách file của OS qua host).
- `vscode-reh-linux-x64`: không cần (Q4 = chỉ local).
