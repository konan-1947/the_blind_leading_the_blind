# Báo cáo gỡ telemetry trên UI và code chết đi kèm (2026-12-07)

Tiếp nối `telemetry.md`. Lõi telemetry đã tắt cứng từ trước (`getTelemetryLevel` = NONE, `supportsTelemetry` = false).
Vòng này gỡ phần còn hiện trên giao diện và code chết đi kèm. Giữ nguyên `ITelemetryService`, các lời gọi `publicLog*`,
`vscode.env.isTelemetryEnabled` và `TelemetryLogger` (extension host luôn nhận level NONE qua `mainThreadTelemetry.ts`).

Bản sao lưu các file đã sửa hoặc xoá nằm trong scratchpad của phiên (`.../scratchpad/bak/`). Không dùng git để thay đổi gì.

## 1. Mục "Telemetry" trong Settings — đã biến mất
| Setting | Chỗ đăng ký đã gỡ | Code đọc setting |
|---|---|---|
| `telemetry.telemetryLevel`, `telemetry.enableTelemetry`, `telemetry.feedback.enabled` | `platform/telemetry/common/telemetryService.ts` (cả khối `registerConfiguration` và `getTelemetryLevelSettingDescription`) | `getTelemetryLevel` đã trả NONE cứng; các listener `affectsConfiguration(...)` vô hại với key chưa đăng ký |
| `telemetry.enableCrashReporter` | `workbench/electron-browser/desktop.contribution.ts` | không còn ai đọc (xem mục 3) |
| `telemetry.performance.inputLatencySamplingProbability` | `contrib/performance/browser/performance.contribution.ts` | xoá luôn `inputLatencyContrib.ts` (contrib chỉ để gửi telemetry độ trễ gõ phím) |
| `telemetry.editStats.*` | đã bị phiên (a) gỡ cùng contrib editTelemetry | xoá thêm file chết `platform/telemetry/common/editArcTelemetry.ts` (không còn ai import) |

- `contrib/preferences/browser/settingsLayout.ts`: bỏ mục mục lục `application/telemetry`.
- `build/lib/policies/policyData.jsonc`: bỏ policy `TelemetryLevel`, `EnableFeedback` và category `Telemetry`.
  (`PolicyCategory.Telemetry` trong `base/common/policy.ts` vẫn còn; file đó đang được phiên khác sửa nên không đụng.)

### `telemetry.feedback.enabled` → Issue Reporter tắt cứng (người dùng chọn)
- `contrib/issue/common/issue.contribution.ts`: thêm `isFeedbackEnabled()` luôn trả `false`, thay cho việc đọc setting.
  Lệnh `workbench.action.openIssueReporter` chỉ hiện "Feedback is disabled.".
- `contrib/issue/electron-browser/issue.contribution.ts`: dùng cùng hàm, nên "Report Performance Issue" và quick access issue không đăng ký.
- `contrib/relauncher/browser/relauncher.contribution.ts`: bỏ theo dõi `telemetry.feedback.enabled`.

## 2. Notice, opt-out và lệnh
- `contrib/welcomeGettingStarted/browser/gettingStarted.ts`: bỏ footer "{0} collects usage data. Read our privacy statement and learn how to opt out"
  (`buildTelemetryFooter` cùng 2 chỗ gọi). Ở trang chính, nhánh cũ hiện notice **không kiểm tra telemetry level** nếu
  `product.openToWelcomeMainPage` được bật. Bỏ inject `IMarkdownRendererService` vì không còn dùng.
- `gettingStartedInput.ts`: bỏ option/thuộc tính `showTelemetryNotice`.
- `startupPage.ts`: bỏ khối opt-out lần đầu chạy (`workbench.telemetryOptOutShown`) và tham số `showTelemetryNotice`.
- `base/common/product.ts`: bỏ `showTelemetryOptOut`.
- `contrib/preferences/browser/preferences.contribution.ts`: bỏ lệnh `settings.filterByTelemetry` ("Telemetry Settings"), vì nơi gọi duy nhất là footer trên.
  **Giữ** gợi ý tìm kiếm `@tag:telemetry` trong Settings, vì extension bên thứ ba vẫn gắn tag này cho setting telemetry riêng của chúng.
