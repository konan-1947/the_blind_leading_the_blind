# Gỡ code chết còn sót (remove-dead-code)

Ngày: 2026-12-08. Fork VS Code 1.143.1, chỉ build desktop.
Chạy song song với phiên B (telemetry contrib, tags, bracketPairColorizer2Telemetry, vscode-tas-client) và phiên C (webviewContentExternalBaseUrlTemplate, emergencyAlert, component-explorer/vscode-perf). Không đụng phần của họ.

Bản sao lưu mọi file đã xoá hoặc sửa (chụp ngay trước khi sửa): `/tmp/claude-1000/s/405185717136/scratchpad/backup/` (scratchpad có thể bị dọn; bản gốc vẫn xem được bằng `git show HEAD:<path>`).

## Kết quả kiểm chứng

- `npx tsc -p src --noEmit`: **0 lỗi** sau mỗi mục và ở lần chạy cuối.
- tsc cho các extension đã sửa (git, merge-conflict node+browser, markdown-language-features node+browser, typescript-language-features node+browser, html-language-features/client, json-language-features/client): **0 lỗi**.
- `eslint` trên các file chính đã sửa hoặc tạo mới: sạch.
- Chưa chạy `npm run compile` và unit test (test settingsMerge đã chuyển chỗ, chưa chạy).

## 1. `platform/telemetry/node/1dsAppender.ts`

- Đã xoá. Không còn ai import `OneDataSystemAppender`.
- Bỏ dòng `src/vs/platform/telemetry/test/browser/1dsAppender.test.ts` (file không còn tồn tại) khỏi `.eslint-allowed-bracket-notation-files`.

## 2. Các trường chat/MCP trong `product.ts`

`src/vs/base/common/product.ts`: bỏ `IChatSessionRecommendation`, `IDefaultChatAgent`, `mcpGallery`, `connectorRecommendations` (gợi ý MCP connector, không còn ai đọc), `trustedMcpAuthAccess`, `defaultChatAgent`, `chatParticipantRegistry`, `chatSessionRecommendations`. Toàn bộ trường `chat*`/`mcpRegistryDataUrl`/`mcpConnectorsUrl` mất theo `IDefaultChatAgent`.

`defaultChatAgent` không có trong product.json nên "completions enabled" luôn là false. Đã đơn giản hoá theo:

- Xoá `src/vs/editor/common/services/completionsEnablement.ts`.
- `editorWorkerService.ts`: bỏ nhánh `offWithInlineSuggestions && isCompletionsEnabled…`, vốn không bao giờ đúng. Bỏ luôn tham số `languageFeaturesService` không còn dùng của `WordBasedCompletionItemProvider`. Hành vi giữ nguyên: `offWithInlineSuggestions` vẫn chạy như trước, tức là không tắt word-based suggestions.
- `inlineCompletionsSource.ts`: bỏ tham số `completionsEnablementSetting`. Bỏ `_sendInlineCompletionsRequestTelemetry`, vốn luôn return sớm, cùng `RequestResponseData`, `DataChannelForwardingTelemetryService`, `_sendRequestData` và `IContextKeyService`.
- `inlineCompletionsModel.ts`: không truyền `product.defaultChatAgent…` nữa và bỏ import `product`.
- `editorOptions.ts`: bỏ tuỳ chọn ẩn `editor.inlineSuggest.experimental.emptyResponseInformation`, chỉ phục vụ telemetry ở trên.
- `inlineCompletions.test.ts`: bỏ test "Emits empty response telemetry…" và các import thừa.

product.json gốc không có khoá nào trong nhóm này. vscodium/product.json: xem mục 4.

## 3. `"aiKey": ""` trong package.json của extension

Bỏ khỏi 10 file: html-language-features, mermaid-markdown-features, merge-conflict, typescript-language-features, markdown-language-features, media-preview, git, json-language-features, simple-browser, markdown-math.

Code đọc `aiKey` đã sửa cho khớp:

- `noopTelemetryReporter.ts` ở git, markdown, merge-conflict, typescript, html/client, json/client: bỏ `constructor(_key?)`.
- git `main.ts`: thôi `require('../package.json')` để lấy aiKey.
- merge-conflict `services.ts`, html/json `*ClientMain.ts`: bỏ `aiKey` khỏi `IPackageInfo` và khỏi lệnh gọi.
- typescript `utils/packageInfo.ts`, `extension.ts`, `extension.browser.ts`. Bản browser không cần `getPackageInfo` nữa, giờ tạo reporter trực tiếp.
- markdown `telemetryReporter.ts`.

`aiKey` của **debugger contribution** (`debugger.ts`, `ITelemetryEndpoint`, `ICustomEndpointTelemetryService`) là telemetry endpoint của debug adapter, không phải khoá trong package.json. Chưa đụng, xem phần "Còn lại".

## 4. `vscodium/product.json`

