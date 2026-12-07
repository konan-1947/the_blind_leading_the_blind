# Báo cáo: tắt/gỡ dịch vụ online của Microsoft

Phạm vi: `vscodium/vscode` (VS Code 1.143.1, commit e6468682). Ngày: 2026-12-07.

**Trạng thái kiểm chứng:** chưa biên dịch và chưa chạy test (không có `node_modules`, không chạy `npm install`). Mọi thay đổi chỉ được soát bằng grep và đọc diff. Bốn patch VSCodium được áp bằng `git apply` vào working tree và khớp sạch (VSCodium đang nhắm đúng bản 1.143.1). Không commit gì.

## Xác minh chữ ký extension: đã tắt (người dùng xác nhận)

Lý do: `extensionGalleryManifestService.ts` đặt cứng `allPublicRepositorySigned: true`. Nếu để nguyên, bản build đóng gói (`isBuilt`) sẽ từ chối extension không có chữ ký, nên không cài được từ Open VSX.

Người dùng đã xác nhận trực tiếp trong tab nên tôi áp `patches/00-extension-disable-signature-verification.patch` vào `src/vs/platform/extensionManagement/node/extensionManagementService.ts`. Từ nay `downloadExtension()` luôn đặt `verifySignature = false`, bỏ import `VerifyExtensionSignatureConfigKey`, và gắn `// @ts-expect-error` cho `configurationService` (không còn dùng trong file).

Đánh đổi: extension tải từ gallery không còn được kiểm tra chữ ký, nên gói bị giả mạo hoặc bị sửa trên đường tải cũng không bị chặn. Cài đặt `extensions.verifySignature` vẫn hiện trong Settings, nhưng ở tiến trình cài đặt cục bộ thì nó không còn tác dụng.

## Đã sửa

### product.json (chỉ thêm 2 khoá, không đụng khoá khác)

| Khoá | Giá trị | Lý do |
|---|---|---|
| `extensionsGallery.serviceUrl` | `https://open-vsx.org/vscode/gallery` | Marketplace trỏ về Open VSX |
| `extensionsGallery.itemUrl` | `https://open-vsx.org/vscode/item` | Như trên |
| `extensionsGallery.latestUrlTemplate` | `https://open-vsx.org/vscode/gallery/{publisher}/{name}/latest` | Open VSX dùng đường dẫn khác mặc định của VS Code |
| `extensionsGallery.controlUrl` | danh sách extension độc hại/lỗi thời của EclipseFdn trên raw.githubusercontent.com | Giống `prepare_vscode.sh` của VSCodium |
| `linkProtectionTrustedDomains` | `["https://open-vsx.org"]` | Mở link Open VSX không bị hỏi |

OSS `product.json` vốn không có `updateUrl`, `tasConfig`, `configurationSync.store`, `editSessions.store`, `tunnelApplicationConfig`, `settingsSearchUrl`, `npsSurveyUrl`, `surveys`, các `*ExtensionTips`. Vì vậy cập nhật tự động, TAS trong core, Settings Sync, Cloud Changes, Remote Tunnels, khảo sát NPS và khuyến nghị extension theo product đều đã không hoạt động; các thay đổi mặc định bên dưới là lớp phòng thủ thứ hai.

### Mặc định cài đặt

| Cài đặt | Cũ → mới | File |
|---|---|---|
| `workbench.enableExperiments` | `true` → `false` | `src/vs/workbench/services/assignment/common/assignmentService.ts` |
| `workbench.settings.enableNaturalLanguageSearch` | `true` → `false` | `src/vs/workbench/contrib/preferences/common/preferencesContribution.ts` |
| `workbench.commandPalette.experimental.enableNaturalLanguageSearch` | `true` → `false` | `src/vs/workbench/browser/workbench.contribution.ts` |
| `update.mode` | `default` → `manual` | `src/vs/platform/update/common/update.config.contribution.ts` |
| `update.enableWindowsBackgroundUpdates` | `true` → `false` | như trên |
| `update.showReleaseNotes` | `true` → `false` | như trên (release notes tải từ code.visualstudio.com) |
| `workbench.cloudChanges.autoResume` | `onReload` → `off` | `src/vs/workbench/contrib/editSessions/browser/editSessions.contribution.ts` |
| Công cụ tìm kiếm của trình duyệt tích hợp | Bing → DuckDuckGo | `src/vs/workbench/contrib/browserView/electron-browser/features/browserSearchFeatures.ts` |

