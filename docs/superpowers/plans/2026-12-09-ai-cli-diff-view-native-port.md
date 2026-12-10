# Đưa AI CLI Diff View (nhánh `dev`, 6.3.1) vào core: kế hoạch thực hiện

> **2026-12-10, CP13:** các quyết định giao diện của CP4–CP10 trong kế hoạch này (diff native, view AI Changes/Sessions, chat/OMP thành editor riêng, terminal của core với menu "+", Agent mode là group khoá, walkthrough thay Introduce) **bị thay**: chủ dự án muốn giữ y hệt giao diện của extension, chỉ chạy trong core. Xem [kế hoạch CP13](2026-12-10-restore-extension-ui.md). Phần backend (trạng thái, watcher, sessions, host) vẫn dùng như ở đây.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> Mỗi task có **Files**, các bước, **Kiểm tra** và **Xong khi**. Làm theo thứ tự checkpoint; trong một checkpoint, task nào không ghi phụ thuộc thì làm song song được.

**Goal:** Toàn bộ tính năng của extension AI CLI Diff View 6.3.1 (nhánh `dev`) chạy như một phần của app "The Blind Leading the Blind", không còn extension nào trong `extensions/` khi xong, và app không lúc nào bị hỏng trong quá trình chuyển.

**Architecture:** Ba tầng.
1. **Workbench (renderer, `src/vs/workbench/contrib/aiCli/`)**: diff, trạng thái pending, watcher, view Changes/Sessions, Agent mode, editor chứa Claude UI. Chỉ dùng service của core (`IFileService`, `ITextFileService`, `IEditorService`, `ITerminalService`, `IWebviewService`…).
2. **AI CLI host (Node, `src/vs/platform/aiCli/`)**: một tiến trình Node riêng theo mẫu ptyHost: chạy Claude Agent SDK, đọc `~/.claude`, gọi `git`, `claude -p`, omp/TSP, dò process. Chạy ở máy local (utility process) hoặc ở remote server, giống ptyHost.
3. **Claude UI (Vue, `ai-cli-ui/`)**: app Vue hiện có, build bằng Vite thành asset của core, hiển thị trong webview editor của core.

Đi qua một bước đệm: extension built-in (Checkpoint 2). Sau đó mỗi phần đã có bản native thì xoá ngay phần tương ứng trong extension.

**Tech Stack:** TypeScript (core VS Code 1.143.1), DI `vs/platform/instantiation`, IPC `vs/base/parts/ipc`, Vue 3 + Vite + Tailwind 4 (chỉ cho Claude UI), `@anthropic-ai/claude-agent-sdk` (Node, ESM), `node-pty` và `@xterm/headless` của core.

**Nguồn:** repo `../claude_diff_view_vscode_extension`, nhánh `dev`, commit `98e9400` (6.3.1). Bản đồ chi tiết của nguồn nằm ở Phụ lục A–D.

**Thay cho:** Checkpoint 2–7 trong [ROADMAP.md](../../../ROADMAP.md). ROADMAP chỉ giữ mục tiêu và trạng thái từng checkpoint; chi tiết ở file này.

---

## Global Constraints

- **App luôn chạy được.** Cuối mỗi task: `npm run compile` 0 lỗi và `./scripts/code.sh` mở được, tính năng đã có vẫn chạy.
- **Không giữ hai bản song song lâu.** Phần nào đã native thì xoá phần đó trong extension ngay trong cùng checkpoint. Không thêm proposed API, không giữ đường lui về webview cho phần đã native.
- **Giao tiếp extension ↔ core trong giai đoạn chuyển:** chỉ bằng command nội bộ tiền tố `_aiCli.` (đăng ký bằng `CommandsRegistry`, không hiện trong Command Palette). Xoá hết khi xoá extension.
- **Layer của core:** `common` không import `browser`/`node`; code Node chỉ ở `node/`, `electron-main/`, `electron-utility/`. Kiểm bằng `npm run valid-layers-check` và eslint (`code-import-patterns`).
- **Giữ cấu hình người dùng:** setting `ai-cli-diff-view.*` đổi sang `aiCli.*` có migration (Task 5.6). Dữ liệu pending diff đang có của người dùng đọc được từ bản cũ (Task 5.5).
- **Không đổi file của người dùng ngoài ý muốn.** Không ghi `workbench.editor.showTabs` nữa (bỏ hack Agent mode, Task 6.4). Những chỗ extension đang ghi vào `~/.claude` giữ đúng như cũ, liệt kê ở Phụ lục C.
- **Git:** theo memory dự án, chỉ commit/push khi người dùng yêu cầu rõ. Mỗi task ghi gợi ý thông điệp commit, nhưng không tự commit.
- **Ngôn ngữ:** tài liệu và comment mới viết tiếng Việt theo thói quen repo extension; tên API, command, setting tiếng Anh.

## Quyết định

### Đã chốt (từ ROADMAP và người dùng)
- D1. Nguồn là nhánh `dev` 6.3.1, không dùng `main` 5.1.1.
- D2. Chuyển hẳn vào core, làm dần; extension chỉ là bước đệm; cuối cùng xoá extension.
- D3. Người đóng góp ngoài đã đồng ý cho dùng code; Claude UI (uic) là code của chủ dự án (đã viết lại, không còn code Claudix).

### Kế hoạch này đề xuất (người dùng có thể sửa trước khi bắt đầu checkpoint tương ứng)
- D4. **Tiến trình Node riêng `aiCliHost`** theo mẫu ptyHost (`src/vs/platform/terminal/node/ptyHostService.ts`, server: `src/vs/server/node/serverServices.ts:201-231`), không dùng extension host. Lý do: core không còn extension nào để gánh; ptyHost đã có đủ khung chạy local + remote. Phương án dự phòng: giữ backend Claude UI trong một built-in extension tối giản vĩnh viễn (đỡ ~3 tuần việc ở Checkpoint 7–8, nhưng trái D2).
- D5. **Diff native dùng thuật toán diff của core** (`IEditorWorkerService.computeDiff`), bỏ `hunkCalculator.ts` (Myers O(n²) + ghép dòng). Hệ quả: cách gom hunk sẽ khác bản cũ một chút (core có thuật toán `advanced`, xử lý tốt hơn khối di chuyển). Chấp nhận đổi hành vi; kiểm bằng bộ case ở Task 3.2.
- D6. **Terminal của Agent mode dùng terminal của core** (`ITerminalService`, terminal đặt trong editor area). Bỏ node-pty riêng, xterm webview, PaneLayout tự viết. Mất: theme/font riêng cho panel (dùng `terminal.integrated.*`), trình cài font (bỏ, Task 9.6).
- D7. **Agent mode là một chế độ bố cục của core**, không đổi setting người dùng: ẩn tab bằng option của editor group riêng, view Changes ở auxiliary bar.
- D8. **Claude UI vẫn là app Vue trong webview** (không viết lại ~38k dòng thành widget workbench). Mỗi tab chat là một webview editor của core thay vì iframe lồng trong webview terminal.
- D9. **Setting đổi tiền tố** `ai-cli-diff-view.*` → `aiCli.*` (migration tự động). Command đổi `ai-cli-diff-view.*` → `aiCli.*`, giữ nguyên phím tắt.

### Cần chốt trước checkpoint ghi kèm (chặn)
- Q1 (trước CP8). **Giấy phép `@anthropic-ai/claude-agent-sdk`**: `package.json` ghi `SEE LICENSE IN README.md`; header `sdk.mjs` ghi "(c) Anthropic PBC. All rights reserved. Use is subject to the Legal Agreements …". Phải đọc README trên npm và điều khoản liên quan để biết có được đóng gói `sdk.mjs` trong app hay không. Nếu không: app tải SDK lúc chạy vào thư mục dữ liệu người dùng (Task 8.2, phương án B).
- Q2 (trước CP11). **Giấy phép phát hành của app**: extension đang AGPL-3.0-only, VS Code là MIT. Chủ dự án chọn giấy phép cho phần code đưa vào core (MIT để đồng bộ, hoặc AGPL cho cả app) và ghi vào `LICENSE.txt`/`ThirdPartyNotices.txt`.
- Q3 (trước CP10). **Giữ OMP không?** OMP đang "experimental", `docs/OMP2_TEST_CHECKLIST.md` 176 mục chưa tick, Windows chưa thử. Đề xuất: giữ, nhưng chuyển cuối cùng và để sau setting `aiCli.omp.enabled` (mặc định tắt).
- Q4 (trước CP7). **Có cần hỗ trợ Remote (SSH/WSL/container) không?** Nếu không, bỏ Task 7.5 và chỉ chạy aiCliHost local.

### Đã chốt (2026-12-10, người dùng trả lời)
- Q1 → **đóng gói SDK vào app** (Task 8.2 phương án A; bỏ phương án B).
- Q2 → **MIT** cho phần code AI CLI đưa vào core (CP11 cập nhật `LICENSE.txt`, `ThirdPartyNotices.txt`, bỏ `AGPL-3.0-only` của extension khi nó bị xoá).
- Q3 → **giữ OMP, tắt mặc định** sau setting `aiCli.omp.enabled` (chuyển cuối cùng, Task 10.3).
- Q4 → **chỉ local**: bỏ Task 7.5, aiCliHost không chạy phía server.

## Việc phải xử lý ngay ở repo extension (trước khi copy)

- **R1. Khoá API bị lộ.** `src/claude/services/claude/ClaudeSdkService.ts:701-702` có `ANTHROPIC_BASE_URL: 'https://anyrouter.top'` và `ANTHROPIC_AUTH_TOKEN: 'sk-…'` trong comment. Chuỗi này nằm trong lịch sử git từ commit `97c2566`. Thu hồi khoá ở nhà cung cấp, xoá dòng đó, không copy sang repo này.
- **R2. Dấu vết code đã giải nén.** `src/claude/shared/messages.ts:1681` ghi "Original code: Analyze/extension.unpack.js:2648-2656"; `webview-ui/claude/src/utils/messageUtils.ts:14,65` trích hàm đã minify (`function rZe(n, e)`). Chủ dự án xem lại nguồn gốc những đoạn này, viết lại nếu cần, và xoá các comment đó trước khi đưa vào core.

## Review Focus (cho người review mỗi checkpoint)
- Không có hai nguồn sự thật cho cùng một trạng thái (ví dụ snapshot vừa ở extension vừa ở core).
- Đường ghi file: accept/revert phải đi qua `ITextFileService` khi file đang mở và có sửa chưa lưu.
- Đổi branch git không được biến thành hàng trăm diff.
- Đóng/mở lại cửa sổ: pending diff, tab chat, Agent mode khôi phục đúng.
- Layer: không có `import 'fs'` trong `browser/`.
- Không chặn renderer: đọc baseline, tính diff file lớn phải chạy trong worker hoặc ở aiCliHost.

---

## Bản đồ đích (thư mục mới)

```
src/vs/platform/aiCli/
  common/aiCli.ts                 IAiCliHostService (interface), kiểu dữ liệu, tên channel IPC
  common/claudeProtocol.ts        chuyển từ extension src/claude/shared/messages.ts (dùng chung với Vue)
  node/aiCliHostMain.ts           entry của tiến trình host
  node/aiCliHostService.ts        phía client: khởi động, nối lại khi crash (mẫu PtyHostService)
  node/claude/…                   ClaudeAgentService, ClaudeSdkService, sessions, configuration, cliLocator…
  node/git/gitCommitReader.ts
  node/sessions/claudeProcessSource.ts, sessionRecap.ts, sessionTitle.ts
  node/omp/tspEngine.ts, ompSessionFile.ts, ompCli.ts
  electron-main/aiCliHostStarter.ts
src/vs/workbench/contrib/aiCli/
  common/aiCli.ts                 context key, id command, id view, setting key
  common/hunks.ts, eol.ts, attributionLedger.ts, pathRules.ts (code thuần, có unit test)
  browser/aiCli.contribution.ts   đăng ký mọi thứ
  browser/diff/                   AiCliDiffService, baseline FS provider, editor input, hunk actions, multi-diff resolver
  browser/watcher/                AiCliWorkspaceWatcher, burst meter, git watcher, baseline scanner/store
  browser/views/                  Changes view, Sessions view
  browser/agentMode/              AgentModeService, layout, file tabs của Watch
  browser/claudeUi/               ClaudeUiEditorInput, ClaudeUiEditor (webview), bridge tới aiCliHost
  browser/sessions/               SessionMonitor, TabLinks, SubSessionBroker (phần renderer)
  electron-browser/aiCli.contribution.ts  đăng ký client IPC của aiCliHost
src/vs/workbench/contrib/terminalContrib/aiCli/
  browser/terminal.aiCli.contribution.ts  launcher agent, icon theo tiêu đề, dán ^V/ảnh
ai-cli-ui/                        app Vue (từ webview-ui/claude), build ra out/…/aiCli/browser/media/claude-ui/
test/unit: src/vs/workbench/contrib/aiCli/test/{common,browser}/…
```

---

## Checkpoint 2: Extension built-in (bước đệm) ✅ 2026-12-09

Mục đích: app có đủ tính năng 6.3.1 ngay, trước khi chuyển gì vào core.

### Task 2.1: Lấy nguồn sạch
**Files:** Create `extensions/ai-cli-diff-view/**`
- [x] R1, R2: làm trên bản sao trong repo này (repo extension giữ nguyên). Thu hồi khoá ở nhà cung cấp: việc của chủ dự án.
- [x] Copy từ `dev@98e9400` (sau khi sửa R1/R2): `src/`, `res/`, `media/`, `webview-ui/claude/` (không lấy `node_modules`, `dist`), `package.json`, `tsconfig.json`, `esbuild.cjs`, `LICENSE`, `THIRD_PARTY_NOTICES.md`, `icon.png`.
- [x] Không lấy: `.git`, `out`, `dist`, `code_to_test/`, `*.vsix`, `ts_error.txt`, `plan.md`, `QWEN.md`, `AGENTS.md`, `CLAUDE.md`, `CURSOR_DIFF_CHECKLIST.md`, `meo_*.png` ở gốc, `scripts/`, `.idea`, `.vscode`, `docs/` (giữ `docs/` ở repo extension; file này dẫn chiếu sang đó).
- [x] Xoá code chết đã biết: `src/views/diffActionPanel.ts`, `NavigationManager.getNavigationInfo`, `WorkspaceWatcher.updateSnapshot`, `AttributionLedger.dropOlderThan`/`byPath`, message `turnDone`, khối IIFE "viewTooNarrow" lặp ở `terminalHtml.ts` (~dòng 3046–3083).
- **Kiểm tra:** `grep -rn "sk-\|anyrouter\|extension.unpack\|rZe(" extensions/ai-cli-diff-view` không ra gì.
- **Xong khi:** thư mục chỉ chứa nguồn cần build.

### Task 2.2: package.json cho built-in
**Files:** Modify `extensions/ai-cli-diff-view/package.json`
- [x] `publisher`: đổi sang `tbltb` (id built-in thành `tbltb.ai-cli-diff-view`, khác id trên Open VSX `konan1947.ai-cli-diff-view`, nên bản Open VSX không thể đè; xem Task 2.7).
- [x] `main`: `./out/extension.js` lúc dev (gulp compile ra `out/`); `updateExtensionPackageJSON` tự đổi sang `dist/` khi đóng gói.
- [x] Bỏ `scripts.vscode:prepublish`, `@vscode/vsce`, `@electron/rebuild`; bỏ `node-pty`, `@xterm/xterm`, `@xterm/addon-fit` khỏi dependencies (Task 2.4).
- [x] `engines.vscode`: `^1.143.0`. `license`: giữ `AGPL-3.0-only` tới khi chốt Q2.
- [x] Thêm `"allowScripts"` cho mọi dependency có install script (kiểm bằng `build/npm/check-allow-scripts.ts`).
- **Xong khi:** `node build/npm/check-allow-scripts.ts` qua.

