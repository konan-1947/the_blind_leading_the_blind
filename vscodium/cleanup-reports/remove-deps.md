# Gỡ dependency không còn dùng

Ngày: 2026-12-07. Không dùng git để thay đổi gì; git chỉ dùng để đọc.

## Cách rà

- Với mỗi dependency trong `package.json`, `remote/package.json`, `remote/web/package.json` và `extensions/*/package.json`, grep tên package (chuỗi cố định, nên bắt cả import động và chuỗi trong build) trong `src build extensions scripts cli test remote .eslint-plugin-local .vscode eslint.config.js gulpfile.mjs .vscode-test.js`. Bỏ qua `node_modules`, `out`, lockfile, `*.tsbuildinfo`, `build/loader.min` (file minify cũ) và dữ liệu test perf.
- Với devDependency, kiểm tra thêm phần `scripts` và tên `bin` của package. Ví dụ: `npm-run-all2` dùng trong scripts; `eslint-formatter-compact` được `build/eslint.ts` gọi qua `loadFormatter('compact')`.
- Với ứng viên có tham chiếu, đọc từng chỗ để xem đó là import thật hay chỉ là allowlist, ignore-glob, comment hoặc test.

## Đã gỡ

### `package.json` (gốc)

dependencies:
- `@devcontainers/cli`, `ssh2`, `ws`, `foundry-local-sdk`, `@vscode/deviceid`, `tas-client`
- `@hpke/core`, `libsodium-wrappers`
- `@microsoft/dev-tunnels-connections`, `-contracts`, `-management`, `-ssh`, `-ssh-tcp`: không còn import nào trong TS. Tunnel hiện do CLI Rust xử lý; Rust dùng crate git riêng, không dùng npm.

devDependencies:
- `@types/ssh2`, `@types/ws`
- `os-browserify`, `json-schema-to-typescript`: không có tham chiếu nào trong toàn repo, kể cả scripts và bin `json2ts`.

allowScripts:
- `foundry-local-sdk@2.0.1`, `ssh2`, `cpu-features`, `@vscode/deviceid@0.1.5`
- `bufferutil@4.1.0`, `utf-8-validate@5.0.10`: chỉ do `ws`/`websocket` kéo vào, nay đã ra khỏi cây.
- `koffi@3.2.1`, `protobufjs@7.6.5`: đã không có trong lockfile từ trước (mục cũ còn sót).

overrides:
- `koffi`, `node-gyp-build`: hai package này không còn trong cây.

### `remote/package.json`

- dependencies: `@devcontainers/cli`, `ssh2`, `ws`, `@vscode/deviceid`, `tas-client`, `@hpke/core`, `libsodium-wrappers`.
- allowScripts: `ssh2`, `cpu-features`, `@vscode/deviceid@0.1.5`, `koffi@3.2.1`.
- overrides: `koffi`, `node-gyp-build`.

### `remote/web/package.json`

- `tas-client`.

### `@microsoft/1ds-core-js`, `@microsoft/1ds-post-js`, `@vscode/extension-telemetry`

Đã không còn trong package.json nào trước phiên này. Extension dùng `noopTelemetryReporter`. Chỉ còn chuỗi trong fixture diff test (`src/vs/editor/test/node/diffing/fixtures`) và `build/loader.min`; cả hai đều là dữ liệu, không phải import.

## Sửa kèm ngoài package.json

- `build/.moduleignore`: bỏ khối `@vscode/deviceid/**`, khối `ssh2/**`, `cpu-features/**`, và khối `utf-8-validate`/`bufferutil` (cùng comment).
- `build/gulpfile.vscode.ts`: bỏ glob unpack `'**/@devcontainers/cli/**'` và comment đi kèm.
- `eslint.config.js`:
  - Trong allowlist `hasNode` chung: bỏ `@microsoft/dev-tunnels-contracts`, `@microsoft/dev-tunnels-management`, `ssh2`, `tas-client`, `ws`.
  - Bỏ `'tas-client'` ở 3 khối `platform/*`, `editor`/`workbench` common.
  - **Cố ý để lại** các mục nằm trong khối `src/vs/platform/agentHost/~` (`tas-client`, `libsodium-wrappers`, `@hpke/core`, `websocket`) và khối `vs/sessions` (`dev-tunnels-*`). Hai khối đó thuộc phiên (a), sẽ bị xoá cả khối khi phiên (a) dọn.
- `src/vs/platform/environment/test/node/nativeModules.integrationTest.ts`: bỏ test `@vscode/deviceid`, vì đây là chỗ import duy nhất còn lại. Nếu không bỏ thì tsc báo lỗi thiếu module.

## Giữ lại (có cân nhắc)

- `tar`: `build/lib` vẫn dùng.
- `chrome-remote-interface` vẫn có `ws` lồng riêng (`chrome-remote-interface/node_modules/ws`).
- `@playwright/cli` (bin `playwright-cli`) và `@vscode/component-explorer-cli` (bin `component-explorer`): công cụ dev chạy tay; `component-explorer-cli` có nhắc trong scripts `install-*-component-explorer`. Chưa chắc là không dùng nên giữ.
- Dependency của extension: không gỡ cái nào. Vài cái trông như không dùng nhưng có lý do giữ:
  - `@types/mocha` (git) và `@types/vscode-webview` (simple-browser) là kiểu ambient.
  - `@vscode/markdown-it-katex` (markdown-language-features) cung cấp `katex` cho `markdown-editor-src/editor.ts` qua hoisting.
  - `punycode` (markdown-language-features), `vscode-uri` (git), `jsdom`/`@types/jsdom` (notebook-renderers) đã không có tham chiếu từ upstream, không liên quan đợt dọn này. Có thể gỡ sau nếu muốn.
  - `vscode-tas-client` (typescript-language-features) vẫn được import trong `experimentationService.ts` và `experimentTelemetryReporter.ts`.

## npm install

- `pgrep` chỉ thấy `npm run mcp` và `npm run dev:remote`, cả hai chạy ở thư mục khác (`~/code_dao/ctb3d`). Không có tsc/gulp nào của repo này.
- `npm install` ở gốc chạy 2 lần (lần 2 sau khi bỏ thêm override/allowScripts cũ), cả hai exit 0. `postinstall` tự cài lại `remote/` và các extension. Không lockfile nào của extension bị đổi.
- Chạy thêm `npm install` ở `remote/web/` (postinstall không cài lại thư mục này) và `remote/`: thành công.
- Thay đổi lockfile (chỉ có gỡ, không thêm package nào):
  - `package-lock.json`: −66 package (gồm ssh2, ws, websocket, axios, prettier, foundry-local-sdk, libsodium…).
  - `remote/package-lock.json`: −21.
  - `remote/web/package-lock.json`: −1 (`tas-client`).
- Ghi chú: lần `npm install` trực tiếp trong `remote/` đã cài lại 2 prebuild `@parcel/watcher-linux-x64-{glibc,musl}` mà postinstall thường xoá. Thay đổi này chỉ nằm trong `node_modules`, không ảnh hưởng lockfile, và tôi không xoá chúng.

## Kiểm chứng

| | Trước | Sau |
|---|---|---|
| `npx tsc -p src --noEmit` | 0 lỗi | 0 lỗi |
| `npx tsc -p build --noEmit` | 20 lỗi | 20 lỗi, giống hệt từng dòng |

Lỗi build là lỗi có sẵn từ trước; báo cáo nói 22, lúc chạy baseline chỉ còn 20. `node --check eslint.config.js` OK.
