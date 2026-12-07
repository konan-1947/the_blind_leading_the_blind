# Báo cáo gỡ chat AI

Phạm vi: gỡ chat, inline chat, language model và các phần AI đi kèm khỏi bản fork VS Code 1.143.1. Mục tiêu là để extension "AI CLI Diff View" làm chức năng AI chính.

Ràng buộc đã giữ:
- Không `rm`: file bị xoá được `mv` sang `/tmp/claude-1000/s/978295404121/scratchpad/deleted/chat/`, giữ nguyên đường dẫn tương đối từ gốc repo.
- Không dùng git index, không `npm install`, không `npm run compile`.
- Không đụng phạm vi MCP/agentHost.

## Kết quả kiểm chứng

- `npx tsc -p src --noEmit`: **0 lỗi**. Trước đợt này là 1.161 lỗi, phần lớn do chat còn import MCP/agentHost đã bị phiên kia gỡ.
- `tsc --noEmit` cho `extensions/git`, `markdown-language-features`, `mermaid-markdown-features`, `ipynb`: 0 lỗi.
- Đã quét import CSS tương đối trỏ tới file không tồn tại: không còn.
- `ExtHostContext`/`MainContext`: mọi định danh còn lại đều được đăng ký. Đây là điều kiện để `rpcProtocol.assertRegistered` không lỗi lúc chạy.
- **Chưa** chạy unit test, chưa chạy thử ứng dụng.
- Đã chuyển đi 1.404 file, khoảng 410 nghìn dòng TS.

## Quyết định của người dùng (hỏi trong tab)

- `vscode.chat` / `vscode.lm`: **gỡ hẳn** khỏi `vscode.d.ts`, không để no-op.
- Integrated Browser (`browserView`): **gỡ toàn bộ**.
- Gỡ thêm: API đề xuất AI, welcome/onboarding AI, editTelemetry AI stats, Speech.

## Đã gỡ

### Lõi chat

- `contrib/chat` (khoảng 1.000 file), `contrib/inlineChat`, `services/chat` (chatEntitlement), `platform/chat`.
- `contrib/terminalContrib/chat`; trong terminal: `chatTerminalCommandMirror`, `terminalTabsChatEntry`, `terminalContribChatExports`.
- Notebook: `contrib/chat`, `controller/chat`, `cellParts/chat`, `cellDiagnostics` (Fix/Explain lỗi ô bằng chat), `emptyCellEditorHint`, `notebookOriginalModelRefFactory`, 3 file CSS chat.
- Chat context provider:
  - `debugChatIntegration`, `markersChatContext`, `scmHistoryChatContext`, `searchChatContext`.
  - LM tool: `testingChatAgentTool`, `installExtensionsTool`, `searchExtensionsTool`.
- `contrib/imageCarousel`: chỉ chat mở nó, qua lệnh ẩn `workbench.action.chat.openImageInCarousel`.
- `extensions/prompt-basics`.

### AI phụ

- `contrib/speech`, `contrib/editTelemetry`, `contrib/onboarding` (cùng `diffEditorTryout`, `releaseNotesTryouts`), `contrib/welcomeAgentSessions`, `contrib/remoteCodingAgents`.
- `services/aiEmbeddingVector`, `aiRelatedInformation`, `aiSettingsSearch`, `agentEditorComments`.
- `contrib/inlineCompletions/.../inlineCompletionLanguageStatusBarContribution.ts`: trạng thái Copilot trên status bar. API inline completions vẫn giữ.

### Integrated Browser

- `platform/browserView`, `contrib/browserView`, `services/browserView` (playwright).
- Bỏ đăng ký service/channel trong `code/electron-main/app.ts`, kênh `playwright` trong `sharedProcessMain.ts`, nhánh `BrowserSession` trong `auth.ts`.
- Build: bỏ `preload-browserView` khỏi `build/next/standalone.ts` (kèm test), `build/checker/layersChecker.ts`, `build/checker/tsconfig.electron-browser.json`.
- `extensions/simple-browser` tự quay về webview của chính nó khi không có lệnh `workbench.action.browser.open`.

### API cho extension

- `vscode.d.ts`:
  - Xoá toàn bộ khối Chat/LanguageModel: namespace `chat`, `lm`, `ChatParticipant`, `LanguageModelChat*`, `LanguageModelTool*`, `ChatRequestTurn`... (khoảng 1.480 dòng).
  - Xoá `ExtensionContext.languageModelAccessInformation`.
- Chuyển đi 39 file `vscode.proposed.*.d.ts`:
  - `chat*` (15 file, gồm cả `chatTab`), `languageModel*` (8 file).
  - `defaultChatParticipant`, `contribChatEditorInlineGutterMenu`, `contribLanguageModelToolSets`.
  - `aiRelatedInformation`, `aiSettingsSearch`, `agentEditorComments`, `agentSessionsWorkspace`.
  - `browser`, `speech`, `embeddings`, `interactive` (chỉ có `transferActiveChat`), `mappedEditsProvider`, `toolInvocationApproveCombination`, `toolProgress`, `remoteCodingAgents`.
  - Cập nhật `extensionsApiProposals.ts` tương ứng.