### Task 2.3: Đưa vào build của repo
**Files:** Modify `build/npm/dirs.ts`, `build/gulpfile.extensions.ts` (mảng `compilations`, dòng 52–84), `build/lib/extensions.ts` (`esbuildMediaScripts` dòng 590–599, `packagedDependenciesByExtension` dòng 155), Create `extensions/ai-cli-diff-view/esbuild.mts`, `extensions/ai-cli-diff-view/esbuild.webview.mts`, `extensions/ai-cli-diff-view/.vscodeignore`, `extensions/ai-cli-diff-view/tsconfig.json`
- [x] `dirs.ts`: thêm `'extensions/ai-cli-diff-view'`.
- [x] `tsconfig.json`: theo mẫu `extensions/git/tsconfig.json` (extends `../tsconfig.base.json`, `rootDir ./src`, `outDir ./out`, include `../../src/vscode-dts/vscode.d.ts`). Giữ `experimentalDecorators` (DI của Claude UI). Loại `webview-ui/` khỏi `include`.
- [x] `compilations`: thêm `'extensions/ai-cli-diff-view/tsconfig.json'`.
- [x] `esbuild.mts`: theo mẫu `extensions/git/esbuild.mts`: entry `src/extension.ts` → `dist/extension.js`, external `vscode`, `node-pty`, `@anthropic-ai/claude-agent-sdk`; `didBuild` copy `res/`, `media/`.
- [x] `esbuild.webview.mts`: chạy `vite build --config webview-ui/claude/vite.config.mts`, nhận `--outputRoot` và `--watch` như `extensions/esbuild-webview-common.mts`; ghi ra `dist/claude-ui/`. Thêm cặp `{script, tsconfig}` vào `esbuildMediaScripts`.
- [x] `packagedDependenciesByExtension['ai-cli-diff-view'] = ['@anthropic-ai/claude-agent-sdk', 'monaco-editor', 'marked', 'dompurify', 'mermaid', '@vscode/codicons']` (những gói webview nạp từ `node_modules`); `.vscodeignore` chỉ giữ `node_modules/monaco-editor/min/**`, `node_modules/@anthropic-ai/claude-agent-sdk/{package.json,sdk.mjs}` và các file UMD cần thiết.
- [x] Hygiene: thêm loại trừ trong `build/filters.ts` (`copyrightFilter`, `unicodeFilter`, `indentationFilter`) cho `extensions/ai-cli-diff-view/**` (code không mang header Microsoft) và vào `.eslint-ignore`.
- **Kiểm tra:** `npm install` (chạy postinstall vào thư mục mới), `npm run compile`, `npm run gulp compile-extension-media`; `ls .build/extensions/ai-cli-diff-view/dist/claude-ui/` có `main.js`, `style.css`.
- **Xong khi:** build sạch, không cảnh báo hygiene.

### Task 2.4: node-pty và xterm của core
**Files:** Modify `extensions/ai-cli-diff-view/src/terminal/ptySession.ts`, `src/terminal/terminalSessions.ts`, `src/claude/services/claude/claudeCli.ts`
- [x] Viết `loadCoreModule(name)`: thử `path.join(vscode.env.appRoot, 'node_modules', name)`, rồi `node_modules.asar.unpacked`, rồi `node_modules.asar`. Dùng cho `node-pty` và `@xterm/headless`, `@xterm/addon-serialize` (core có sẵn trong `package.json` gốc và `remote/package.json`).
- [x] So sánh phiên bản: core `node-pty ^1.2.0-beta.15`, extension `^1.2.0-beta.13`; core `@xterm/*` 6.1 beta, extension 6.0. Chạy thử API `spawn`, `onData`, `resize`, `SerializeAddon.serialize`.
- [x] Webview vẫn dùng bản xterm UMD đã vendor ở `media/xterm` (không đổi trong checkpoint này).
- **Kiểm tra:** mở panel terminal, gõ lệnh, resize, đóng/mở Agent mode (snapshot + restore), `claude auth login` trong Settings của Claude UI.
- **Xong khi:** không còn bản node-pty nào trong `extensions/ai-cli-diff-view/node_modules`.

### Task 2.5: Agent SDK khi đóng gói
**Files:** Modify `extensions/ai-cli-diff-view/src/claude/services/claude/sdkLoader.ts`
- [x] Giữ `import()` động (SDK là ESM). Đảm bảo đường dẫn đúng cả khi dev (`extensions/ai-cli-diff-view/node_modules`) và khi đóng gói (`resources/app/extensions/ai-cli-diff-view/node_modules`).
- [x] Không đóng gói gói CLI theo nền tảng (`@anthropic-ai/claude-agent-sdk-<platform>`, ~356 MB); app dùng `claude` người dùng đã cài (`cliLocator.ts`).
- [x] Tạm thời: có đóng gói `sdk.mjs` hay không phụ thuộc Q1. Trong lúc chưa chốt, chỉ dùng khi chạy dev, không chạy `gulp vscode-*` để phát hành.
- **Xong khi:** mở tab Claude UI, gửi tin nhắn, có trả lời, có permission prompt.

### Task 2.6: Đổi chuỗi thương hiệu trong extension
**Files:** Modify các file của `extensions/ai-cli-diff-view/**`
- [x] `displayName`, tiêu đề view container ("AI CLI"), output channel giữ nguyên nội dung; bỏ link marketplace/issues của repo extension đã archive trong UI (Introduce, Settings).
- [x] Không đổi tên setting/command ở checkpoint này (đổi một lần ở CP5/CP6 kèm migration).

### Task 2.7: Chặn bản Open VSX
**Files:** Modify `src/vs/platform/extensionManagement/common/abstractExtensionManagementService.ts` (`canInstall`, ~dòng 74), `product.json`
- [x] Với id mới `tbltb.ai-cli-diff-view` thì Open VSX không có bản trùng id (đã đủ để không bị đè).
- [x] Thêm danh sách chặn `builtInFeatureExtensions: ["konan1947.ai-cli-diff-view"]` trong `product.json`; `canInstall` trả lỗi "Tính năng này đã có sẵn trong app"; khi khởi động, nếu bản đó đã được cài thì tắt nó (`IWorkbenchExtensionEnablementService`) và báo một lần.
- **Kiểm tra:** cài `.vsix` 6.3.1 cũ bằng "Install from VSIX" → bị từ chối; copy tay vào `~/.tbltb/extensions` → bị tắt khi mở app.

### Task 2.8: Bật mặc định, đo mốc hiệu năng
- [x] Mở app với workspace mới: view "AI CLI" ở auxiliary bar, extension hiện trong mục Built-in.
- [x] Viết script đo `scripts/ai-cli/bench-diff.mts`: tạo workspace tạm có N file 300 dòng, một tiến trình ngoài sửa N file trong 2 s, đo (a) thời gian tới khi N tab diff mở xong, (b) RAM của renderer + extension host + mọi webview (`ps -o rss` theo pid trong `Help > Open Process Explorer`), (c) độ trễ chuyển tab diff (Alt+L, đo bằng performance mark trong webview — chưa tự động, làm ở CP4).
- [x] Ghi kết quả N=20 và N=50 vào ROADMAP (mục Nhật ký) làm mốc so sánh cho CP4.
- **Xong khi:** có số mốc.

**Gợi ý commit:** `Add AI CLI Diff View 6.3.1 as a built-in extension`.

---

## Checkpoint 3: Lưới an toàn: test cho phần lõi ✅ 2026-12-10

Extension không có test tự động nào (chỉ `typecheck`). Trước khi viết lại, chốt hành vi bằng test.

### Task 3.1: Tách code thuần
**Files:** Create `src/vs/workbench/contrib/aiCli/common/{eol.ts, attributionLedger.ts, pathRules.ts, burstMeter.ts, treeOrder.ts}`
- [x] Chuyển sang core, viết lại theo style core (tab, `Disposable`, `Emitter`), không import `vscode`:
  - `eol.ts` ← `src/diff/eol.ts` (40 dòng).
  - `attributionLedger.ts` ← `src/diff/attributionLedger.ts` (154): thay `Memento` bằng interface `{ get(): string | undefined; set(v: string): void }` để test được.
  - `pathRules.ts` ← phần thuần của `src/watcher/fileTypeRules.ts` (226) + `pathExclusions.ts` (269): danh sách mặc định, khớp `includedPaths`/`excludedPaths` kiểu gitignore, `looksBinary`. Dùng `IgnoreFile` của core (`src/vs/workbench/services/search/common/ignoreFile.ts`) thay gói `ignore` nếu khớp đủ cú pháp (`!`, `**`, `/` đầu); nếu không đủ, đưa gói `ignore` vào `package.json` gốc (MIT).
  - `burstMeter.ts` ← `src/watcher/writeBurstMeter.ts` (74).
  - `treeOrder.ts` ← `src/diff/treeOrder.ts` (34), bỏ phụ thuộc `vscode.workspace`.
- [x] Extension import các module này? Không (extension không import được core). Trong CP3 chỉ có bản core + test; extension vẫn dùng bản của nó tới khi CP5 xoá.

### Task 3.2: Unit test
**Files:** Create `src/vs/workbench/contrib/aiCli/test/common/{eol,attributionLedger,pathRules,burstMeter,treeOrder}.test.ts`, `test/common/hunkParity.test.ts`
- [x] `eol`: CRLF↔LF, file trộn EOL, file không có dòng cuối (case L01–L03 trong `docs/TEST_BASELINE_AND_DIFF.md` của extension).
- [x] `attributionLedger`: record/reattribute trong cửa sổ 5 s, renameKey `claude-sid:` → tab id, prune theo snapshot, TTL orphan 60 s, save/load.
- [x] `pathRules`: mọi ví dụ trong mô tả setting `includedPaths` của `package.json` (`*.prisma`, `Jenkinsfile`, `config.*.local`, `templates/**/*.tpl`, `/scripts/*`, `!*.lock`), `packages` chỉ bị loại khi có `.sln` cạnh, gitignore lồng nhau, `ignorecase` chỉ tắt trên Linux.
- [x] `hunkParity`: 30 cặp (trước, sau) lấy từ `code_to_test/` và từ các case E01–E05 của extension; với mỗi cặp ghi lại hunk của `hunkCalculator.ts` (cũ) và của `linesDiffComputers.getDefault()` (core). Test khẳng định: áp dụng "accept tất cả" và "reject tất cả" theo từng hunk của core cho ra đúng nội dung sau/trước. Ghi các cặp mà cách gom khác nhau vào `docs/ai-cli/hunk-differences.md` để người dùng duyệt (D5).
- **Kiểm tra:** `./scripts/test.sh --runGlob "**/aiCli/test/**/*.test.js"` (hoặc `npm run test-node -- --run …`).
- **Xong khi:** mọi test xanh; file khác biệt đã được người dùng xem.

**Kết quả:** `common/{eol,attributionLedger,gitignore,pathRules,burstMeter,treeOrder}.ts`; 67 test xanh (`npm run test-node -- --runGlob "**/aiCli/test/**/*.test.js"`).
- Không dùng `IgnoreFile` của core (chỉ gần đúng, không phân biệt ignored/unignored mà `!*.lock` cần) và không thêm gói `ignore`: viết `gitignore.ts`, so với gói `ignore` trên 15.322 cặp (mẫu, path): 0 khác biệt.
- `hunkParity.test.ts`: 31 case (`hunkFixtures.ts`), accept/reject từng hunk của core luôn hội tụ về nội dung mới/cũ và không sinh hunk mới. So cách gom với bản cũ: `scripts/ai-cli/hunk-differences.mts` → [docs/ai-cli/hunk-differences.md](../../ai-cli/hunk-differences.md) (24/31 giống; **chờ người dùng duyệt**).

**Gợi ý commit:** `aiCli: pure helpers with unit tests`.

---

## Checkpoint 4: Diff native (lợi nhiều nhất) ✅ (2026-12-10)

Hiện mỗi file diff là một webview chứa riêng một bản Monaco (`retainContextWhenHidden`), và tính diff chạy trong extension host. Checkpoint này thay bằng diff editor của core. Trạng thái (snapshot) vẫn ở extension; core chỉ hiển thị.

### Task 4.1: Nguồn nội dung baseline
**Files:** Create `src/vs/workbench/contrib/aiCli/browser/diff/aiCliBaselineProvider.ts`
- [x] Scheme `ai-cli-baseline:` (thêm vào `Schemas` trong `src/vs/base/common/network.ts`; tiện thể xoá `chatEditingSnapshotScheme`, `chatEditingModel` còn sót ở dòng 169–170).
- [x] `ITextModelContentProvider` (`ITextModelService.registerTextModelContentProvider`) trả model chỉ đọc cho `ai-cli-baseline:/<path>?v=<n>`; nội dung lấy từ `IAiCliDiffModel` (Task 4.2). Đổi baseline → cập nhật model tại chỗ (`model.setValue`) để diff editor tự tính lại.
- [x] Ngôn ngữ của model baseline lấy theo file thật (`ILanguageService.guessLanguageIdByFilepathOrFirstLine`).

### Task 4.2: Model tạm (cầu với extension)
**Files:** Create `browser/diff/aiCliDiffModel.ts`, `common/aiCli.ts`
- [x] `IAiCliDiffModel`: `Map<URI, {baseline: string; existedBefore: boolean}>`, sự kiện `onDidChange`.
- [x] Command nội bộ (extension gọi):
  - `_aiCli.setBaseline(uriString, content, existedBefore)`, `_aiCli.clearBaseline(uriString)`, `_aiCli.clearAll()`.
  - `_aiCli.openDiff(uriString, {preserveFocus, pinned})`.
- [x] Command ngược (core gọi extension, extension đăng ký): `ai-cli-diff-view._acceptHunkResult(uri, newBaseline)`, `ai-cli-diff-view._fileResolved(uri, 'accepted'|'reverted')`. Extension cập nhật `DiffManager.snapshots` và lưu.
- **Ghi chú:** đây là lớp tạm, xoá ở CP5 khi trạng thái chuyển hẳn vào core.

### Task 4.3: Editor diff AI CLI
**Files:** Create `browser/diff/aiCliDiffEditorInput.ts`, `browser/diff/aiCliDiffEditor.ts`
- [x] Dùng `DiffEditorInput` của core (original = `ai-cli-baseline:`, modified = file thật) bọc trong `AiCliDiffEditorInput` (typeId riêng để gắn context key và tiêu đề "name (AI)").
- [x] Option mặc định: `renderSideBySide: false` (inline như Cursor), `useInlineViewWhenSpaceIsLimited: true`, `renderMarginRevertIcon: false` (dùng nút của mình), `renderGutterMenu: true`, `hideUnchangedRegions.enabled: false`, `originalEditable: false`, modified sửa được (Ctrl+S lưu file thật).
- [x] Context key `aiCliDiffEditorFocus` (true khi editor active là `AiCliDiffEditorInput`).
- [x] Serializer (`IEditorSerializer`) để tab khôi phục sau reload nếu file còn pending.
- [x] `_aiCli.openDiff` mở bằng `IEditorService.openEditor`; nếu file đang mở dạng text không dirty thì thay tab đó (như `openDiff` cũ đóng tab text trùng).

### Task 4.4: Nút Accept/Reject từng hunk
**Files:** Create `browser/diff/aiCliHunkActions.ts`
- [x] `MenuRegistry.appendMenuItem(MenuId.DiffEditorHunkToolbar, …)` hai action, `when: aiCliDiffEditorFocus` (mẫu: `src/vs/editor/browser/widget/diffEditor/diffEditor.contribution.ts:32-60`):
  - **Accept hunk** (`aiCli.acceptHunk`, Ctrl+Y): baseline := baseline với vùng hunk thay bằng nội dung mới (`applyEdits` lên bản sao baseline theo `LineRangeMapping` lấy từ `DiffEditorWidget.getDiffComputationResult().changes2`).
  - **Reject hunk** (`aiCli.rejectHunk`, Ctrl+N): `DiffEditorWidget.revert(mapping)` trên modified rồi lưu (`ITextFileService.save`).
- [x] Toolbar trên cùng editor (`MenuId.EditorTitle`, `when: activeEditor == aiCliDiffEditor`): Accept file (Ctrl+Shift+Y), Revert file (Ctrl+Shift+Z), Previous/Next hunk (Shift+F7/F7 — dùng `editor.action.diffReview.next`/`accessibleDiffViewer` sẵn có hoặc `goToNextChange`), Previous/Next file (Alt+H/Alt+L).
- [x] Khi hết hunk: file mới mà nội dung rỗng sau reject → xoá file; còn lại → đóng diff, mở file dạng text ở vị trí con trỏ cuối, mở file pending kế tiếp (thứ tự cây, vòng lại).
- [x] Hiển thị dòng xoá phía trên dòng thêm như bản cũ: kiểm chế độ inline của core đã làm vậy; nếu cần màu riêng, chỉ thêm CSS trong `browser/diff/media/aiCliDiff.css`.

