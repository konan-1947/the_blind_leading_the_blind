# Dọn rác build/repo

Không dùng git để thay đổi. File bị xoá được `mv` (giữ đường dẫn tương đối) sang
`/tmp/claude-1000/s/459330107868/scratchpad/deleted/`. Bản gốc của vài file đã sửa nằm ở
`/tmp/claude-1000/s/459330107868/scratchpad/*.orig`. `/tmp` có thể mất khi khởi động lại.

## Đã có từ trước (không làm lại)

- `build/azure-pipelines/` đã được phiên nhóm 1 chuyển đi (bản sao: `/tmp/claude-1000/s/978295404121/scratchpad/deleted/group1/build/azure-pipelines/`). 6 file `.plist` đã ở `build/darwin/`.
- `test/{sanity,smoke,automation,integration,monaco,mcp,scenario}`, `.vscode/cglicenses.schema.json`, `SECURITY.md`, `.lsifrc.json`, `CONTRIBUTING.md` đã không còn.
- Không có cấu hình CodeQL/CredScan/PoliCheck nào trong repo.

## Rà tham chiếu tới `build/azure-pipelines`

- `build/*.ts`, `build/lib`, `build/gulpfile*.ts`, `scripts/`: không còn tham chiếu.
- `vscodium/build/{linux/package_bin.sh, linux/package_reh.sh, alpine/package_reh.sh, windows/package.sh}` và patch `vscodium/patches/linux/{41,42,45}-*.patch` vẫn gọi `linux/setup-env.sh`, `linux/verify-glibc-requirements.sh`, `distro/mixin-npm.ts`. Các script này chạy trên bản clone upstream (`vscode/`), không chạy trên cây mã này. **Người dùng chọn để nguyên.**

## Đã xoá

- `extensions/{emmet,markdown-language-features,typescript-language-features}/test-workspace/` (không còn test nào dùng).
- `scripts/code-perf.js` (script `perf`).
- `scripts/code-agent-host.{sh,js}`, `scripts/sync-agent-host-protocol.ts`: trỏ tới `platform/agentHost` đã gỡ.
- `build/npm/update-distro.ts` (đồng bộ repo `vscode-distro` nội bộ Microsoft).
- `build/lib/builtInExtensionsCG.ts` (sinh cgmanifest cho Component Governance; `cgmanifest.json` đã bị xoá).
- `build/setup-npm-registry.ts` (chỉ CI dùng để đổi registry trong lockfile).
- `resources/linux/debian/templates.template` (câu hỏi debconf "Add Microsoft apt repository?").

## Đã sửa

- `package.json` "scripts": bỏ `perf`, `perf:chat`, `perf:chat-leak`, `install-local-component-explorer`, `symlink-local-component-explorer`, `install-latest-component-explorer`, `setup-feed`, `reauth-feed`, `bundle-dev-tunnels-web` (file không tồn tại), `mock-policy-server` (file không tồn tại), `update-distro`, `download-builtin-extensions-cg`. Không đụng dependencies.
- `resources/linux/debian/postinst.template`: bỏ toàn bộ phần thêm apt repo `packages.microsoft.com` và khoá GPG Microsoft (giữ việc xoá `/usr/local/bin/code` cũ).
- `resources/linux/debian/postrm.template`: bỏ phần debconf + xoá `vscode.sources` và `/usr/share/keyrings/microsoft.gpg` (nếu giữ, gỡ bản này có thể xoá repo/khoá của VS Code chính chủ cài song song).
- `resources/linux/rpm/code.spec.template`: bỏ khối yum repo (đã bị comment sẵn).
- `build/gulpfile.vscode.linux.ts`: bỏ bước đóng `DEBIAN/templates`.
- `README.md`: link "Request a new feature" trỏ tới issue tracker; bỏ mục "Development Container" (`.devcontainer/` đã xoá).
- `.vscode/settings.json`: bỏ đường dẫn `test/{smoke,automation,integration/browser}/out`, `platform/agentHost/...`, `src/vs/sessions` (comment), `copilot_shim/Cargo.toml`, `chat.agentSkillsLocations` (`.claude/skills/.local`), `azureMcp.*` (kusto nội bộ), `editor.aiStats.enabled`.
- `.vscode-test.js`, `scripts/test-integration.{sh,bat}`: bỏ suite `github-authentication`/`microsoft-authentication` (extension không còn) và `--excludeRunGlob` agentHost E2E.
- `build/filters.ts`, `.eslint-ignore`, `.eslint-allowed-javascript-files`, `.eslint-allowed-bracket-notation-files`: bỏ dòng trỏ tới `test-workspace` và các file trong `scripts/`, `build/`, `extensions/` không còn tồn tại.
- `extensions/{emmet,markdown-language-features,typescript-language-features,simple-browser}/.vscodeignore`: bỏ `test-workspace/**`.
- `.gitignore`: bỏ `.chat-simulation-data`.

## Giữ lại

- `test/unit`, `scripts/test.{sh,bat}`, `scripts/test-integration.*`, `scripts/test-documentation.*`, `.vscode-test.js`.
- `build/next/test`, `build/lib/test`: chạy `cd build && node --test ...` cho 899/899 pass (lane `copilot` và các test checkpoint đã được sửa/xoá trước đó).

## Kiểm tra

- `npx tsc -p build --noEmit`: 20 lỗi trước, 20 lỗi sau, cùng danh sách (lỗi sẵn có; báo cáo cũ ghi 22, các phiên khác đã giảm).
- `npm run gulp -- --tasks-simple`: nạp được, 276 task.
- `cd build && node --test '{lib,next}/**/*.test.ts' '../.eslint-plugin-local/tests/*.test.ts'`: 899 pass, 0 fail.
- `bash -n` cho `postinst.template`, `postrm.template`, `scripts/test-integration.sh`: OK.
- Chưa chạy `npm run compile`, eslint toàn repo, hay đóng gói deb/rpm thật.

## Còn lại, chưa đụng

- devDependencies `@vscode/component-explorer*`, `@vscode/vscode-perf` giờ không còn script nào dùng (phiên gỡ dependency xử lý). `build/vite/vite.config.ts` vẫn import `@vscode/component-explorer-vite-plugin`.
- `.eslint-allowed-bracket-notation-files`, `.eslint-allowed-javascript-files` còn ~150 dòng trỏ tới `src/` đã xoá (agentHost, chat, sessions...): thuộc phạm vi các phiên dọn `src/`. Vô hại.
- `build/lib/azureFeed.ts` (tải Electron/Node từ feed Azure nội bộ, chỉ chạy khi có biến môi trường CI) còn được `electron.ts`, `gulpfile.reh.ts` dùng.
- `build/gulpfile.scan.ts` (task symbols cho crash reporting của CI): chưa gỡ.
- `.eslint-plugin-local/tests/code-no-private-agent-host-meta-import.test.ts` và rule tương ứng: vẫn pass, giữ.
- `out/test/` đã biên dịch cũ trong các extension (không theo dõi bởi git).
- `vscodium/build` + 3 patch arch: xem trên.
