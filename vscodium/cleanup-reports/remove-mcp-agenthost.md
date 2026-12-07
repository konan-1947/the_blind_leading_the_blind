# Gỡ MCP và agentHost

Ngày: 2026-12-07. Phiên: "Gỡ MCP và agentHost" (model claude-opus-5-5), chạy song song với phiên "Gỡ chat và inlineChat".

Mọi file bị xoá đều được **di chuyển** (không `rm`) sang
`/tmp/claude-1000/s/978295404121/scratchpad/deleted/mcp-agenthost/`, giữ nguyên đường dẫn tương đối
(959 file, ~15 MB). Không dùng git add/rm/mv/commit, không npm install/uninstall, không chạy `npm run compile`.

## Quyết định của người dùng trong phiên

- Gỡ `contrib/canvases` và `terminalContrib/chatAgentTools`. `terminalContrib/chat` được **để nguyên** cho phiên chat/điều phối.
- Gỡ tích hợp agentHost trong terminal.
- Module AI khác: chỉ cắt phần MCP rồi ghi báo cáo. Ngoại lệ: `platform/agentPlugins` được **gỡ hẳn** (người dùng chọn), vì nó dựa trên kiểu protocol của agentHost.
- mcp.json: **gỡ toàn bộ**, kể cả phần platform (IUserDataProfile.mcpResource, ProfileResourceType.Mcp, remote env).

## Đã chuyển sang deleted/ (cả thư mục)

- `src/vs/platform/agentHost/`
- `src/vs/platform/mcp/`
- `src/vs/platform/agentPlugins/`
- `src/vs/workbench/contrib/mcp/`
- `src/vs/workbench/contrib/canvases/`
- `src/vs/workbench/contrib/terminalContrib/chatAgentTools/`
- `src/vs/workbench/services/mcp/`
- `src/vs/workbench/services/agentHost/`

## Đã chuyển sang deleted/ (file lẻ)

- API: `api/browser/mainThreadMcp.ts`, `api/common/extHostMcp.ts`, `api/node/extHostMcpNode.ts`, kèm 3 test của chúng.
- Proposal: `src/vscode-dts/vscode.proposed.mcpServerDefinitions.d.ts`, `vscode.proposed.mcpToolDefinitions.d.ts`.
- Server: `server/node/serverAgentHostManager.ts`, `server/node/agentHostChannel.ts`, kèm test.
- Terminal: `contrib/terminal/browser/{agentHostOutputChannel,ahpTerminalCommandSource,agentHostTerminalService,agentHostPty}.ts`, kèm 3 test.
- Authentication:
  - `services/authentication/browser/authenticationMcp{Service,AccessService,UsageService}.ts`
  - `authenticationMcpAccessService.test.ts`
  - `contrib/authentication/browser/actions/manage{AccountPreferencesForMcpServer,TrustedMcpServersForAccount}Action.ts`
- Profile: `services/userDataProfile/browser/mcpProfileResource.ts`.
- Marketplace: `platform/customizationMarketplace/common/mcpGalleryMarketplaceProvider.ts`, kèm test, và `test/electron-browser/customizationMarketplaceService.test.ts`.
- editTelemetry: `test/browser/agentHostEditMarkerService.test.ts`. Bản gốc của `agentHostEditMarkerService.ts` được **sao** sang deleted/; xem phần editTelemetry bên dưới.
- `contrib/relauncher/test/browser/relauncher.test.ts`: test này chỉ kiểm tra các setting `chat.agentHost.*`.
- Build: `build/lib/test/agentHostDependencies.test.ts`.

## Đã sửa (bỏ import/đăng ký và tham chiếu)

### Điểm vào workbench
- `workbench.common.main.ts`: bỏ
  - `platform/mcp`: resource scanner, gallery, allowed servers
  - authenticationMcp*
  - `services/agentHost`, `platform/agentHost` (connections service, MCP OAuth metadata)
  - `contrib/mcp` (contribution và view)
  - import `chat/.../agentHost.contribution` và `remoteAgentHost.contribution`
- `workbench.desktop.main.ts`: bỏ `services/mcp`, `services/agentHost`, `platform/agentHost`, `contrib/canvases`, `contrib/mcp`.
- `workbench.web.main.ts`: bỏ `services/mcp`, `IMcpGalleryManifestService`, `IAgentHostService`, `IRemoteAgentHostService`, `IAgentHostDebugLogsExportService`, `webAgentHostEnablementService`.
- `contrib/terminal/terminal.all.ts`: bỏ chatAgentTools.

