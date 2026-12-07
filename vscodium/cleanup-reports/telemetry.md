# Báo cáo gỡ telemetry — vscodium/vscode (VS Code 1.143.1, e6468682)

Phạm vi: chỉ telemetry / crash reporter. Không commit, không npm install, không build/tsc
(không có node_modules) — mọi kiểm tra đều bằng grep và đọc mã.

## 1. Đã sửa gì

### Công tắc tắt cứng ở lõi
`src/vs/platform/telemetry/common/telemetryUtils.ts`
- Thêm `export const TELEMETRY_HARD_DISABLED: boolean = true`.
- `supportsTelemetry()` luôn trả `false`; `getTelemetryLevel()` luôn trả `TelemetryLevel.NONE`.
  Logic gốc giữ nguyên phía dưới (để import không bị "unused" và có thể khôi phục bằng cách đổi cờ).

Hệ quả (mọi nơi tạo telemetry service đều đi qua `supportsTelemetry`):
- main process (`code/electron-main/app.ts`), shared process, renderer desktop, web workbench,
  server/remote (`server/node/serverServices.ts`), CLI process (`code/node/cliProcessMain.ts`)
  đều dùng `NullTelemetryService`. Interface `ITelemetryService` không đổi.
- Extension host nhận level NONE (`mainThreadTelemetry.ts`) nên `vscode.env.isTelemetryEnabled = false`
  và mọi `createTelemetryLogger` (extension built-in lẫn bên thứ ba dùng API chuẩn) không gọi sender.
- `argv.json` được ghi `"enable-crash-reporter": false`.
- Header machine-id gửi tới marketplace (`platform/externalServices/common/marketplace.ts`) và
  extension resource loader, cùng ping release notes, đều tự tắt vì cùng dùng hai hàm trên.

### Appender 1DS / OneCollector
- `src/vs/platform/telemetry/common/1dsAppender.ts`: endpoint đổi sang `https://0.0.0.0/...`;
  constructor không còn giữ instrumentation key dạng chuỗi nên `log()`/`flush()` là no-op và
  `@microsoft/1ds-core-js` không bao giờ được nạp. (Factory dùng trong test vẫn hoạt động.)
  Việc này vô hiệu luôn các nơi tạo appender không qua cổng lõi: custom endpoint telemetry,
  `contrib/debug/node/telemetryApp.ts`, và telemetry của agentHost.
- `src/vs/platform/telemetry/browser/1dsAppender.ts`: bỏ `fetch` ping health endpoint.

### Crash reporter
`src/mainImpl.ts`
- Chỉ khởi động crash reporter khi có `--crash-reporter-directory` (lưu dump cục bộ).
- `submitURL` luôn rỗng, `uploadToServer: false` — URL AppCenter trong `product.appCenter` không còn được dùng để gửi.

### Mặc định thiết lập
| Thiết lập | Cũ | Mới | File |
|---|---|---|---|
| `telemetry.telemetryLevel` | `all` | `off` | `platform/telemetry/common/telemetryService.ts` |
| `telemetry.enableTelemetry` | `true` | `false` | như trên |
| `telemetry.enableCrashReporter` | `true` | `false` | `workbench/electron-browser/desktop.contribution.ts` |
| `telemetry.editStats.enabled` | `true` | `false` | `workbench/contrib/editTelemetry/browser/editTelemetry.contribution.ts` |

Đã sẵn tắt, không đổi: `telemetry.editStats.details.enabled`, `telemetry.performance.inputLatencySamplingProbability` (0).
Giữ nguyên `telemetry.feedback.enabled = true` (giống VSCodium: chỉ bật nút Report Issue, không gửi dữ liệu).

### Built-in extension (trừ extensions/copilot)
Đặt `"aiKey": ""` trong `package.json` của 13 extension: git, github, github-authentication,
microsoft-authentication, html-language-features, json-language-features,
markdown-language-features, markdown-math, media-preview, merge-conflict,
mermaid-markdown-features, simple-browser, typescript-language-features.
Mã TypeScript của extension không đổi (vẫn `new TelemetryReporter(aiKey)`), nên không gãy import.

## 2. Endpoint đã chặn
- `https://mobile.events.data.microsoft.com/OneCollector/1.0` → `0.0.0.0` + không gửi
- `https://mobile.events.data.microsoft.com/ping` → `0.0.0.0` + bỏ lệnh fetch
- URL upload crash AppCenter (`product.appCenter[...]`) → không dùng
- Key 1DS `0c6ae279ed8443289764825290e4f9e2-...-7255` của các extension → xoá

Grep sau khi sửa: không còn `*.data.microsoft.com` trong mã chạy (chỉ còn trong dữ liệu test perf,
`package-lock.json`, và `extensions/copilot` ngoài phạm vi). Không tìm thấy `vortex`,
`dc.services.visualstudio.com`, hay URL applicationinsights nào trong src/, extensions/, cli/.
`product.json` của OSS và của VSCodium không có `aiConfig`/`appCenter`/`enableTelemetry`.

