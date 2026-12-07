# Báo cáo gỡ GitHub Copilot / AI gắn với Copilot–Microsoft

Phạm vi: `vscodium/vscode` (VS Code 1.143.1, commit e6468682). Không commit, không reset/checkout/stash, không `npm install`.
Kết quả `git status`: ~7.425 file bị xoá, 108 file sửa, 1 file mới (`build/lib/ripgrep.ts`).

## Cách kiểm chứng

- Không có `node_modules`, nên **chưa build thật** (`npm run compile` chưa chạy).
- Đã type-check toàn bộ `src/tsconfig.json` (8.096 file) bằng TypeScript 6.0.3 đi kèm bản VS Code cài sẵn (`/usr/share/code`, chạy qua `ELECTRON_RUN_AS_NODE`), rồi so với baseline là bản HEAD gốc. Kết quả: **0 lỗi mới** so với baseline (kể cả import tương đối bị gãy, thuộc tính có thể `undefined`, biến/import không dùng).
  Hạn chế: thiếu `@types/*` và package ngoài nên các kiểu đến từ node_modules thành `any`; lỗi ẩn sau các kiểu đó sẽ không lộ ra.
- Quét import tương đối trỏ tới file không tồn tại trên `src build test extensions scripts`: không còn import nào trỏ tới file đã xoá.
- **Không** được type-check: `build/`, `extensions/git`, `test/smoke`, `test/sanity` (chỉ kiểm bằng grep).

## Đã xoá

Theo danh sách của VSCodium (`52-ext-copilot-remove-it.json`, `80-ui-disable-onboarding.json`):
- `extensions/copilot` (toàn bộ extension Copilot Chat).
- `src/vs/platform/agentHost/node/{copilot,claude,codex,otel}`, `agentHostCommitOperation*`, `agentHostGitHubTelemetryRouter.ts`, `shared/copilotApiService.ts`, `shared/copilotSkuTelemetry.ts`, `common/otel/agentHostOTelService.ts`.
- `src/vs/workbench/contrib/welcomeOnboarding` (onboarding AI).
- Các thư mục test mà VSCodium xoá kèm: `platform/agentHost/test`, `workbench/contrib/chat/test`, `contrib/inlineChat/test`, một số fixture/test của `sessions` và `api/test`. Đây là test của lõi chat, **không phải lõi chat**; xoá vì chúng tham chiếu tới mã đã gỡ.

Bổ sung ngoài VSCodium:
- `copilot_shim/` (Rust shim cho lệnh `copilot`), `resources/win32/bin/copilot.sh`, `resources/linux/copilot-link.sh`, `build/win32/copilot.iss`.
- `build/lib/copilot.ts` + `build/lib/test/copilot.test.ts` (hàm `getRipgrepExcludeFilter` còn dùng được chuyển sang `build/lib/ripgrep.ts`).
- `build/agent-sdk/` (tải SDK Claude/Codex/Copilot), `build/agentHost/` (sinh metadata copilotd), `build/codex/`, `build/copilot-migrate-pr.ts`.
- `build/azure-pipelines/{copilot,copilot-shim}/`, `product-copilot.yml`, `product-copilot-recovery.yml`, `common/downloadCopilotVsix.ts`.
- `test/integration/agentHost/`, `scripts/test-agent-host-e2e.{sh,bat}`, `build/lib/testAgentHostE2EStartup.test.ts`.
- `test/sanity/src/copilotShim*`, `generateCopilotShimFixtures.ts`, `scripts/run-copilot-shim-container.sh`; `test/smoke/src/areas/chat/copilotCli.test.ts`.
- `src/vs/workbench/contrib/terminal/electron-browser/terminalInstallActions.ts` + test (lệnh "cài `code` và tuỳ chọn `copilot` vào PATH").

## Đã sửa