### Main process, shared process, CLI
- `code/electron-main/app.ts`: bỏ
  - AgentHostStarter, AgentHostProcessManager
  - NativeMcpDiscoveryHelper, McpGateway (service và channel)
  - xử lý link `parseExternalOpenSessionLinkUri`; agents window vẫn mở được qua new-session link
- `code/electron-utility/sharedProcess/sharedProcessMain.ts`: bỏ
  - MCP management (services và channel `mcpManagement`)
  - SSH, DevContainer và WSL remote agent host
  - AgentHostMcpOAuthMetadata
- `code/node/cliProcessMain.ts` và `cli.ts`, `platform/environment/{common,node}/argv.ts`: bỏ lệnh `--add-mcp`, nhóm help "Model Context Protocol", `--inspect-agenthost` và `--inspect-brk-agenthost`. `environmentService.ts`: bỏ `parseAgentHostDebugPort`.

### Server (`src/vs/server/node`)
- `serverServices.ts`: bỏ toàn bộ khối agent host (spawn/bridge/lazy) và MCP (management, gallery, discovery, gateway).
- `server.main.ts`, `remoteExtensionHostAgentServer.ts`: bỏ tham số `agentHostBridgeConnectionToken`.
- `serverEnvironmentService.ts`: bỏ các option `--agent-host-*`, biến môi trường bridge token và `mcpResource`. `remoteAgentEnvironmentImpl.ts`: bỏ `mcpResource`.

### API extension
- `extHost.api.impl.ts`: bỏ
  - `lm.registerMcpServerDefinitionProvider`, `onDidChangeMcpServerDefinitions`, `mcpServerDefinitions`, `startMcpGateway`
  - các export `McpHttpServerDefinition(2)`, `McpStdioServerDefinition(2)`, `McpToolAvailability`
- Giữ `McpToolInvocationContentData`: nó thuộc proposal `chatParticipantAdditions`, phần của phiên chat.
- `extHost.protocol.ts`: bỏ `ExtHostMcpShape`, `MainThreadMcpShape`, các kiểu IMcpAuthentication* và IAuthMetadataSource, cùng 2 proxy identifier.
- `extHost.common.services.ts`, `extHost.node.services.ts`, `extensionHost.contribution.ts`: bỏ đăng ký.
- `extHostTypes.ts`, `extHostTypeConverters.ts`: bỏ region MCP và namespace `McpServerDefinition`. `IParsedHookCommand` được định nghĩa tại chỗ (thay cho import từ agentPlugins).
- `vscode.d.ts`: bỏ `McpStdioServerDefinition`, `McpHttpServerDefinition`, `McpServerDefinition`, `McpServerDefinitionProvider` và `lm.registerMcpServerDefinitionProvider`.
- `extensionsApiProposals.ts`: bỏ `mcpServerDefinitions` và `mcpToolDefinitions`.
- `extensions.ts`: bỏ `IMcpCollectionContribution` và `contributes.mcpServerDefinitionProviders`.
- `extensionsRegistry.ts`: bỏ activation event `onMcpCollection`.
- `mainThreadAuthentication.ts`: inline hằng `mcp.enterpriseManagedAuth.idp`, interface cấu hình IdP và `mcpOAuthClientSecretStorageKey`, vì luồng XAA vẫn tham chiếu chúng.

### Terminal
- `terminal.contribution.ts`: bỏ `IAgentHostTerminalService`.
- Bỏ các setting `terminal.integrated.agentHostProfile.{linux,osx,windows}`, option `allowAgentHostShell` và nhánh xử lý trong `terminalProfileResolverService.ts`.
- `terminalContribExports.ts`: bỏ các setting của chatAgentTools (AutoApprove…, OutputLocation, AgentSandbox{Linux,Mac}FileSystem) và cấu hình `terminalChatAgentToolsConfiguration`. Các setting AgentSandbox từ `platform/sandbox` được giữ.
- `telemetry.contribution.ts`: bỏ case OutputLocation.
- `terminalProfileConfigurationTelemetry` (và test): bỏ 3 profile 'chat'.