## 3. Còn sót / chưa làm
- **extensions/copilot**: còn endpoint telemetry, không động theo ràng buộc (phiên gỡ Copilot).
- **agentHost** (`platform/agentHost/node/agentHostTelemetryService.ts`, `agentHostMicrosoftTelemetry.ts`):
  không sửa file (phiên Copilot/AI), nhưng đã bị vô hiệu gián tiếp qua `supportsTelemetry` và appender.
- **Experiments/TAS** (`workbench.enableExperiments`, `tas-client` trong github-authentication và
  typescript-language-features, thuộc tính `experiment: { mode: 'auto' }` trên các setting): thuộc phiên
  dịch vụ online. Lưu ý: experiment có thể ghi đè mặc định `telemetry.editStats.enabled`, nhưng vô hại vì service đã là Null.
- **Natural language search** (`workbench.settings.enableNaturalLanguageSearch`, bản command palette):
  patch VSCodium có tắt, nhưng là dịch vụ online chứ không phải telemetry — để cho phiên kia.
- **Surveys/NPS**: phiên kia.
- Các lời gọi `publicLog2(...)` và chú thích GDPR vẫn nằm khắp mã (hàng nghìn chỗ) — cố ý giữ, chúng gọi vào service rỗng.
- Định danh máy (`machineId`, `sqmId`, `devDeviceId`) vẫn được tính và lưu cục bộ, không còn gửi đi đâu qua telemetry.
- Dependency `@microsoft/1ds-core-js`, `@microsoft/1ds-post-js`, `@vscode/extension-telemetry`, `tas-client`
  vẫn trong `package.json` (gỡ cần npm install và sửa import).
- Văn bản mô tả setting vẫn nói "Sends usage data..." và link `aka.ms/vscode-telemetry`; các setting giờ không có tác dụng.
- `undo_telemetry.sh` của VSCodium vẫn nên chạy lúc build để quét `node_modules` (thư viện 1DS có URL mặc định bên trong).
- CLI Rust (`cli/src`): chỉ chuyển cờ `--telemetry-level`/`--disable-telemetry` cho server, không tự gửi; không sửa.

## 4. Chồng lấn với phiên khác
- `extensions/git/package.json` và `src/vs/workbench/electron-browser/desktop.contribution.ts` đã có thay đổi của
  phiên khác; tôi chỉ sửa đúng một dòng ở mỗi file (aiKey / default của enableCrashReporter).
- `marketplace.ts`, `releaseNotesEditor.ts`, `extensionResourceLoader.ts` (phiên dịch vụ online) đổi hành vi gián tiếp
  vì gọi `supportsTelemetry`/`getTelemetryLevel` — không sửa file.

## 5. Rủi ro build
- **Chưa biên dịch.** Thay đổi nhỏ và giữ nguyên mọi export/chữ ký nên rủi ro type-check thấp.
- ESLint có thể báo `TELEMETRY_HARD_DISABLED: boolean = true` (no-inferrable-types). Kiểu `boolean` là cố ý:
  nếu để suy luận thành literal `true`, TS sẽ báo mã phía sau không tới được.
- Unit test sẽ đỏ: `platform/telemetry/test/**` (telemetryService, level), test crash-reporter/argv, và test nào
  kỳ vọng `getTelemetryLevel` phản ánh cấu hình hoặc mặc định `all`.
- `aiKey` rỗng: `@vscode/extension-telemetry` nhận chuỗi rỗng (mã html/json vốn đã có fallback `aiKey: ''`),
  nhưng chưa chạy thử thực tế; nếu một extension lỗi lúc activate thì khôi phục key là an toàn vì host đã ép level NONE.
- `build/lib/policies/policyData.jsonc` không chứa giá trị default của telemetry nên không cần sinh lại; nếu
  bước kiểm tra policy so sánh default thì cần chạy lại generator.
- Patch `patches/00-telemetry-disable.patch` của VSCodium sẽ không áp được nữa lên 4 hunk đã sửa tay
  (telemetryService ×2, editTelemetry, desktop.contribution).

---

# Vòng 2 (2026-12-07)

Người dùng đã duyệt cả 4 mục đề xuất; link `aka.ms` / `go.microsoft.com/fwlink` chọn **giữ nguyên**.

## V2.1 Ngừng tính ID máy
- `src/vs/base/node/id.ts`: `getMachineId`, `getSqmMachineId`, `getDevDeviceId` trả giá trị giả cố định
  (64 số `0`, chuỗi rỗng, UUID toàn `0`). Không còn hash địa chỉ MAC, đọc registry `SQMClient`, hay gọi `@vscode/deviceid`.
  Mọi máy cho cùng một giá trị nên không dùng để định danh được.