`build/lib/policies/policyData.jsonc`: mặc định của policy `UpdateMode` đổi sang `manual` cho khớp với mã.

### Thay đổi mã

- **Marketplace:** thêm `itemUrl`, `latestUrlTemplate` vào kiểu `extensionsGallery` (`src/vs/base/common/product.ts`) và dùng `latestUrlTemplate` trong `src/vs/platform/extensionManagement/common/extensionGalleryManifestService.ts`. Đây là phần lõi của `00-settings-gallery.patch`; phần ghi đè bằng biến môi trường `VSCODE_GALLERY_*` không áp.
- **Build:** áp `00-build-download-extensions-from-gh.patch` vào `build/lib/builtInExtensions.ts`. Khi có `extensionsGallery`, upstream sẽ tải extension built-in (js-debug...) từ gallery; patch giữ việc tải từ GitHub theo sha256.
- **Hygiene:** bỏ kiểm tra "product.json không được chứa `extensionsGallery`" trong `build/hygiene.ts`, vì giờ khoá này có chủ đích.
- **TAS trong extension built-in:** `github-authentication`, `microsoft-authentication`, `typescript-language-features` gọi thẳng `vscode-tas-client` (default.exp-tas.com) bất kể product.json. Thêm chốt: nếu `workbench.enableExperiments` là `false` thì trả về service giả, không gọi mạng.
  - `extensions/github-authentication/src/common/experimentationService.ts`
  - `extensions/microsoft-authentication/src/common/experimentation.ts`
  - `extensions/typescript-language-features/src/experimentationService.ts`
- **Issue reporter:** bỏ lời gọi tìm issue trùng tới `vscode-probot.westus.cloudapp.azure.com`.
  - `baseIssueReporterService.ts`: fetcher mặc định trả về danh sách rỗng tại chỗ (test tự tiêm fetcher nên không đổi hành vi test).
  - `issueReporterOverlay.ts`: `searchVSCodeDuplicates` trả về rỗng, rơi về tìm kiếm GitHub thông thường.
- **vscode.dev:** áp `00-ext-github-remove-vscodedev.patch` (gỡ các lệnh/menu "Copy vscode.dev Link", "Open in vscode.dev", "Checkout on vscode.dev", share provider) trong `extensions/github`.
- **Cloud Changes:** áp `00-cloud-remove.patch` (gỡ lệnh "Turn on Cloud Changes...") trong `editSessionsStorageService.ts`.
- **Remote Tunnels:** áp `00-tunnel-disable-recommendation.patch` trong `remoteTunnel.contribution.ts`.

## Còn sót (chưa xử lý)

- `https://vscode.dev/redirect` làm redirect URI OAuth trong `extensions/github-authentication`, `extensions/microsoft-authentication`, `src/vs/base/common/oauth.ts`, `mainThreadAuthentication.ts`, `extHostAuthentication.ts`. Chỉ dùng khi người dùng chủ động đăng nhập; gỡ sẽ làm hỏng đăng nhập GitHub/Microsoft.
- `webviewContentExternalBaseUrlTemplate` (`*.vscode-cdn.net`) trong product.json: chỉ dùng cho bản web, desktop không gọi.
- `src/vs/code/electron-main/app.ts`: xử lý header cho `vscode.download.prss.microsoft.com`, không tự phát sinh request.
- Lệnh "Show Release Notes" khi bấm tay vẫn tải từ `code.visualstudio.com/raw`.
- Các link tài liệu `code.visualstudio.com/docs`, `aka.ms`, `go.microsoft.com/fwlink`: chỉ mở khi người dùng bấm.
- Chuỗi mô tả "vscode.dev" trong `argv.ts` và `terminal-suggest`; CLI `code tunnel` vẫn tồn tại nhưng không có `tunnelApplicationConfig`.
- Nhãn log trong `builtInExtensions.ts` vẫn in `[marketplace]` dù tải từ GitHub (chỉ là hiển thị).
- Khoá `package.nls.json` của các lệnh vscode.dev đã gỡ còn lại, vô hại.
- Chưa áp `60-security-add-option-for-malicious-ext.patch` (tuỳ chọn `extensions.excludeUnsafes`) và `12-update-add-cooldown.patch`: là tính năng thêm của VSCodium, không phải gỡ dịch vụ.
- `typescript` ATA (npm registry) và tải JSON schema không phải dịch vụ Microsoft trong phạm vi này, giữ nguyên.

