# Gỡ vscode-cdn.net, emergencyAlert, devDeps component-explorer/vscode-perf

Ngày: 2026-12-08. Chỉ làm bản desktop. Sao lưu mọi thứ đã xoá hoặc sửa ở
`/tmp/claude-1000/s/642213100251/scratchpad/backup/` (scratchpad, có thể mất khi khởi động lại máy; bản gốc vẫn xem được bằng `git show HEAD:<path>`).
Không dùng git để thay đổi gì.

## 1. vscode-cdn.net / webviewContentExternalBaseUrlTemplate

**Desktop không cần template.** `NativeWorkbenchEnvironmentService`
(`src/vs/workbench/services/environment/electron-browser/environmentService.ts:112`)
ghi đè getter `webviewExternalEndpoint` và trả về `vscode-webview://{{uuid}}`, tức là protocol cục bộ.
Getter ở bản browser chỉ chạy trên web.

| File | Thay đổi |
|---|---|
| `product.json` | Bỏ `webviewContentExternalBaseUrlTemplate` (trỏ tới `{{uuid}}.vscode-cdn.net/insider/...`). `linkProtectionTrustedDomains` vốn không có vscode-cdn.net. |
| `src/vs/workbench/services/environment/browser/environmentService.ts` | Bỏ fallback cứng `https://{{uuid}}.vscode-cdn.net/{{quality}}/{{commit}}/...` và commit mặc định `ef65ac1b…`. Khi không cấu hình thì trả `''`, và `webviewElement.ts` sẽ throw lỗi rõ ràng "webviewExternalEndpoint has not been configured" (fail-closed). Không dùng fallback same-origin cục bộ vì webview sẽ chung origin với workbench, mất cách ly bảo mật. |
| `src/vs/server/node/webClientServer.ts` | CSP `frame-src 'self' https://*.vscode-cdn.net data:` đổi thành `frame-src 'self' data:`. |
| `build/gulpfile.vscode.ts` | Bỏ `sourceMappingURLBase` (`main.vscode-cdn.net/sourcemaps/...`). Các bundle min không còn bị viết lại `sourceMappingURL`. Bỏ bước `rewriteSourceMappingURL` cho node_modules khi đóng gói (bước này chạy cả ngoài CI). Bỏ `useCdnSourceMapsForPackagingTasks` và `jsFilter`, vì không còn dùng. |
| `build/gulpfile.reh.ts`, `build/gulpfile.vscode.web.ts` | Bỏ tham số sourcemap base URL vscode-cdn. |
| `build/gulpfile.extensions.ts` | Bỏ `getBaseUrl`, `rewriteTsgoSourceMappingUrlsIfNeeded` (luôn gọi với `false`, tức là code chết), `sourceMappingURL` trỏ CDN, và `commit`/`getVersion` không còn dùng. Sourcemap của extension giờ dùng comment tương đối mặc định. |
| `build/lib/util.ts` | Xoá `rewriteSourceMappingURL()` (không còn ai dùng). |
| `build/lib/extensions.ts` | Xoá 2 dòng comment chứa URL CDN. |
| `build/next/test/source-map-url.test.ts` | Đổi URL mẫu thành `https://example.com/...` (15/15 test pass). |

**Giữ lại, có chủ ý:** `webviewResourceBaseHost = 'vscode-cdn.net'` trong
`src/vs/workbench/contrib/webview/common/webview.ts`. Đây là host ảo
(`*.vscode-resource.vscode-cdn.net`) mà `asWebviewUri()` sinh ra. Service worker trong
`webview/browser/pre/service-worker.js` chặn và phục vụ các request này từ máy cục bộ, không có request nào ra mạng.
Đổi giá trị này sẽ làm hỏng các extension hard-code chuỗi đó. Test `extHostWebview.test.ts`,
`resourceLoading.test.ts` và `remoteResourceResponse.test.ts` chỉ chứa chuỗi mẫu, nên giữ nguyên.