### Cấu hình và policy
- `configurationRegistry.ts`: bỏ toàn bộ cơ chế đồng bộ `agentHost` (IAgentHostConfigurationSync, AgentHostConfigurationSyncScope, getAgentHostSyncConfigurations, thuộc tính schema `agentHost`).
- `request.ts`: bỏ `agentHost:` trên các setting http.proxy.
- `configurationExtensionPoint.ts`: bỏ kiểm tra thuộc tính `agentHost` và schema `settings.mcp`.
- mcp.json:
  - `services/configuration/common/configuration.ts`: bỏ `MCP_CONFIGURATION_KEY`, `mcpSchemaId` và các mục standalone của workspace và user.
  - `configuration.ts`, `configurationService.ts`: UserConfiguration không còn tham số `mcpResource`; folder configuration không còn đọc `mcp.json`.
  - `configurationEditing.ts`: bỏ mọi nhánh MCP.
  - `preferencesRenderers.ts`: bỏ McpSettingsRenderer và key `mcp`.
- Profile:
  - `platform/userDataProfile`: bỏ `mcpResource`, `ProfileResourceType.Mcp` và cờ `mcp` (gồm cả AGENTS_WINDOW_PROFILE_FLAGS).
  - `services/userDataProfile`: bỏ `IUserDataProfileTemplate.mcp`; init, import/export và Profiles editor (model và UI) không còn mục "MCP Servers".
  - `platform/remote/common/remoteAgentEnvironment.ts`, `remoteAgentEnvironmentChannel.ts`: bỏ `mcpResource`.
- `relauncher.contribution.ts`: bỏ theo dõi các setting `chat.agentHost.*` và `chat.editor.codex.preferAgentHost`.
- `policyExport`: bỏ trường `agentHost` (agentHostPolicySupport) khi xuất policy. Sửa `policyDto.ts` ở `src`.
- `developerActions.ts` (Policy Diagnostics), `policyDiagnosticsMarkdown.ts`: bỏ các mục Agent Runtime Resolution, Agent Host Policy Readiness và Chat Harness Enforcement, cùng hai cột readiness.

### Authentication
- `authenticationQuery.ts`, `authenticationQueryService.ts`: bỏ mọi query MCP:
  - `mcpServer()`/`mcpServers()` trên account, provider và service, cùng các interface `I*McpServer*Query`
  - `IActiveEntities.mcpServers`; `getEntityCount()` chỉ còn `{ extensions, total }`; `entityType` chỉ còn `'extension'`
- `authentication.contribution.ts`: bỏ 2 action MCP và khối comment AuthenticationMcpContribution.
- Test: `authenticationQueryService.test.ts`, `authenticationQueryServiceMocks.ts`, `extHostAuthentication.integrationTest.ts`:
  - Bỏ mock và test thuần MCP.
  - Bỏ test "retains context when selecting a new MCP account".
  - Các test hỗn hợp chỉ bỏ phần assert MCP; assert cho extension giữ nguyên.

### Các nơi khác
- `services/workspaces/common/workspaceTrust.ts`: bỏ ngoại lệ scheme `vscode-agent-host`. Ở test, bỏ các test agent-host và registered-authority, vì chúng dùng URI của agentHost.
- editTelemetry:
  - `agentHostEditMarkerService.ts` chỉ còn các kiểu và lớp lỗi dùng chung. Implementation đã gỡ, bản gốc ở deleted/.
  - `editSourceTrackingFeature.ts` truyền `undefined` thay cho marker service.
  - `editTelemetry.contribution.ts`: bỏ `agentHost:` trên setting.
- `customizationMarketplace`:
  - Bỏ nguồn "MCP Gallery".
  - `NativeCustomizationMarketplaceService` (desktop) giờ có 0 nguồn và 0 provider; trước đây MCP Gallery là provider desktop duy nhất.
  - Test sources dùng hằng cục bộ.
- `base/common/network.ts`: bỏ `Schemas.agentHostTerminal`.
- `base/node/nodeCompileCache.ts`, `build/lib/nodeCompileCache.ts`: bỏ kind `agent-host`. Nếu không, bước tạo node compile cache sẽ chờ một process không còn tồn tại.
- Test sửa theo:
  - Bỏ `mcpResource` trong profile hoặc remote env giả: storageMainService, storageService, workingCopyBackupService, debugConfigurationManager, userDataProfileMainService.
  - configurationRegistry(+TestUtils), configurationService: thêm helper `getGlobalConfigurationValue` cục bộ.
  - accountPolicyService: bỏ test "managed sandbox… Agent Host Copilot" và các import chat không còn dùng.
  - policyDiagnosticsMarkdown, serverConnectionToken.