## Chồng lấn với phiên khác

- **Phiên Copilot/AI** (không đụng):
  - `src/vs/platform/agentHost/node/sshRemoteAgentHostHelpers.ts` gọi `https://update.code.visualstudio.com`.
  - `contrib/chat/**` có vscode.dev redirect, dev tunnel, khảo sát phản hồi model.
  - `services/accounts/browser/defaultAccount.ts`, MCP gallery, `main.vscode-cdn.net/agent-sdk`.
- **Phiên telemetry** (không đụng): `experimentsEnabled()` trong `src/vs/workbench/services/telemetry/common/workbenchTelemetryUtils.ts` phụ thuộc mức telemetry; `aiKey` của các extension đã được phiên đó xoá.
- **File dùng chung tôi có sửa** (chỉ sửa đúng đoạn của mình): `product.json`, `src/vs/base/common/product.ts`, `build/hygiene.ts`, `build/lib/policies/policyData.jsonc`, `extensions/github/package.json`.

## Rủi ro build

- **Chưa biên dịch.** Các điểm cần để ý khi chạy `tsc`:
  - Service giả của TAS dùng `as unknown as IExperimentationService`; nếu interface của `vscode-tas-client` khác thì vẫn qua kiểu, nhưng chưa kiểm được lúc chạy.
  - `ENABLE_MICROSOFT_DUPLICATE_ISSUE_SEARCH` là hằng `boolean` để tránh lỗi `allowUnreachableCode: false` và `noUnusedLocals`.
  - `remoteTunnel.contribution.ts` có `!Boolean(remoteExtension)` (nguyên văn patch VSCodium), có thể bị ESLint nhắc.
- **Test:** chưa chạy. Không thấy test nào khẳng định các mặc định đã đổi; `browserSearch.test.ts` dùng Bing qua tham số tường minh nên không bị ảnh hưởng.
- **Chữ ký extension:** đã tắt hẳn (xem mục ở đầu báo cáo). `@ts-expect-error` trên `configurationService` đúng y patch VSCodium. Nếu về sau có ai dùng lại `this.configurationService` trong file đó thì `tsc` sẽ báo lỗi "unused @ts-expect-error"; khi ấy cần xoá dòng chú thích.
- **Policy:** nếu có bước sinh lại `policyData.jsonc` thì giá trị `manual` phải khớp với mã (hiện đã khớp).

---

# Vòng 2: gỡ mọi thứ liên quan đăng nhập

Ngày: 2026-12-07. Phiên này thay phiên đã viết phần trên. Người dùng duyệt từng nhóm trước khi gỡ.

**Trạng thái kiểm chứng:** `npx tsc -p src --noEmit` còn 94 lỗi, không lỗi nào nằm trong mã tôi sửa. 18 lỗi là hệ quả trực tiếp của việc xoá `platform/remoteTunnel` và Settings Sync trong phạm vi phiên Copilot/AI (người dùng chấp nhận, xem "Chồng lấn"); 76 lỗi còn lại thuộc `contrib/chat` và `EditorDictation` (phiên AI đang làm dở). Chưa chạy test, chưa build, chưa chạy thử ứng dụng. `npm i` vẫn đang chạy lúc viết báo cáo.

## Việc 1: build/npm/dirs.ts

Xoá khỏi danh sách cài `node_modules` (thư mục vẫn còn): `test/automation`, `test/integration/browser`, `test/monaco`, `test/smoke`, `test/scenario`, `test/mcp`, `extensions/vscode-api-tests`, `extensions/vscode-colorize-tests`, `extensions/vscode-colorize-perf-tests`, `extensions/vscode-test-resolver`, 4 dòng `.vscode/extensions/*`, `remote/web`. Sau đó xoá thêm `extensions/github`, `github-authentication`, `microsoft-authentication`, `tunnel-forwarding` (đã xoá cả thư mục).

## Đã xoá

