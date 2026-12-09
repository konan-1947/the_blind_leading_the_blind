# The Blind Leading the Blind — Mục tiêu & lộ trình

> File này ghi mục tiêu dự án và các checkpoint lớn, để các phiên làm việc sau (người hoặc AI) đọc là làm tiếp được.
> Cập nhật trạng thái checkpoint (`[ ]` → `[x]`) mỗi khi xong một mốc, kèm ngày và commit.

## Mục tiêu

Biến bản fork VS Code 1.143.1 này thành app riêng tên **"The Blind Leading the Blind"**:

1. **Fork sạch:** không AI tích hợp sẵn của Microsoft (Copilot, chat, lm, agent…), không dịch vụ online/telemetry của Microsoft. Kho extension dùng Open VSX. *(đã xong, xem Checkpoint 0)*
2. **Tính năng AI duy nhất là "AI CLI Diff View"**: xem diff inline kiểu Cursor cho mọi file mà AI CLI agent sửa. Nguồn là extension của chủ dự án (`../claude_diff_view_vscode_extension`, đã **archive**, không phát hành marketplace nữa).
3. **Chuyển hẳn tính năng vào core** (`src/vs/workbench/contrib/aiCliDiff/`), làm dần từng phần. Khi xong thì xoá extension khỏi app. Không giữ lớp API trung gian hay đường lui về webview.

### Nguyên tắc đã chốt
- Ưu tiên **xoá triệt để** thay vì giữ shim tương thích. Không đưa lại `vscode.chat`, `vscode.lm`, Integrated Browser, `platform/github`, `defaultAccount`.
- Trong giai đoạn chuyển tiếp, extension built-in gọi sang core bằng **command nội bộ** (`_aiCliDiff.*`), không mở proposed API mới. Mỗi phần đã có bản native thì xoá ngay phần tương ứng trong extension.
- Git: chỉ commit/push khi người dùng yêu cầu rõ.
- Báo cáo các lần dọn dẹp: [vscodium/cleanup-reports/](vscodium/cleanup-reports/).

---

## Checkpoint

### Checkpoint 0 — Dọn fork ✅ (2026-12-08)
- [x] Bỏ telemetry, surveys, issue reporter, experiments
- [x] Bỏ chat/lm, Integrated Browser, MCP/agent host, các proposed API về AI
- [x] Bỏ tích hợp GitHub và default account
- [x] Bỏ dead code và dịch vụ online của Microsoft; dọn built-in extensions, build scripts, dependencies
- [x] Đã commit và push: `ee4a790..a606116` trên `origin/main`

### Checkpoint 1 — Đổi tên thương hiệu thành "The Blind Leading the Blind" ✅ (2026-12-09, chưa commit)
- [x] Sửa [product.json](product.json):
  - tên `The Blind Leading the Blind`; tên kỹ thuật `tbltb` (lệnh CLI, file chạy, `urlProtocol`, `linuxDesktopName`, `linuxIconName`)
  - thư mục dữ liệu `.tbltb`, `.tbltb-shared`, `.tbltb-server`; server/tunnel `tbltb-server`, `tbltb-tunnel`
  - `win32*`: GUID mới, mutex mới, `win32AppUserModelId` = `TheBlindLeadingTheBlind.TBLTB`; `darwinBundleIdentifier` = `io.github.konan-1947.tbltb`, UUID profile mới
  - `licenseUrl` trỏ về repo này
- [x] `vscodium/` chỉ để tham khảo; build của repo này không chạy `vscodium/prepare_vscode.sh` nên không có gì ghi đè product.json
- [x] Bộ logo từ **logo gốc** [branding/original-logo.png](branding/original-logo.png) (không dùng các bản vẽ lại trong `branding/drafts/`):
  - vector hoá thành [branding/logo.svg](branding/logo.svg) (đã bỏ lớp lốm đốm); icon vuông [branding/icon.svg](branding/icon.svg), bản macOS [branding/icon-macos.svg](branding/icon-macos.svg)
  - [branding/build_icons.py](branding/build_icons.py) sinh toàn bộ: `resources/linux/code.png` + `rpm/code.xpm`, `resources/win32/code.ico`, tile 70/150, 14 ảnh `inno-*.bmp`, `resources/darwin/code.icns`, `resources/server/` (favicon, 192, 512), `code-icon.svg` trong app, 4 ảnh `letterpress-*.svg` (hình mờ khi chưa mở file)
  - Chưa làm: các icon loại file (`resources/darwin/*.icns`, `resources/win32/*.ico` cho .js, .py…) vẫn là bản của Code - OSS
  - Cần kiểm tra nguồn và giấy phép của ảnh gốc (trông giống ảnh stock) trước khi phát hành app
