/*---------------------------------------------------------------------------------------------
 *  Đóng gói extension host của AI CLI Diff View (bản built-in) bằng esbuild.
 *  Chạy dev dùng `out/` do gulp biên dịch; bản phát hành dùng `dist/` từ script này.
 *--------------------------------------------------------------------------------------------*/
import * as path from 'node:path';
import { run } from '../esbuild-extension-common.mts';

const srcDir = path.join(import.meta.dirname, 'src');
const outDir = path.join(import.meta.dirname, 'dist');

run({
	platform: 'node',
	entryPoints: {
		'extension': path.join(srcDir, 'extension.ts'),
	},
	srcDir,
	outdir: outDir,
	additionalOptions: {
		// node-pty và @xterm/* nạp từ app (src/util/coreModules.ts); Agent SDK là ESM, nạp bằng import() lúc chạy.
		external: ['vscode', 'node-pty', '@xterm/headless', '@xterm/addon-serialize', '@anthropic-ai/claude-agent-sdk'],
		keepNames: true,
	},
}, process.argv);