- `extHost.api.impl.ts`:
  - Bỏ namespace `chat`, `lm`, `ai`, `speech`, `interactive`.
  - Bỏ `window.createAgentEditorComments`, `createChatStatusItem`, `activeChatPanelSessionResource`, toàn bộ `browserTabs`/`openBrowserTab`, `workspace.isAgentSessionsWorkspace`.
  - Bỏ khoảng 100 kiểu export `Chat*`/`LanguageModel*`/`Speech*`.
- `extHost.protocol.ts`:
  - Bỏ khoảng 120 shape/DTO cùng 37 proxy identifier (MainThread/ExtHost: Chat*, LanguageModels, LanguageModelTools, Embeddings, CodeMapper, Speech, Browsers, BrowserTunnelProxy, Ai*, AgentEditorComments).
  - Bỏ `TabInputKind.ChatEditorInput`.
- Chuyển đi 22 file `mainThread*`, 19 file `extHost*` và 7 file test tương ứng.
- Sửa:
  - `extHostTypes.ts`, `extHostTypeConverters.ts`: bỏ các lớp/converter chat.
  - `extHostApiCommands.ts`: bỏ `vscode.editorChat.start`, `vscode.extensionPromptFileProvider`.
  - `extHostEditorTabs`, `mainThreadEditorTabs`, `mainThreadWebviewManager`.
  - `mainThreadLanguageFeatures`: bỏ AI edit telemetry của inline completions.
  - `extHostExtensionService`, `extHost.common/node.services`, `viewsExtensionPoint`.
  - `menusExtensionPoint`: bỏ 16 điểm menu `chat/*`, `chatSessions/*`, `agents/*`, `editor/context/chat`.

### Extension tích hợp

- `git`: bỏ proposal `agentSessionsWorkspace` và 6 nhánh `workspace.isAgentSessionsWorkspace`; hành vi cửa sổ thường giữ nguyên.
- `markdown-language-features`: bỏ proposal `agentEditorComments`. `#wireComments` thành no-op: không có comment và không nhận comment mới.
- `mermaid-markdown-features`: bỏ `chatOutputRenderer.ts`, contribution `chatOutputRenderers`/`languageModelTools` và 2 proposal. Phần preview Markdown/notebook giữ nguyên.
- `ipynb`: bỏ lệnh "Add Cell Output to Chat".

### Các điểm chat bám vào nơi khác

Phần lớn do 2 fork làm song song.

- **Terminal**: chat, inline chat, mirror, tab entry chat, "Attach to Chat" trong decoration, context key dictation, `ChatHasHiddenTerminals`. Gợi ý ban đầu (initial hint) chỉ còn phần suggest.
- **SCM**: bỏ "Generate Commit Message", "Resolve Conflicts with AI" và chat context. `SCMHistoryItemTransferData` chuyển vào `scmHistoryViewPane.ts`, nên kéo-thả trong Source Control Graph vẫn chạy.
- **Tasks**: "Fix with AI".
- **Editor/code**:
  - Hint "Generate code" ở editor trống.
  - Đính kèm symbol/outline vào chat trong quick access.
  - "Ask in Chat" và AI related info trong command palette.
  - "Open Quick Chat" trong Quick Open.
  - "Ask @vscode".
  - Mục "Open Chat" trên watermark.
  - Setting `commandPalette.showAskInChat`, `experimental.askChatLocation`, `experimental.enableNaturalLanguageSearch`.
- **Notebook**: InlineChatController, `CTX_INLINE_CHAT_FOCUSED`, setting `notebook.experimental.generate`, `notebook.cellFailureDiagnostics`.
- **Accessibility**: setting speech/voice, trợ giúp chat edit và dictation, code block của chat trong accessible view.
- **Layout / titlebar**: bỏ tự mở auxiliary bar cho chat, `agentSessionsWelcomePage`, chế độ compact của agents control, unified agents bar trong quick access.
- **Welcome / walkthrough**:
  - Bỏ banner agents.
  - Bỏ `workbench.welcomePage.experimentalOnboarding`; setting này mặc định `true` và đang chặn walkthrough cổ điển.
  - Bỏ "Generate New Workspace...".
  - Bỏ giá trị `agentSessionsWelcomePage` trong `workbench.startupEditor`.
- **Settings editor**: bỏ toàn bộ tìm kiếm AI/embeddings, toggle AI, nhóm TOC "Chat" và `@feature:chat`.
- **Extensions view**: bỏ 4 action Enable/Disable AI Features, LM tool và cập nhật plugin chat.
- **Issue reporter**: bỏ nút tạo tiêu đề bằng AI.
- **Release notes**: bỏ "Try this" (onboarding).
- **Platform**:
  - `INativeHostService` bỏ các API Agents Window invitation/AgentHostEditorState.
  - Jump list Windows bỏ mục "Agents Window".