| Nhóm | Thư mục / file |
|---|---|
| Settings Sync | `workbench/contrib/userDataSync`, `workbench/services/userDataSync` (trừ `common/userDataSyncUtil.ts`), `platform/userDataSync` (trừ 3 file, xem dưới) |
| Cloud Changes | `workbench/contrib/editSessions`, `services/workspaces/common/workspaceIdentityService.ts` |
| Remote Tunnels | `workbench/contrib/remoteTunnel`, `platform/remoteTunnel`, `extensions/tunnel-forwarding` |
| Share | `workbench/contrib/share`, `api/browser/mainThreadShare.ts` (+test), `api/common/extHostShare.ts`, `vscode.proposed.shareProvider.d.ts`, mục `shareProvider` trong `extensionsApiProposals.ts`, `registerShareProvider` trong `extHost.api.impl.ts`, các shape trong `extHost.protocol.ts` |
| Extension đăng nhập | `extensions/microsoft-authentication`, `extensions/github-authentication`, `extensions/github` |
| Menu Accounts | `AccountsActivityActionViewItem`, `SimpleAccountActivityActionViewItem` và mọi chỗ dùng trong `globalCompositeBar.ts`, `titlebarPart.ts`, `titlebarActions.ts`, `activitybarPart.ts`; xoá `test/browser/parts/globalCompositeBar.test.ts` |

Phần Sync còn giữ vì Profiles export/import dùng: `platform/userDataSync/common/settingsMerge.ts` (chỉ còn `updateIgnoredSettings`, `addSetting`), `content.ts`, `userDataSync.ts` (chỉ còn `IUserDataSyncUtilService.resolveFormattingOptions`), và `services/userDataSync/common/userDataSyncUtil.ts`.

`IgnoredExtensionsManagementService` và `UserDataSyncLogService` ban đầu định giữ; người dùng đồng ý gỡ vì sau khi bỏ Sync không còn ai dùng.

## Đã sửa để hết tham chiếu gãy

- **File main:** bỏ import/đăng ký trong `workbench.common.main.ts`, `workbench.desktop.main.ts`, `workbench.web.main.ts`, `browser/web.main.ts`, `sharedProcessMain.ts` (bỏ toàn bộ service và channel Sync, Remote Tunnel).
- **Build:** `build/gulpfile.extensions.ts` (4 tsconfig), `build/lib/extensions.ts` (`nativeExtensions`), `build/darwin/verify-macho.ts`, `build/lib/i18n.resources.json` (5 mục), `eslint.config.js` (4 dòng).
- **product.json:** xoá khoá `trustedExtensionAuthAccess` (chỉ chứa `vscode.github-authentication`).
- **Extensions view:** bỏ "Install (Do not Sync)", "Sync This Extension", biểu tượng sync-ignored, checkbox "Sync this extension" trong hộp thoại cài đặt, hộp thoại hỏi sync khi cài (`extensionsWorkbenchService.ts`, `extensionsActions.ts`, `extensionsWidgets.ts`, `extensionsList.ts`, `extensions.contribution.ts`, `extensionRecommendationNotificationService.ts`, `common/extensions.ts`, `services/extensionManagement/*`).
- **Settings editor:** bỏ nút "Backup and Sync Settings", nhãn "Last synced", chỉ báo "Not synced", lệnh "Sync This Setting", mục TOC "Settings Sync" (`settingsEditor2.ts`, `settingsTree.ts`, `settingsEditorSettingIndicators.ts`, `settingsLayout.ts`).
- **Khác:** `update.ts` (bỏ hộp thoại chọn dịch vụ sync khi đổi Insiders/Stable trên web), `relauncher.contribution.ts`, `gettingStartedService.ts`, `gettingStartedContent.ts` (bỏ bước "Sync settings across devices", sửa mô tả bước Settings), `extHostApiCommands.ts` (bỏ `vscode.experimental.editSession.continue`), `extensions/configuration-editing` (bỏ gợi ý cho `settingsSync.ignoredExtensions`), `webClientServer.ts`.
- **`remoteExtensionsInit.ts`:** chỉ xoá nửa phụ thuộc Sync (`RemoteExtensionsInitializerContribution`). Giữ `InstallRemoteExtensionsContribution` (cài đặt `remote.defaultExtensionsIfInstalledLocally`), vì nó không liên quan đăng nhập.
- **Test:** sửa 7 file test cho khớp constructor mới; xoá 4 test về "auth extension mà Settings Sync phụ thuộc" trong `extensionEnablementService.test.ts` và suite `SettingsMerge - Merge`.

## Hệ quả hành vi