### Task 4.5: Xem tổng hợp bằng multi-diff
**Files:** Create `browser/diff/aiCliMultiDiffSource.ts`
- [x] `IMultiDiffSourceResolver` (mẫu `src/vs/workbench/contrib/scm/browser/scmMultiDiffSourceResolver.ts:207`) cho `ai-cli-pending:/`: trả danh sách `{original: ai-cli-baseline:…, modified: file}` theo thứ tự cây, cập nhật khi model đổi.
- [x] Command `aiCli.viewAllChanges` mở `_workbench.openMultiDiffEditor` với nguồn trên. Nút Accept/Reject file trên header từng mục (`MenuId.MultiDiffEditorFileToolbar`), hunk toolbar dùng lại Task 4.4 (context key phải true cả trong multi-diff: kiểm `diffEditor` nhúng có nhận `MenuId.DiffEditorHunkToolbar`).

### Task 4.6: Xoá phần diff webview trong extension
**Files:** Delete `extensions/ai-cli-diff-view/src/diff/diffWebviewPanel.ts`, `src/diff/hunkCalculator.ts`, `src/diff/language.ts`, `res/webview/diff.monaco.{js,css}`, `res/webview/aggregateDiff.js`; Modify `src/diff/diffManager.ts`, `src/extension.ts`, `src/terminal/terminalPanel.ts`, `src/terminal/terminalHtml.ts`, `package.json`
- [x] `DiffManager.openDiff` → `_aiCli.setBaseline` + `_aiCli.openDiff`. Mọi `loadSnapshot`/`accept`/`revert`/`clearAll`/`markSeen`/`rebaseSnapshots` đồng bộ sang core qua `_aiCli.setBaseline`/`clearBaseline`.
- [x] (thay bằng multi-diff "View All AI Changes" khi panel của extension bị bỏ) Nút "View diff" và overlay aggregate trong terminal webview → gọi `aiCli.viewAllChanges`. **Dời sang CP10:** overlay này là preview trong panel của Agent mode (editor bị che), thay bằng multi-diff đổi cách Agent mode chạy.
- [x] Bỏ `customEditors` khỏi `package.json`. Chưa bỏ `diff` khỏi dependencies (xem lệch kế hoạch); Monaco chỉ còn cho `fileTab.js`/preview (xoá ở CP6).
- [x] Bỏ `autoRouteTab` phần "file pending mở dạng text → mở diff": core làm việc này (Task 4.3).
- **Kiểm tra (thủ công):** A01–A03 trong `docs/TEST_BASELINE_AND_DIFF.md`; sửa phía modified rồi Ctrl+S; undo/redo; đổi theme, đổi `editor.fontSize`; mở 50 diff (script Task 2.8) và so số đo.
- **Xong khi:** RAM và độ trễ mở tab ở N=50 tốt hơn mốc CP2 (ghi số vào ROADMAP).

**Lệch so với kế hoạch (đã làm):**
- Lệnh ngược là `ai-cli-diff-view._acceptHunk/_rejectHunk(uri, newOriginal, newCurrent)` (LF) và `_acceptFile/_revertFile(uri, inPlace)`, gọi thẳng `applyHunk*FromWebview`/`accept`/`revert` (hoặc `*FromPreview` khi bấm từ multi-diff, để ở lại multi-diff). Reject hunk do extension ghi file, không dùng `DiffEditorWidget.revert`.
- Context key: `activeEditor == workbench.editor.aiCliDiffEditor` (key `activeEditor` giữ id của editor pane, không phải typeId của input), `diffEditorOriginalUri =~ /^ai-cli-baseline:/` cho hunk toolbar (cả trong multi-diff), `aiCli.multiDiffItem` cho header từng file của multi-diff, `aiCli.hasPending`.
- Nút "Revert Block" của core bị ẩn trong diff AI CLI (`diffEditor.contribution.ts`); phím của diff AI CLI đặt weight `WorkbenchContrib + 1` để thắng Ctrl+N (file mới).
- `hunkCalculator.ts`, `language.ts`, `diff` và `aggregateDiff.js` còn ở extension: Pending Files vẫn đếm +/− và kiểm "hết hunk" bằng chúng (bỏ ở CP5), overlay aggregate của Agent mode dùng chúng (bỏ ở CP10).
- Tab diff chờ extension báo baseline tối đa 30 s khi khôi phục sau reload (`AiCliBaselineProvider`).
- Kiểm tra: lái app dev qua Chrome DevTools Protocol (chụp màn hình, gửi phím): mở diff khi file đổi từ ngoài, Ctrl+Y/Ctrl+N, hết hunk thì đóng, khôi phục sau restart, multi-diff (thứ tự cây, accept/revert file), Quick Open file pending → diff, Ctrl+Shift+Y → tab text tại chỗ.

**Gợi ý commit:** `aiCli: native inline diff editor with hunk accept/reject`.

---

## Checkpoint 5: Trạng thái và watcher vào core

### Task 5.1: `IAiCliDiffService`
**Files:** Create `browser/diff/aiCliDiffService.ts` (thay `aiCliDiffModel.ts` của Task 4.2), Modify các file `browser/diff/*`
- [x] Chuyển logic từ `src/diff/diffManager.ts` (1150 dòng): snapshots, `snapshotBefore(uri, knownContent?)` (bỏ qua binary/quá giới hạn, không đè snapshot đã có), `loadSnapshot`, accept/revert file, accept all, revert all, `forgetDeleted` (bỏ qua file dirty), `clearAll`, `markSeen`, `rebaseSnapshots`, attribution (`recordWrite` với luật 10 s, `reattributeWrite` 5 s, `renameSessionKey`, `pendingFilesOf`, `pendingFilesWrittenBefore`, `sessionsOf`), `onDidChangeDiffs`, `onDidChangeAttribution` (gộp sự kiện như `coalesce.ts`).
- [x] Ghi file: `ITextFileService.write` khi model không mở; nếu mở thì sửa model rồi `save`. Giữ EOL gốc (`eol.ts`).
- [x] Bỏ phần extension-only: `panels` map, `metadataCache` theo document version (dùng `ITextFileEditorModel`), `markActiveTabBeforeAutoOpen` giữ lại (dùng `IEditorService.activeEditor`).

### Task 5.2: Watcher
**Files:** Create `browser/watcher/{aiCliWorkspaceWatcher.ts, baselineStore.ts, baselineScanner.ts, autoOpenQueue.ts, fileSizeLimit.ts}`
- [x] Theo dõi: `IFileService.watch(folder, {recursive: true, excludes: [...files.watcherExclude, built-in excludes]})` mỗi workspace folder, nghe `IFileService.onDidFilesChange`. Không dùng `createWatcher` (chỉ non-recursive).
- [x] VS Code tự lưu: `ITextFileService.files.onDidSave` → làm mới baseline + đánh dấu 2 s (thay `onDidSaveTextDocument`).
- [x] Chuyển nguyên thứ tự xử lý của `handleExternalWrite`/`processExternalWrite` (Phụ lục B, mục "Ghi từ ngoài"): đếm burst trước lọc, loại path, bỏ qua file VS Code vừa lưu, debounce 500 ms/file + một lượt chạy lại, chờ 200 ms, đọc, binary, giới hạn dòng (`sizeSkipped`), cửa sổ suppress, file mới, nội dung bằng nhau sau chuẩn hoá, rồi `recordWrite(undefined)` + `resolveOrHold`.
- [x] Baseline scanner: `IFileService.resolve` đệ quy thay `findFiles` (hoặc `ISearchService.fileSearch` với excludes), pool đồng thời `baselineScanConcurrency`. Baseline nằm trong RAM của renderer; đo RAM trên repo VS Code (~5k file text) và ghi vào ROADMAP. Nếu > 150 MB: chuyển BaselineStore sang aiCliHost ở CP7 (ghi chú rủi ro R-perf-1).
- [x] Xoá file: gom 300 ms, `stat` lại, `deleteUnder`, `forgetDeleted`.
- [x] Auto open: `AutoOpenQueue` (`maxAutoOpenDiffs`, lô 10, `preserveFocus`), tắt khi Agent mode bật (như `() => !agentModeActive`).

### Task 5.3: Git watcher
**Files:** Create `browser/watcher/gitHeadWatcher.ts`
- [x] Theo dõi `.git/HEAD` và `.git/logs/HEAD` bằng `IFileService.watch` không đệ quy (tìm `gitdir:` cho worktree/submodule như `gitBranchWatcher.ts`). Lưu ý `files.watcherExclude` mặc định loại `**/.git/objects/**`, `**/.git/subtree-cache/**`; HEAD và logs không bị loại.
- [x] HEAD đổi (debounce 1 s) → `notifyExternalBatch(5000)` + `clearAll()` + thông báo. Lưu HEAD theo folder trong `IStorageService` (WORKSPACE), so lúc khởi động.
- [x] Reflog `pull|merge|rebase|reset` → chỉ `notifyExternalBatch`. Reflog `commit` khi Watch bật → cần `git diff-tree`/`git show`: tạm gọi command nội bộ của extension `ai-cli-diff-view._gitCommitted(folder, sha)` (chuyển sang aiCliHost ở CP7).

### Task 5.4: Nối các nguồn ghi còn ở extension
**Files:** Modify `extensions/ai-cli-diff-view/src/extension.ts`, `src/runner/claudeRunner.ts`, `src/terminal/terminalSessions.ts`, `src/sessions/claudeProcessSource.ts`
- [x] Hook Claude UI (PreToolUse/PostToolUse), OMP `ompBeforeWrite`, runner, `ClaudeProcessSource` → gọi `_aiCli.snapshotBefore(uri, sessionKey, knownContent?)`, `_aiCli.notifyContentChanged(uri)`, `_aiCli.reattributeWrite(uri, key, turn, at)`, `_aiCli.renameSessionKey(old, new)`. PreToolUse phải `await` để snapshot có trước khi ghi.
- [x] `baselineOf(path)` cho OMP: không cần command riêng — `_aiCli.snapshotBefore(uri, key, alreadyWritten)` lấy baseline của watcher ngay trong core.
- [x] Extension lấy dữ liệu cho UI (pending tree, sessions) qua `_aiCli.getPendingMetadata()`, `_aiCli.sessionsOf()`, và nghe thay đổi qua command `ai-cli-diff-view._onDiffsChanged` mà core gọi (gộp 100 ms).
- [x] Xoá trong extension: `src/diff/{diffManager,snapshotStore,attributionLedger,treeOrder,eol,navigationManager}.ts`, `src/watcher/*`, `src/commands/commandsRegistry.ts` (phần accept/revert/navigation), dependency `ignore`.

### Task 5.5: Lưu trạng thái
**Files:** `browser/diff/aiCliDiffService.ts`
- [x] `IStorageService` scope WORKSPACE, target MACHINE: `aiCli.snapshots`, `aiCli.attribution`, `aiCli.lastHeadByFolder`. Lưu như cũ: lần đầu lưu ngay, sau đó gộp 100/500 ms; hành động của người dùng lưu ngay; `ILifecycleService.onWillShutdown` flush.
- [x] **Chuyển dữ liệu cũ:** đọc một lần từ workspaceState của extension. Cách: extension (khi còn) gửi `_aiCli.importLegacyState(snapshots, attribution, lastHead)` lúc kích hoạt rồi xoá key của nó; core bỏ qua nếu đã có dữ liệu. Định dạng cũ chấp nhận cả giá trị chuỗi trơn (bản rất cũ).
- [ ] (hoãn) Snapshot lớn: nếu tổng > 20 MB, lưu nội dung baseline thành file trong `IEnvironmentService.workspaceStorageHome/aiCli/` thay vì trong storage (SQLite chậm với giá trị lớn).

### Task 5.6: Setting vào core + migration
**Files:** Create `common/aiCliConfiguration.ts`, Modify `browser/aiCli.contribution.ts`
- [x] Đăng ký qua `Registry.as<IConfigurationRegistry>(Extensions.Configuration)`: `aiCli.includedPaths`, `aiCli.excludedPaths`, `aiCli.respectGitignore`, `aiCli.supportedFileDetectionMode`, `aiCli.maxFileLines`, `aiCli.maxAutoOpenDiffs`, `aiCli.baselineScanConcurrency`, `aiCli.burstDetection.{enabled,windowMs,threshold,holdMs}`, `aiCli.agentMode.style`, `aiCli.revealInExplorer` (đủ kiểu/mặc định/khoảng trong Phụ lục B, mục Setting). Mô tả `includedPaths` giữ nguyên markdown cũ.
- [x] Migration bằng `Registry.as<IConfigurationMigrationRegistry>(WorkbenchExtensions.ConfigurationMigration).registerConfigurationMigrations` (`src/vs/workbench/common/configuration.ts:58-65`): mỗi `ai-cli-diff-view.X` → `aiCli.X`; ba setting deprecated (`supportedFileExtensions`, `supportedFilenames`, `supportedFilenamePatterns`) → gộp vào `aiCli.includedPaths` như `migrateLegacyTextFileSettings`.
- [x] (cùng Task 5.2) Đổi setting → quét lại baseline; `.gitignore` đổi → xoá cache + quét lại (core watcher).
- [x] Bỏ phần `configuration` tương ứng trong `package.json` của extension; extension đọc `aiCli.*` nếu còn cần.
- Đã làm ở PR CP5b. Khác kế hoạch:
  - Watcher dùng `IFileService.onDidFilesChange` của watcher đệ quy sẵn có của workbench (đã theo dõi mọi workspace folder, tôn trọng `files.watcherExclude`), không gọi thêm `IFileService.watch`. Git HEAD/reflog dùng `createWatcher` không đệ quy trên thư mục `.git` và `.git/logs` (git thay HEAD bằng rename từ `HEAD.lock`).
  - `IAiCliWorkspaceWatcher` là service (Delayed, khởi tạo ở AfterRestored) để command `_aiCli.snapshotBefore` lấy được baseline; git watcher do nó tạo và sở hữu. `AutoOpenQueue`/`baselineScanner` gộp vào `aiCliWorkspaceWatcher.ts`; lọc path ở `aiCliPathFilter.ts`.
  - Extension giữ `DiffManager` mỏng: gương danh sách pending + ai ghi (làm mới khi core gọi `ai-cli-diff-view._onDidChangeState`), mọi thao tác là command `_aiCli.*` (`aiCliBridge.ts`). Còn `hunkCalculator.ts`, `language.ts`, `eol.ts` cho preview của Agent mode (CP10). `diff/sessionKey.ts` giữ kiểu `SessionKey`; `git/gitCommitted.ts` đọc commit cho Watch.
  - Snapshot lớn (> 20 MB ra file) hoãn: chưa thấy cần; đo lại khi có pending lớn.
  - RAM baseline: ước lượng trên repo này (8 317 file text tracked, bỏ file > 5000 dòng) ≈ 92 MB chuỗi trong renderer, dưới ngưỡng 150 MB của R-perf-1.
  - Unit test: `test/browser/aiCliDiffService.test.ts` (16), `test/browser/aiCliWorkspaceWatcher.test.ts` (8), chạy bằng `./scripts/test.sh --run <file>` (test-node không nạp được lớp browser). Kiểm tay trên app dev: ghi ngoài → diff mở đúng baseline; Ctrl+Y hết hunk → về text editor; đổi branch → xoá pending + thông báo, baseline là nội dung branch mới; lệnh extension "Accept All Changes" (file / mọi file) đi qua core; khởi động lại → diff pending khôi phục, không xoá nhầm.
- Đã làm ở PR CP5a: `common/aiCliConfiguration.ts`; extension đọc `aiCli.*` qua `src/util/aiCliConfig.ts`. Migration chạy với mọi target (user, workspace), nên bỏ `migrateLegacyTextFileSettings()` của extension. Kiểm tay: settings.json cũ có `maxFileLines`, `burstDetectionHoldMs`, `agentModeStyle`, `includedPaths`, `supportedFileExtensions` → sau khi mở app thành `aiCli.*`, đuôi cũ gộp vào `aiCli.includedPaths`, `claudeCliPath` giữ nguyên.

- **Kiểm tra:** B01–B06, E01–E05, S01–S03, V01, G01, D01 trong `docs/TEST_BASELINE_AND_DIFF.md`; unit test mới cho thứ tự xử lý watcher với `FileService` + `InMemoryFileSystemProvider` (`test/browser/aiCliWorkspaceWatcher.test.ts`); đổi branch trên repo VS Code (không mở hàng loạt diff); khởi động lại với pending → khôi phục.
- **Xong khi:** extension không còn `src/watcher/`, `src/diff/` chỉ còn phần preview của Agent mode (`diffManager.ts` mỏng, `hunkCalculator.ts`, `language.ts`, `eol.ts`, bỏ ở CP6/CP10).