Ảnh hưởng tới web/server-web: vì không còn endpoint mặc định, webview trên bản web/`code-server`
sẽ không chạy cho tới khi đặt `webviewEndpoint` hoặc `webviewContentExternalBaseUrlTemplate` trỏ tới host tự quản lý. Desktop và Remote SSH/WSL không bị ảnh hưởng.

## 2. emergencyAlert

- Xoá `src/vs/workbench/contrib/emergencyAlert/` (1 file, chỉ có `electron-browser`).
- Bỏ import và comment `// Emergency Alert` trong `workbench.desktop.main.ts`.
- Bỏ `emergencyAlertUrl` trong `src/vs/base/common/product.ts`.
- Module này không có mục nào trong `i18n.resources.json` hay các danh sách `.eslint-allowed-*`.

## 3. devDependencies

- `package.json` gốc: bỏ `@vscode/component-explorer`, `@vscode/component-explorer-cli`, `@vscode/vscode-perf`.
- `build/vite/vite.config.ts`: bỏ import và plugin `componentExplorer(...)`.
- `build/rspack/rspack.serve-out.config.mts`: bỏ `ComponentExplorerPlugin`, nhánh `COMPONENT_EXPLORER_STATIC_BUILD`
  (CopyRspackPlugin cho icon theme, trang `___explorer.html`) và import `CopyRspackPlugin`.
- Người dùng đồng ý xoá:
  - `src/vs/workbench/test/browser/componentFixtures/` (40 file, khoảng 10.7k dòng; `fixtureUtils.ts` import `@vscode/component-explorer`)
  - `build/lib/screenshotDiffReport.ts`, `build/lib/screenshotBlocksCi.ts`, `build/lib/screenshotComment.ts`
    và `build/lib/test/screenshotComment.test.ts` (công cụ CI chụp ảnh fixture, không ai import).
- `npm install` ở gốc: **thành công** (added 2, removed 83). `package-lock.json` không còn mục
  component-explorer hay vscode-perf. Postinstall không làm đổi nội dung lock của các thư mục con.
- **Còn lại, chưa làm:** `build/vite/package.json` (`@vscode/component-explorer`, `-vite-plugin`) và
  `build/rspack/package.json` (`@vscode/component-explorer`, `-webpack-plugin`) vẫn khai báo các dep này
  nhưng không còn dùng. Muốn gỡ thì sửa 2 file đó rồi chạy `npm install` trong từng thư mục. Cả hai đều là dev server cho bản web (xem mục 4).

## Kiểm chứng

- `npx tsc -p src --noEmit`: 0 lỗi.
- `npx tsc -p build --noEmit`: 20 lỗi, đúng là 20 lỗi cũ (policyDto.ts, readFileSync, repoRoot,
  ensureAgentHarnessLink…). Không có lỗi mới.
- `eslint` trên các file đã sửa: sạch.
- `node --test build/next/test/source-map-url.test.ts`: 15/15 pass.

## 4. Các phần chỉ phục vụ bản web (CHỈ LIỆT KÊ, chưa xoá)

Server REH (`src/vs/server/**`, `resources/server/bin/**`, `gulpfile.reh.ts` target `reh`) vẫn
cần cho Remote SSH/WSL/Container của desktop, **không gỡ**.

