# Xoá nhóm 2: test và đồ phát triển VS Code

Không dùng `rm`. Mọi mục được `mv` (giữ đường dẫn tương đối) sang
`/tmp/claude-1000/s/978295404121/scratchpad/deleted/group2/`.
Thư mục này nằm trong `/tmp`, có thể mất khi khởi động lại.

## Đã chuyển đi

- `extensions/`: `vscode-colorize-tests`, `vscode-api-tests`, `vscode-test-resolver`, `vscode-colorize-perf-tests`
- `.vscode/`: `extensions/`, `notebooks`, `searches`, `launch.json`, `tasks.json`, `shared.code-snippets`, `cglicenses.schema.json`, `extensions.json` (giữ `settings.json`)
- `test/`: `smoke`, `sanity`, `integration`, `scenario`, `mcp`, `monaco`, `automation`, `componentFixtures`, `cgmanifest.json`
- `scripts/`: `test-web-integration.{sh,bat}`, `test-remote-integration.{sh,bat}`
- Thêm theo quyết định của người dùng (vì import `test/integration/electron/testrunner`):
  `src/test/` của `configuration-editing`, `emmet`, `ipynb`, `git`, `markdown-language-features`, `npm`,
  `notebook-renderers`, `typescript-language-features`, và `typescript-language-features/src/test-all.ts`

## Đã sửa tham chiếu

- `package.json`: bỏ `smoketest`, `smoketest-no-compile`
- `extensions/git/package.json`: bỏ script `test`
- `build/lib/extensions.ts`, `build/gulpfile.reh.ts`: bỏ 4 extension test khỏi danh sách loại trừ
- `build/next/build-fast.ts`: bỏ `.vscode/extensions`
- `build/filters.ts`, `.eslint-ignore`, `.eslint-allowed-javascript-files`, `.eslint-allowed-bracket-notation-files`, `.gitignore`: bỏ các đường dẫn đã xoá
- `eslint.config.js`: bỏ các ignore tương ứng và khối import-patterns `test/**/*.ts`
- `scripts/code.{sh,bat}`, `scripts/code-cli.{sh,bat}`: bỏ `--disable-extension=vscode.vscode-api-tests`
- `scripts/test-integration.{sh,bat}`: còn node integration tests, `terminal-suggest`, `git-base`, `github-authentication`, `css`, `html`, `json`
- `.vscode-test.js`: bỏ các cấu hình không còn test
- `test/README.md`: chỉ còn `unit`

## Kiểm tra

- `npx tsc -p src --noEmit`: 0 lỗi (trước: 0)
- `npx tsc -p build --noEmit`: danh sách lỗi giống hệt trước khi xoá (lỗi sẵn có)
- `tsc --noEmit` cho `tsconfig.json` / `tsconfig.browser.json` của 8 extension bị xoá test: 0 lỗi
- Chưa chạy `npm run compile`, unit test, integration test hay eslint toàn repo

## Còn lại, chưa đụng

- `test-workspace/` của `emmet`, `markdown-language-features`, `typescript-language-features`: giờ không còn test nào dùng
- `out/test/` đã biên dịch từ trước trong các extension trên
- `github-authentication`, `microsoft-authentication` trong `.vscode-test.js` và `test-integration.*`: extension không còn, tham chiếu có từ trước
- `.vscode/settings.json`: vẫn có vài đường dẫn `test/.../out` (vô hại, giữ nguyên file của người dùng)
- Các script `*-component-explorer` và devDependencies trong `package.json`