**Gợi ý commit:** `aiCli: move diff state, watcher and settings into core`.

---

## Checkpoint 6: View, lệnh, Agent mode native

### Task 6.1: Lệnh và phím tắt
**Files:** Create `browser/aiCliActions.ts`
- [x] (`toggleAgentMode`, `focusAgent`, `closeSideEditors` ở Task 6.4) `registerAction2` cho: `aiCli.acceptFile`, `aiCli.revertFile`, `aiCli.acceptAll` (mọi file), `aiCli.revertAll`, `aiCli.nextFile` (Alt+L), `aiCli.prevFile` (Alt+H), `aiCli.openPendingFile` (quick pick), `aiCli.viewAllChanges`, `aiCli.toggleAgentMode`, `aiCli.focusAgent` ("Back to Agent"), `aiCli.closeSideEditors`.
- [x] `when`: Alt+H/L chỉ khi `aiCli.hasPending && !aiCli.ompFocused`; Ctrl+Shift+Y/Z chỉ khi `aiCliDiffEditorFocus` hoặc `aiCli.agentModeActive` (bản cũ không có `when`, đè phím mặc định của core — sửa luôn).
- [x] (bảng trong `docs/ai-cli/keybindings.md`, người dùng chốt giữ nguyên 2026-12-10) Kiểm trùng phím với keybinding mặc định của core: Ctrl+Shift+Y (Debug Console), Ctrl+Shift+Z (redo trên Linux/Windows!), Ctrl+Shift+A (bản cũ: `startSession`), Ctrl+Y/N trong editor. Lập bảng trong `docs/ai-cli/keybindings.md`, chốt với người dùng trước khi gộp. Đề xuất: Ctrl+Shift+Z chỉ trong diff editor; bỏ phím của `startSession`.
- [x] Command palette category "AI CLI".
- [x] (`openPendingFile` của extension còn, không lên palette: view core gọi nó trong Agent mode) Bỏ `commands`/`keybindings` tương ứng khỏi extension.

- PR CP6b: Ctrl+Shift+Y/Z trong Agent mode chỉ khi không focus editor chữ/ô nhập/OMP (`AiCliAgentModeReview`), nhắm diff đang mở rồi file pending đầu (`reviewTarget()`). Context key OMP nay là `aiCli.ompFocused` của tab OMP trong core. Bỏ context `ai-cli-diff-view.hasPendingDiff` của extension.

### Task 6.2: Context key, status bar
- [x] (một phần: `aiCli.hasPending`, `aiCli.pendingCount`; các key Agent mode ở Task 6.4) `aiCli.hasPending`, `aiCli.pendingCount`, `aiCli.agentModeActive`, `aiCli.agentModeStyle`, `aiCli.ompFocused` (đặt từ editor Claude UI/OMP ở CP8/CP10).
- [x] ("Close side editor" ở Task 6.4) Status bar: "$(diff) N" khi có pending (bấm → `aiCli.viewAllChanges`); "Close side editor" khi Agent mode có editor mở cạnh.

### Task 6.3: View Changes (Pending Files)
**Files:** Create `browser/views/aiCliChangesView.ts`, `browser/views/media/aiCliChanges.css`
- [x] `ViewContainer` "AI CLI" ở `ViewContainerLocation.AuxiliaryBar` (hiện auxiliary bar trống vì chat đã bị xoá; mẫu đăng ký: `src/vs/workbench/contrib/scm/browser/scm.contribution.ts:52`).
- [x] `ViewPane` dùng `WorkbenchCompressibleObjectTree` (như SCM/Explorer): cây thư mục, icon theo file icon theme của core (bỏ `media/file-icons/`), "+a −d" và số hunk, nút inline Accept/Revert/Open, toolbar Accept All, View diff.
- [x] Nhóm theo session khi Watch (`groupPendingBySession` → hàm thuần trong `common/sessionGroups.ts`), "Unknown session" cuối.
- [x] (giữ ảnh mèo như bản cũ; đổi nếu người dùng muốn) Trạng thái trống: ảnh mèo (`media/empty-diff-background.png`) hoặc thông điệp chữ — hỏi người dùng.
- [x] (xoá cùng extension ở CP11) Bỏ view `ai-cli-diff-view.agentChanges` và `src/views/{agentChangesPanel,pendingTree}.ts` trong extension; overlay "☰ Pending Files" trong terminal webview → focus view này.

- Đã làm ở PR CP6a: `browser/views/aiCliChangesView.ts` (view "AI Changes"), `aiCliViews.ts` (container, Accept All / Mark All Seen / View All trên title, status bar đếm như view: chỉ file còn khác), `common/sessionGroups.ts` + test. Nhãn session lấy từ `_aiCli.setSessions` (extension gửi theo thứ tự menu Sessions). View `agentChanges` của extension còn trong Agent mode (có trang Sessions, header Agent mode) tới Task 6.4/CP10.

### Task 6.4: Agent mode
**Files:** Create `browser/agentMode/agentModeService.ts`, `browser/agentMode/agentModeActions.ts`
- [x] `IAgentModeService`: `active`, `style` (review/watch), `enter()`, `exit()`, `onDidChange`. Lưu `wasActive` trong `IStorageService` WORKSPACE; tự vào lại khi mở.
- [x] (cách đã chọn ghi bên dưới; auxiliary bar để nguyên như người dùng xếp) Bố cục khi bật (không ghi setting người dùng):
  - Editor area: một editor group "agent" chiếm toàn bộ, tab ẩn bằng option của group (dùng `IEditorGroupsService` + `editor.showTabs` qua `IEditorGroupView` override, nếu core chưa hỗ trợ override theo group thì thêm một context `aiCli.agentModeActive` và CSS ẩn tab của group đó; ghi lại cách đã chọn).
  - Auxiliary bar hiện view Changes; ẩn khi hẹp hơn 1/4 màn hình (như bản cũ).
  - Khi Agent mode bật: file thường mở từ Explorer/Quick Open → mở "cạnh" (group phụ bên phải, `SIDE_GROUP`), file pending → mở diff (Review) hoặc file tab (Watch, Task 6.5). Bỏ hẳn kiểu đóng rồi mở lại tab (`autoRouteTab`).
  - `revealInExplorer` khi có setting.
- [x] (giữ trong extension, vì dữ liệu nằm ở workspaceState của nó; nhánh "showTabs none không có bản lưu" chỉ chạy một lần) Self-heal: khi khởi động, nếu bản extension cũ để lại `workbench.editor.showTabs: "none"` với giá trị đã lưu ở `ai-cli-diff-view.agentMode.editorTabsState` thì khôi phục một lần rồi xoá key (migration cho người dùng cũ).
- [x] Bỏ trong extension: `enterAgentMode`/`exitAgentMode`, `autoRouteTab`, status bar, `setContext` liên quan. Extension chỉ còn mở terminal webview vào group "agent" qua command `_aiCli.agentTerminalPanel` (tạm, tới CP9).

- Đã làm ở PR CP6c:
  - Tab ẩn bằng `mainPart.enforcePartOptions({ showTabs: 'none' })` (như Zen mode; hết khi thoát, không ghi settings). Không ẩn tab theo từng group: core không có option đó, CSS thì lệch layout webview. Vì vậy editor cạnh cũng không có tab: nút "Close side editor" trên status bar (`aiCli.closeSideEditors`), action của editor lên title bar.
  - Group chứa panel agent bị **khoá** (`group.lock`): core tự mở editor mới sang group khác, thay `autoRouteTab`. Id group khoá lưu ở `aiCli.agentMode.lockedGroup`; khoá được lưu cùng layout nên lúc khởi động mở khoá group đó (panel agent không được khôi phục cùng layout).
  - Review: file pending mở từ Explorer/Changes view → diff cạnh panel. Watch: vẫn mở file tab trong panel của extension (Task 6.5).
  - Đóng panel agent (không phải đóng cửa sổ) → thoát Agent mode. Context key mới `aiCli.agentModeActive` thay `ai-cli-diff-view.agentModeActive`; view của extension dùng nó, bỏ `terminalVisible`.
  - Lệnh core: `aiCli.toggleAgentMode`, `aiCli.closeSideEditors`, `aiCli.focusAgent`; nội bộ `aiCli.enterAgentMode`/`exitAgentMode`/`_aiCli.agentModeActive`. Extension theo core qua `ai-cli-diff-view._onDidChangeAgentMode` (mở/đóng panel). `wasActive` cũ của extension được chuyển sang core một lần.
  - PR CP6h: `AiCliAuxiliaryBarAutoHide` ẩn auxiliary bar khi người dùng kéo nó từ ≥ 1/4 xuống < 1/4 màn hình trong Agent mode (một lần mỗi lần kéo, không ẩn bar vốn đã hẹp; `common/narrowCrossing.ts` + test).
  - Chưa làm: mở view Changes khi bật (view PENDING FILES của extension còn tới CP10).

### Task 6.5: Watch mode và "seen"
**Files:** Create `browser/agentMode/watchFileTabs.ts`
- [x] (mở bằng `_aiCli.openWatchFile` từ view Changes và từ link file trong terminal; nút `aiCli.showFileChanges` mở diff AI cạnh panel, nút accept/reject từng hunk ẩn ở Watch) File tab của Watch = editor thường của core: chế độ Preview (markdown dùng `markdown.showPreview` của extension built-in `markdown-language-features`; ảnh dùng `media-preview`; mermaid xem Task 6.6; CSV: mở text), Diff (= `AiCliDiffEditorInput` ẩn nút accept từng hunk), Source.
- [x] (chỉ ở Watch, file mà session bận đã ghi; mở lại khi session hết bận hoặc rời Watch; test `test/browser/watchFileTabs.test.ts`) Khoá khi session đang ghi bận: đặt `readonly` cho model bằng `IFilesConfigurationService.updateReadonly(uri, true)` (có sẵn cho "Set Active Editor Readonly in Session"); mở lại khi session xong.
- [x] (kiểm 2026-12-10, SMOKE S20: core đã đủ. Model đang sửa dở giữ chữ của người dùng; Ctrl+S báo "The content of the file is newer" (Compare / Overwrite); trong Compare, "Discard your changes and revert to file contents" chính là "Lấy bản của AI", nên không thêm action riêng) Xung đột: file đổi dưới sửa chưa lưu → dùng conflict của core (save conflict "Compare / Overwrite / Revert"), thêm lựa chọn "Lấy bản của AI" bằng action riêng.
- [x] (xong: nút `aiCli.markFileSeen` trên title, lần sửa đầu tiên; tin nhắn mới cho session idle: `SessionMonitor.userMessage` báo `onSeen` (CP10); commit: `rebaseOnCommit` của git HEAD watcher (Task 5.3)) "Seen": nút Seen trên title của editor; lần sửa đầu tiên của người dùng; user gửi tin nhắn mới cho session idle (SessionMonitor, CP10); commit (Task 5.3 + aiCliHost).
- [x] (editor được theo dõi ở `aiCli.watch.openedFiles`; editor còn sửa dở không đóng; editor sót lại được đóng khi khởi động) Đóng mọi file tab của Watch khi rời Watch/Agent mode; không khôi phục sau reload (giữ như cũ).
- [x] (đã xoá `fileTab.js` cùng CSS, handler và message `fileTab*`; Monaco giữ lại chỉ để tô màu code trong tab OMP, `monacoColorize.js`, tới CP8/CP11) Xoá `res/webview/fileTab.js`, Monaco trong terminal webview (nếu preview code đã chuyển hết).

