# The Blind Leading the Blind — Mục tiêu & lộ trình

> File này ghi mục tiêu dự án và các checkpoint lớn, để các phiên làm việc sau (người hoặc AI) đọc là làm tiếp được.
> Cập nhật trạng thái checkpoint (`[ ]` → `[x]`) mỗi khi xong một mốc, kèm ngày và commit.

## Mục tiêu

Biến bản fork VS Code 1.143.1 này thành app riêng tên **"The Blind Leading the Blind"**:

1. **Fork sạch:** không AI tích hợp sẵn của Microsoft (Copilot, chat, lm, agent…), không dịch vụ online/telemetry của Microsoft. Kho extension dùng Open VSX. *(đã xong, xem Checkpoint 0)*
2. **Tính năng AI duy nhất là "AI CLI Diff View"**: xem diff inline kiểu Cursor cho mọi file mà AI CLI agent sửa. Nguồn là extension của chủ dự án (`../claude_diff_view_vscode_extension`, đã **archive**, không phát hành marketplace nữa).
3. **Chuyển hẳn tính năng vào core** (`src/vs/workbench/contrib/aiCli/`, `src/vs/platform/aiCli/`), làm dần từng phần. Khi xong thì xoá extension khỏi app. Không giữ lớp API trung gian hay đường lui về webview. *(đã xong 2026-12-10, xem Checkpoint 3–7)*

### Nguyên tắc đã chốt
- Ưu tiên **xoá triệt để** thay vì giữ shim tương thích. Không đưa lại `vscode.chat`, `vscode.lm`, Integrated Browser, `platform/github`, `defaultAccount`.
- Trong giai đoạn chuyển tiếp, extension built-in gọi sang core bằng **command nội bộ** (`_aiCli.*`), không mở proposed API mới. Mỗi phần đã có bản native thì xoá ngay phần tương ứng trong extension. (Giai đoạn này đã hết: extension bị xoá ở CP11.)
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

### Checkpoint 1 — Đổi tên thương hiệu thành "The Blind Leading the Blind" ✅ (2026-12-09, commit `e272db8`)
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

> **Kế hoạch chi tiết thay cho Checkpoint 2–7 dưới đây:** [docs/superpowers/plans/2026-12-09-ai-cli-diff-view-native-port.md](docs/superpowers/plans/2026-12-09-ai-cli-diff-view-native-port.md) (Checkpoint 2–12, có quyết định cần chốt Q1–Q4). Các mục bên dưới giữ để đối chiếu.

### Checkpoint 2 — Đưa extension vào dạng built-in (bước đệm) ✅ (2026-12-09)
Mục đích: app luôn chạy được trong lúc chuyển dần sang core.
- [x] Lấy nguồn từ nhánh **`dev`** `98e9400` (6.3.1) vào `extensions/ai-cli-diff-view/`; bản sao đã xoá khoá API lộ (R1) và các comment trích code đã giải nén (R2); bỏ code chết
- [x] Build: gulp `compile` biên dịch ra `out/` khi dev; `esbuild.mts` bundle ra `dist/` khi đóng gói; Claude UI (Vite) ra `dist/claude-ui/` qua `compile-extension-media` (`esbuild.webview.mts`); typecheck media bằng `webview-ui/claude/tsconfig.tsgo.json` (tsgo không đọc `.vue`, vue-tsc vẫn chạy qua `npm run typecheck` của extension)
- [x] Đóng gói chỉ những file webview cần trong `node_modules` (`packagedDependenciesByExtension` nhận cả file lẻ, ví dụ `mermaid/dist/mermaid.min.js`); không đóng gói CLI theo nền tảng của SDK
- [x] **node-pty, @xterm/headless, @xterm/addon-serialize:** nạp bản của core (`src/util/coreModules.ts`); bỏ `@electron/rebuild`, `@vscode/vsce`, `vscode:prepublish`
- [x] Agent SDK nạp bằng `import()` theo file URL (`require.resolve`), chạy được cả từ `out/` lẫn `dist/`
- [x] Chặn bản Open VSX/VSIX `konan1947.ai-cli-diff-view`: `product.json#builtInFeatureExtensions`; `canInstall` và `installVSIX` từ chối, bản đã cài bị tắt khi mở app (`contrib/aiCli/browser/aiCli.contribution.ts`)
- [x] Extension built-in `tbltb.ai-cli-diff-view` kích hoạt khi mở app; watcher bắt được ghi từ ngoài và giữ baseline đúng
- [x] **Mốc hiệu năng** (`node scripts/ai-cli/bench-diff.mts`, bản dev, tổng RSS cây tiến trình):

  | N | pending sau | ổn định sau | RSS trước | RSS đỉnh | RSS sau |
  |---|---|---|---|---|---|
  | 20 | 3.1 s | 14.0 s | 2247 MB | 3082 MB | 2770 MB |
  | 50 | 5.8 s | 18.8 s | 2297 MB | 3143 MB | 2737 MB |