Build / đóng gói:
- `build/gulpfile.vscode.ts`, `gulpfile.reh.ts`, `gulpfile.extensions.ts`, `lib/extensions.ts`: bỏ task biên dịch/đóng gói Copilot, runtime prebuild, ripgrep shim, đóng dấu `copilotVersions`/`agentSdks`/`dictationRuntime` vào product.json.
  Lưu ý: patch 53 của VSCodium bị lệch 1 hunk và để sót `compileCopilotExtensionBuildTask` ở task `vscode-*`; đã sửa tay.
- `build/hygiene.ts`, `gulpfile.hygiene.ts`: bỏ kiểm tra `engines.vscode` của Copilot.
- `build/next/build-fast.ts`, `next/index.ts`: bỏ lane `copilot` (trước đó sẽ crash vì đọc `extensions/copilot/package.json`).
- `build/gulpfile.vscode.linux.ts`, `resources/linux/debian/{postinst,postrm,templates}.template`, `rpm/code.spec.template`: bỏ symlink `/usr/bin/copilot` và câu hỏi debconf.
- `build/gulpfile.vscode.win32.ts`, `build/win32/code.iss`, `i18n/messages.en.isl`: bỏ trang cài Copilot CLI trong installer.
- `build/darwin/{create-universal-app,verify-macho}.ts`, `build/.moduleignore`, `build/filters.ts`, `.eslint-ignore`, `.eslint-allowed-*`, `eslint.config.js` (bỏ import plugin ESLint của Copilot và ~400 dòng cấu hình), `.gitignore`, `.vscode-test.js`, `scripts/test-integration.{sh,bat}`, `build/npm/{dirs,postinstall}.ts`.
- `package.json`, `remote/package.json` và lockfile: bỏ `@github/copilot-sdk`, `@vscode/copilot-api`, `@anthropic-ai/sdk`, `@anthropic-ai/claude-agent-sdk`, `@openai/codex`, `copilotRuntimeVersion`, các script `*-copilot`, `codex:*`, `test-agent-host-e2e*`.

`product.json`:
- Xoá `defaultChatAgent` (toàn bộ id/URL/endpoint Copilot), các mục `GitHub.copilot-chat` trong `trustedExtensionAuthAccess` và `builtInExtensionsEnabledWithAutoUpdates`, và `voiceWsUrl` (endpoint voice của Microsoft).

Mã nguồn:
- `chat.disableAIFeatures` mặc định `true` (`chat.shared.contribution.ts`); thêm điều kiện `config.chat.disableAIFeatures` vào các action chat/inline chat/SCM/MCP (theo patch VSCodium).
- `defaultChatAgent` thành tuỳ chọn trong `IProductConfiguration`; bỏ giá trị Copilot mặc định khi chạy từ source (`platform/product/common/product.ts`); sửa các chỗ dùng không kiểm tra null: `extensionGalleryService.ts`, `abstractExtensionManagementService.ts`, `extensionsWorkbenchService.ts`, `chatStatusDashboard.ts`, `chatStatusEntry.ts`, `chatWidget.ts`, `defaultAccount.ts`, và 1 file test.
- `chatEntitlementService.ts`: khi không có `defaultChatAgent`, context key `chatSetupHidden` nay bám theo `chat.disableAIFeatures`. Trước đó nhánh này `return` sớm nên setting không ẩn được UI.
- Hệ quả: `ChatSetupContribution` thoát sớm, nên không còn luồng "Set up Copilot"/cài extension Copilot/đăng nhập.
- Terminal: bỏ gợi ý "Type `copilot` to use Copilot CLI"; bỏ setting + policy `chat.copilotCliCommand.enabled`; đăng ký lại `InstallShellScriptAction` gốc ở `desktop.contribution.ts`.
- Walkthrough "Get started": bỏ 4 bước "Use AI features with Copilot for free".
- Onboarding: bỏ `tryShowOnboarding` trong `startupPage.ts` và import trong `workbench.common.main.ts`.
- `extensions/git`: gỡ hẳn tính năng trailer `Co-authored-by: Copilot` (setting `git.addAICoAuthor`, chuỗi nls, hàm `appendAICoAuthorTrailer`, và cả 7 lời gọi `_aiEdits.clearAiContributions` / `clearAllAiContributions`).
- Hộp thoại About: bỏ dòng phiên bản `@github/copilot`.