### Build
- `build/next/index.ts`: bỏ entry point `vs/platform/agentHost/node/agentHostMain` và `diffWorkerMain` (desktop và server).
- `build/lib/test/policyConversion.test.ts`: bỏ test "every policy … declares an Agent Host status", vì export không còn ghi `agentHost`.

## Lỗi tsc còn lại (`npx tsc -p src --noEmit`)

Tổng cộng 1161 lỗi:
- 1155 lỗi trong `src/vs/workbench/contrib/chat/`
- 1 lỗi trong `src/vs/workbench/contrib/inlineChat/`
- 5 lỗi trong `src/vs/workbench/contrib/terminalContrib/chat/`

Không có lỗi nào ngoài các thư mục trên.

- `contrib/chat` và `inlineChat` thuộc phạm vi phiên chat. Lỗi nằm ở chỗ chat còn import agentHost, MCP, agentPlugins, canvases, chatAgentTools, authenticationMcp hoặc `TerminalContribSettingId.AutoApprove`…
- `terminalContrib/chat` có 5 lỗi:
  - 4 lỗi do import `chatAgentTools`: `terminalChatActions.ts`, `terminalChatService.ts` ×3.
  - 1 lỗi do import `platform/agentHost/common/meta/agentChatSurfaceMeta`: `terminalChatSessionResolver.ts`.
  - Người dùng đã chọn để nguyên thư mục này cho phiên chat hoặc điều phối; nó sẽ được gỡ cùng chat.

`cd build && npx tsc --noEmit` có các lỗi **có sẵn từ trước**, không do phiên này gây ra:
- Thiếu `build/lib/policies/policyDto.ts`, file được sinh bởi `copyPolicyDto`.
- `readFileSync` không dùng trong `gulpfile.vscode.linux.ts`.

## Còn sót, cần quyết định sau

1. **`terminalContrib/chat`** (xem trên).
2. **Rust CLI (`cli/`)** vẫn còn lệnh `agent` và agent-host: `cli/src/commands/agent*.rs`, `tunnels.rs`, `state.rs`, `constants.rs`, `args.rs`. Phiên này không đụng tới Rust. Server TS đã bỏ option `--agent-host-*`; nếu CLI truyền các option này, server chỉ cảnh báo "Ignoring option".
3. **Agents window / sessions**: vẫn còn kiểu agent-host trong:
   - `platform/chat/common/agentsWindowInvitation.ts`: `IAgentHostEditorState`
   - `platform/native` (`getAgentHostEditorState`/`updateAgentHostEditorState`) và `workbenchTestServices` (electron)
   - `openAgentsWindow` trong `app.ts`

   Đây là hạ tầng Agents window và chat, nên để phiên chat hoặc điều phối gỡ.
4. **Chuỗi và kiểu "agent-host" còn lại vô hại** (không import module đã xoá):
   - `platform/github/*` (component `'agent-host'` trong metadata)
   - `platform/otel/*`, `platform/telemetry/common/editTelemetry.ts`, `editor/common/textModelEditSource.ts`
   - `policy/common/managedSettings.ts` (`requiresManagedAgentHost`…), `notificationTelemetry`
   - `browserView`, `perfviewEditor`, `dnd.ts`, và một số test
5. **Extensions view**: views MCP (đăng ký ở `contrib/mcp`) đã mất. Vẫn còn:
   - context key `SearchMcpServersContext`
   - từ khoá truy vấn `@mcp` trong `extensionQuery.ts`, `extensionsViewlet.ts`, `extensionsViews.ts`
   - chuỗi mô tả "extensions and MCP servers" trong `extensions.contribution.ts`

   Tất cả đều vô hại; có thể dọn sau.
6. **XAA / enterprise-managed auth** (`extHostXaaAuthProvider.ts`, phần XAA trong `mainThreadAuthentication.ts`): trước đây chỉ luồng MCP gọi tới. Giờ đây là code chết, có thể gỡ trong đợt authentication sau.
7. **`platform/customizationMarketplace`**: phía desktop giờ rỗng. Toàn bộ module là marketplace customization của chat, nên gỡ cùng chat.
8. **`build/lib/policies/policyData.jsonc`** vẫn còn các trường `"agentHost": {status}`. Chúng sẽ biến mất khi chạy lại `npm run export-policy-data`. `build/lib/policies/policyDto.ts` (file sinh ra) vẫn còn trường `agentHost` tuỳ chọn.
9. **`build/lib/i18n.resources.json`** còn các mục `vs/workbench/services/agentHost`, `vs/workbench/services/mcp` và `vs/workbench/contrib/mcp`; nên bỏ khi dọn i18n.
10. Profile và cấu hình người dùng cũ có thể còn file `mcp.json` và cờ `useDefaultFlags.mcp`. Chúng giờ bị bỏ qua, không gây lỗi.