### Task 6.6: Preview trong Agent mode
- [x] (Agent mode khoá group agent nên mọi editor mở cạnh: markdown preview, media-preview cho ảnh, CSV mở text) Bản cũ có preview code/markdown/mermaid/csv/ảnh trong popup. Bản core: mở editor tương ứng ở group "agent" hoặc cạnh.
- [x] (`mermaid-markdown-features` còn và vẽ được; `aiCli.previewMermaid` trên title editor và menu Explorer của `.mmd`/`.mermaid`, doc ảo `ai-cli-mermaid:` theo model của file nên cập nhật trực tiếp khi agent ghi) Mermaid: core không có renderer; repo có built-in `extensions/mermaid-markdown-features` (đã có trong danh sách build media). Kiểm nó còn trong fork; nếu còn, markdown preview vẽ được mermaid. File `.mmd` đứng riêng: mở bằng markdown preview bọc trong khối ```` ```mermaid ```` (command nhỏ `aiCli.previewMermaid`).
- [x] (PR CP6g: xoá overlay diff tổng hợp và overlay preview file trong panel, `aggregateDiff.js`, `res/webview/preview/*`, `src/preview/*`, và `hunkCalculator.ts`/`eol.ts`/`language.ts` chỉ chúng dùng. Nút "View diff" của panel mở `aiCli.viewAllChanges` của core; file mở từ panel/link đi qua editor của core cạnh agent. Giữ `hostLibs.js` + `hostMermaid.js` (chỉ `renderSvg`) cho mermaid của tab chat. Còn bỏ gói `diff`/`@types/diff` khỏi `package.json`, cần cập nhật lockfile) Xoá `res/webview/preview/*`, `src/preview/*` trong extension (trừ những gì Claude UI dùng: mermaid cho chat — chuyển vào bundle Vue ở CP8).

### Task 6.7: Introduce / onboarding
- [x] (ảnh chụp lại từ UI core, không dùng ảnh cũ vì chúng là UI webview đã bỏ) Slideshow Introduce (`media/introduce/*.png`) → walkthrough của trang Welcome (`welcomeGettingStarted`, đăng ký bằng `IWalkthroughsService` hoặc qua `product.json`), mở một lần ở lần chạy đầu.
  - Đã làm ở PR CP6d: walkthrough `aiCli` trong `gettingStartedContent.ts` (4 bước: diff, All AI Changes, Agent mode, file được theo dõi; ảnh ở `welcomeGettingStarted/common/media/aiCli/`). Mở một lần khi panel AI CLI tải lần đầu (giữ chỗ và key `ai-cli-diff-view.introduce.seen` của slideshow cũ, người đã xem slideshow không bị mở lại); nút Introduce mở walkthrough. Xoá overlay, CSS, script và `media/introduce/` của extension.
- **Kiểm tra checkpoint:** bật/tắt Agent mode 10 lần không đổi `settings.json`; Review: agent sửa 5 file → diff/Changes đúng; Watch: file tab khoá khi session bận, seen theo 3 tín hiệu; reload giữ Agent mode.

**Gợi ý commit:** `aiCli: native Changes view, commands and Agent mode layout`.

---

## Checkpoint 7: Tiến trình aiCliHost (Node)

Mọi thứ cần Node (SDK, `child_process`, `~/.claude`, `/proc`, git, omp) chuyển dần vào đây.

### Task 7.1: Khung tiến trình
**Files:** Create `src/vs/platform/aiCli/common/aiCli.ts`, `node/aiCliHostMain.ts`, `node/aiCliHostService.ts`, `electron-main/aiCliHostStarter.ts`; Modify `src/vs/code/electron-main/app.ts`, `src/vs/workbench/contrib/aiCli/electron-browser/aiCli.contribution.ts`, `src/vs/workbench/workbench.desktop.main.ts`
- [x] (dùng `IUtilityProcessWorkerWorkbenchService` như file watcher thay vì starter riêng ở electron-main: mỗi cửa sổ một utility process, cổng MessagePort thẳng tới renderer, không sửa `app.ts`; `RestartBudget` 5 lần/phút, quá thì báo lỗi; entry `vs/platform/aiCli/node/aiCliHostMain` thêm vào `build/next/index.ts`) Theo đúng mẫu ptyHost: starter chạy `aiCliHostMain` trong `UtilityProcess` (electron-main), cổng `MessagePort` tới renderer; client tự khởi động lại khi tiến trình chết (tối đa 5 lần/phút), báo lỗi qua `INotificationService`.
- [x] (renderer gửi `IShellEnvironmentService.getShellEnv()` xuống bằng `setEnvironment` mỗi lần host khởi động) Môi trường: dùng shell env đã resolve (`getResolvedShellEnv`) để `claude`, `omp`, `git` tìm thấy được trên PATH khi app mở từ GUI (đặc biệt macOS).
- [x] (host bắn `onLog`, renderer ghi vào logger `aiCliHost`) Log riêng (`aiCliHost.log` trong thư mục log, mở qua Output "AI CLI Host").
- [x] (lệnh Developer "Check AI CLI Host Process" và `_aiCli.pingHost`; e2e: ping trả pid, `kill -9` → tự khởi động lại, ping trả pid mới) `IAiCliHostService` ban đầu chỉ có `ping()`; test tích hợp gọi được từ renderer.

### Task 7.2: Chuyển git, CLI locator, process source
**Files:** Create `node/git/gitCommitReader.ts`, `node/claude/cliLocator.ts`, `node/sessions/claudeProcessSource.ts`
- [x] (`platform/aiCli/node/gitCommitReader.ts` + test node; `IAiCliHost.readCommit(folder, sha, only)`, git chạy với shell env; watcher HEAD gọi qua command `_aiCli.host.readCommit` (chỉ có trên desktop) rồi `rebaseSnapshots` thẳng trong core; xoá `src/git/*` và `rebaseSnapshots` của extension; e2e: commit file pending ở Watch → file rời danh sách) `gitCommitReader` (38 dòng): `execFile git diff-tree`, `git show` (timeout 10 s). Task 5.3 gọi cái này thay command extension.
- [x] (`platform/aiCli/node/claudeCliLocator.ts`, fs bất đồng bộ, + test node; `IAiCliHost.locateClaudeCli`, PATH lấy từ shell env; command `_aiCli.host.locateClaudeCli` đọc `aiCli.claude.cliPath` (setting `ai-cli-diff-view.claudeCliPath` tự chuyển sang); `cliLocator.ts` của extension chỉ còn gọi command đó cho Claude UI, session title, recap) `cliLocator` (236 dòng): thứ tự tìm trong Phụ lục D; setting `aiCli.claude.cliPath`.
- [x] (xong ở Task 10.1 phần 2: `node/claudeProcesses.ts`) (dời sang CP10: gắn chặt với SessionMonitor và kho terminal session của extension, cả hai chuyển ở CP9/CP10) `claudeProcessSource` (265 dòng, chỉ Linux): đọc `~/.claude/sessions/<pid>.json`, `/proc`, tail transcript; đẩy sự kiện lên renderer (`onExternalSession`, `onExternalWrite`).

### Task 7.3: Kênh sự kiện + gọi ngược
- [x] (`common/rendererRequests.ts` + test: host gọi `request(method, args, timeoutMs?)`, gửi qua event `onRendererRequest`, renderer chạy command `_aiCli.*` cùng tên rồi `respondToRenderer`; không timeout thì chờ mãi, `cancelAll` khi huỷ; renderer chỉ chạy command có tiền tố `_aiCli.`) Giao thức: request/response (Promise) và event (Emitter) như `IPtyService`. Với callback cần chờ (PreToolUse snapshot, `canUseTool`), host gửi event có `requestId`, renderer trả bằng `respond(requestId, result)`; host chờ có timeout (snapshot 5 s, permission: không timeout, huỷ khi tab đóng).

### Task 7.4: Đường ghi file từ host
- [x] (đã đo: 3.6 ms mỗi vòng host → renderer → host, lệnh "Check AI CLI Host Process"; hook của SDK (`ClaudeSdkService.snapshotBeforeWrite`) và OMP gọi `_aiCli.snapshotBefore` từ CP8/CP10) Mọi nguồn ghi chạy trong host (SDK hook, omp) gọi `snapshotBefore` của renderer qua 7.3 và `await`. Đo độ trễ thêm cho mỗi Edit (mục tiêu < 20 ms).

### Task 7.5: Remote (nếu Q4 = có) — BỎ (Q4 = chỉ local)
**Files:** Modify `src/vs/server/node/serverServices.ts`, Create `src/vs/platform/aiCli/node/remoteAiCliChannel.ts`, `src/vs/workbench/contrib/aiCli/browser/remoteAiCliHost.ts`
- [-] (bỏ: Q4 = chỉ local) Server khởi động aiCliHost như ptyHost (dòng 201–231) và đăng ký channel `remoteAiCli`. Renderer chọn local hay remote theo `IRemoteAgentService.getConnection()`.
- [-] (bỏ: Q4 = chỉ local) Thêm SDK và các file host vào `remote/package.json` và danh sách đóng gói server.
- **Kiểm tra checkpoint:** kill tiến trình aiCliHost bằng tay → tự khởi động lại, tab không treo; commit trong Watch rebase đúng.

**Gợi ý commit:** `aiCli: Node host process`.

---

## Checkpoint 8: Claude UI vào core

### Thứ tự PR của CP8 (chốt 2026-12-10)
Backend dùng `vscode.*` chỉ ở các service adapter (`services/*Service.ts`) và `handlers.ts` (mở file, diff, dialog, thông báo, URL, clipboard, terminal, selection). Nên làm theo lát dọc, app luôn chạy được:
1. [x] **8.1a** (xong: backend trong host, `IAiCliHost.sendClaudeUiMessage / onClaudeUiMessage / releaseClaudeUiTab / setClaudeUiState`, renderer trả lời `_aiCli.ui.*` ở `browser/claudeUi/claudeUiCommands.ts`; setting `aiCli.claude.allowBypassPermissions`) Chép backend (`src/claude/**` trừ `di/`, `cliLocator.ts`) vào `src/vs/platform/aiCli/node/claude/`, theo style core (tab, header, fs bất đồng bộ), DI của core. Thay `vscode.*` bằng `IAiCliUiBridge` (một interface nhỏ: openFile, revealInExplorer, showMessage, openDiff, openExternal, openSettings, writeClipboard, saveDialog, openDialog, createTerminal, activeSelection, markdownPreview), host thực hiện bằng `RendererRequests` gọi command `_aiCli.ui.*` của renderer. `IAiCliHost.claudeUi`: `receive(tabId, msg)`, event `onClaudeUiMessage`. Chưa có UI dùng: test node cho handlers thuần.
2. [x] **8.3** (xong: bản chép ở `ai-cli-ui/` — extension giữ bản của nó tới 8.5; build ra `src/vs/workbench/contrib/aiCli/browser/media/claude-ui/` (gitignore) rồi được copy như resource; `npm run compile-ai-cli-ui` / `check-ai-cli-ui`; mermaid là chunk nạp lười; tô màu code của OMP tạm về chữ thường, làm lại qua renderer ở 8.4) `ai-cli-ui/` (app Vue chuyển ra khỏi extension, `package.json` riêng, thêm vào `build/npm/dirs.ts`), Vite ra `out/vs/workbench/contrib/aiCli/browser/media/claude-ui/`; transport đổi sang `acquireVsCodeApi()`; mermaid/tô màu nằm trong bundle.
3. [x] **8.4** (xong: chat là webview editor của core `aiCli.claudeChat` (`browser/claudeUi/claudeChats.ts`, dùng `openWebview` + resolver nên tự lưu/khôi phục theo `sessionId`), lệnh `Claude: New Chat / Show Sessions / Open Claude Settings`, tab mới / `/fork` / đổi tên qua `IAiCliHost.onClaudeUiTabRequest`; đã thử: gửi tin nhận trả lời, reload mở lại hội thoại. Sub session (`session_spawn`, `send_to_parent`, `call_parent`, `read_sub_sessions`) chạy trong host (`node/claude/claudeSubSessions.ts`, hộp thư giữ trong bộ nhớ của host). Giao diện chat: setting `aiCli.claude.chat.*` (cỡ chữ, font, font code, line height, khoảng cách, độ rộng cột; `common/claudeChatAppearance.ts`) áp ngay vào mọi chat; màu theo theme của VS Code, preset màu riêng đi cùng terminal ở CP9. Tô màu code của OMP chỉ dùng trong webview terminal nên chuyển sang CP10. Nút "+" và lịch sử nằm ở đầu trang chat nên vẫn dùng được khi Agent mode giấu tab bar. Ảnh dán chạy sẵn trong webview của core (đã thử: dán PNG, model trả lời đúng màu). Nhập tab chat cũ của extension làm lúc bỏ UI cũ (CP10). Người dùng chốt 2026-12-10: giữ Claude UI cũ của extension tới CP9/CP10) `ClaudeUiEditorInput` + webview editor, bridge tới `IAiCliHost.claudeUi`, serializer, lệnh, nút "+". Lúc này tab chat của core chạy song song với tab cũ của extension.
4. [x] **8.5** (xong: hook ghi file của SDK gọi `_aiCli.snapshotBefore` (`ClaudeSdkService.snapshotBeforeWrite`, `aiCliHost.ts`); Claude UI của extension xoá cùng extension ở CP11) Bỏ Claude UI của extension (relay `claudeUi`, `claudeFrame.js`, `src/claude/**`, `webview-ui/`), nút/lệnh trong panel mở editor của core. Nối hook ghi file của SDK vào `snapshotBefore` qua `RendererRequests` (Task 7.4).

### Task 8.1: Backend vào aiCliHost
**Files:** Create `src/vs/platform/aiCli/node/claude/**` (từ `extensions/ai-cli-diff-view/src/claude/services/**`), `src/vs/platform/aiCli/common/claudeProtocol.ts` (từ `src/claude/shared/messages.ts`)
- [x] (xong: không còn `di/`, service tạo trực tiếp trong host) Bỏ DI tự chép (`src/claude/di/*`, 783 dòng) — dùng `vs/platform/instantiation` của core.
- [x] (xong theo bước 8.1a ở trên) Thay `vscode.*` theo bảng ở Phụ lục D (mục "Thay API"). Phần nào cần UI (mở file, diff, thông báo, dialog, terminal, clipboard, mở URL) → host gửi request lên renderer; renderer thực hiện bằng service core.
- [x] (xong theo bước 8.1a ở trên) Giữ nguyên: `query()` và options (Phụ lục D), hooks, MCP server `tabs` trong tiến trình, đọc/ghi `~/.claude` (Phụ lục C), `resumeVisibility`, `coldResumePricing`, `promptTools`, `claudeCli` (plugin, marketplace, `auth login` qua node-pty của core trong host).
- [x] (xong: `fileSystemService.ts` dùng `rgDiskPath` của core + Fuse.js trong `package.json` gốc) File search cho @-mention: dùng `@vscode/ripgrep` của core (`rgPath`) thay `vendor/ripgrep` (không có) / `rg` trên PATH; Fuse.js đưa vào `package.json` gốc (Apache-2.0).
- [x] (xong; appearance thành setting `aiCli.claude.chat.*` thay vì storage, giá trị cũ được đề nghị chuyển một lần (Task 9.6)) Setting: `aiCli.claude.cliPath`, `aiCli.claude.allowBypassPermissions`; appearance (đang ở globalState extension) → `IStorageService` PROFILE `aiCli.claudeUi.appearance`.

### Task 8.2: Đóng gói Agent SDK (phụ thuộc Q1)
- [x] (PR CP8a: `@anthropic-ai/claude-agent-sdk` 0.3.327 bản cố định trong `dependencies` gốc, cài bằng `--ignore-scripts`; `sdk.mjs` chỉ import module dựng sẵn của Node và `zod/v4` (gốc đã có `zod` 4), peer deps `@anthropic-ai/sdk`/`@modelcontextprotocol/sdk` không cần lúc chạy; `build/.moduleignore` bỏ các gói CLI theo nền tảng (~350 MB) và `.d.ts`/`browser-sdk`/`bridge`; `remote/package.json` không cần vì Q4 = chỉ local; `ThirdPartyNotices.txt`/`cgmanifest.json` làm ở CP11) **Phương án A (được phép đóng gói):** thêm `@anthropic-ai/claude-agent-sdk` (chỉ gói chính, không gói CLI theo nền tảng) vào `package.json` gốc và `remote/package.json`, cho vào `build/.moduleignore` chỉ giữ `package.json`, `sdk.mjs`, README/LICENSE; cập nhật `ThirdPartyNotices.txt`, `cgmanifest.json`. Peer deps: `@anthropic-ai/sdk`, `@modelcontextprotocol/sdk`, `zod` — kiểm SDK có tự bundle chúng không (`sdk.mjs` 1.4 MB, có vẻ đã bundle).
- [-] (bỏ: Q1 = đóng gói) **Phương án B (không được phép):** lần đầu mở Claude UI, host chạy `npm pack`/tải tarball của đúng phiên bản vào `~/.tbltb/aiCli/sdk/<version>/` sau khi người dùng đồng ý (hiện link điều khoản), rồi `import()` từ đó.
- [x] (xong: `sdkLoader.ts` `import()` trực tiếp) Nạp ESM từ host: host là ESM (core đã chuyển ESM) nên `import()` trực tiếp, bỏ mẹo `new Function`.

### Task 8.3: App Vue thành asset của core
**Files:** Move `extensions/ai-cli-diff-view/webview-ui/claude/` → `ai-cli-ui/`; Create `build/gulpfile.aiCliUi.ts` (hoặc thêm task vào `build/gulpfile.ts`); Modify `build/gulpfile.vscode.ts` (resource includes), `build/filters.ts`, `.eslint-ignore`, `build/npm/dirs.ts`
- [x] (xong theo bước 8.3 ở trên) `ai-cli-ui/package.json` riêng (vue, pinia → xoá vì không dùng `defineStore`, reka-ui, tailwind, vite, motion-v, alien-signals, marked, dompurify, mermaid, path-browserify-esm, @mdi/font, @vscode/codicons), thêm vào `dirs.ts`.
- [x] (xong; alias trỏ cả thư mục `node/claude/shared` thay vì một file) Alias `@shared` → `src/vs/platform/aiCli/common/claudeProtocol.ts` (chỉ import type).
- [x] (xong theo bước 8.3 ở trên) Vite ra `out/vs/workbench/contrib/aiCli/browser/media/claude-ui/{main.js,style.css}`; `compile`/`watch` của gulp gọi task này; bản đóng gói đưa vào resource includes.
- [x] (xong theo bước 8.3 ở trên) Bỏ phụ thuộc vào cửa sổ cha: mermaid đóng gói vào bundle (nạp lười, dynamic import); tô màu code: dùng `shiki` hoặc nhận HTML đã tô màu từ renderer qua message (`ILanguageService` + `tokenizeToString`) — chọn cách sau để màu khớp theme. Ảnh `media/icons/view-diff.png` copy vào `ai-cli-ui/src/assets/`.
- [x] (xong: `ai-cli-ui/src/vscodeApi.ts` dùng `acquireVsCodeApi`) Transport: `VSCodeTransport` của app đổi từ `window.parent.postMessage({__claudeUi})` sang `acquireVsCodeApi().postMessage` (webview của core có sẵn). Theme: webview core đã có biến `--vscode-*` và class theme, bỏ phần chép theme của `claudeFrame.js`. Phím tắt workbench: webview core đã chuyển tiếp phím, bỏ `isWorkbenchShortcut`.
- [x] (xong theo bước 8.3 ở trên) CSP: `script-src 'nonce-…'` (không cần `'unsafe-eval'` nếu không còn Monaco AMD — kiểm), `style-src 'unsafe-inline'` (Tailwind/Vue), `font-src data:`, `img-src data: blob: ${cspSource}`.
- [x] (xong theo bước 8.3 ở trên) Typecheck: `vue-tsc -p ai-cli-ui/tsconfig.json --noEmit` thêm vào `npm run compile` hoặc một script `check-ai-cli-ui`.

### Task 8.4: Editor Claude UI
**Files:** Create `src/vs/workbench/contrib/aiCli/browser/claudeUi/{claudeUiEditorInput.ts, claudeUiEditor.ts, claudeUiBridge.ts}`
- [x] (làm khác: chat là webview editor của core `aiCli.claudeChat`, xem bước 8.4) Mỗi tab chat = `ClaudeUiEditorInput` (id tab, `sessionId`, `forkOf`, `parentId`, `page`: chat/sessions/settings/omp, tiêu đề người dùng đặt). Editor dùng `IWebviewService.createWebviewOverlay` (giữ trạng thái khi ẩn, như `retainContextWhenHidden`); mẫu: `src/vs/workbench/contrib/webviewPanel/browser/webviewEditor.ts`, `releaseNotesEditor.ts:170-179,367-369`.
- [x] (xong theo bước 8.4 ở trên) Bridge: message từ webview → `IAiCliHostService.claudeUi.receive(tabId, msg)`; host → webview theo `webviewId` (logic định tuyến của `webViewService.ts` 246 dòng chuyển sang host, sink là renderer).
- [x] (xong theo bước 8.4 ở trên) Bootstrap `UIC_BOOTSTRAP` (id, page, resume, fork, prompt) đưa vào HTML ban đầu.
- [x] (xong theo bước 8.4 ở trên) Serializer: khôi phục tab chat sau reload theo `sessionId` (thay `ai-cli-diff-view.chatTabs`); import dữ liệu cũ một lần.
- [x] (xong theo bước 8.4 ở trên) Đóng tab → `releaseTab` (dừng lượt đang chạy). Tắt app → host đóng mọi `Query`.
- [x] (xong theo bước 8.4 ở trên) Lệnh: `aiCli.newClaudeChat`, `aiCli.claudeSessions`, `aiCli.claudeSettings`; nút "+" trong group "agent".
- [x] (xong theo bước 8.4 ở trên) Ảnh dán/thả: lưu vào `os.tmpdir()/ai-cli-diff-view-claude/<id>/` như cũ (host làm).
- [x] (xoá cùng extension ở CP11) Xoá trong extension: `src/claude/**`, `res/webview/claudeFrame.js`, `res/claude/`, phần relay `claudeUi` trong `terminalHtml.ts`/`terminalPanel.ts`, `webview-ui/`.
- **Kiểm tra:** toàn bộ mục F của Phụ lục A (danh sách tính năng Claude UI); `docs/CLAUDE_UI_CLI_PARITY.md` của repo extension; resume phiên cũ; fork; `/btw`, `/branch`, `/fork`; permission; Code Mode; MCP bật/tắt; đăng nhập; đổi theme sáng/tối; reload giữ tab.

**Gợi ý commit:** `aiCli: Claude UI hosted by core`.

---

## Checkpoint 9: Terminal agent trên terminal của core

### Task 9.1: Terminal trong group "agent"
(phần lớn xong 2026-12-10: Agent mode coi terminal editor, chat Claude và panel của extension là editor agent; group agent nhận editor agent đầu tiên, gom các agent ở group khác về, khoá group; thanh tab chỉ ẩn khi panel của extension đứng một mình; đóng editor agent cuối cùng thì tắt Agent mode; nút New Chat / New Agent Terminal trên thanh tiêu đề group agent; launcher và chat mở vào group agent. Agent mode mở chat của core thay panel của extension: xong ở CP11, bỏ panel)
- [x] (xong, xem đoạn trên: terminal editor mở vào group agent; chia/kéo bằng editor group của core) "+" → Terminal: `ITerminalService.createTerminal({location: {viewColumn: <group agent>}})` (terminal editor, `TerminalLocation.Editor`). Tab terminal, tab Claude UI, tab file nằm chung editor group, chia/kéo thả bằng editor group của core (thay `paneLayout.js` 893 dòng).
- [x] (xong: terminal editor của core được revive sau reload bằng persistent session mặc định; kiểm 2026-12-10 qua nhiều lần reload) Khôi phục sau reload: terminal persistent của core (revive) thay headless mirror + serialize tự viết.

### Task 9.2: Launcher agent
(một phần xong 2026-12-10: lệnh `AI CLI: New Agent Terminal...` (`aiCli.newAgentTerminal`, `browser/agentTerminals/agentTerminals.ts`) hỏi CLI nào (CLI không có trên PATH hiện nhưng không chọn được), host dò bằng `IAiCliHost.findAgentClis` theo PATH của shell người dùng, chạy thẳng file thực thi trong terminal editor của core với PATH đó; `aiCli.claude.cliPath` thay cho claude. Phần còn lại xong 2026-12-10: menu "+" (submenu `AiCliNewAgent`) trên thanh tiêu đề group agent: Claude Chat, từng CLI tìm thấy (`aiCli.newAgentTerminal.<id>`, ẩn khi không có), Other Agent Terminal..., OMP khi bật; CLI tìm thấy thành profile terminal (`registerInternalContributedProfile` + provider `aiCli`), chọn trong panel thì panel mở; `aiCli.agentTerminals.runInShell` gõ CLI vào shell để shell còn lại khi agent thoát)
**Files:** Create `src/vs/workbench/contrib/terminalContrib/aiCli/browser/terminal.aiCli.contribution.ts`
- [x] (xong, xem đoạn trên; danh mục ở `platform/aiCli/common/agentClis.ts`) Danh mục `claude`, `opencode`, `copilot`, `codex`, `pi` (`agentLauncher.ts`): dò PATH trong aiCliHost (`which`/`where`, env đã resolve), hiện trong menu "+" của group agent và trong dropdown profile của terminal (đăng ký profile nội bộ bằng `ITerminalProfileService.registerInternalContributedProfile` hoặc tạo terminal với `IShellLaunchConfig {executable, args, name, icon}`).
- [x] (xong, xem đoạn trên; `aiCli.agentTerminals.runInShell`) Chạy thẳng tiến trình agent (executable) thay vì gõ `"claude\r"` vào shell; tuỳ chọn "chạy trong shell" để giữ shell khi agent thoát.

### Task 9.3: Icon theo tiêu đề
(xong 2026-12-10: `TerminalInstance.icon` lấy icon của agent theo shell type (Claude, Codex, Copilot, Gemini) trong lúc agent chạy, trừ khi người dùng đã chọn icon (icon của profile nhường); test trong `terminalInstance.test.ts`)
- [x] (xong, xem đoạn trên) Core đã nhận `GeneralShellType.Claude` (`terminalInstance.ts:133-136,2764`) và có `terminal.integrated.tabs.allowAgentCliTitle`. Dùng shell type để đổi icon tab (Clawd từ `brandIcons.ts` thành codicon/ThemeIcon riêng đăng ký bằng `registerIcon`). Thêm nhận diện cho opencode/codex nếu cần.

### Task 9.4: Clipboard
(một phần xong 2026-12-10: lệnh Paste của terminal (Ctrl+Shift+V trên Linux, Ctrl/Cmd+V trên Windows/macOS, menu) gửi `\x16` khi clipboard không có chữ và terminal đang chạy agent CLI; trên Linux Ctrl+V vốn đã tới thẳng CLI. File copy từ trình quản lý file: core đã dán đường dẫn (một file). Nhiều file xong 2026-12-10: Paste của terminal dán mọi file (explorer `code/file-list`, chữ toàn `file://` như wl-copy/Dolphin, hoặc danh sách file của OS do host đọc qua `_aiCli.readClipboardFiles`), mỗi đường dẫn được quote theo shell (`preparePathForShell`))
- [x] (phần Ctrl/Cmd+V xong, xem đoạn trên; Ctrl+C giữ hành vi của core) Ctrl/Cmd+V khi clipboard không có chữ → gửi `\x16` để CLI tự đọc ảnh (`terminalContrib/clipboard`). Ctrl+C sao chép khi có vùng chọn: core có `terminal.integrated.copyOnSelection`/keybinding, kiểm hành vi.
- [x] (xong: `_aiCli.readClipboardFiles`) Dán file từ clipboard của OS (danh sách file) thành đường dẫn: aiCliHost đọc (`wl-paste`, `xclip`, `osascript`, PowerShell) như `readClipboardFiles()`.

### Task 9.5: Focus
- [x] (kiểm 2026-12-10: core đã làm, không thêm gì. Chuyển sang cửa sổ khác rồi quay lại, phần tử active vẫn là textarea của xterm hoặc iframe webview; webview tự chuyển focus vào frame qua `did-focus`/`focus`. Chưa thử Alt+Tab thật trên Wayland, máy test không có công cụ điều khiển cửa sổ) Sau Alt+Tab quay lại, focus lại terminal/chat đang active (core thường đã làm; kiểm, chỉ thêm nếu thiếu).

### Task 9.6: Bỏ phần không giữ
- [x] (2026-12-10: chuyển font xong; âm thanh giữ và chạy trên mọi nền tảng (PR #52); code extension xoá ở CP11. Khi extension không còn, `AiCliLegacySettingsImport` đọc global state của extension, một lần cho mỗi profile, và đề nghị áp dụng font/cỡ chữ terminal vào `terminal.integrated.fontFamily/fontSize` cùng giao diện Claude UI vào `aiCli.claude.chat.*`; bỏ qua setting người dùng đã đặt. Phần còn lại là xoá code extension ở CP11; âm thanh Windows chờ người dùng trả lời) Bỏ: theme/font riêng của panel (dùng `terminal.integrated.*`; khi chuyển, đọc `ai-cli-diff-view.terminal.settings` cũ và đề nghị áp dụng font/cỡ chữ vào `terminal.integrated.fontFamily/fontSize` một lần), trình cài font, âm thanh Windows (`soundNotifications.ts` — hỏi người dùng có giữ không; nếu giữ, chuyển vào host), `preventAltMenuFocus` (đổi thành tài liệu: người dùng tự đặt `window.customMenuBarAltFocus`).
- [x] (xoá cùng extension ở CP11; `startSession` bỏ theo quyết định của người dùng) Xoá trong extension: `src/terminal/**`, `src/runner/**` (runner `startSession` cũ: bỏ, Claude UI thay thế — xác nhận với người dùng), `media/xterm`, `res/webview/{paneLayout,sessionsMenu,monacoColorize}.js`, `media/file-icons`.
- **Kiểm tra:** mục E của Phụ lục A; claude CLI trong terminal editor vẫn được ghi nhận là session (CP10); `claude` dán ảnh bằng Ctrl+V.

**Gợi ý commit:** `aiCli: agent terminals on core terminal`.

---

## Checkpoint 10: Sessions và OMP

### Task 10.1: SessionMonitor
(phần 1 xong 2026-12-10: `browser/sessions/sessionMonitor.ts` (port phần Claude UI của SessionMonitor, không dùng `vscode`) + `aiCliCoreSessions.ts` theo dõi chat của core qua `IAiCliHost.onClaudeUiTabActivity` (host lọc stream event), đưa tên/lượt/bận vào `IAiCliDiffService.setSessions(…, 'core')` (mỗi nguồn thay danh sách của mình), tín hiệu "đã xem" cho Watch; ghi file của chat core dùng id tab làm khoá (host tra theo session). Extension bỏ qua `claude` chạy dưới host của core (pid từ `_aiCli.pingHost`) để không nhận nhầm là phiên ngoài. Phần 2 xong: host quét registry `<config>/sessions` + transcript (`node/claudeProcesses.ts`) cho `claude` chạy dưới shell của terminal core (`setClaudeProcessRoots`), renderer (`claudeTerminals.ts`) biến mỗi cái thành phiên của terminal (khoá `terminal:<id>`, tên = tiêu đề terminal), quy file ghi cho nó; extension bỏ qua terminal của core. Phiên ngoài (cửa sổ khác, terminal ngoài, trong thư mục của workspace) cũng xong: host báo chúng (`rootPid` rỗng), khoá `ext:<session id>`; bỏ CLI con của host (chat core) và của extension host (`_aiCli.excludeClaudeProcessesUnder`, extension gọi lúc chạy; bỏ cùng extension ở CP11); extension thôi liệt kê phiên ngoài)
**Files:** Create `browser/sessions/{sessionMonitor.ts, tabLinks.ts, subSessions.ts, sessionTitle.ts}`; `node/sessions/{sessionRecap.ts, sessionTitleRunner.ts}`
- [x] (xong, phần 1 và 2 ở đoạn trên) `SessionMonitor` (519 dòng) ở renderer: nhận hoạt động từ Claude UI (bridge CP8), OMP (CP10.3), terminal (`ClaudeProcessSource` qua host; khớp terminal bằng pid shell của terminal core: `ITerminalInstance.processId`).
- [x] (xong: `aiCliCoreSessions.ts` nối `onTurnEnd`/`onSeen` của `SessionMonitor` vào `IAiCliDiffService`) `implicitWriter()`, `turnOf`, `onTurnEnd`, `onSeen` nối vào `IAiCliDiffService` (thay `setAttributionResolvers`).
- [x] (xong 2026-12-10: host `node/claude/claudeSessionTitle.ts` (dùng `ai-title` CLI đã ghi, nếu chưa có thì Haiku) + `claudeRecap.ts` (`/recap` fork, model của câu trả lời cuối, thử lại với Code Mode); renderer gọi sau mỗi lượt; tên người dùng đặt không bị thay; recap tắt được bằng `aiCli.sessions.recap`) Recap (`claude -p /recap …`) và đặt tên tự động (`claude -p --model haiku …`, ghi dòng `ai-title` vào transcript) chạy trong host, giữ nguyên tham số (Phụ lục C).
- [x] (xong 2026-12-10: MCP `tabs` + tab con đã có từ CP8; hộp thư: host báo `onClaudeSubSessionMail`, renderer lưu `IStorageService` WORKSPACE `aiCli.subSessionMail`, gửi lại khi host khởi động (host giữ tới khi backend được tạo); lệnh `_aiCli.importLegacySubSessionMail` cho dữ liệu cũ, extension gọi nó lúc mở lại tab chat cũ (8.5)) Sub session: MCP `tabs` trong host gọi lên renderer để tạo tab chat con (`ClaudeUiEditorInput` có `parentId`), hộp thư lưu `IStorageService` WORKSPACE `aiCli.subSessionMail` (import dữ liệu cũ).
- [x] (xong 2026-12-10: `browser/sessions/tabLinks.ts`; view Sessions: menu "Send Result To" / "Wait For" / "Stop Waiting For", kéo thẻ thả lên chat, ghi chú "waiting for" trên thẻ; chat khôi phục chưa mở được nạp nền trước khi gửi (`IAiCliClaudeChats.load`); sửa lỗi kiểm vòng lặp của extension) Tab links (gửi kết quả / chờ): renderer.
- [x] (xong 2026-12-10: `browser/legacy/legacyTabsImport.ts` đọc thẳng workspaceState của extension (khoá `tbltb.ai-cli-diff-view` trong storage WORKSPACE), chỉ khi extension không còn, một lần mỗi workspace (`aiCli.legacyTabsImported`): tab Claude thành chat core cùng id (sub session lồng đúng, tên người dùng giữ), tab OMP thành tab OMP (`omp --resume`), hộp thư vào `aiCli.subSessionMail`) Lúc bỏ Claude UI của extension: mở lại một lần các tab chat cũ (`ai-cli-diff-view.chatTabs` trong workspaceState của extension) thành chat của core.

### Task 10.2: View Sessions
- [x] (xong 2026-12-10, phần chính: view "Sessions" thứ hai trong khung AI CLI (`views/aiCliSessionsView.ts`, `WorkbenchObjectTree`), qua `IAiCliSessionsService` (`aiCliCoreSessions.ts`): biểu tượng trạng thái, tên, thời gian, dòng hoạt động (lịch sử trong hover), "n files +a −d", file con, sub session lồng (`common/sessionTree.ts`), Mark seen (Watch), Close; menu chuột phải Open / Rename / Mark seen / Close. ) Trang Sessions trong view "AI CLI" (Task 6.3 có hai trang: Changes, Sessions) — `WorkbenchObjectTree`: thẻ trạng thái (needs/working/doneUnseen/idle/error/ended), dòng hoạt động, thời gian, cây file "+a −d", Mark seen, sub session lồng, menu chuột phải (Open, Rename, Close), kéo thẻ lên thẻ khác (Read result / Wait for).
- [x] (mặc định: bỏ, dùng icon trạng thái codicon; thêm lại sau nếu người dùng muốn) Mascot hoạt hình (`clawdSprite`): giữ bằng CSS sprite trong template của tree, hoặc bỏ — hỏi người dùng.
- [x] (xoá cùng extension ở CP11) Xoá `src/sessions/**` trong extension.

### Task 10.3: OMP (nếu Q3 = giữ)
(xong 2026-12-10: host `node/omp/{tspEngine,ompCli,ompSessionFile,ompTabs}.ts` (node-pty của core, env shell của người dùng), `IAiCliHost.startOmp/sendOmpMessage/closeOmp/setOmpDark/onOmpEvent`; renderer `browser/omp/ompTabs.ts`: editor webview `aiCli.omp` chạy trang `omp` của app (trang tự báo kích thước), khôi phục sau reload bằng `omp --resume`, link mở trong editor, `aiCli.ompFocused`; lệnh `AI CLI: New OMP Tab (Experimental)` sau `aiCli.omp.enabled` (mặc định tắt), `aiCli.omp.cliPath` (nhận `ai-cli-diff-view.ompCliPath` cũ); ghi file vào diff theo id tab, dòng trong Sessions; editor agent. Sửa lỗi race của core `WebviewEditorService.resolveWebview` (webview khôi phục không bao giờ được resolve nếu resolver đăng ký trong lúc chờ). Checklist `OMP2_TEST_CHECKLIST.md` (repo extension), phần do core lo, chạy trên Linux 2026-12-10: màn chào Full, Gọn khi pane thấp; theme sáng/tối; cỡ chữ của `aiCli.claude.chat.*` (sửa: trước chỉ áp khi trang nạp, nay áp ngay); reload `omp --resume`; bật/tắt Agent mode và chia group không tải lại trang; `/exit` hiện "omp exited" và Restart chạy lại; link mở trong editor; một lượt ghi file vào diff. Phần còn lại của checklist (mục 2–5: phím tắt, lệnh `/`, thẻ) là TUI của omp vẽ bằng cùng trang app như extension, không đổi khi chuyển)
- [x] (xong theo đoạn trên) `tspEngine.ts` (595), `ompSessionFile.ts`, `ompCli.ts` → `node/omp/` trong host (node-pty của core).
- [x] (xong theo đoạn trên) Trang `omp` của app Vue hiển thị trong `ClaudeUiEditorInput {page: 'omp'}`; message `{type:'omp'}` đi qua bridge.
- [x] (xong theo đoạn trên) `ompBeforeWrite` → `snapshotBefore` (Task 7.4). `aiCli.ompFocused` đặt khi editor OMP focus.
- [x] (xong theo đoạn trên) Setting `aiCli.omp.enabled` (mặc định false), `aiCli.omp.cliPath`.
- [x] (xong theo đoạn trên) Chạy `docs/OMP2_TEST_CHECKLIST.md` (repo extension) ít nhất phần Linux.

**Gợi ý commit:** `aiCli: sessions and OMP`.

---

## Checkpoint 11: Xoá extension, dọn dẹp

- [x] (2026-12-10; cả `scripts/ai-cli/hunk-differences.mts` vì cần mã của extension; `bench-diff.mts` nay chờ cửa sổ mở thay vì chờ extension kích hoạt) Xoá `extensions/ai-cli-diff-view/`; bỏ khỏi `build/npm/dirs.ts`, `gulpfile.extensions.ts`, `build/lib/extensions.ts`, `build/filters.ts`, `.eslint-ignore`.
- [x] (2026-12-10: còn `_aiCli.snapshotBefore`, `_aiCli.notifyContentChanged` (host gọi về cửa sổ), `_aiCli.agentModeActive`, `_aiCli.readClipboardFiles`, `_aiCli.host.readCommit`, `_aiCli.openWatchFile` mà core dùng; bỏ `AiCliBridgeNotifier`, `_aiCli.pingHost`, `_aiCli.host.locateClaudeCli`, `excludeClaudeProcessesUnder` cùng phần loại trừ trong `ClaudeTerminals`, panel agent của extension trong Agent mode ("Back to Agent" nay focus group agent). `importLegacyState` không còn là command: `AiCliLegacyTabsImport` đọc `ai-cli-diff.snapshots`/`ai-cli-diff.attribution` từ storage của extension và gọi thẳng service; giữ tới sau 2027-03-10, ghi trong ROADMAP) Xoá mọi command `_aiCli.*` chỉ dùng cho cầu nối, `importLegacyState` giữ thêm một bản phát hành rồi xoá (ghi ngày trong ROADMAP).
- [x] Danh sách chặn Open VSX (Task 2.7) giữ nguyên.
- [x] (2026-12-10: xoá mọi `MenuId` Chat*/Agent*/Browser*/InlineChat* không ai vẽ, cùng các mục `fileActions` và Quick Fix gắn vào chúng; xoá chuỗi `chatEditActions`, `quickChat`, `startInlineChat`, `chatEditor*`; thêm `AccessibilityHelpNLS.aiCliDiffEditor` vào trợ giúp của diff editor và editor) Dọn leftovers chat của core trùng khái niệm: `MenuId.ChatEditing*` (`src/vs/platform/actions/common/actions.ts:262-302`), chuỗi trợ giúp `chatEditor.action.*` (`src/vs/editor/common/standaloneStrings.ts:40,47`) — thay bằng trợ giúp cho `aiCli.*` trong accessible view của diff.
- [x] (xong: `LICENSE.txt` thêm dòng bản quyền của fork; `ThirdPartyNotices.txt` thêm 14 mục (SDK ghi rõ giấy phép riêng của Anthropic, fuse.js, Vue, Tailwind, reka-ui, motion-v, marked, mermaid, alien-signals, `@gn8/alien-signals-vue` (MIT), dompurify, @mdi/font, codicons, path-browserify-esm); repo không có `cgmanifest.json` gốc: gói npm theo package-lock) Giấy phép (Q2): cập nhật `LICENSE.txt`, `ThirdPartyNotices.txt` (Vue, Tailwind, reka-ui, motion-v, marked, dompurify, mermaid, fuse.js, @mdi/font với Pictogrammers Free License, codicons CC-BY-4.0, `@gn8/alien-signals-vue` — kiểm giấy phép gói này, SDK theo Q1), `cgmanifest.json`.
- [x] (2026-12-10; README cũng ghi `window.customMenuBarAltFocus` thay `preventAltMenuFocus`) README: mục tính năng; ROADMAP: đánh dấu xong.
- **Kiểm tra:** `grep -rn "ai-cli-diff-view" src build extensions product.json` chỉ còn migration và danh sách chặn. (2026-12-10: còn migration setting, đọc storage cũ, danh sách chặn, và tên file cấu hình `~/.claude/ai-cli-diff-view-{ui,settings}.json` của Claude UI (giữ tên để không mất profile người dùng). Chạy app: pending/diff, Agent mode, "Back to Agent", Alt+F1 trong diff AI CLI đúng.)