Không áp dụng: `00-copilot-disable-terminal-suggest.patch` (thực chất chỉ thêm completion `codium` với placeholder `!!BINARY_NAME!!`, không liên quan Copilot) và `00-ext-git-ai-coauthor-off.patch` (chỉ thêm 1 comment).

## Giữ lại có chủ đích

- `src/vs/workbench/contrib/chat`, `inlineChat`, API language model, MCP, `platform/agentHost` (phần hạ tầng/protocol), `src/vs/sessions`. Extension AI bên thứ ba vẫn đăng ký chat participant/model được; người dùng cần đặt `chat.disableAIFeatures: false`.

## Còn sót / chưa chắc

- Chuỗi và id Copilot rải khắp lõi chat (khoảng 250 file trong `contrib/chat`): tên lệnh `github.copilot.*`, context key `github.copilot.hasByokModels`, nhãn "Copilot Free/Pro", id extension trong `languageModels.ts`, `mcpListWidget.ts`... Không gọi mạng khi vắng extension, nhưng vẫn là mã chết. Gỡ sạch đòi hỏi refactor lớn.
- `src/vs/sessions/contrib/providers/copilotChatSessions/` (provider Copilot của cửa sổ Agents) và `src/vs/platform/copilotConnectors/` còn nguyên vì bị nhiều file khác import. `copilotConnectors` không gửi request khi thiếu `mcpConnectorsUrl`.
- `src/vs/platform/policy/common/copilotManagedSettings.ts` (đọc policy/registry của GitHub Copilot, dùng trong `electron-main/main.ts`) còn nguyên.
- `foundry-local-sdk` (dictation AI cục bộ của Microsoft) vẫn là dependency; `build/dictation-runtime/` còn nhưng không ai gọi; `contrib/agentsVoice` và `voiceClient` còn (không có endpoint sau khi xoá `voiceWsUrl`).
- Khi `chat.disableAIFeatures=false` mà không cài extension AI nào: một số lối vào (status bar chat, "Ask @vscode") có thể vẫn hiện và gọi lệnh setup không còn được đăng ký. Chưa chạy thử.
- `defaultAccount.ts` nhận cấu hình rỗng (provider id `''`) thay vì bỏ hẳn provider; chọn vậy để các service chờ default account không bị treo. Chưa chạy thử.
- `build/azure-pipelines/**/*.yml` và `.github/` vẫn tham chiếu template/thư mục Copilot đã xoá (CI của Microsoft, không dùng cho build cục bộ).
- `cglicenses.json`, `cgmanifest.json`, `ThirdPartyNotices.txt`, `.vscode/settings.json` còn nhắc tới các package đã gỡ.

## Rủi ro build

- `package-lock.json` / `remote/package-lock.json` được sửa bằng patch VSCodium chứ không sinh lại; cần `npm install` để xác nhận nhất quán (đặc biệt sau khi tôi bỏ thêm script, không bỏ thêm dependency nào ngoài patch).
- Test đã lệch với mã: `build/next/test/build-fast.test.ts` (26 chỗ còn lane `copilot`), `build/lib/test/testCheckpoint*.test.ts`, `agentHostTestSelection.test.ts`, `.eslint-plugin-local/tests/code-no-private-agent-host-meta-import.test.ts`, và các smoke test chat còn lại trong `test/smoke` (đều giả định có extension Copilot) sẽ fail.
- `build/lib/policies/policyData.jsonc` đã bỏ mục `CopilotCliCommand` bằng tay; nếu build có bước so khớp policy thì nên sinh lại.
- Installer Windows (`code.iss`) và template deb/rpm sửa tay, chưa đóng gói thử.
- Mất toàn bộ unit test của `contrib/chat` và `agentHost` nên hồi quy ở lõi chat sẽ không được test phát hiện.

## Chồng lấn với phiên khác (không sửa, chỉ ghi nhận)