- `src/vs/platform/telemetry/node/telemetryUtils.ts`: `resolve*Id` bỏ qua giá trị thật đã cache trong state
  từ các lần chạy bản gốc (state cũ sẽ bị ghi đè bằng giá trị giả ở lần khởi động kế tiếp).
- Bao phủ main, CLI, server và agentHost vì tất cả gọi chung các hàm này.
- Còn lại: `src/vs/base/node/macAddress.ts` vẫn tồn tại (chỉ test `id.test.ts` dùng), `serviceMachineId`
  (UUID ngẫu nhiên lưu cục bộ, dùng cho Settings Sync — phiên dịch vụ Microsoft đang gỡ) không đụng.

## V2.2 Tham số tracking trong URL
- `workbench/browser/actions/helpActions.ts`: link newsletter không còn `?machineId=`.
- `workbench/contrib/terminal/browser/terminalInstance.ts`: bỏ `?referrer=in-product`.
- **Không sửa** `contrib/update/browser/releaseNotesEditor.ts` (`addGAParameters` gắn `utm_*`): file thuộc vùng
  "update" của phiên khác, và nhánh đó đã chết vì điều kiện `supportsTelemetry(...) && level === USAGE` luôn sai.
  Nếu phiên kia gỡ file thì hết; nếu giữ, có thể xoá hàm cùng 3 tham số DI không còn dùng.
- `platform/defaultAccount/common/defaultAccount.ts` có `utm_source=vscode` trong link Copilot — vùng của phiên Copilot.

## V2.3 Gỡ mã 1DS và reporter
Đã xoá:
- `src/vs/platform/telemetry/common/1dsAppender.ts`, `browser/1dsAppender.ts`, `test/browser/1dsAppender.test.ts`
- `src/vs/platform/telemetry/node/customEndpointTelemetryService.ts` (shared process dùng `NullEndpointTelemetryService`)
- `src/vs/workbench/contrib/debug/node/telemetryApp.ts` (tiến trình con gửi telemetry của debug adapter) và
  entry point tương ứng trong `build/next/index.ts`

Đã sửa:
- `code/node/cliProcessMain.ts`, `code/electron-utility/sharedProcess/sharedProcessMain.ts`,
  `server/node/serverServices.ts`, `workbench/services/telemetry/browser/telemetryService.ts`: bỏ chỗ tạo appender 1DS.
- `platform/telemetry/node/1dsAppender.ts`: **giữ lại dưới dạng lớp rỗng** `OneDataSystemAppender` (không import
  `@microsoft/1ds-*`, không có mạng) vì `platform/agentHost/node/agentHostTelemetryService.ts` và
  `agentHostMicrosoftTelemetry.ts` (vùng phiên Copilot/AI) vẫn import. Khi agentHost bị gỡ thì xoá nốt file này.
- `build/.webignore`: bỏ 4 dòng đưa bundle `ms.core.min.js` / `ms.post.min.js` vào bản web.
- `.eslint-allowed-bracket-notation-files`: bỏ dòng của file đã xoá.

Sau thay đổi, **không còn file nào trong `src/` import `@microsoft/1ds-core-js` hay `@microsoft/1ds-post-js`**.

Extension: thêm `noopTelemetryReporter.ts` (lớp rỗng, cùng tên phương thức) và đổi import từ
`@vscode/extension-telemetry` sang file này trong 6 extension được giữ lại:
git (5 file), merge-conflict (4), html-language-features (1), json-language-features (1),
markdown-language-features (1), typescript-language-features (3).
Không đụng `microsoft-authentication`, `github-authentication`, `github` vì phiên dịch vụ Microsoft đang gỡ cả ba.

## V2.4 Test
- `platform/telemetry/test/common/telemetryUtils.test.ts`: kỳ vọng `getTelemetryLevel` luôn `NONE`.
- `platform/telemetry/test/common/serverTelemetryService.test.ts`: level khởi đầu là `NONE`.
- `platform/telemetry/test/browser/telemetryService.test.ts`: 12 chỗ tạo service chuyển sang level cố định
  `USAGE` (không qua config) để các test làm sạch PII vẫn kiểm được lớp `TelemetryService`; test đọc level
  từ config viết lại thành "luôn NONE, không sự kiện nào được ghi".
- `platform/extensionManagement/test/common/extensionGalleryService.test.ts`: test header marketplace đổi thành
  khẳng định **không có** `X-Market-User-Id` / `VSCode-SessionId` (file thuộc vùng marketplace, chỉ sửa 1 test).
- `base/test/node/id.test.ts` không cần sửa (chỉ kiểm kiểu dữ liệu).
- Chưa chạy test (không build). `base/test/common/jsonParse.test.ts` có `enable-crash-reporter` chỉ là dữ liệu mẫu JSON.

