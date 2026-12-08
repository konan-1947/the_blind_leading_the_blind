# Báo cáo gỡ phần AI/Copilot còn sót

Phạm vi: gỡ phần AI/Copilot còn lại trong `src/` và `extensions/` sau khi chat/lm/browser đã được gỡ. Đợt này không thêm shim tương thích.

Ràng buộc đã giữ:
- Xoá bằng `mv`/`rm` thường. Mọi file bị xoá đều có bản sao trong `/tmp/claude-1000/s/614833529860/scratchpad/bak/`, gồm các thư mục con `platform/`, `services/`, `contrib/`, `files/`, `forkA/`, `forkB/`, `forkC/`, `sweep/`.
- Git chỉ dùng để đọc. Không chạy `npm install`, không đụng `node_modules`.
- Với file dùng chung, chỉ sửa đúng hunk của mình và đọc lại file ngay trước khi sửa.

Việc được chia làm 4 phần: phần chính do tab này làm, cộng 3 fork chạy song song (A: AI search, B: Sessions window, C: GitHub).

## Quyết định của người dùng

- `platform/github`: **gỡ hết**. Issue reporter mất tính năng tìm issue trùng trên GitHub.
- `IDefaultAccountService` / defaultAccount: **gỡ hết**, không để stub. Account policy (Sync Account Policy, account gate) và hệ thống managed settings cũng bị gỡ theo, vì chúng chỉ phục vụ quản trị Copilot/agent.

## Kết quả kiểm chứng

- `npx tsc -p src --noEmit`: **1 lỗi**, không thuộc đợt này: `desktop.contribution.ts(24,10)` — import `TELEMETRY_SETTING_ID` không còn dùng. File này do phiên telemetry (a) đang sửa nên tôi để nguyên. Mọi phần của đợt này đều sạch lỗi.
  - Giữa chừng có lúc xuất hiện lỗi tạm ở `code/electron-main/app.ts` và `contrib/performance/performance.contribution.ts`. Đó là do phiên telemetry đang sửa dở; ở lần chạy cuối các lỗi này đã hết.
- `tsc` cho `extensions/typescript-language-features` và `extensions/terminal-suggest`: 0 lỗi.
- `ExtHostContext`: cả 62 định danh đều được `rpcProtocol.set`. `MainContext`: cả 66 định danh đều được đăng ký qua `@extHostNamedCustomer` hoặc `context.set` (nhóm webview đăng ký trong `mainThreadWebviewManager.ts`). Vì vậy `assertRegistered` sẽ không báo thiếu.
- `npm run compile`: xem mục cuối.
- **Chưa** chạy unit test, chưa chạy thử ứng dụng.

## Đã gỡ

### Thư mục, file
- `platform/customizationMarketplace`, `platform/otel` (cả hai không còn ai dùng).
- `contrib/surveys`, cùng `product.npsSurveyUrl` / `surveys` / `ISurveyData`.
- `services/assignment`, `platform/assignment` (TAS/ExP), `platform/telemetry/common/assignmentContext.ts`.
- `services/inlineCompletions` (inlineCompletionsUnification).
- `renameSymbolProcessor.ts` và test của nó, 2 file `renameSymbolTrackerService.ts` (editor và workbench). Đây là phần NES `github.copilot.nes.*`.
- Proposal `vscode.proposed.codeActionAI.d.ts`.
- 12 file âm thanh chat: `requestSent`, `responseReceived1-4`, `voiceRecordingStarted/Stopped`, `chatEditModifiedFile`, `editsKept`, `editsUndone`, `chatUserActionRequired`, `confetti`.
- defaultAccount và managed settings:
  - `platform/defaultAccount`, `base/common/defaultAccount.ts`, `workbench/services/accounts`;
  - `workbench/services/policies` (accountPolicyService, managedSettingsUpdate, accountPolicyGate, policyTelemetry, cùng test);
  - `platform/policy/common/{managedSettings, nativeManagedSettingsIpc, fileManagedSettingsIpc, managedSettingsFreshness}.ts` và test;
  - `services/configuration/common/managedSettingsPresentation.ts` và test.
- Extension:
  - `extensions/typescript-language-features/src/languageFeatures/util/copilot.ts`. Phần còn dùng là `CompositeCommand`, chuyển sang `util/compositeCommand.ts`.
  - `extensions/terminal-suggest/src/completions/copilot.ts`.
- Quét chuỗi `copilot`:
  - `platform/endpoint/` (`licenseAgreement.ts`, không còn ai dùng);
  - `platform/dialogs/test/electron-browser/dialog.test.ts` (chỉ test dòng phiên bản `@github/copilot` trong hộp About, phần mã này đã bị gỡ);
  - `api/test/browser/mainThreadTelemetry.test.ts` (test CAPI).