---

## Checkpoint 12: Build, kiểm thử, phát hành thử

### Task 12.1: Kiểm tra tự động
- [x] (2026-12-10 sau CP11: `--runGlob` 160 test qua, node 27 test qua. `test-browser` không chạy được trên máy Fedora này: Playwright đòi `sudo apt-get install libicu74…`) Unit: `./scripts/test.sh --runGlob "**/aiCli/**/*.test.js"`; `npm run test-browser -- --grep aiCli`.
- [x] (2026-12-10 sau CP11: `typecheck-client`, `valid-layers-check`, `stylelint`, `check-cyclic-dependencies`, typecheck của `ai-cli-ui` sạch. `npm run eslint` và `npm run hygiene` chỉ còn vỡ vì `vscodium/font-size/eslint.config.mjs` (thiếu `@zokugun/eslint-config`; chờ chủ dự án chọn sửa hay loại trừ); bỏ thư mục đó ra thì eslint sạch, hygiene sạch sau khi định dạng lại `nativeHostMainService.ts` và `telemetryService.test.ts` (chỉ khoảng trắng). Ghi chú cũ: 2026-12-10, trước CP11: `typecheck-client`, `valid-layers-check`, `stylelint`, `check-cyclic-dependencies` và `npm run typecheck` của `ai-cli-ui` sạch; `check-cyclic-dependencies` bỏ qua bundle Vite `media/claude-ui`, nơi các chunk import lẫn nhau là chuyện bình thường. `npm run eslint` vỡ vì `vscodium/font-size/eslint.config.mjs` cần `@zokugun/eslint-config` không cài; `npm run hygiene` chặn `.js` mới: `extensions/ai-cli-diff-view/res/webview/{hostLibs,hostMermaid}.js` (mất ở CP11) và file đó của `vscodium`. Chạy lại sau CP11) Kiểm tĩnh: `npm run typecheck-client`, `npm run valid-layers-check`, `npm run eslint`, `npm run stylelint`, `npm run hygiene`, `npm run check-cyclic-dependencies`, typecheck của `ai-cli-ui`.