- **Services**:
  - `assignmentFilters`: không còn entitlement. `GitHubCoreAssignmentsFilterProvider` trả giá trị mặc định.
  - `extensionEnablementService`: bỏ migration tắt/bật extension chat.
  - `accountPolicyGateContribution`: bỏ `setForceHidden`.
  - `managedSettingsUpdate.contribution`: banner luôn ẩn, giống hành vi trước đây khi `chat.disableAIFeatures=true`.
- **Test helper**: `workbenchTestServices` (cả 3 bản), `fixtureUtils`.
- **Test đã chuyển đi**: `assignmentFilters.test.ts` (toàn bộ về entitlement Copilot), `managedSettingsUpdate.test.ts` (hành vi đã đổi), `extHostBrowsers.test.ts`, `releaseNotesEditor.test.ts`, `aiStats`/`spotlightOverlay`/`imageCarousel` fixture.
- `build/lib/i18n.resources.json`: bỏ 11 mục thư mục đã gỡ.

## Secondary side bar (auxiliary bar)

Phần part và layout của auxiliary bar không bị gỡ. Khi không còn view container nào để khôi phục, layout tự ẩn auxiliary bar (`layout.ts`, nhánh `containerToRestore.auxiliaryBar`). View của extension sau khi `workbench.action.moveView` vào vẫn được khôi phục, và `workbench.action.closeAuxiliaryBar` vẫn có. Setting `workbench.secondarySideBar.defaultVisibility` giữ mặc định `visibleInWorkspace`. **Chưa chạy thử thực tế.**

## Còn sót / chưa chắc

- Khoảng 177 file TS còn chữ "chat", phần lớn là tên biến hoặc chú thích. Có ý nghĩa thì có:
  - Các setting còn đăng ký nhưng không ai dùng: `accessibility.verbosity.panelChat/inlineChat/terminalChat`, `accessibility.signals.chat*`, `workbench.settings.showAISearchToggle`.
  - `chatHeight` trong cell view model của notebook, luôn bằng 0.
  - `showAiResults`/`SearchResultIdx.Embeddings` trong `settingsTreeModels.ts`.
  - `UpdateTitleBarChatInProgressContext`, luôn `false`.
  - CSS `.compact-mode` trong titlebar, CSS `wizard-ai-title-btn`.
  - Hàm nhóm profile "AI" trong `terminalMenus.ts`.
- `ExtensionEnablementService._chatExtensionId` còn, nhưng luôn `undefined` vì `product.json` không có `defaultChatAgent`.
- Đề xuất `aiTextSearchProvider` (`workspace.registerAITextSearchProvider`, `AISearchKeyword`) **còn nguyên**, vì gắn với search service lõi. `codeActionAI` (`CodeAction.isAI`) và `agentsWindowConfiguration` cũng còn.
- `editor/contrib/inlineCompletions/.../renameSymbolProcessor.ts` gọi `github.copilot.nes.*`; chỉ chạy khi có provider NES. `services/inlineCompletions/inlineCompletionsUnification.ts` (thử nghiệm Copilot) còn.
- Hạ tầng cửa sổ Agents/Sessions (`isSessionsWindow`, `IsSessionsWindowContext`, `agentsWindow` trong cấu hình, `agentsTelemetryAppName`) còn, vì là hạ tầng chung hoặc thuộc telemetry.
- Setting agent sandbox `chat.agent.sandbox.*` (trong `platform/sandbox`) chưa đụng. `platform/networkFilter` giữ vì `webContentExtractor` dùng.
- Test có thể fail khi chạy (chỉ đã type-check): các test network-domain trong `settingsTree*.test.ts` trước dựa vào cấu hình chat; `accountPolicyGateContribution.test.ts` đã bỏ phần kiểm `forceHidden`.
- Accessibility signal âm thanh của chat (`chatEditModifiedFile.mp3`...) còn trong `platform/accessibilitySignal`.

## Lỗi tsc còn lại

Không có. `npx tsc -p src --noEmit` = 0 lỗi tại thời điểm kết thúc, tính cả thay đổi của phiên MCP lúc đó.

## Sự cố / chồng lấn với phiên MCP

- `build/lib/i18n.resources.json`: script lọc mục i18n lỡ xoá cả những mục không thuộc chat. Tôi đã khôi phục file từ `source-before-chat-removal.tgz` rồi chỉ xoá mục chat. Hệ quả là 3 mục mà phiên MCP đã xoá trước đó quay lại: `vs/workbench/services/agentHost`, `vs/workbench/services/mcp`, `vs/workbench/contrib/mcp`. Tôi không xoá lại vì đó là phạm vi MCP; đã báo phiên điều phối. Nếu trước đó phiên MCP còn sửa gì khác trong file này thì cần kiểm tra lại.
- `workbench.common.main.ts`: tôi gộp các dòng trống liên tiếp (3 dòng trở lên thành 1 dòng trống). Chỉ thay đổi định dạng.