- `contrib/telemetry/browser/telemetry.contribution.ts`: bỏ lệnh "Developer: Show Telemetry" và `handleTelemetryOutputVisibility`
  (vốn đã chết sau `supportsTelemetry` = false), bỏ inject `ILoggerService`, `IOutputService`, `IProductService`.
- Link privacy: `product.json` không có `privacyStatementUrl` nên "Privacy Statement" trong Help đã tự ẩn, không sửa.

## 3. Crash reporter
- `src/mainImpl.ts`: xoá nhánh `else` đọc `product.appCenter`, ghép `submitURL` AppCenter và thêm `--crash-reporter-id` vào argv
  (nhánh này đã chết vì `configureCrashReporter` chỉ chạy khi có `--crash-reporter-directory`). Crash reporter chỉ còn lưu dump cục bộ,
  `submitURL: ''`, `uploadToServer: false`.
- `code/electron-main/app.ts`: xoá `updateCrashReporterEnablement`, nên không còn ghi `enable-crash-reporter` và UUID `crash-reporter-id` vào `argv.json`.
  Bỏ các import không còn dùng (`VSBuffer`, `parse`, `generateUuid`, `getTelemetryLevel`).
- `workbench/electron-browser/window.ts`: bỏ listener `vscode:showArgvParseWarning`, vì nơi gửi duy nhất là hàm vừa xoá.
- `base/common/product.ts`: bỏ `appCenter` và `IAppCenterConfiguration`.

## 4. Code chết khác
- `contrib/update/browser/releaseNotesEditor.ts`: xoá `addGAParameters` (`utm_*`), link mở thẳng; bỏ inject `IEnvironmentService` và import telemetry.
- `src/vs/base/node/macAddress.ts`: đã xoá; bỏ test `getMac` trong `base/test/node/id.test.ts`.

## 5. Kiểm chứng
- `npx tsc -p src --noEmit`: **0 lỗi**.
  Baseline trước khi sửa có 8 lỗi ở `contrib/preferences/test/browser/settingsTree*.test.ts` (AgentSandbox, do phiên khác). Các lỗi này đã hết khi chạy lại.
  Hai lỗi do vòng này gây ra lúc giữa chừng (import `TELEMETRY_SETTING_ID` thừa, `markdownRendererService` thừa) đã sửa.
- `npx eslint` trên 18 file đã sửa: sạch.
- Chưa chạy unit test và chưa build hay chạy app.

## 6. Còn lại, cố ý không làm
- Schema `argv.json` (`desktop.contribution.ts`) vẫn có `enable-crash-reporter` và `crash-reporter-id`. Schema dùng `additionalProperties: false`,
  nên nếu bỏ thì `argv.json` cũ của người dùng sẽ báo cảnh báo. Hai key này không còn tác dụng.
- Cờ CLI `--crash-reporter-id` (`platform/environment/node/argv.ts`, `environmentService.crashReporterId`) và `--telemetry`
  (in danh mục sự kiện, chạy cục bộ), `--telemetry-level`/`--disable-telemetry` của server: giữ để không gãy CLI và Rust CLI.
- Hằng số `TELEMETRY_SETTING_ID`, `TELEMETRY_OLD_SETTING_ID`, `TELEMETRY_CRASH_REPORTER_SETTING_ID`, `TELEMETRY_SECTION_ID` và enum
  `TelemetryConfiguration` trong `telemetry.ts`: giữ vì logic gốc của `getTelemetryLevel` (đã tắt cứng) và vài listener vẫn tham chiếu.
- Tag `telemetry` cho setting của extension (`api/common/configurationExtensionPoint.ts`): API cho extension, giữ.
- Output channel "Telemetry" và "Extension Telemetry" (`telemetryLogAppender`, `extHostTelemetry`): không tạo ra vì service là Null và level NONE.
- Các chuỗi mô tả còn chữ "telemetry": tooltip metered connection, `editor.experimental.treeSitterTelemetry`, `search.experimental.useIgnoreFilesInFindFiles`.
- `build/lib/test/policyConversion.test.ts` dùng fixture riêng có `TelemetryLevel`; đây là test cho bộ chuyển đổi, không phải dữ liệu thật, nên không sửa.
- Toàn bộ code Issue Reporter vẫn còn, chỉ bị tắt. Nếu muốn gỡ hẳn thì đó là một việc riêng.