### Task 12.2: Smoke test thủ công (repo không còn thư mục smoke test)
- [x] (2026-12-10: [`docs/ai-cli/SMOKE.md`](../../ai-cli/SMOKE.md), Linux chạy hết các luồng dưới đây; macOS/Windows chưa) Viết `docs/ai-cli/SMOKE.md` từ Phụ lục A (mỗi tính năng một dòng, cột Linux/macOS/Windows) và chạy trên Linux:
  - agent (claude CLI trong terminal, Claude UI, OMP) sửa file → diff tự mở (Review) / ghi vào session (Watch);
  - accept/revert từng hunk, cả file, tất cả; Changes; Alt+H/L;
  - đổi branch, pull, commit (Watch);
  - reload: pending, tab chat, Agent mode;
  - preview markdown/mermaid/ảnh;
  - aiCliHost chết và tự khởi động lại.
- [x] (2026-12-10, số trong ROADMAP: pending như CP5, RSS lúc đầu +130–145 MB, mức tăng khi sửa gần như cũ; đo lại sau CP11 xong: RSS lúc đầu −300 MB, pending ~5 s ở N=20 bằng đúng bản trước CP11 đo xen kẽ cùng điều kiện) Hiệu năng: chạy lại script Task 2.8 (N=20, 50), so mốc CP2 và CP4.

### Task 12.3: Đóng gói
- [x] (2026-12-10: bản đóng gói chạy; host báo pid, `claude-ui` có trong `resources/app/out`, SDK trong `node_modules.asar`, tab Claude chat khởi động. Chạy lại sau CP11 2026-12-10: gói không còn extension (90 thư mục extension), host chạy, chat Claude mở được) `npm run gulp vscode-linux-x64` → chạy bản đóng gói: aiCliHost khởi động, `claude-ui` có trong resources, SDK nạp được (theo Q1).
- [x] (không cần: Q4 = chỉ local) Kiểm thêm `vscode-reh-linux-x64` nếu Q4 = có.

---

## Rủi ro

| Mã | Rủi ro | Giảm thiểu |
|---|---|---|
| R-lic-1 | Không được phép đóng gói Agent SDK | Task 8.2 phương án B |
| R-lic-2 | Đoạn code có nguồn gốc từ extension của Anthropic (R2) | Viết lại trước CP2 |
| R-sec-1 | Khoá API trong lịch sử git repo extension (R1) | Thu hồi khoá; không copy |
| R-perf-1 | Baseline toàn workspace trong RAM renderer | Đo ở Task 5.2; chuyển sang host nếu cần |
| R-ux-1 | Cách gom hunk của core khác bản cũ (D5) | Task 3.2 lập danh sách, người dùng duyệt |
| R-ux-2 | Phím tắt trùng core (Ctrl+Shift+Z/Y/A) | Task 6.1 |
| R-cli-1 | Phụ thuộc hành vi không công bố của Claude CLI (`askSideQuestion`, stderr, `entrypoint`, khoá GrowthBook, transcript) | Gom vào `node/claude/cliCompat.ts`, log cảnh báo khi định dạng lạ |
| R-plat-1 | Windows/macOS chưa thử (TSP qua OSC 877, clipboard, PowerShell) | Cột nền tảng trong SMOKE.md; Linux trước |
| R-scope-1 | Khối lượng lớn: ~82k dòng nguồn (Vue ~49k) | Vue giữ nguyên (D8); mỗi checkpoint tự đứng được |

## Ước lượng thô (một người, có AI hỗ trợ)

| Checkpoint | Ước lượng |
|---|---|
| 2 Built-in | 2–3 ngày |
| 3 Test | 2 ngày |
| 4 Diff native | 4–5 ngày |
| 5 State + watcher | 5–7 ngày |
| 6 View + Agent mode | 5–7 ngày |
| 7 aiCliHost | 3–5 ngày (+3 nếu remote) |
| 8 Claude UI | 7–10 ngày |
| 9 Terminal | 4–6 ngày |
| 10 Sessions + OMP | 5–8 ngày |
| 11–12 Dọn dẹp, build | 3–4 ngày |

---

## Phụ lục A: Danh sách tính năng 6.3.1 (checklist đối chiếu)

Mỗi mục: tính năng — file nguồn chính — checkpoint đưa vào core.

**A. Phát hiện chỉnh sửa và baseline**
- [x] A1. Bắt ghi file của mọi AI CLI qua watcher, không cần hook — `src/watcher/workspaceWatcher.ts`, `baselineScanner.ts`, `baselineStore.ts` — CP5
- [x] A2. Phân biệt git với AI: HEAD đổi xoá diff; reflog pull/merge/rebase/reset chặn; giữ ghi khi burst — `gitBranchWatcher.ts`, `writeBurstMeter.ts` — CP5
- [x] A3. Pending diff còn sau khi khởi động lại — `diffManager.ts`, `snapshotStore.ts` — CP5
- [x] A4. Luật file: `includedPaths`/`excludedPaths`, `respectGitignore`, `supportedFileDetectionMode`, `maxFileLines`, bỏ binary, migration setting cũ — `fileTypeRules.ts`, `pathExclusions.ts`, `fileSizeLimit.ts` — CP3, CP5
- [x] A5. Giới hạn tự mở (`maxAutoOpenDiffs`, lô 10) — `autoOpenQueue.ts` — CP5
- [x] A6. Xoá file đang theo dõi thì bỏ theo dõi sau một nhịp — CP5
- [x] (xoá cùng extension ở CP11, theo quyết định của người dùng) A7. Runner `startSession` (Ctrl+Shift+A, `claude` stream-json) — `src/runner/*` — CP9 (đề xuất bỏ)

**B. Xem diff**
- [x] B1. (SMOKE S2) Diff inline, dòng xoá trên dòng thêm — CP4
- [x] B2. (SMOKE S5, Alt+F1 S22) Accept/reject từng hunk (Ctrl+Y/N, F7/Shift+F7), cả file (Ctrl+Shift+Y/Z), tất cả — CP4, CP6
- [x] B3. (SMOKE S18) Sửa phía mới trong diff, Ctrl+S, undo/redo — CP4
- [x] B4. (kiểm Alt+L 2026-12-10) Alt+H/L chuyển file pending — CP6
- [x] B5. (`eol.test.ts`) Giữ EOL — CP3

**C. Pending Files / Changes**
- [x] C1. (thay bằng view AI Changes (+/−, Accept All)) Overlay Pending Files trong terminal: cây, +/−, số hunk, Accept All — CP6
- [x] C2. (view AI Changes nhóm theo session, view Sessions) View Changes của Agent mode, trang Sessions, nhóm theo session ở Watch — CP6, CP10

**D. Agent mode**
- [x] D1. (Agent mode khôi phục sau reload, S3) Bật/tắt, terminal chiếm editor area, ẩn tab, khôi phục sau reload — CP6
- [x] D2. (SMOKE S7; markdown/ảnh bằng preview của core) Preview code/markdown/ảnh/svg/csv/mermaid, "Open in side" — CP6
- [x] D3. (SMOKE S19) Diff tổng hợp — CP4
- [x] D4. (SMOKE S6, Task 6.5) Review/Watch, file tab của Watch, tín hiệu seen, rebase khi commit, `revealInExplorer` — CP6
- [x] D5. ("Back to Agent" S21, "Close side editor" trên status bar) `focusAgentTerminal`, `closeBesideEditors` — CP6

**E. Terminal tích hợp**
- [x] E1. (terminal của core) Nhiều tab terminal, giữ phiên khi bật/tắt Agent mode — CP9
- [x] E2. (editor group của core) Chia pane, kéo tab, sash, Split/Move/Join — CP9 (editor group của core)
- [x] E3. (SMOKE S14) Menu "+": Terminal, Claude UI, OMP, launcher agent — CP8, CP9, CP10
- [x] E4. (bỏ, dùng setting core; font cũ S17) Theme, font, cỡ chữ, con trỏ; cài font — CP9 (đề xuất bỏ, dùng setting core)
- [x] E5. (Settings của core; walkthrough Task 6.7) Popover Settings, trang Introduce — CP5/CP6 (Settings của core), CP6 (walkthrough)
- [x] E6. Âm thanh khi Claude Stop/Notification (Windows) — CP9 (người dùng chọn giữ và làm cả Linux, 2026-12-10: `aiCli.soundNotifications` (nhận setting cũ), core phát âm khi một session xong lượt hoặc cần người dùng, mọi nền tảng, không cần hook; hook âm thanh cũ trong `~/.claude/settings.json` (Windows) được gỡ một lần)
- [x] (bỏ ở CP11; README ghi `window.customMenuBarAltFocus`) E7. `preventAltMenuFocus` — CP9 (bỏ)
- [x] E8. (bỏ, theo theme core) Thanh cuộn mảnh — bỏ (theo theme core)
- [x] E9. (SMOKE S3, Task 8.4) Khôi phục tab chat + bố cục sau reload — CP8