## V2.5 Dependency — ĐỀ XUẤT, chưa sửa package.json (npm i đang chạy)
Có thể gỡ ngay sau khi npm i xong (không còn import nào trong mã):
| Gói | Nơi khai báo |
|---|---|
| `@microsoft/1ds-core-js`, `@microsoft/1ds-post-js` | `package.json`, `remote/package.json`, `remote/web/package.json` |
| `@vscode/extension-telemetry` | `extensions/{git,merge-conflict,html-language-features,json-language-features,markdown-language-features,typescript-language-features,media-preview,simple-browser}/package.json` |

Kèm theo: bỏ 2 dòng `@microsoft/1ds-*/**` trong `build/.webignore`, 4 dòng cho phép import trong `eslint.config.js`
(dòng ~1780, ~1814), và mock `'@vscode/extension-telemetry'` trong
`extensions/json-language-features/client/src/test/schemaRequestTestUtils.ts`.

Chưa gỡ được:
- `@vscode/deviceid`: `base/node/id.ts` không còn dùng; cần grep lại sau khi phiên Copilot xong (agentHost) rồi mới bỏ.
- `tas-client`, `vscode-tas-client`: thuộc experiments (phiên dịch vụ Microsoft).
- `@vscode/extension-telemetry` trong 3 extension đăng nhập: đi theo việc gỡ extension của phiên kia.

## V2.6 Rủi ro build vòng 2
- Stub reporter chỉ có `sendTelemetryEvent`, `sendTelemetryErrorEvent`, `dispose`. Đã grep: 6 extension chỉ gọi 3 phương thức này.
  `typescript-language-features` truyền reporter cho `vscode-tas-client` qua lớp bọc riêng nên không phụ thuộc kiểu của thư viện.
- Test `schemaRequestTestUtils.ts` của json mock module theo tên gói; import giờ là đường dẫn tương đối nên mock đó
  không còn tác dụng (stub thật vốn vô hại).
- `telemetry-config.json` / `extract-telemetry.ts` trong `build/azure-pipelines` (trích GDPR lúc CI của Microsoft) không sửa.
- Patch VSCodium `00-telemetry-disable.patch` và các patch khác chạm `sharedProcessMain.ts`, `serverServices.ts` có thể lệch hunk.

## V2.7 Type-check (sau khi npm i xong)
`node_modules/.bin/tsc -p src --noEmit`: **30 lỗi, không lỗi nào thuộc file telemetry hay file tôi đã sửa.**
- 29 lỗi trong `src/vs/workbench/contrib/chat/**` (import/biến không dùng; import tới `remoteTunnel` đã bị phiên khác gỡ).
- 1 lỗi trong `src/vs/platform/agentHost/node/tunnelAgentHostService.ts` (import `remoteTunnel`).
Cả hai vùng thuộc phiên Copilot/AI. Không có baseline trước khi sửa (không được stash), nên so sánh bằng cách lọc theo đường dẫn file.
Chưa type-check các extension (mỗi extension là một project riêng) và chưa chạy unit test.

## V2.8 Gỡ dependency (người dùng duyệt trực tiếp trong tab)
Chạy `npm uninstall --ignore-scripts --no-audit --no-fund` trong từng thư mục (không chạy `npm i` toàn dự án;
`--ignore-scripts` để root không chạy lại postinstall). Cả 11 lệnh exit 0, `package.json` và `package-lock.json` đã cập nhật:
- `@microsoft/1ds-core-js`, `@microsoft/1ds-post-js`: `package.json` gốc, `remote/`, `remote/web/`
- `@vscode/extension-telemetry`: extensions `git`, `merge-conflict`, `html-language-features`, `json-language-features`,
  `markdown-language-features`, `typescript-language-features`, `media-preview`, `simple-browser`

Dọn kèm: 4 dòng cho phép 1DS trong `eslint.config.js`, 2 dòng `@microsoft/1ds-*/**` trong `build/.webignore`,
mock `'@vscode/extension-telemetry'` trong `extensions/json-language-features/client/src/test/schemaRequestTestUtils.ts`.

Còn lại: `@vscode/extension-telemetry` trong `microsoft-authentication`, `github-authentication`, `github`
(nếu phiên dịch vụ MS chưa gỡ các extension này); `@vscode/deviceid`, `tas-client`, `vscode-tas-client` (phiên khác).

## V2.9 Type-check sau khi gỡ dependency
- `tsc -p src --noEmit`: **0 lỗi** (exit 0). 30 lỗi trước đó trong contrib/chat và agentHost đã được phiên Copilot/AI sửa.
- `tsc --noEmit` từng extension: git, merge-conflict, html-language-features/client, json-language-features/client,
  markdown-language-features, typescript-language-features, media-preview, simple-browser: **0 lỗi**.
- Chưa chạy unit test và chưa build.