- Telemetry: `terminal.initialHint.contribution.ts` — patch VSCodium bỏ import/tham số `ITelemetryService` cùng với gợi ý Copilot CLI (file thuộc terminal, không thuộc thư mục telemetry).
- `contrib/editTelemetry`: đăng ký lệnh `_aiEdits.*` và theo dõi `github.copilot*`; git extension không còn gọi các lệnh này.
- `contrib/surveys` (`CopilotPMFSurvey`, lệnh `_workbench.action.openCopilotSurvey`), `services/assignment/assignmentFilters.ts` (lọc experiment theo phiên bản Copilot), `chatModelFeedbackSurveyTelemetry.ts`, khoá `agentsTelemetryAppName` trong `product.json`.
- Dịch vụ Microsoft: `resources/linux/debian/postinst.template` vẫn thêm apt repo + khoá GPG của Microsoft; `extensions/microsoft-authentication` còn nguyên.
- `extensions/git/package.json`: phiên khác đã thêm `"aiKey": ""` vào cùng file tôi sửa (bỏ `git.addAICoAuthor`); hai thay đổi không đụng nhau. Các file còn lại trong `git status` lúc kết thúc là của phiên này.

# Vòng 2

Cùng ràng buộc như vòng 1: không commit, không reset/checkout/stash/restore, không `npm install`, không đụng `node_modules`. Chỉ phiên này sửa cây mã trong vòng 2.

## Kết quả kiểm chứng

- `npx tsc -p src --noEmit` (chạy thật, toàn bộ `src`): **0 lỗi**, exit 0. Đã chạy sau từng khối và một lần cuối.
- Số lần xuất hiện "copilot" (không phân biệt hoa thường) trong `src/vs/**/*.ts`: **34.434 (HEAD, 1.608 file) → 3.500 (522 file)**. Phần còn lại tập trung ở `contrib/chat` (~1.660), `platform/agentHost` (~700), `services/assignment` và `editTelemetry`. Hai thư mục sau thuộc phiên khác.
- Test đã đồng bộ ở đầu vòng 2: 977 test của build/eslint-plugin/smoke, trong đó 976 pass và 1 skip. Unit test của `src` **chưa chạy**: cần bản compile `out/`, mà bản này cần `node_modules`. Các test sửa trong vòng 2 chỉ được type-check.

## Đã gỡ trong vòng 2

- **Toàn bộ `src/vs/sessions`** (cửa sổ Agents, gồm provider `copilotChatSessions`).
- **Voice/dictation**: setting, migration và contribution speech-to-text; `configureVoiceInstructionsAction`; voice/dictation instructions trong prompts service; `dictationRuntime` và `voiceWsUrl` trong product; 4 policy AgentsVoice/Dictation; glob/patch `foundry-local` và `localTranscription` trong build; menu Start/Stop Voice của terminal.
- **Tunnel host**: `tunnelHost.contribution.ts`, `toggleRemoteConnectionsActionViewItem.ts`, `tunnelAgentHostService.ts` (đã hỏi và được duyệt); bỏ đăng ký trong `sharedProcessMain.ts` và `workbench.desktop.main.ts`.
- **Managed settings của GitHub Copilot**: `copilotManagedSettings.ts` đổi thành `managedSettings.ts`; bỏ hằng registry/plist/file của `GITHUB_COPILOT_*`; xoá `nativeManagedSettingsService` và `fileManagedSettingsService`. `electron-main` nay dùng bản Null. Đổi tên `COPILOT_*` thành `MANAGED_*` trong 51 file.
- **Copilot connectors**: `platform/copilotConnectors`, `copilotConnectorsService`, `connectorPresentation`, `embeddedConnectorDetail`, cùng chỗ dùng trong khoảng 25 file.
- **Cloud sandbox / Mission Control**: 53 file (UI, host, transport WebPubSub, trace, `taskEventReplay`), `AgentHostClientConnectionKind.MissionControl`, `SessionType.CloudSandbox` và setting `chat.agentHost.remoteConnections`.
- **Chat setup + quota dashboard**: `chat/browser/chatSetup/`; `chatStatus{Dashboard,Entry,Promo}`, `codexStatus*`; thông báo signed-out models.
- **Gọi mạng `copilot_internal`**: `DefaultAccountProvider` (user/token/mcp_registry/managed_settings) bị xoá. `DefaultAccountService` nay không có provider và luôn trả `null`. Bỏ phần chẩn đoán "GitHub Server API"; bỏ sender telemetry 1DS của agent host (`agentHostMicrosoftTelemetry.ts`, ikey/URL GitHub).
- **Copilot CLI session**:
  - Xoá `copilotCliConfig.ts`, `copilotConfigSlashCommands.ts`, `meta/copilotd/*`, `copilotBackgroundWorkMeta`, `copilotCliEventsUri.ts`, `agentHostCopilotCliSettingsContribution.ts`, `copilotConfigSlashSubmitHandler.ts`, `copilotHarnessIntroduction.ts`, `hookCopilotCliCompat.ts`, `fusionConfiguration.ts`, `agentHostLegacyMigration.ts` (migrate phiên Copilot CLI cũ) và `agentHostChatDebugProvider.ts` (đọc `events.jsonl` của CLI, 1.682 dòng).
  - Bỏ khoảng 30 setting `chat.copilot.*` / `chat.agentHost.copilot*` (SDK log level, runtime path, HydraFusion/Fusion, memory, tool search, skill budget, model overrides...) và UI giới thiệu Copilot harness kèm action reset.
  - HydraFusion trong model picker: hàm nhận diện luôn trả `false`; id `hydrafusion*` không còn.
  - Hook dạng camelCase của Copilot CLI không còn được đọc/ghi.