- [x] Đổi các chuỗi tên còn sót: `resources/server/manifest.json`, `VisualElementsManifest.xml`, `scripts/code.sh`, giá trị mặc định trong `product.ts` và CLI Rust (`cli/src/constants.rs`, `cli/build.rs`), metadata gói Linux (appdata, deb, rpm, snap), README
  - Giữ nguyên: tên package npm `code-oss-dev`, thư mục dev `~/.vscode-oss-dev` cho control.json, test/fixture, `resources/win32/appx/AppxManifest.xml` (publisher phải khớp chứng chỉ ký)
- [x] `npm run electron` (file chạy dev giờ là `.build/electron/tbltb`), `npm run compile` 0 lỗi; chạy `./scripts/code.sh`: tiêu đề "The Blind Leading the Blind Dev", logo mới trên thanh tiêu đề và hình mờ editor

### Checkpoint 2 — Đưa extension vào dạng built-in (bước đệm)
Mục đích: app luôn chạy được trong lúc chuyển dần sang core.
- [ ] Lấy nguồn từ nhánh **`dev`** (6.3.1, 2026-12-06) của repo extension. Không dùng `main` (5.1.1, 2026-11-15): bản đó thiếu Claude UI, OMP, Sessions và phần gắn file với session (attribution)
- [ ] Copy vào `extensions/ai-cli-diff-view/` (không lấy `.git`, `out`, `dist`, file nháp, `code_to_test/`); thêm vào [build/npm/dirs.ts](build/npm/dirs.ts)
- [ ] Build theo mẫu [extensions/git/esbuild.mts](extensions/git/esbuild.mts): bundle `src/extension.ts`, `vscode` và `node-pty` external; copy `media/`, `res/webview/` và thư viện webview
- [ ] Build app Vue `webview-ui/claude/` (Vite, ra `dist/claude-ui/`) trong quá trình build của repo; `@anthropic-ai/claude-agent-sdk` không bundle binary CLI của SDK
- [ ] **node-pty:** dùng bản của core, bỏ `@electron/rebuild`; bỏ thứ chỉ dành cho marketplace (`@vscode/vsce`, `vscode:prepublish`…)
- [ ] Chặn bản trên Open VSX (`konan1947.ai-cli-diff-view`) ghi đè bản built-in
- [ ] Bật mặc định, hiện trong mục Built-in
- [ ] **Đo mốc hiệu năng:** RAM và độ trễ mở tab khi có 20 và 50 diff mở cùng lúc