| Nhóm | File | Số file | Rủi ro khi gỡ |
|---|---|---|---|
| Entry workbench web | `src/vs/workbench/workbench.web.main.ts`, `workbench.web.main.internal.ts`, `browser/web.main.ts`, `web.api.ts`, `web.factory.ts` | 5 | Thấp. `web.api.ts` định nghĩa type `IWorkbenchConstructionOptions`, mà khoảng 5 file ngoài entry đang import (`environment/browser/environmentService.ts`, `debug/browser/extensionHostDebugService.ts`, `browserRemoteResourceHandler.ts`…), nên phải chuyển type sang nơi khác trước. |
| Contribution `*.web.*` chỉ web.main import | `browser/parts/dialogs/dialog.web.contribution.ts`, `contrib/{extensions,performance,processExplorer,terminal,webview}/browser/*.web.contribution.ts`, `contrib/welcomeBanner/`, `contrib/remote/browser/remoteStartEntry.contribution.ts`, `contrib/preferences/browser/keyboardLayoutPicker.ts` | khoảng 10 | Thấp. Đếm import cho thấy 0 chỗ dùng ngoài web.main. |
| Service chỉ web dùng | `services/extensionManagement/browser/webExtensionsScannerService.ts`, `services/extensions/browser/extensionService.ts`, `services/host/browser/browserHostService.ts`, `services/textfile/browser/browserTextFileService.ts`, `services/themes/browser/browserHostColorSchemeService.ts`, cùng khoảng 10 service `browser/` khác chỉ web.main đăng ký (workspacesService, localeService, integrityService, fileDialogService…) | khoảng 15–25 | Trung bình. Nhiều lớp `Browser*` là lớp cha của bản `Native*` trên desktop (vd. `BrowserTextFileService`, `BrowserLifecycleService`, `AbstractFileDialogService`). Phải soát từng lớp, không xoá theo thư mục. `IWebExtensionsScannerService` còn được inject ở phần common của extensionManagement. |
| Trang khởi động web | `src/vs/code/browser/workbench/` (workbench.ts, workbench.html, workbench-dev.html, callback.html) | 4 | Thấp với desktop. Đây là entry của `code-web`/`code-server` và dev server rspack. |
| Server web client | `src/vs/server/node/webClientServer.ts` (đi kèm `remoteExtensionHostAgentServer.ts`), target build `reh-web`/`server-web` trong `gulpfile.reh.ts`, `gulpfile.vscode.ts` (`esbuild-vscode-reh-web-min`), `build/next/index.ts` | 1 + nhiều hunk | Trung bình. Phải gỡ phần khởi tạo `WebClientServer` khỏi agent server mà không làm hỏng REH. |
| Phụ thuộc web của server | `remote/web/` (package.json, lock, .npmrc) | 3 | Thấp. Chỉ phục vụ bundle `reh-web`/`web`, nhưng `build/npm/postinstall.ts` và `dirs.ts` có liệt kê thư mục này. |
| Tài nguyên PWA | `resources/server/manifest.json`, `favicon.ico`, `code-192.png`, `code-512.png` | 4 | Thấp. Phần còn lại của `resources/server/bin*` thuộc REH (helpers/browser.sh dùng cho `$BROWSER` trong terminal remote), cần giữ. |
| Build web | `build/gulpfile.vscode.web.ts`, các script `compile-web`/`watch-web`/`*-webd` trong package.json | 1 + script | Thấp. |
| Dev server web | `build/vite/` (12 file, npm project riêng), `build/rspack/` (5 file, npm project riêng, `npm run serve-out-rspack`) | 17 | Thấp. Chỉ phục vụ chạy workbench trong trình duyệt. |
| Script chạy web | `scripts/code-web.sh`, `code-web.js`, `code-web.bat`, devDep `@vscode/test-web` | 3 + dep | Thấp. Cần `npm install` lại sau khi gỡ dep. |
| Bản browser của extension | `extensions/*/esbuild.browser.mts`, `tsconfig.browser.json`, `src/browser/` (khoảng 15 extension, khoảng 36 file cấu hình, khoảng 8 thư mục `browser`), cùng trường `"browser"` trong package.json của extension | khoảng 50+ | Cao. Desktop vẫn có web-worker extension host, và một số extension (vd. html/json/css language server) có code browser dùng chung với node. Nên để làm sau cùng, kiểm từng extension một. |

Tổng ước lượng: khoảng 60–80 file trong core (không tính extension) cộng khoảng 50 file cấu hình/browser của extension.
Gợi ý thứ tự gỡ, rủi ro tăng dần: dev server (vite/rspack) và scripts, rồi gulpfile.vscode.web và remote/web, rồi
workbench.web.main và các `*.web.contribution`, rồi server web client, sau đó các service `Browser*` (soát kế thừa), cuối cùng là bản browser của extension.
