/*---------------------------------------------------------------------------------------------
 *  Build Claude UI (app Vue trong webview-ui/claude) bằng Vite, ra dist/claude-ui.
 *  Nhận `--outputRoot <dir>` (ghi ra <dir>/dist/claude-ui) và `--watch` như các script media khác.
 *--------------------------------------------------------------------------------------------*/
import { spawn } from 'node:child_process';
import * as path from 'node:path';

const args = process.argv.slice(2);
const viteBin = path.join(import.meta.dirname, 'node_modules', 'vite', 'bin', 'vite.js');
const viteArgs = ['build', '--config', path.join(import.meta.dirname, 'webview-ui', 'claude', 'vite.config.mts')];

const outputRootIndex = args.indexOf('--outputRoot');
if (outputRootIndex >= 0) {
	viteArgs.push('--outDir', path.join(args[outputRootIndex + 1], 'dist', 'claude-ui'), '--emptyOutDir');
}
if (args.includes('--watch')) {
	viteArgs.push('--watch');
}

const child = spawn(process.execPath, [viteBin, ...viteArgs], { stdio: 'inherit', cwd: import.meta.dirname });
child.on('error', (error) => {
	console.error(error);
	process.exit(1);
});
child.on('exit', (code) => process.exit(code ?? 1));