**Giấy phép:** extension là code của chủ dự án (`konan-1947`), hiện phát hành theo AGPL-3.0; VS Code dùng MIT. Các người đóng góp bên ngoài (PR #27 của Mr. Chip/zouyu, commit `20aa526` của Lem) đã đồng ý cho dùng phần code của họ trong app (2026-12-09), nên có thể đưa code extension vào core dưới giấy phép tuỳ chọn.

**Cần chốt trước khi đưa bản `dev` vào core:**
- `@anthropic-ai/claude-agent-sdk` có điều khoản riêng (`SEE LICENSE IN README.md`), cần đọc trước khi đóng gói vào app.
- Checkpoint 3–6 được lập theo bản 5.1.1; bản `dev` thêm Claude UI, OMP (`src/omp2/`), Sessions (`src/sessions/`), attribution (`src/diff/attributionLedger.ts`), kiểu Watch của Agent mode, nên cần lập lại các checkpoint này.

### Checkpoint 3 — Giao diện diff native (lợi nhiều nhất)
Vì sao: hiện mỗi file diff là một iframe chứa riêng một bản Monaco, bật `retainContextWhenHidden`; diff Myers O(n²) chạy trong extension host.
- [ ] `contrib/aiCliDiff/`: EditorPane riêng bọc `DiffEditorWidget` chế độ inline, nút Accept/Revert từng hunk và cả file, next/prev
- [ ] Tính diff bằng `IEditorWorkerService.computeDiff` (worker của core), bỏ `hunkCalculator.ts` và thư viện `diff`
- [ ] Extension mở diff qua command `_aiCliDiff.open(uri, baseline)`; nhận kết quả accept/revert qua command ngược lại
- [ ] Xem tổng hợp: dùng `multiDiffEditor` của core, bỏ `aggregateDiff.js`
- [ ] Xoá `diffWebviewPanel.ts`, `res/webview/diff.monaco.*`, Monaco trong extension
- [ ] Đo lại, so với mốc ở Checkpoint 2

### Checkpoint 4 — Trạng thái và watcher vào core
- [ ] Service `IAiCliDiffService` (thay `diffManager.ts`): baseline, pending, accept/revert qua `ITextFileService`
- [ ] Watcher dùng `IFileService`: baseline scan, burst detection, git branch, gitignore/includedPaths/excludedPaths, giới hạn số dòng
- [ ] Chuyển setting `ai-cli-diff-view.*` sang core (giữ nguyên tên để không mất cấu hình cũ, hoặc đổi tên kèm migration)
- [ ] Xoá `watcher/*`, `diff/*` trong extension; bỏ các command bắc cầu `_aiCliDiff.*`

### Checkpoint 5 — Views, lệnh, phím tắt native
- [ ] Pending Files và NavBar thành ViewPane native (list/tree); nút trên thanh tiêu đề editor, status bar
- [ ] Command và keybinding đăng ký trong core; kiểm tra trùng phím (Alt+H, Alt+L, Ctrl+Shift+Y/Z/A…)
- [ ] Layout mặc định: view mở sẵn ở auxiliary bar; trang Welcome giới thiệu tính năng

### Checkpoint 6 — Terminal agent
- [ ] Chốt cách làm: dùng terminal của core (bỏ node-pty riêng, xterm webview) và dời các tính năng phụ (preview file/diff, nhiều phiên, cài font) ra chỗ khác, hay viết view terminal riêng trên `ITerminalService`
- [ ] Chuyển xong thì **xoá hẳn extension** khỏi `extensions/` và `build/npm/dirs.ts`

### Checkpoint 7 — Build và kiểm thử
- [ ] Smoke test: agent sửa file thì diff tự mở; accept/revert từng hunk và cả file; Pending Files, next/prev; terminal agent; preview, mermaid; burst khi đổi git branch
- [ ] Đóng gói bằng `gulp vscode-linux-x64` và chạy thử bản đã đóng gói

---

## Nhật ký
- 2026-12-08: Xong Checkpoint 0. Lập lộ trình tích hợp AI CLI Diff View và đổi tên thương hiệu.
- 2026-12-09: Thử vẽ lại logo theo hướng hài hước (`branding/drafts/`), cuối cùng chọn dùng logo gốc. Xong Checkpoint 1 (đổi tên + bộ logo), chưa commit.
- 2026-12-09: Phân tích khả năng tích hợp native AI CLI Diff View vào core. Đã xin và được người đóng góp ngoài đồng ý dùng code trong app, nên giấy phép không còn là rào cản. Extension đã archive nên chốt chuyển hẳn vào core, làm dần; lập lại Checkpoint 2–7.
- 2026-12-09: Đổi nguồn tích hợp sang nhánh `dev` (6.3.1) thay cho `main` (5.1.1). Ghi lại các việc cần chốt: giấy phép Agent SDK, lập lại Checkpoint 3–6. Claude UI (uic) là code của chủ dự án (đã viết lại, không còn code Claudix); đã cập nhật tài liệu trên nhánh `dev` của extension.