- **Quy ước `~/.copilot` ("gỡ hết")**:
  - `ICopilotHomeService` cùng 3 bản cài đặt và test; `platform/environment/common/copilotHome.ts`.
  - Định dạng MCP `CopilotGlobal` (`~/.copilot/mcp-config.json`): scanner, form, generation, lệnh Add Server, workbench service, discovery adapter "GitHub Copilot CLI", `ExternalDiscoverySource.Copilot`, provider migrate MCP sang Copilot Global.
  - Dò tìm prompt: `copilot-instructions.md` (cả `.github/` lẫn `~/.copilot/`), `~/.copilot/{skills,instructions,agents,hooks}`, setting `github.copilot.chat.codeGeneration.useInstructionFiles`.
  - Browser view thôi tin cậy thư mục Copilot.
  - **Giữ** các thư mục `.github/{prompts,instructions,agents,skills,hooks}` vì đây là quy ước của chính VS Code, không riêng Copilot.
- Khác:
  - `copilotToolIds.ts` (ngoại lệ `copilot_readFile` cho gpt-5.5) và `src/typings/copilot-api.d.ts` (không còn ai import).
  - `mcpCopilotConfiguration.ts` đổi thành `mcpServerEntryConfiguration.ts`, đổi tên hàm/kiểu cho trung tính. Đây là bộ chuyển định dạng `.mcp.json` dùng chung, không riêng Copilot.
  - Khoá root config `copilotCliVSCodeAssignmentContext` đổi thành `AgentHostAssignmentContextKey = 'vscodeAssignmentContext'`; setting `chat.agentHost.shellTool.initScript.enabled` chuyển sang `agentService.ts`, mô tả trung tính.

## Giữ lại có chủ đích / trạng thái "ngủ"

