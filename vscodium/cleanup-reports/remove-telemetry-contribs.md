# Gỡ các contribution chỉ dùng cho telemetry

Bối cảnh: telemetry đã tắt hẳn (getTelemetryLevel luôn NONE, xem `telemetry.md`, `telemetry-ui.md`).
Các contribution dưới đây chỉ thu thập dữ liệu rồi gọi `publicLog*`, nên chỉ tốn công chạy vô ích.
`ITelemetryService` và các lời gọi `publicLog` rải rác trong code vẫn được giữ.

Bản sao lưu mọi file/thư mục đã xoá hoặc sửa: `/tmp/claude-1000/s/508933851774/scratchpad/backup/` (scratchpad của phiên, có thể bị dọn).
Không dùng git để thay đổi gì; xem bản gốc bằng `git show HEAD:<path>`.

## 1. `src/vs/workbench/contrib/telemetry` (đã xoá)
- `TelemetryContribution` (workspaceLoad, ErrorTelemetry phía renderer, telemetry khi resolve/save file settings) và `ConfigurationTelemetryContribution`.
- Kèm test `test/browser/telemetry.contribution.test.ts`.
- Bỏ import trong `workbench.common.main.ts`, mục trong `build/lib/i18n.resources.json`, dòng trong `.eslint-allowed-bracket-notation-files`.

## 2. `src/vs/workbench/contrib/tags` (đã xoá)
- `WorkspaceTags` (quét workspace, remotes, Azure/Java, Windows edition → telemetry), `IWorkspaceTagsService` (bản native + NoOp), test.
- Bỏ import trong `workbench.desktop.main.ts` (2 dòng) và `workbench.web.main.ts` (1 dòng), mục trong i18n.resources.json.
- Người dùng khác của `IWorkspaceTagsService`:
  - `contrib/userDataProfile/browser/userDataProfile.ts`: chỉ dùng `getTelemetryWorkspaceId` cho event telemetry `workspaceProfileInfo`. Đã bỏ event đó cùng phụ thuộc `IWorkspaceTagsService` và `IWorkspaceContextService` (không còn dùng). Event `profiles:count` vẫn giữ.
  - `contrib/extensions/test/electron-browser/extensionRecommendationsService.test.ts`: chỉ stub `NoOpWorkspaceTagsService`; đã bỏ stub và import. Extension recommendations không dùng service này trong code sản phẩm.

## 3. `src/vs/workbench/contrib/bracketPairColorizer2Telemetry` (đã xoá)
- Bỏ import trong `workbench.common.main.ts`, mục trong i18n.resources.json.

## 4. `vscode-tas-client` trong `extensions/typescript-language-features`
- Xoá `src/experimentationService.ts` (A/B testing qua TAS).
- Xoá `src/ui/suggestNativePreview.ts`: lời nhắc cài TypeScript 7 chỉ hiện khi experiment `suggestTS7IfNoPlugins` bật. Experiments đã tắt nên nó không bao giờ hiện; đây là code chết.
- Xoá `src/utils/packageInfo.ts`: chỉ dùng để lấy id/version cho TAS.
- `src/experimentTelemetryReporter.ts`: bỏ `import * as tas`, interface không còn kế thừa `tas.IExperimentationTelemetry`; bỏ `setSharedProperty`/`postEvent` (chỉ TAS gọi). Giữ `postEventObj`/`dispose` vì telemetry của TS server (`logging/telemetry.ts`) vẫn gọi qua noop reporter.
- `src/extension.ts`: reporter tạo không điều kiện; bỏ `ExperimentationService`, `suggestNativePreview`, `getPackageInfo`.
- `package.json`: bỏ dependency `vscode-tas-client`; chạy `npm install` trong thư mục extension, lockfile giảm 17 dòng (gỡ `vscode-tas-client` và `tas-client`).
- Không extension nào khác dùng tas-client. Vẫn còn file build cũ `extensions/typescript-language-features/out/experimentationService.js` (thư mục out, bị gitignore, sẽ được ghi đè khi build lại).

## 5. Rà thêm
Đã gỡ:
- `src/vs/workbench/contrib/terminalContrib/telemetry` (TerminalTelemetryContribution, TerminalProfileConfigurationTelemetry và test): chỉ gửi `terminal/createInstance`, `terminal/shellTypeChanged`, `terminal/profileSetting*`. Bỏ import trong `contrib/terminal/terminal.all.ts`.
- `WorkspaceTrustTelemetryContribution` trong `contrib/workspace/browser/workspace.contribution.ts` (class + đăng ký; bỏ import `ITelemetryService` và `dirname/resolve` không còn dùng).
- `src/vs/platform/gpu/electron-main/gpuProcessTelemetry.ts` (`GPUProcessTelemetry`, chỉ trên macOS) và khối khởi tạo trong `src/vs/code/electron-main/app.ts`.
- Khối "Power telemetry" (`power.suspend`/`power.resume`) trong `app.ts#afterWindowOpen`; bỏ import `powerMonitor`, `IGPULogMessage` không còn dùng.

Đã xem nhưng GIỮ:
- `contrib/performance`: có lệnh dev (Startup Performance, Print Service Cycles…), `--prof-append-timers`, startup profiler. Không chỉ là telemetry.
- `ErrorTelemetry` phía electron-main (`platform/telemetry/electron-main/errorTelemetry.ts`): còn cài handler lỗi chưa bắt để ghi log và chặn dialog lỗi của Electron, nên có chức năng thật.
- `RemoteTelemetryEnablementUpdater` (contrib/remote): đẩy mức telemetry (NONE) sang remote server, nên có ích cho quyền riêng tư.
- `notificationTelemetry` (platform + workbench/common): đan vào API thông báo và progress ở hàng chục file, thuộc nhóm "publicLog rải rác".
- Telemetry network process trong `app.ts`: còn ghi log `[network process]` có ích.
- `logOSProxyConfigTelemetry` trong `app.ts`: đã bị chặn bởi `telemetryLevel < USAGE → return`, không tốn gì lúc chạy. Có thể gỡ sau nếu muốn dọn `app.ts`.
- `customEndpointTelemetryService`, `debugTelemetry`, `mergeEditor/telemetry.ts`, `terminalSuggestTelemetry`, `inlineCompletions/telemetry.ts`: là helper nằm trong tính năng, không phải contribution độc lập.

Còn lại (code chết, chưa gỡ):
- `src/vs/platform/telemetry/browser/errorTelemetry.ts`: sau khi gỡ TelemetryContribution, chỉ còn test `platform/telemetry/test/browser/telemetryService.test.ts` dùng. Gỡ nó cần sửa nhiều test nên để lại.

## Kiểm chứng
- `npx tsc -p src --noEmit`: 0 lỗi (chạy sau từng mục và lần cuối).
- `npx tsc -p extensions/typescript-language-features/tsconfig.json --noEmit` và `tsconfig.browser.json`: 0 lỗi.
- Không có lỗi nào do phiên A/C gây ra trong các lần chạy.
