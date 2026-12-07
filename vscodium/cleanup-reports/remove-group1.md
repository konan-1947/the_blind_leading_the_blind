# Xoá nhóm 1: công cụ nội bộ Microsoft

Không dùng `rm`. Mọi thứ được `mv` sang `/tmp/claude-1000/s/978295404121/scratchpad/deleted/group1/` (giữ đường dẫn tương đối). Bản gốc của các file đã sửa và của 6 file `.plist` nằm trong `_originals/` ở đó. `/tmp` có thể mất khi khởi động lại.

## Đã chuyển đi

- `.github/`, `.agents/`, `AGENTS.md`, `.config/`, `.devcontainer/`, `.mcp.json`
- `cglicenses.json`, `cgmanifest.json`, `.mention-bot`, `.lsifrc.json`, `.git-blame-ignore-revs`, `.mailmap`
- `SECURITY.md`, `CONTRIBUTING.md`, `build/azure-pipelines/`
- Người dùng duyệt thêm ("xoá hết đi"), trong `build/lib/test/`: `captureDarwinMemory`, `testCheckpoint`, `testCheckpointTemplates`, `agentHostTestSelection`, `cloudSandbox` (`.test.ts`). `build/npm/cloudSandbox.ts` giữ nguyên, nay không còn test.

## Sửa tham chiếu

- 6 file entitlements `.plist`: **giữ lại**, chuyển từ `build/azure-pipelines/darwin/` sang `build/darwin/`; sửa đường dẫn trong `sign.ts`, `sign-server.ts`.
- `build/linux/debian/calculate-deps.ts`: trước đọc phiên bản Chromium từ `cgmanifest.json`, nay là hằng `chromiumVersion = '150.0.7871.250'`. **Phải cập nhật tay khi nâng Electron.**
- `build/gulpfile.vscode.win32.ts`, `build/win32/code.iss`: gỡ ký ESRP (`--sign`, `SignTool=esrp`).
- `build/npm/postinstall.ts`: gỡ `git config blame.ignoreRevsFile`.
- `build/filters.ts`, `.eslint-allowed-javascript-files`, `.eslint-allowed-bracket-notation-files`, `.gitignore`: gỡ các dòng trỏ tới mục đã xoá.
- `package.json`: gỡ script `perf:css` (chạy file trong `.github/`).
- `.vscode/settings.json`: gỡ cấu hình `cglicenses.json` và `.github`/`.agents` skills.

## Kết quả kiểm tra

`npx tsc -p build --noEmit`: 22 lỗi trước, 22 lỗi sau, cùng danh sách (lỗi sẵn có). Chưa chạy `npm run compile`, test, hay đóng gói deb/Windows/macOS.

## Còn lại, chưa sửa

- `README.md` có 2 link hỏng (`CONTRIBUTING.md`, `.devcontainer/README.md`).
- `.vscode/cglicenses.schema.json` không còn ai dùng.
- `test/sanity/README.md` link tới `build/azure-pipelines/` (phạm vi phiên nhóm 2).
- Script trong `vscodium/build/` gọi `build/azure-pipelines/linux/setup-env.sh` và `distro/mixin-npm.ts`, và vài patch trong `vscodium/patches/` sửa file ở đó. Nếu chạy các script này **trên cây mã này** thì sẽ lỗi; trên bản VS Code upstream tải riêng thì không ảnh hưởng.
- `package.json` còn `setup-feed`, `reauth-feed` (feed npm nội bộ, không thuộc CI).