- Không còn nhà cung cấp đăng nhập nào. API `vscode.authentication` và `services/authentication` giữ nguyên cho extension bên thứ ba.
- Không còn biểu tượng Accounts. Extension bên thứ ba gọi `getSession({ createIfNone: true })` vẫn hiện hộp thoại; yêu cầu đăng nhập kiểu "im lặng" (badge trên Accounts) không còn nơi hiển thị. Quản lý/đăng xuất qua Command Palette (`contrib/authentication` còn nguyên).
- Git: mất "Publish to GitHub" và credential HTTPS tự động cho github.com; dùng SSH hoặc credential helper của git. `extensions/git`, `git-base` và Source Control Graph không bị đụng.
- Ports view ở cửa sổ local không forward được port (trước đây dựa vào `tunnel-forwarding`).

## Còn sót (chưa xử lý)

- `MenuId.AccountsContext`, `ACCOUNTS_ACTIVITY_ID`, `IActivityService.showAccountsActivity`: còn vì `services/authentication` gọi; giờ không hiển thị ở đâu.
- Các submenu "Share" (`MenuId.EditorContextShare`..., proposal `contribShareMenu`): là điểm đóng góp menu chung, rỗng thì không hiện.
- Chuỗi `vscode.github-authentication` / `vscode.microsoft-authentication` trong `mainThreadProgress.ts`, `mainThreadMessageService.ts`, `platform/secrets/common/secrets.ts`, `code/browser/workbench/workbench.ts`: vô hại.
- CSS (`.last-synced-label`, `.extension-sync-ignored`), `settingsSync.svg`, thuộc tính schema `ignoreSync` / `disallowSyncIgnore`.
- CLI Rust `cli/` (`code tunnel`), `.vscode/launch.json` (cấu hình test của ext github), `build/azure-pipelines/**` còn nhắc tới các extension đã xoá.

## Chồng lấn với phiên khác

- `src/vs/sessions` đã bị phiên Copilot/AI xoá trong lúc tôi làm, nên không cần sửa import ở đó.
- Lỗi biên dịch tôi để lại trong phạm vi phiên AI (người dùng chọn "xoá luôn"):
  - `contrib/chat/electron-browser/tunnelHost.contribution.ts` (8), `toggleRemoteConnectionsActionViewItem.ts` (4): import `platform/remoteTunnel`, `contrib/remoteTunnel`.
  - `platform/agentHost/node/tunnelAgentHostService.ts` (1): import `remoteTunnel/common/tunnelServiceHeaders.js`.
  - `contrib/chat/browser/promptSyntax/newPromptFileActions.ts` (5): import `IUserDataSyncEnablementService`, `CONFIGURE_SYNC_COMMAND_ID`.
- File dùng chung tôi có sửa (chỉ đúng đoạn của mình): `product.json`, `eslint.config.js`, `sharedProcessMain.ts`, các file `workbench.*.main.ts`, `extHost.protocol.ts`, `extHost.api.impl.ts`.

## Vòng 2b: gỡ API edit session identity

Người dùng xác nhận trong tab này.

**Kiểm chứng:** `npx tsc -p src --noEmit` hiện còn 0 lỗi; số lỗi còn lại ở các lần chạy trước đã giảm về 0 nhờ cả phiên AI sửa phần của họ. `npx tsc -p extensions/git/tsconfig.json --noEmit` có 0 lỗi. Chưa chạy test, chưa chạy thử extension git.

- **Đã xoá:** `platform/workspace/common/editSessions.ts`, `services/workspaces/common/editSessionIdentityService.ts`, `api/browser/mainThreadEditSessionIdentityParticipant.ts`, `vscode-dts/vscode.proposed.editSessionIdentityProvider.d.ts`, `extensions/git/src/editSessionIdentityProvider.ts`.
- **Đã sửa:**
  - `extHostWorkspace.ts`, `mainThreadWorkspace.ts`, `extHost.protocol.ts`, `extHost.api.impl.ts`: bỏ `registerEditSessionIdentityProvider`, `onWillCreateEditSessionIdentity`, enum `EditSessionIdentityMatch` và các phương thức RPC tương ứng. Canonical URI provider giữ nguyên.
  - `extensionHost.contribution.ts`, `workbench.common.main.ts`: bỏ import.
  - `extensionsApiProposals.ts`: bỏ mục `editSessionIdentityProvider`.
  - `extensions/git/src/main.ts`, `extensions/git/tsconfig.json`: bỏ đăng ký provider và file `.d.ts`.
- `extensions/git/package.json`: xoá `"editSessionIdentityProvider"` khỏi `enabledApiProposals` (làm sau khi kiểm tra không còn tiến trình npm). File này cũng có thay đổi của phiên khác (`aiKey`, `git.addAICoAuthor`), tôi không đụng.