- Ghi chú: extension không khai báo hỗ trợ workspace chưa tin cậy nên không chạy ở Restricted Mode (giống bản cũ). Còn phải kiểm tay trong UI: gửi tin nhắn ở Claude UI, terminal của Agent mode, đăng nhập `claude auth login`.

**Giấy phép:** extension là code của chủ dự án (`konan-1947`), hiện phát hành theo AGPL-3.0; VS Code dùng MIT. Các người đóng góp bên ngoài (PR #27 của Mr. Chip/zouyu, commit `20aa526` của Lem) đã đồng ý cho dùng phần code của họ trong app (2026-12-09), nên có thể đưa code extension vào core dưới giấy phép tuỳ chọn.

**Cần chốt trước khi đưa bản `dev` vào core:**
- `@anthropic-ai/claude-agent-sdk` có điều khoản riêng (`SEE LICENSE IN README.md`), cần đọc trước khi đóng gói vào app.
- Checkpoint 3–6 được lập theo bản 5.1.1; bản `dev` thêm Claude UI, OMP (`src/omp2/`), Sessions (`src/sessions/`), attribution (`src/diff/attributionLedger.ts`), kiểu Watch của Agent mode, nên cần lập lại các checkpoint này.

### Checkpoint 3–7 — Đưa tính năng vào core và xoá extension ✅ (2026-12-10)
Các mục cũ ở đây được thay bằng kế hoạch chi tiết (Checkpoint 3–12 của [kế hoạch](docs/superpowers/plans/2026-12-09-ai-cli-diff-view-native-port.md)), làm theo bản `dev` 6.3.1.
- [x] Diff native: editor diff inline của core, Accept/Reject từng hunk và cả file, next/prev hunk và file, "View All AI Changes" bằng multi-diff; diff tính bằng worker của core
- [x] Trạng thái và watcher vào core (`IAiCliDiffService`, `aiCliWorkspaceWatcher`, git HEAD watcher); setting `ai-cli-diff-view.*` chuyển sang `aiCli.*` kèm migration
- [x] Views (AI Changes, Sessions), lệnh, phím tắt ([docs/ai-cli/keybindings.md](docs/ai-cli/keybindings.md)), Agent mode (Review/Watch) trong core
- [x] Terminal agent dùng terminal của core (profile và menu "+" cho Claude Code, OMP…); Claude UI và OMP là editor webview của core; AI CLI host là utility process (`src/vs/platform/aiCli/`), Agent SDK đóng gói trong app
- [x] Chuyển dữ liệu cũ của extension một lần: tab chat/OMP, hộp thư sub session, pending files, font terminal và giao diện Claude UI
- [x] **Xoá hẳn extension** khỏi `extensions/` và build (CP11); bỏ các command cầu nối `_aiCli.*`, chỉ giữ hai command host gọi về cửa sổ (`_aiCli.snapshotBefore`, `_aiCli.notifyContentChanged`) cùng các command nội bộ của core. Danh sách chặn bản Open VSX (`builtInFeatureExtensions`) giữ nguyên.
- [x] Smoke test trên Linux ([docs/ai-cli/SMOKE.md](docs/ai-cli/SMOKE.md)); đóng gói `vscode-linux-x64` chạy được. Kiểm tĩnh, bản đóng gói và đo hiệu năng đã chạy lại sau khi xoá extension (CP12, 2026-12-10).

### Checkpoint 13 — Đưa lại nguyên giao diện của extension, chạy trong core
Port ở CP3–CP11 đã thay giao diện của extension bằng giao diện native; chủ dự án muốn giữ y hệt giao diện cũ. Kế hoạch: [docs/superpowers/plans/2026-12-10-restore-extension-ui.md](docs/superpowers/plans/2026-12-10-restore-extension-ui.md).
- [x] PR 1: kế hoạch
- [x] PR 2: tài nguyên webview cũ (nguyên văn từ `ec7d421`) và đường build/đóng gói
- [x] PR 3: pty trong host AI CLI
- [x] PR 4: view "AI CLI" (tab terminal, chia pane, Settings, Introduce)
- [x] PR 5: tab Claude và OMP trong trang
- [x] PR 6: menu Sessions, lớp phủ Pending, file tab của Watch, diff tổng hợp, preview
- [x] PR 7: panel Agent cũ, PENDING FILES, luôn vào Agent mode khi mở app, mặc định Watch; xoá UI native
- [x] PR 8: diff Monaco từng file như cũ
- [x] PR 9: tài liệu, smoke, đóng gói

### Checkpoint 14 — Vùng editor native là panel Agent ✅ (2026-12-10)
Chủ dự án muốn editor của mình có đủ tính năng native (Go to Definition…) và làm mặc định: một hàng tab gồm terminal native, Claude UI, OMP và file; Watch mặc định, Review tuỳ chọn; bỏ trang webview Agent. Kế hoạch: [docs/superpowers/plans/2026-12-10-native-agent-area.md](docs/superpowers/plans/2026-12-10-native-agent-area.md).
- [x] Kế hoạch
- [x] A: thanh tab kiểu extension, menu "+", chấm trạng thái, luôn bật (PR #72)
- [x] B: Claude UI và OMP thành webview editor (PR #71)
- [x] C: thay đổi của AI trong editor native (Watch, Review từng hunk); bỏ trang diff webview (PR #70)
- [x] D: popup native (Sessions, Pending, Settings, Introduce) (PR #73)
- [x] E: bỏ trang Agent webview (`agentPage/`, `agentMode/`, view "AI CLI", PENDING FILES), `ai-cli-ui/agent/` và bước build `media/agent`, API pty của host (CP13 PR 3); tài liệu, smoke. Còn lại: đóng gói và đo RAM (chủ dự án chạy)

---

## Nhược điểm đã biết

### Sub session (`session_spawn`, bản `dev` 6.3.1, `src/sessions/subSessions.ts`)
So với subagent (tool Agent):

**Do bản chất của cách làm**
- [ ] **Tốn hơn subagent:** mỗi sub session là một phiên Claude đầy đủ (system prompt chính, CLAUDE.md, mọi MCP, hook, settings), có prompt cache riêng và tính vào hạn mức 5 giờ như một phiên độc lập.
- [ ] **Tab cha bị treo tới khi tab con xong lượt đầu:** `session_spawn` chờ không giới hạn thời gian. Tab con dừng lại hỏi (xin quyền, `AskUserQuestion`) thì tab cha đứng chờ theo, và người dùng phải tự sang tab con để trả lời.
- [ ] **Tab con không thấy hội thoại của tab cha:** prompt phải tự đầy đủ.
- [ ] **Các tab chạy chung một thư mục:** tab cha và các tab con cùng sửa file trong một worktree. Attribution chỉ ghi ai sửa file nào, không ngăn được ghi đè lẫn nhau.
- [ ] **Không preview được nội dung đa phương tiện** trong sub session.

**Do cách cài đặt hiện tại**
- [ ] **Chỉ lượt đầu được trả về tự động.** Sau đó tab con báo về qua `send_to_parent` / `call_parent`. Tin để trong hộp thư chỉ được đọc khi tab cha tự gọi `read_sub_sessions`; lời nhắc chỉ chèn vào khi người dùng gõ prompt tiếp theo cho tab cha.
- [ ] **Giới hạn 4 tab con chỉ áp dụng trong lượt đầu:** `running` xoá tab con khi lượt đầu kết thúc, nên thực tế có thể quá 4 tab con cùng chạy.
- [ ] **Ngắt tab cha không dừng tab con:** tab con vẫn chạy và tốn token, phải dừng từng tab.
- [ ] **Reload cửa sổ làm mất lời gọi đang chờ:** `running` chỉ nằm trong bộ nhớ; tab con được khôi phục nhưng câu trả lời lượt đầu không về tab cha.
- [ ] **Hộp thư gắn với session ID của tab cha:** tab cha `/branch` sang ID mới thì tin cũ có thể kẹt dưới ID cũ (chưa chạy thử). Mỗi tin cắt ở 8000 ký tự, giữ tối đa 50 tin, lọc tin theo tên tab nên hai tab con trùng tên bị lẫn.
- [ ] **Chỉ có ở tab Claude UI:** `claude` trong terminal và tab OMP không dùng được; chỉ một cấp lồng nhau.
- [ ] **Chưa chắc Claude chọn sub session:** phụ thuộc server instructions và `alwaysLoad` (commit `93694ec` vừa sửa lỗi Claude gọi Agent); đổi model hoặc bản Claude Code có thể quay lại lỗi này.
- [ ] **Kết quả chỉ là text:** tab cha không nhận danh sách file tab con đã sửa (kéo thả "Read the result" thì có, `session_spawn` thì không).

**Nên sửa trước**
- [ ] Báo trạng thái "cần bạn" của tab con lên tab cha; nút dừng cả nhóm khi interrupt tab cha
- [ ] Đếm giới hạn theo số tab con còn đang chạy
- [ ] Hộp thư gắn theo tab cha (hoặc chuyển tin khi `/branch`); lọc tin theo ID tab con thay vì tên
- [ ] Tuỳ chọn chạy tab con trong worktree riêng cho việc có sửa file

---

## Nhật ký
- 2026-12-08: Xong Checkpoint 0. Lập lộ trình tích hợp AI CLI Diff View và đổi tên thương hiệu.
- 2026-12-09: Thử vẽ lại logo theo hướng hài hước (`branding/drafts/`), cuối cùng chọn dùng logo gốc. Xong Checkpoint 1 (đổi tên + bộ logo), chưa commit.
- 2026-12-09: Phân tích khả năng tích hợp native AI CLI Diff View vào core. Đã xin và được người đóng góp ngoài đồng ý dùng code trong app, nên giấy phép không còn là rào cản. Extension đã archive nên chốt chuyển hẳn vào core, làm dần; lập lại Checkpoint 2–7.
- 2026-12-09: Đổi nguồn tích hợp sang nhánh `dev` (6.3.1) thay cho `main` (5.1.1). Ghi lại các việc cần chốt: giấy phép Agent SDK, lập lại Checkpoint 3–6. Claude UI (uic) là code của chủ dự án (đã viết lại, không còn code Claudix); đã cập nhật tài liệu trên nhánh `dev` của extension.
- 2026-12-09: Commit và push Checkpoint 1 (`e272db8`) và cập nhật roadmap (`f04d432`). Lập kế hoạch chi tiết đưa nhánh `dev` vào core (Checkpoint 2–12), phát hiện khoá API lộ trong lịch sử repo extension và vài đoạn code ghi nguồn từ bản giải nén.
- 2026-12-09: Ghi lại nhược điểm đã biết của sub session (bản `dev` 6.3.1), gồm cả việc không preview được nội dung đa phương tiện.
- 2026-12-09: Xong Checkpoint 2 (extension built-in, chặn bản Open VSX, mốc hiệu năng). **Việc của chủ dự án:** thu hồi khoá API `anyrouter` còn trong lịch sử git repo extension (R1).
- 2026-12-10: Xong Checkpoint 3 của kế hoạch chi tiết (code thuần vào `src/vs/workbench/contrib/aiCli/common/`, 67 unit test). Cách gom hunk của core khác bản cũ ở 7/31 case, chờ duyệt: [docs/ai-cli/hunk-differences.md](docs/ai-cli/hunk-differences.md).
- 2026-12-10: Xong Checkpoint 4 (diff native): diff inline của core thay webview Monaco từng file, Accept/Reject từng hunk (Ctrl+Y/Ctrl+N), "View All AI Changes" bằng multi-diff; extension vẫn giữ trạng thái và đồng bộ baseline sang core. Đo lại (`node scripts/ai-cli/bench-diff.mts 20 50`):

  | N | pending sau | ổn định sau | RSS trước | RSS đỉnh | RSS sau |
  |---|---|---|---|---|---|
  | 20 | 5.2 s (CP2: 3.1) | 11.3 s (14.0) | 2086 MB (2247) | 2771 MB (3082) | 2574 MB (2770) |
  | 50 | 5.1 s (5.8) | 12.7 s (18.8) | 2122 MB (2297) | 2911 MB (3143) | 2699 MB (2737) |

  Ổn định nhanh hơn rõ (N=50: −32%) và RSS đỉnh thấp hơn; mức tăng so với lúc đầu ở N=50 thì cao hơn (+577 MB, CP2: +440 MB) và "pending sau" ở N=20 chậm hơn. Watcher vẫn chạy trong extension, chuyển ở CP5, nên đo lại sau CP5. Overlay aggregate của Agent mode còn dùng webview, dời sang CP10.
- 2026-12-10: Xong Checkpoint 5 (trạng thái và watcher vào core): `IAiCliDiffService` giữ baseline/pending/ai ghi file, lưu ở storage của workspace (`aiCli.snapshots`, `aiCli.attribution`, nhận dữ liệu cũ của extension một lần); watcher file, burst, giới hạn tự mở, `.gitignore` và git HEAD/reflog chạy trong core trên `IFileService`. Extension chỉ còn gương trạng thái cho các view của nó và gọi `_aiCli.*`; `src/watcher/` và phần trạng thái trong `src/diff/` đã xoá, bỏ dependency `ignore`. Đo lại (`node scripts/ai-cli/bench-diff.mts 20 50`):

  | N | pending sau | ổn định sau | RSS trước | RSS đỉnh | RSS sau |
  |---|---|---|---|---|---|
  | 20 | 3.0 s (CP4: 5.2) | 2.5 s (11.3) | 2010 MB (2086) | 2703 MB (2771) | 2703 MB (2574) |
  | 50 | 5.1 s (5.1) | 5.1 s (12.7) | 2018 MB (2122) | 2818 MB (2911) | 2818 MB (2699) |

  Ổn định nhanh hơn nhiều (N=50: 12.7 s → 5.1 s; "ổn định" đo theo RSS nên có thể đến trước "pending" khi diff mở ngay), RSS đỉnh thấp hơn, mức tăng so với lúc đầu gần như cũ (+800 MB ở N=50). RAM của baseline trong renderer, ước lượng trên repo này (8 317 file text tracked): ≈ 92 MB, dưới ngưỡng 150 MB nên chưa cần dời sang aiCliHost.
- 2026-12-10: Kiểm CP12 trước khi xoá extension: smoke trên Linux ([docs/ai-cli/SMOKE.md](docs/ai-cli/SMOKE.md)), bản đóng gói `vscode-linux-x64` chạy (host, `claude-ui`, SDK). Đo lại (`node scripts/ai-cli/bench-diff.mts 20 50`):

  | N | pending sau | ổn định sau | RSS trước | RSS đỉnh | RSS sau |
  |---|---|---|---|---|---|
  | 20 | 3.0 s (CP5: 3.0) | 7.6 s (2.5) | 2141 MB (2010) | 2861 MB (2703) | 2861 MB (2703) |
  | 50 | 5.1 s (5.1) | 6.1 s (5.1) | 2162 MB (2018) | 2977 MB (2818) | 2950 MB (2818) |

  Pending như cũ. App lúc đầu nặng hơn khoảng 130–145 MB (Sessions, OMP, Claude UI nay trong core, extension vẫn chạy song song); mức tăng khi sửa N file gần như cũ (+720 MB ở N=20, +815 MB ở N=50). "Ổn định" ở N=20 chậm hơn, đo theo RSS nên dao động; đo lại sau CP11.
- 2026-12-10: Xong Checkpoint 11: xoá `extensions/ai-cli-diff-view/` khỏi repo và build, bỏ các command cầu nối, panel agent của extension (Agent mode chỉ còn terminal, chat Claude, OMP; "Back to Agent" đưa focus về group agent) và menu/chuỗi trợ giúp chat còn sót của core; trợ giúp trợ năng (Alt+F1) của diff AI CLI liệt kê phím tắt `aiCli.*`. Pending files mà bản extension cũ tự giữ (`ai-cli-diff.snapshots`) nay được core nhận cùng lúc nhận tab cũ. Việc nhận dữ liệu cũ (`importLegacyState`, tab, hộp thư, font) giữ thêm một bản phát hành, xoá sau ngày 2027-03-10.
- 2026-12-10: Chạy lại CP12 sau khi xoá extension. Kiểm tĩnh sạch, trừ `eslint`/`hygiene` vỡ vì `vscodium/font-size/eslint.config.mjs` (**việc của chủ dự án:** sửa hay loại trừ thư mục đó). Bản đóng gói không còn extension, host và chat Claude chạy. Smoke thêm S18–S22 (sửa trong diff, All AI Changes, xung đột lưu, Back to Agent, Alt+F1). Đo lại (`node scripts/ai-cli/bench-diff.mts 20 50`, nay chờ cửa sổ mở thay vì chờ extension):

  | N | pending sau | ổn định sau | RSS trước | RSS đỉnh | RSS sau |
  |---|---|---|---|---|---|
  | 20 | 4.7–6.2 s (trước: 3.0) | 4.2 s (7.6) | 1844 MB (2141) | 2574 MB (2861) | 2574 MB (2861) |
  | 50 | 6.8 s (5.1) | 6.2 s (6.1) | 1808 MB (2162) | 2661 MB (2977) | 2610 MB (2950) |

  RSS lúc đầu giảm ~300–350 MB khi không còn extension. "Pending sau" cao hơn lần đo trước, nhưng đo xen kẽ bản trước CP11 và bản hiện tại trong cùng điều kiện (máy đang chạy cả VS Code, Chrome của người dùng) thì như nhau: 5.07/5.07 s và 5.06/5.06 s ở N=20; giá trị dồn quanh 5.06 s nên phần lớn là chu kỳ ghi storage mà script đọc, không phải thay đổi của code.
- 2026-12-10: Xong Checkpoint 13 (PR #54–#63 và PR tài liệu): giao diện cũ của extension chạy trong core, mở app là vào Agent mode kiểu Watch. Smoke C1–C8 trên Linux và bản đóng gói ([docs/ai-cli/SMOKE.md](docs/ai-cli/SMOKE.md)). Đo lại (`node scripts/ai-cli/bench-diff.mts 20 50`):

  | N | pending sau | ổn định sau | RSS trước | RSS đỉnh | RSS sau |
  |---|---|---|---|---|---|
  | 20 | 4.3 s (CP12: 4.7–6.2) | 12.8 s (4.2) | 1654 MB (1844) | 5399 MB (2574) | 5043 MB (2574) |
  | 50 | 5.1 s (6.8) | 2.0 s (6.2) | 2025 MB (1808) | 2053 MB (2661) | 2049 MB (2610) |

  **Việc còn mở:** ở N=20 RSS tăng +3.7 GB (CP12: +730 MB), có lẽ vì mỗi file pending mở một file tab/trang Monaco trong panel Agent; ở N=50 quá ngưỡng tự mở nên gần như không tăng. Cần đo theo từng tiến trình và giới hạn số trang mở cùng lúc.
- 2026-12-10: Chủ dự án không đồng ý việc thay giao diện của extension bằng giao diện native (CP3–CP11). Lập Checkpoint 13: đưa lại nguyên giao diện cũ, chạy trong core; mở app luôn vào Agent mode, kiểu Watch mặc định.
- 2026-12-10: Xong Checkpoint 14 (PR #70–#73 và PR E): vùng editor là panel Agent, file là editor chữ native (Watch mặc định, Review có Accept/Reject từng hunk), terminal là terminal native, Claude UI/OMP là webview editor, popup native. PR E xoá trang Agent webview cùng mọi thứ chỉ nó dùng (`browser/agentPage`, `browser/agentMode`, view "AI CLI" và PENDING FILES, `aiCli.openLegacyAgentPage`, `_aiCli.openWatchFile`, `ai-cli-ui/agent/` và `media/agent`, `PtySessions` trong host). Script của trang Claude UI (`claudeFrame.js`, mermaid) chuyển sang `ai-cli-ui/frame/`, build ra `media/claude-ui/{frame,vendor}`. Hồ sơ từ CP13: tab terminal trong `aiCli.agentTabs` không mở lại, các khoá cũ bị xoá một lần, thanh bên phải trống (container "AI CLI" cũ) được đóng. Đóng gói `vscode-linux-x64` (678 MB) và smoke trên bản đóng gói với hồ sơ mới (P5): vào thẳng vùng editor với tab terminal native, Introduce tự mở, file sửa từ shell hiện kiểu Watch (tô xanh, header "Changed by…", Mark Seen). Đo lại (`node scripts/ai-cli/bench-diff.mts 20 50`):

  | N | pending sau | ổn định sau | RSS trước | RSS đỉnh | RSS sau |
  |---|---|---|---|---|---|
  | 20 | 3.0 s (CP13: 4.3) | 2.5 s (12.8) | 2036 MB (1654) | 2036 MB (5399) | 1980 MB (5043) |
  | 50 | 5.1 s (5.1) | 2.0 s (2.0) | 2011 MB (2025) | 2013 MB (2053) | 1988 MB (2049) |

  Mức +3.7 GB ở N=20 của CP13 không còn (file pending giờ là editor chữ native, không mở trang Monaco riêng).
- 2026-12-30: Giảm RAM khi có hội thoại dài và nhiều chat. Đo trên bản đóng gói, hồ sơ riêng, bản sao một hội thoại 287 MB (PSS + swap; đỉnh là RSS):

  | Tình huống | Trước | Sau |
  |---|---|---|
  | Đỉnh của aiCliHost khi mở một chat trống | 2557 MB | dưới 200 MB |
  | Đỉnh của aiCliHost khi mở hội thoại 287 MB | 3362 MB | 326 MB |
  | Đỉnh của trang chat khi mở hội thoại đó | 1176 MB | 269 MB |
  | Trang chat giữ lại | 420 MB | 143 MB |
  | Thư mục bị theo dõi ở repo này (14 worktree) | 60 688 | 10 870 |

  App vừa bật vẫn khoảng 570–590 MB. Chat rảnh 30 phút thì đóng tiến trình `claude` và tự mở lại khi cần (`aiCli.claude.closeIdleAfterMinutes`). Còn mở: Ctrl+F trong chat không tìm thấy gì trong bản thử trên màn hình ảo, cả bản trước cũng vậy; cần thử trên màn hình thật.