- `platform/github/common/missionControl/*` (client library) cùng `localMissionControlRequestProvider` và test: gắn chặt với transport/IPC/serialization GitHub dùng chung, nên khôi phục từ HEAD. Workbench không còn cấu hình `missionControl`, nên không gọi `api.githubcopilot.com/agents`.
- Remote agent host chat ở cửa sổ chính nay "ngủ" (chỉ bật cho cửa sổ Sessions, đã bị xoá). Tiếp tục phiên local qua credential bị từ chối (`AuthRequired`).
- `chatStatusItemService` (API cho extension) còn nhưng không có UI hiển thị.
- Logic Fusion/HydraFusion trong `modelPickerTabbedWidget`/`modelPickerWidget` còn dạng mã chết: các nhánh không bao giờ chạy vì không model nào khớp. Viết lại picker quá rủi ro.
- Các nút "Sign in" / "Set up" vẫn gọi lệnh đã bị gỡ `workbench.action.chat.triggerSetup` / `CHAT_SETUP_*`. Có 13 chỗ: `chatModelsWidget`, `chatContinueInAction`, `modelPickerTryout`, `sessionTypeAvailability`, `modelPickerWidget`, `chatTipContentPart`, `chatAnonymousRateLimitedPart`, `chatQuotaNotification`, `scm.contribution`, `scmInput`, `onboardingTryoutService`, `agentSdkSetupService`. Các lối vào này chỉ hiện khi có entitlement/đăng nhập Copilot; với `chat.disableAIFeatures=true` thì bị ẩn. Nếu bị bấm, lệnh không tồn tại, không gọi mạng.
- `ChatConfiguration.CopilotHarnessIntroductionMode`, `MigrateLegacyCopilotCliSessions`, `ChatMicrosoftAuthenticationEnabledSettingId`, các setting `chat.copilot.localModel.*`: còn đăng ký vì dính tới telemetry/experiment hoặc host. Riêng phần UI liên quan đã gỡ.
- `SessionType.AgentHostCopilot` / `CopilotCLI` / `CopilotCloud`, `AgentSessionProviders.AgentHostCopilot`, `COPILOT_CLI_AGENT_PROVIDER_ID`, `PromptFileSource.CopilotPersonal`, `Target.GitHubCopilot`: id/enum lõi được dùng ở hàng trăm chỗ. Không còn provider nào sinh ra các loại phiên này.
- `build/npm/cloudSandbox*.ts` (script npm chỉ chạy khi có biến môi trường), `eslint.config.js` (khoảng 30 mục trỏ tới `src/vs/sessions` và `@github/copilot-sdk` đã không còn; vô hại cho tsc), cờ `--enable-mock-agent` của `agentHostServerMain`.

## Sự cố trong vòng 2

- Lỡ chạy `git mv -k` một lần khi đổi tên `mcpCopilotConfiguration.ts`, khiến rename bị staged. Đã trả index về đúng HEAD bằng `git rm --cached -f` + `git update-index --cacheinfo` (blob HEAD). Không dùng reset/restore, working tree không đổi. Hiện `git diff --cached` rỗng.
- Bản sao lưu mọi file đã xoá/sửa lớn trong vòng 2 nằm ở `/tmp/claude-1000/s/113425412073/scratchpad/bak_cli/` (tạm, có thể mất khi khởi động lại).

## Chồng lấn với phiên khác (ghi nhận, không sửa thêm)

- Telemetry agent host: `agentHostTelemetryService.ts` không còn gửi restricted telemetry (đặt `undefined`); `OneDataSystemAppender` giờ không ai dùng trong agent host. `agentHostTurnTelemetryContext` không còn phân loại `hydrafusion*`.
- Experiment: `logSettingExperimentTrigger` cho `AgentHostFusionHighUsesHydraFusionSettingId` đã bị bỏ cùng HydraFusion. Khoá assignment context của ExP được đổi tên nhưng vẫn giữ cơ chế.
- Telemetry chat (`chatServiceTelemetry.ts`) vẫn gửi `settingCopilotHarnessIntroductionMode`; event `copilotHarnessIntroductionLifecycle` không còn ai phát.
- `build/azure-pipelines`, `.github/workflows`, `.github/skills/policy-and-managed-settings/github-managed-settings.md` còn tham chiếu file Copilot/agent-host E2E đã xoá. `tsc -p build` có 2 lỗi sẵn không thuộc phiên này: thiếu `build/lib/policies/policyDto.ts` và `readFileSync` không dùng trong `gulpfile.vscode.linux.ts`.

**Số lỗi tsc còn lại (`npx tsc -p src --noEmit`): 0.**