### Sửa mã
- `workbench.common/desktop/web.main.ts`: bỏ import các contribution đã gỡ.
- Accessibility:
  - Bỏ verbosity Survey/Chat/CustomizationMigrations/McpServerConfiguration/CustomizationDiscovery/InlineChat/TerminalChatOutput.
  - Bỏ setting và signal chat, confetti, voice, edits, chatUserActionRequired.
  - Bỏ `openChatEditedFiles`, `verboseChatProgressUpdates`, `ShowChatCheckmarks`, và `AccessibleViewProviderId.Survey`.
  - Giữ `TerminalInlineChat` vì terminal initial hint còn dùng.
- Experiments (ExP):
  - `ConfigurationDefaultOverridesContribution` không còn experiment.
  - Bỏ experiment khỏi issueService (browser và electron) và `issueReporterEditorPane`.
  - Bỏ override TAS trong `gettingStartedService`.
  - Bỏ `DefaultAccountUpdateContribution` khỏi update.
- `settingsTree.ts`: bỏ `multiGroupTocSettings`. `settingsTreeModels.ts` / `settingsEditor2.ts`: bỏ `IManagedSettingsPresentationService`, `policyValue = inspected.policyValue`.
- Inline completions:
  - Bỏ API unification khỏi `inlineCompletionsAdditions.d.ts`, `extHost.protocol.ts`, `extHostLanguageFeatures`, `extHost.api.impl` và `mainThreadLanguageFeatures`.
  - `inlineCompletionsSource` không còn rename processor; `commandIds` bỏ `renameSymbolCommandId`.
  - `inlineCompletionsModel` bỏ default account / sku, dùng `sku: undefined`.
- codeActionAI:
  - Bỏ `isAI` khỏi `languages.ts`, `monaco.d.ts`, protocol và extHost.
  - Bỏ `hasAIFix` / `allAIFixes` khỏi actionWidget, codeAction, codeActionModel và quickFixAddon.
  - Lightbulb không còn icon AI và không còn autorun AI.
  - Bỏ mục khỏi `extensionsApiProposals.ts`, cùng `enabledApiProposals` và tsconfig của TS extension.
- Policy:
  - `base/common/policy.ts`: bỏ `ManagedSettingValue`/`ManagedSettingsData`, và bỏ `IPolicy.value`/`managedSettings`/`restrictedValue`.
  - `platform/policy/common/policy.ts`: `PolicyValueSource` chỉ còn `Device`; `PolicyDefinition = { type }`.
  - `configurationRegistry.ts`: bỏ `managedSettingsPresentation`.
  - electron-main: bỏ dịch vụ và kênh managed-settings.
  - `desktop.main.ts`: dùng `PolicyChannelClient` hoặc `NullPolicyService`. `web.main.ts`: dùng `NullPolicyService`.
  - `developerActions.ts`: Policy Diagnostics chỉ còn System info, Policy-Controlled Settings và Authentication; bỏ hẳn lệnh Sync Account Policy.
- Extension gallery / enablement:
  - Bỏ `GitHubGalleryAccountProvider`.
  - Bỏ extension unification (`EnablementState.DisabledByUnification`, `EXTENSION_UNIFICATION_SETTING`, `EXTENSION_UNIFICATION_EXTENSION_IDS`).
  - Bỏ mọi nhánh `productService.defaultChatAgent` trong `extensionsActions.ts` (4 chỗ), `extensionsWorkbenchService.ts`, `abstractExtensionManagementService.ts` và `extensionGalleryService.ts`. Trong `extensionGalleryService.ts`, các nhánh này gồm việc đẩy Copilot xuống cuối kết quả và tự đánh dấu deprecated "GitHub Copilot Chat".
- Relauncher: bỏ `chat.extensionUnification.enabled` và `chat.agentSessions.migrateLegacyCopilotCli`.
- `product.ts`: bỏ `agentSdks` / `IAgentSdkProductConfig` và `copilotVersions`. `network.ts`: bỏ scheme `copilotPr`.
- `mainThreadTelemetry.ts`: bỏ lệnh `_telemetry.setCapiAssignmentContext` (Copilot đẩy CAPI flight vào telemetry). `extHostCommands.ts`: bỏ ngoại lệ `code.copilot.logStructured`.
- Test: dọn mock defaultAccount/managedSettings/accountPolicy trong `workbenchTestServices.ts`, `componentFixtures/fixtureUtils.ts`, các test editor, extension gallery/enablement và configuration. Trong preferences, bỏ các test managed-sandbox: suite "SettingsTree managed sandbox", các test managed trong `settingsTree.test.ts` và `settingsEditor2.test.ts`. Giữ lại test `policyValueDescription` tổng quát.
- `build/lib/i18n.resources.json`: chỉ xoá đúng các mục `vs/workbench/contrib/surveys`, `contrib/github`, `services/github`, `services/assignment`, `services/policies` và `services/accounts`.
- `src/tsconfig.monaco.json`: bỏ dòng `vs/platform/assignment/*`.

### Fork A — AI text search
- Gỡ proposal `aiTextSearchProvider`, thư mục AISearch, các nhánh AI trong search service, contrib và API, setting `workbench.settings.showAISearchToggle`, cùng `showAiResults` và Embeddings.
- Thay đổi hành vi: `SearchView.cancelSearch` giờ focus vào ô nhập.