- `extensionEnabledApiProposals`:
  - Bỏ mọi proposal không còn trong `extensionsApiProposals.ts`, gồm `codeActionAI`, `aiTextSearchProvider`, `agentsWindowActivation`, `agentsWindowConfiguration`, `agentSessionsWorkspace`, `chat*`, `languageModel*`, `mcp*`, `speech`, `interactive`, `embeddings`, `browser`, `editSessionIdentityProvider`, `shareProvider`, `remoteCodingAgents`, `mappedEditsProvider`…
  - Bỏ hẳn mục của các extension Copilot/AI: `GitHub.copilot`, `GitHub.copilot-nightly`, `GitHub.copilot-chat`, `ms-azuretools.vscode-azure-github-copilot`, `ms-vscode.vscode-copilot-vision`, `ms-vscode.vscode-chat-customizations-evaluations`.
  - Mục nào chỉ còn mảng rỗng sau khi lọc thì bỏ: speech, dotnet-modernize, teams, autodev, java migrate/upgrade, foundry-local-chat, windows-mcp, openai.chatgpt, eng-codereview.
  - `dbaeumer.vscode-eslint: []` vốn rỗng từ trước nên giữ nguyên.
- `extensionsEnabledWithApiProposalVersion`: bỏ `GitHub.copilot-chat` và `ms-vscode.vscode-commander` (extension chat của Copilot).
- `extensionSyncedKeys`: bỏ (Settings Sync, mục 5).
- Định dạng giữ nguyên (2 dấu cách, JSON.stringify round-trip đã kiểm tra trùng khớp).
- Giữ lại các extension Azure ML/AI Foundry (`ms-toolsai.vscode-ai`, …) vì chúng chỉ dùng `authenticationChallenges`/`resolvers`, không liên quan chat.

## 5. Phần còn lại của Settings Sync

Xoá `src/vs/platform/userDataSync/` (gồm content.ts, settingsMerge.ts, userDataSync.ts và test) cùng `src/vs/workbench/services/userDataSync/` (userDataSyncUtil.ts). Phần thực sự cần được chuyển đi:

- **settingsMerge** (dùng cho import/export profile): chuyển về `src/vs/workbench/services/userDataProfile/common/settingsMerge.ts`. Hàm `edit` của content.ts được gộp vào thành `editProperty` (private). Test chuyển về `src/vs/workbench/services/userDataProfile/test/common/settingsMerge.test.ts`.
- **IUserDataSyncUtilService.resolveFormattingOptions**: bỏ service. Logic được đưa thành method private trong `SettingsResource` (`userDataProfile/browser/settingsResource.ts`).
- `workbench.common.main.ts`: bỏ import `userDataSyncUtil.js`.
- `eslint.config.js`: đổi đường dẫn settingsMerge trong danh sách cho phép `any`. Bỏ các mục `platform/userDataSync/*` đã chết. `.eslint-allowed-bracket-notation-files`: bỏ 2 mục userDataSync.

Các mẩu sync khác đã gỡ:

- **environment**: bỏ `userDataSyncHome` và `sync` khỏi `IEnvironmentService`, `AbstractNativeEnvironmentService`, `BrowserWorkbenchEnvironmentService` và standalone editor. Bỏ cờ CLI `--sync` (`argv.ts` ở common và node). `BrowserWorkbenchEnvironmentService` bỏ tham số `workspaceId`, vốn chỉ dùng cho thư mục sync. Đã sửa `web.main.ts` và 3 file test gọi constructor.
- **extensionStorage**: bỏ `setKeysForSync`/`getKeysForSync`/`onDidChangeExtensionStorageToSync`, phần theo dõi `extensionKeys/*`, `removeOutdatedExtensionVersions` và 2 chỗ gọi (`ExtensionStorageCleaner` trong extensions.contribution, `sharedProcess/contrib/extensions.ts`). Đã bỏ RPC `$registerExtensionStorageKeysToSync` (`extHost.protocol`, `extHostStorage`, `mainThreadStorage`).
  - API ổn định `globalState.setKeysForSync` trong vscode.d.ts **vẫn giữ** để extension không gãy, nhưng giờ là no-op (`extHostMemento.ts`).
- **product.ts**: bỏ `ConfigurationSyncStore`, `'configurationSync.store'`, `'editSessions.store'`, `extensionSyncedKeys`.
- **Cấu hình**: bỏ `ignoreSync`/`disallowSyncIgnore` khỏi `IConfigurationPropertySchema`, `ISetting`, `preferencesModels`, `IConfigurationPropertyInformation`, schema `contributes.configuration` cho extension, `window.zoomLevel` (desktop.contribution) và mock `updateSyncIgnored` trong settingsTree.test.
- **extensionManagement**: bỏ `ExtensionInstallSource.SETTINGS_SYNC`. Hai nhánh bỏ qua kiểm tra workspace trust khi cài từ sync giờ luôn kiểm tra. Localization: bỏ tham số `fromSettingsSync` và đọc `context.extensionsSync`.
- **web/server**: bỏ `ISettingsSyncOptions`/`settingsSyncOptions` (`web.api.ts`, `code/browser/workbench/workbench.ts`, `webClientServer.ts`) và cờ server `--enable-sync`.

## 6. Issue Reporter