## Dependency đề xuất gỡ (CHƯA npm uninstall)

Không còn import nào trong `src` sau khi gỡ (chỉ còn trong deleted/):

| Package | Nơi khai báo | Ghi chú |
|---|---|---|
| `@devcontainers/cli` | package.json, remote/package.json | chỉ DevContainer agent host dùng |
| `ssh2`, `@types/ssh2` | package.json, remote/package.json | chỉ SSH remote agent host dùng |
| `ws`, `@types/ws` | package.json, remote/package.json | chỉ agentHost dùng (WebSocket server/client) |

Cần kiểm tra thêm trước khi gỡ:
- `tar`: `src` không còn dùng, nhưng `build/lib/npmPackage.ts` và `build/lib/util.ts` vẫn import → **giữ**.
- `@hpke/core`, `foundry-local-sdk`, `libsodium-wrappers`: không có import nào cả trong `src` lẫn deleted/; có thể đã chết từ các đợt trước, cần phiên điều phối xác nhận.

Không có package `@modelcontextprotocol/*` nào trong package.json.

## Đợt 2 ("gỡ nốt")

Đã làm thêm:
- **Extensions view**: gỡ context key `SearchMcpServersContext`, từ khoá `@mcp` (`extensionQuery.ts`, `extensionsViewlet.ts`, `extensionsViews.ts` và test), chuỗi "and MCP servers" trong `extensions.contribution.ts`. Giữ `SearchAgentPluginsContext` vì code chat vẫn dùng.
- **XAA / enterprise-managed auth**:
  - Chuyển `api/common/extHostXaaAuthProvider.ts` và test của nó sang deleted/.
  - Gỡ khỏi `extHost.protocol.ts`: `IXaaProviderDiscovery`, `$registerXaaAuthProvider`, `$promptForResourceClientSecret`.
  - Gỡ khỏi `extHostAuthentication.ts` (common và node): `_xaaAuthProviderCtor` và `$registerXaaAuthProvider`.
  - Gỡ khỏi `mainThreadAuthentication.ts`: `createXaa`, `$promptForResourceClientSecret`, các hằng mcp đã inline, và các inject `IConfigurationService`/`ISecretStorageService`.
  - Gỡ `createXaa?` và `createOrGetXaaProvider` khỏi `services/authentication` (interface, service, mock) và integration test.
  - Còn lại các helper ID-JAG trong `base/common/oauth.ts`; chúng vô hại.
- **`build/lib/policies/policyData.jsonc`**: bỏ tất cả 84 trường `"agentHost"`. Bỏ 19 policy của các setting không còn đăng ký:
  - `chat.agentHost.*`
  - `chat.mcp.*`
  - `mcp.enterpriseManagedAuth.idp`
- **`build/lib/i18n.resources.json`**: bỏ `services/agentHost`, `services/mcp`, `contrib/mcp`, `contrib/canvases`.

Sau đợt 2, `tsc` không còn lỗi nào liên quan MCP, agentHost, agentPlugins, canvases, chatAgentTools hay XAA. Các lỗi còn lại (khoảng 390) đều do phiên chat đang gỡ dở `contrib/chat`, `platform/chat`, `browserView`… Phiên chat đã xoá `terminalContrib/chat` và `platform/chat`.

Vẫn chưa làm:
- **Rust CLI** (`cli/src`): khoảng 9500 dòng code agent-host, nối chặt với `tunnels/control_server.rs` và `code_server.rs`. Máy không có `cargo`/`rustc` nên không thể kiểm chứng; sửa mù dễ làm hỏng build CLI.
- **`platform/native` (`AgentHostEditorState`) và `workbenchTestServices` (electron)**: phiên chat đã xoá `platform/chat/common/agentsWindowInvitation.ts` và đang sửa tiếp. Để phiên chat xử lý để tránh sửa chồng.
- **`MANAGED_ALLOW_MANAGED_MCP_SERVERS_ONLY_CONFIG`** trong `platform/policy/common/managedSettings.ts`, và các chuỗi "agent-host" vô hại (otel, github, telemetry).
- **Dependency**: vẫn chỉ đề xuất, vì quy tắc là không npm uninstall.