**F. Claude UI**
- [x] F1. (SMOKE S9, S10) Chat qua Agent SDK với `claude` của người dùng — CP8
- [x] F2. (app Vue giữ nguyên, chỉ đổi transport (CP8)) Streaming, thinking, thẻ tool (cả Code Mode REPL/Poll), permission, bypass, AskUserQuestion (dán/thả ảnh ở "Other") — CP8
- [x] F3. (app Vue giữ nguyên (CP8)) `@file`, slash command (`/usage`, `/btw`, `/branch`, `/fork`), đính kèm, đổi model, permission mode (Shift+Tab) — CP8
- [x] F4. (app Vue giữ nguyên (CP8)) Trang Sessions/lịch sử, resume, trang Settings — CP8
- [x] F5. (setting `aiCli.claude.chat.*`) Appearance: cỡ chữ, font, theme, khoảng cách, độ rộng — CP8
- [x] F6. (app Vue giữ nguyên (CP8)) Sticky prompt, follow-scroll, Ctrl+O, Ctrl+B, cây background task, Ctrl+U, hàng đợi giữa lượt — CP8
- [x] F7. (app Vue giữ nguyên; mermaid nạp lười (CP8)) Mermaid trong chat, lightbox ảnh, vòng context, cold-resume, màn chào — CP8
- [x] F8. (Task 9.5) Focus sau Alt+Tab, dán chỉ chữ — CP8
- [x] F9. (Task 10.1) Sub session, khối `<tab-result>`, tự đặt tên — CP10

**G. OMP**
- [x] G1. (checklist OMP Task 10.3, SMOKE S12–S13) TUI của omp qua TSP vẽ bằng component uic (chat, tool, picker, `/settings`, `/git`, `/mcp`, câu hỏi, plan review, rewind, toast, `/btw`) — CP10
- [x] G2. (Task 10.3, SMOKE S12–S13) Dán/thả ảnh, thả file thành `@mention`, link do host mở, Alt+H/L cho omp, `omp --resume`, Restart — CP10

**H. Sessions**
- [x] H1. (Task 10.2 (mascot bỏ)) Menu/trang Sessions: thẻ trạng thái, mascot, recap, bước tool, cây file, Mark seen, sub session lồng — CP10
- [x] H2. (Task 10.1 tab links) Menu chuột phải; kéo thẻ để gửi kết quả/chờ — CP10
- [x] H3. (SMOKE S11, Task 10.1) Nhận diện `claude` ngoài và trong terminal (Linux) — CP7, CP10
- [x] H4. (Task 10.1) Sub session, hộp thư, gọi cha; đặt tên bằng Haiku; `/recap` — CP10

## Phụ lục B: Chi tiết lõi diff/watcher cần giữ

**Ghi từ ngoài (thứ tự xử lý):**
1. `burstMeter.record()` trước mọi bộ lọc.
2. Bỏ nếu path bị loại (built-in → `excludedPaths` → gitignore).
3. Bỏ nếu VS Code vừa lưu file trong 2 s.
4. Debounce 500 ms/file, một lượt chạy lại.
5. Phải là file text, trong workspace; đang quét baseline thì xếp hàng.
6. Sau 200 ms: `stat` lọc theo byte (`size > maxFileLines*200`), đọc, `looksBinary` (NUL trong 8 KB đầu), vượt số dòng → `sizeSkipped`; trong cửa sổ suppress → chỉ cập nhật baseline; chưa có baseline → nếu `sizeSkipped` chỉ lưu baseline, không thì là file mới (`existedBefore=false`, file mới rỗng cũng pending); bằng nhau sau trim + chuẩn hoá CRLF → chỉ làm mới baseline; còn lại → đặt baseline, `recordWrite(undefined)`, `resolveOrHold` (file đã pending thì chỉ báo nội dung đổi).

**resolveOrHold:** lần ghi đầu của một cụm (cách > 500 ms) ghi nhớ tab active; không burst → `loadSnapshot` + tự mở (nếu không Agent mode); burst → `heldWrites`, hết `holdMs` (đặt lại mỗi file) thì xả.

**Git:** HEAD đổi → `notifyExternalBatch(5000)` (xoá baseline, đặt suppress, bỏ held, quét lại) + `clearAll()` (đóng panel, xoá snapshot + attribution, mở lại file diff đang active dạng text). Commit khi Watch → `rebaseSnapshots` (trái = nội dung HEAD; commit một phần thì vẫn pending).

**Accept/revert:** xem bảng trong báo cáo nguồn; hunk accept chỉ đổi snapshot (RAM + lưu), không đụng đĩa; hunk reject ghi đĩa; hết diff → file mới rỗng thì xoá, đóng diff, mở file kế tiếp.

**Setting (21):**

| Setting cũ (`ai-cli-diff-view.`) | Kiểu | Mặc định | Ghi chú | Setting mới |
|---|---|---|---|---|
| supportedFileDetectionMode | enum | defaultAndCustom | defaultAndCustom/customOnly | aiCli.supportedFileDetectionMode |
| includedPaths | string[] | [] | gitignore | aiCli.includedPaths |
| supportedFileExtensions | string[] | [] | deprecated | gộp vào includedPaths |
| supportedFilenames | string[] | [] | deprecated | gộp vào includedPaths |
| supportedFilenamePatterns | string[] | [] | deprecated | gộp vào includedPaths |
| maxFileLines | number | 5000 | ≥ 0 | aiCli.maxFileLines |
| excludedPaths | string[] | [] | | aiCli.excludedPaths |
| respectGitignore | boolean | true | | aiCli.respectGitignore |
| maxAutoOpenDiffs | number | 50 | 0–1000 | aiCli.maxAutoOpenDiffs |
| baselineScanConcurrency | number | 4 | 1–16 | aiCli.baselineScanConcurrency |
| burstDetectionEnabled | boolean | true | | aiCli.burstDetection.enabled |
| burstDetectionWindowMs | number | 300 | 50–5000 | aiCli.burstDetection.windowMs |
| burstDetectionThreshold | number | 8 | 2–500 | aiCli.burstDetection.threshold |
| burstDetectionHoldMs | number | 2000 | 500–10000 | aiCli.burstDetection.holdMs |
| soundNotificationsEnabled | boolean | false | Windows | (CP9 quyết) |
| preventAltMenuFocus | boolean | true | | bỏ |
| agentModeStyle | enum | review | review/watch | aiCli.agentMode.style |
| revealInExplorer | boolean | false | | aiCli.agentMode.revealInExplorer |
| claudeCliPath | string | "" | | aiCli.claude.cliPath |
| ompCliPath | string | "" | | aiCli.omp.cliPath |
| claudeAllowBypassPermissions | boolean | false | | aiCli.claude.allowBypassPermissions |

**Command (10):** `startSession` (Ctrl/Cmd+Shift+A), `toggleAgentMode`, `closeBesideEditors`, `focusAgentTerminal`, `acceptAllHunks` (Ctrl/Cmd+Shift+Y), `acceptAllChanges`, `revertAllHunks` (Ctrl/Cmd+Shift+Z), `openPendingFile`, `nextFile` (Alt+L), `prevFile` (Alt+H) — `when` của hai lệnh cuối: `ai-cli-diff-view.hasPendingDiff && !ai-cli-diff-view.ompFocused`.

**Context key cũ:** `ai-cli-diff-view.{terminalVisible, agentModeActive, hasPendingDiff, ompFocused}`.

## Phụ lục C: Trạng thái đã lưu và file bên ngoài

**workspaceState (extension) → `IStorageService` (core):**

| Key cũ | Nội dung | Key mới | CP |
|---|---|---|---|
| `ai-cli-diff.snapshots` | `Record<path, {content, fileExistedBefore}>` | `aiCli.snapshots` | 5 |
| `ai-cli-diff.attribution` | `Record<path, {sessionKey, turn, at}[]>` | `aiCli.attribution` | 5 |
| `ai-cli-diff.lastHeadByFolder` | `Record<folder, HEAD>` | `aiCli.lastHeadByFolder` | 5 |
| `ai-cli-diff-view.chatTabs` | `{v:1, tabs, layout, activeId}` | serializer của editor | 8 |
| `ai-cli-diff-view.subSessionMail` | hộp thư theo session cha | `aiCli.subSessionMail` | 10 |
| `ai-cli-diff-view.agentMode.editorTabsState` | `{target, value}` | dùng một lần để khôi phục `showTabs` rồi xoá | 6 |
| `ai-cli-diff-view.agentMode.wasActive` | boolean | `aiCli.agentMode.wasActive` | 6 |

**globalState:** `ai-cli-diff-view.terminal.settings` (CP9: đề nghị chuyển font/cỡ chữ), `ai-cli-diff-view.claudeUi.appearance` → `aiCli.claudeUi.appearance` (CP8), `ai-cli-diff-view.introduce.seen` → walkthrough (CP6), `ai-cli-diff-view.terminal.movedToRight`, `ai-cli-diff-view.altMenuFocusOverridden` (bỏ).

**File ngoài workspace (giữ hành vi):**
- Đọc: `~/.claude/projects/**/*.jsonl`, `settings.json`, `settings.<profile>.json`, `managed-settings.json`, `~/.claude.json`, `.credentials.json` (chỉ `rateLimitTier`), `history.jsonl`, `cache/changelog.md`, `CLAUDE.md`, `.claude/settings*.json` của workspace, `~/.claude/sessions/<pid>.json`, `~/.omp/agent/sessions/**`.
- Ghi: `~/.claude/ai-cli-diff-view-ui.json`, `~/.claude/ai-cli-diff-view-settings.json` (truyền `--settings`), `settings*.json` (chỉ từ trang Settings/Permissions), `history.jsonl`, dòng `ai-title` vào transcript, sửa tại chỗ `"entrypoint":"sdk-ts"` → `"cli"` trong transcript, `~/.claude/settings.json` hook âm thanh (Windows).
- Thư mục tạm: `os.tmpdir()/ai-cli-diff-view-omp/` (dọn sau 24 h), `os.tmpdir()/ai-cli-diff-view-claude/<id>/`.
- Đổi tên file `ai-cli-diff-view-*.json` sang `tbltb-*.json`? Đề xuất: giữ tên cũ để người dùng cũ không mất cấu hình.

## Phụ lục D: Claude UI — điểm kỹ thuật

**`query()` options đang dùng:** `cwd`, `resume`, `resumeSessionAt`, `forkSession`, `enableFileCheckpointing` (từ `~/.claude.json`), `model` (`"default"` khi null), `permissionMode`, `allowDangerouslySkipPermissions`, `canUseTool`, `thinking`, `effort`, `additionalDirectories`, `stderr` (bắt "Error streaming, falling back…" → `sdk_error`), `env` (toàn bộ `process.env` + biến tuỳ chỉnh; `CLAUDE_CODE_ENTRYPOINT=claude-vscode` hoặc `sdk-ts` khi Code Mode), `systemPrompt {preset: 'claude_code', append}`, `includeHookEvents`, `includePartialMessages`, `hooks` (PreToolUse/PostToolUse trên `Edit|Write|MultiEdit|NotebookEdit`, UserPromptSubmit), `pathToClaudeCodeExecutable`, `extraArgs {debug, 'debug-to-stderr', settings}`, `settingSources ['user','project','local']`, `mcpServers.tabs` (SDK MCP trong tiến trình, `alwaysLoad: true`, tool `session_spawn`, `read_sub_sessions`, `send_to_parent`, `call_parent`).

**Thứ tự tìm `claude`:** setting → PATH → `~/.local/bin`, `~/.claude/local`, `~/.npm-global/bin`, `/usr/local/bin`, `/opt/homebrew/bin`, `/usr/bin`, Windows `%APPDATA%\npm\claude.cmd`/`claude.exe` → gói CLI theo nền tảng của SDK (chỉ có khi dev). Shim `.cmd/.bat/.ps1` được phân tích ra `claude.exe`/`cli.js`; `cli.js` chạy bằng `node`.

**Thay API (`vscode.*` → core):**

| Extension | Core |
|---|---|
| `workspace.fs.*` | `IFileService` (renderer) hoặc `fs` trực tiếp (host) |
| `workspace.workspaceFolders`, `getWorkspaceFolder` | `IWorkspaceContextService` (renderer gửi xuống host khi đổi) |
| `workspace.getConfiguration` | `IConfigurationService` (renderer đẩy giá trị xuống host) |
| `window.show*Message` | `INotificationService` |
| `showQuickPick`/`showInputBox`/`showOpenDialog`/`showSaveDialog` | `IQuickInputService`, `IFileDialogService` |
| `window.createTerminal` | `ITerminalService.createTerminal` |
| `showTextDocument`, `openTextDocument`, `vscode.diff` | `IEditorService.openEditor` (text / `DiffEditorInput`) |
| `executeCommand('revealInExplorer' / 'markdown.showPreview' / 'workbench.action.openSettings')` | `ICommandService` |
| `env.openExternal` | `IOpenerService` |
| `env.clipboard.writeText` | `IClipboardService` |
| `window.createOutputChannel` | `ILogService` + `ILoggerService` (kênh "AI CLI") |
| `activeTextEditor`, `onDidChangeActiveTextEditor`, selection | `IEditorService` + `ICodeEditorService` |
| `ExtensionContext.extensionPath` | `FileAccess.asFileUri('vs/workbench/contrib/aiCli/browser/media/…')` |
| `Memento` | `IStorageService` |
| Webview `asWebviewUri` | webview core (`asWebviewUri` trong `contrib/webview/common/webview.ts:40`) |

**Bundle hiện tại:** `main.js` 1.04 MB + `style.css` 1.33 MB (font nhúng data URI). Có thể giảm: bỏ `@mdi/font` nếu chỉ dùng vài icon, dùng codicon của core qua `--vscode-*`.

## Phụ lục E: Ánh xạ file nguồn → đích (tóm tắt)

| Nguồn (extension) | Dòng | Đích | CP |
|---|---|---|---|
| `src/extension.ts` | 708 | `aiCli.contribution.ts` + các service | 4–10 |
| `src/diff/diffManager.ts` | 1150 | `browser/diff/aiCliDiffService.ts` | 5 |
| `src/diff/diffWebviewPanel.ts` + `res/webview/diff.monaco.*` | 404 + 1156 | `DiffEditorWidget` core + `aiCliHunkActions.ts` | 4 |
| `src/diff/hunkCalculator.ts` | 506 | bỏ (diff của core) | 4 |
| `src/diff/attributionLedger.ts`, `eol.ts`, `treeOrder.ts` | 228 | `common/*` | 3 |
| `src/diff/navigationManager.ts` | 118 | `aiCliActions.ts` | 6 |
| `src/watcher/*` | ~1900 | `browser/watcher/*`, `common/pathRules.ts`, `node/git/*` | 3, 5, 7 |
| `src/views/agentChangesPanel.ts`, `pendingTree.ts` | 566 | `browser/views/aiCliChangesView.ts` | 6 |
| `src/terminal/*` | ~6900 | terminal core + `terminalContrib/aiCli` | 9 |
| `res/webview/paneLayout.js` | 893 | editor group của core | 9 |
| `res/webview/aggregateDiff.js` | 851 | multi-diff của core | 4 |
| `res/webview/fileTab.js` | 453 | editor core + `watchFileTabs.ts` | 6 |
| `res/webview/preview/*`, `src/preview/*` | ~1040 | editor/preview của core | 6 |
| `src/claude/**` | 11348 | `src/vs/platform/aiCli/node/claude/**` | 8 |
| `res/webview/claudeFrame.js` | 441 | bỏ (webview core) | 8 |
| `webview-ui/claude/**` | ~49k | `ai-cli-ui/` | 8 |
| `src/sessions/*` | ~2500 | `browser/sessions/*`, `node/sessions/*`, `browser/views/` | 10 |
| `src/omp/*`, `src/omp2/*` | ~720 | `node/omp/*` | 10 |
| `src/runner/*` | 374 | bỏ (đề xuất) | 9 |
| `src/commands/*` | 246 | `aiCliActions.ts`; âm thanh/alt-menu: CP9 | 6, 9 |