- Xoá toàn bộ `src/vs/workbench/contrib/issue/` (browser, common, electron-browser, test, media).
  - Gồm: lệnh `workbench.action.openIssueReporter` và `vscode.openIssueReporter`, mục "Report Issue" ở Command Palette và menu Help, cấu hình `issueReporter.*`, quick access, upload GitHub, screenshot/recording.
  - Gồm cả **"Help: Troubleshoot Issue"** (issueTroubleshoot.ts), vì nó nằm trong module này và kết thúc bằng việc mở issue reporter. Extension Bisect (`Help: Start Extension Bisect`) vẫn còn.
- `workbench.desktop.main.ts` và `workbench.web.main.ts`: bỏ import (chỉ sửa đúng hunk "// Issues").
- `build/lib/i18n.resources.json`: bỏ `vs/workbench/contrib/issue`. `eslint.config.js`: bỏ 2 mục issue.
- Xoá `contrib/extensions/common/reportExtensionIssueAction.ts`. Bỏ `_createReportExtensionIssueAction` ở abstract, browser và electron runtime extensions editor. Bỏ nút "Report Issue" trong hộp thoại lỗi xác minh chữ ký (`extensionsActions.ts`).
- `remote.ts`: bỏ `IssueReporterItem`. Mục "Report Issue" trong Remote Help giờ chỉ hiện với extension khai báo URL/lệnh `reportIssue`, và mở bằng opener như mục "Review Issues".
- `extensionBisect.ts`: hộp thoại kết thúc bỏ nút "Report Issue & Continue". Chỉ còn "Continue" và checkbox giữ extension bị tắt.
- Notebook `executionStatusBarItemController.ts`: tooltip thời gian render bỏ link `command:workbench.action.openIssueReporter` và chú thích "file an issue". Tooltip không còn `isTrusted`.
- `MenuId.IssueReporter` và menu extension point `issue/reporter`: đã bỏ.
- Activation event snippet `onIssueReporterOpened`: đã bỏ.
- `settingsLayout.ts`: bỏ nhóm "Issue Reporter".
- `reportIssueUrl`:
  - Bỏ khỏi `product.ts`, product mặc định cho dev (`platform/product/common/product.ts`) và `product.json`.
  - Menubar electron-main bỏ fallback handler.
  - Startup profiler (`--prof-startup`) bỏ luồng "Create Issue" (mở GitHub new issue và copy clipboard). Hộp thoại giờ là "Reveal Files and Restart" / "Restart".
- Đã grep `extensions/`: không extension built-in nào gọi `openIssueReporter`. Nút "Report Issue" của TypeScript extension chỉ mở URL ngoài.
- Không có proposal `issueReporter` trong src/vscode-dts, và không còn phần issue nào ở `platform/` hay `code/`.

## Còn lại / chưa làm (ngoài phạm vi hoặc cần quyết định)

- **Telemetry endpoint của debugger**: `aiKey` trong debuggers contribution, `ICustomEndpointTelemetryService`, `customEndpointTelemetryService.ts`, và `getCustomTelemetryEndpoint` trong `debugSession.ts`. Thuộc mảng telemetry, chưa đụng.
- **`DataChannelForwardingTelemetryService` + `editor/contrib/inlineCompletions/browser/telemetry.ts`**: vẫn được `mainThreadLanguageFeatures.ts` dùng (telemetry end-of-life của inline completion). Thuộc mảng telemetry.
- **`isMachineScoped` / `--do-not-sync` / tuỳ chọn `donotSync`** của `workbench.extensions.installExtension`: khái niệm "không sync extension" vẫn rải ở khoảng 20 file (metadata extension đã lưu). Chưa gỡ vì đụng nhiều chỗ và metadata đã lưu trên đĩa. Cần người dùng quyết định.
- Comment/chuỗi còn nhắc Settings Sync:
  - `themes.contribution.ts`, `localeService.ts` (comment về isMachineScoped)
  - `code/browser/workbench/workbench.ts` ("Settings Sync Entry", lưu `loginAccount` cho web)
  - tooltip metered connection (nhắc "Settings Sync, inline completions, telemetry")
  - mô tả tuỳ chọn `donotSync`
- `build/vite/workbench-vite.html`, `build/rspack/workbench-rspack.html`: harness dev web còn chứa `configurationSync.store`, `editSessions.store` và tên Copilot. Chỉ là bản web, không đụng.
- `aiGeneratedWorkspaceTrust` (product.ts, workspace.contribution.ts): liên quan AI nhưng không nằm trong danh sách được giao, nên giữ.
- Mẩu chat còn sót ngoài phạm vi:
  - id lệnh `workbench.action.terminal.chat.*` trong `terminal.ts` (danh sách commandsToSkipShell)
  - snippet activation `onChatParticipant` trong `extensionsRegistry.ts`
- Mục `SlowExtensionAction` ("Performance Issue", tìm/tạo issue trên repo GitHub của extension qua api.github.com) là tính năng riêng, không phải issue reporter, nên giữ.
- Chưa chạy `npm run compile` và unit test.

## Lỗi do phiên khác gây ra

Không gặp. Mọi lần chạy tsc đều chỉ ra lỗi do chính thay đổi của phiên này, và đã sửa hết.