### Fork B — Sessions/Agents window
- Gỡ `isSessionsWindow` / `IsSessionsWindowContext`: khoảng 20 file workbench, cùng 12 mục `when` trong manifest của git và markdown.
- Gỡ setting `agentsWindow`, capability và proposal `agentsWindowConfiguration`, `product.agentsTelemetryAppName` và `sessionsWindowAllowedExtensions`.
- Gỡ `openAgentsWindow`, tham số `--agents` / `--session-title-base64`, profile Agents, `agentSessionsWorkspace`, `platform/onboarding`, 8 accessible-view ID và 10 verbosity setting.
- Thay đổi hành vi: opener contribution chỉ xử lý thư mục trong workspace.

### Fork C — GitHub
- Gỡ 143 file: `platform/github`, `services/github`, `contrib/github`, `workbench/common/chatIssue.ts`.
- Issue reporter mất phần tìm issue tương tự trên GitHub. Vẫn giữ: tra trùng cục bộ của reporter cũ, `githubUploadService`, `ILinkPresentationService` và dataChannel (là API extension).

## Còn lại (cố ý giữ hoặc ngoài phạm vi)

- `vscodium/product.json` vẫn cấp các proposal đã gỡ (`codeActionAI`, `aiTextSearchProvider`, `agentsWindowActivation`, `agentsWindowConfiguration`) cho extension bên thứ ba. Vô hại vì proposal lạ chỉ bị bỏ qua. Có thể dọn sau.
- `product.ts` `IDefaultChatAgent` / `defaultChatAgent`: còn dùng ở `editor/common/services/completionsEnablement.ts`, qua `editorWorkerService`. Khi product không có `defaultChatAgent` (hiện là vậy), hàm luôn trả `false`.
- Telemetry (thuộc phiên a):
  - `copilotSku` và `inlineCompletionsCopilotModifiedCount` trong `editTelemetry.ts` / `errorTelemetry.ts`;
  - `isCopilotLikeExtension` / `forwardToChannelIf` trong `inlineCompletionsSource.ts` và `mainThreadLanguageFeatures.ts`, cùng context key `isRunningUnificationExperiment`;
  - `workbench.enableExperiments` trong relauncher và `workbenchTelemetryUtils.ts`.
- Dependency `tas-client` trong package.json đã được báo cho tab cha (phiên b).
- `extensions/git`: `isCopilotWorktreeFolder` (`git/src/repository.ts` do phiên khác sửa). `terminal-suggest`: lệnh agent trong `code.ts`.
- Chuỗi vô hại, giữ lại:
  - phát hiện shell `GeneralShellType.Copilot` (copilot CLI, giống claude/gemini) trong terminal;
  - `terminalMenus` nhận diện `github.copilot-chat` / `anthropic.claude-code`;
  - từ `copilot` trong sticky scroll;
  - `Codicon.copilot` trong icon profile;
  - comment ở `diffComputer`, `autorun`, `extensionEnablementContext`, `preferencesActions`, `issueReporterOverlay`, `dialog.ts`, `abstractExtensionManagementService`;
  - mẫu `copilot-instructions.md` trong `diagnosticsService`;
  - chuỗi "copilot debug logs" của issue reporter (chỉ cho bản internal);
  - CSS gradient "copilot free";
  - các fixture test.
- Sandbox agent (`platform/sandbox`, `platform/networkFilter`, `AgentSandboxSettingId`): còn được terminal sandbox dùng nên chưa đụng.
- `ApplyCodeActionReason.FromAILightbulb` (giá trị enum, vô hại). `IExperimentalSettingsService` giờ không ai gán, nên bộ lọc `@tag:expassigned` luôn rỗng. Enum `extensions.gallery.authProvider` vẫn liệt kê `github`.
- Từ fork B:
  - `FallbackApplicationStorageDatabaseClient` và lời gọi `getFallbackApplicationStorageItems` ở main không còn caller;
  - vài test keybinding dùng `workbench.action.openAgentsWindow` làm dữ liệu mẫu;
  - class CSS `agent-sessions-workbench` còn trong vài test.

## npm run compile

Chạy sau khi đã kiểm tra `pgrep -af npm` (không có phiên npm nào khác đang chạy). Kết quả: **exit 1 vì 2 lỗi, cả hai thuộc phiên telemetry (a)**. Đợt này không gây lỗi nào.

- `src/vs/workbench/contrib/welcomeGettingStarted/browser/gettingStarted.ts(195,46)`: TS6138, `markdownRendererService` không còn được đọc. Phiên (a) đã gỡ `buildTelemetryFooter` nhưng chưa bỏ tham số inject.
- `src/vs/workbench/electron-browser/desktop.contribution.ts(24,10)`: TS6133, `TELEMETRY_SETTING_ID` không còn dùng.

Các bước còn lại đều 0 lỗi: monaco-typecheck, transpile `compilation`, mọi extension (gồm `typescript-language-features`, `terminal-suggest`, `git`, `markdown`) và extension-point-names. Sửa xong 2 dòng trên thì compile sẽ qua.
