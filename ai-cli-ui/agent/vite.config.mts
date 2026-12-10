import { defineConfig, type Plugin } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The old extension's Agent page, PENDING FILES view and diff webview, restored in core (CP13).
 *
 * Output: src/vs/workbench/contrib/aiCli/browser/media/agent/ (gitignored), copied to out/ by the
 * core build like any other resource:
 * - agentUi.js: the extension's HTML code (src/, verbatim) as one ES module core imports at runtime;
 * - res/, media/: the extension's webview scripts and images, verbatim;
 * - vendor/: the libraries the webviews load by URL (the extension loaded them from node_modules/).
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '../../src/vs/workbench/contrib/aiCli/browser/media/agent');
const nodeModules = path.resolve(__dirname, '../node_modules');

/** [source under ai-cli-ui/node_modules, target under vendor/] */
const VENDOR: ReadonlyArray<[string, string]> = [
  ['monaco-editor/min/vs', 'monaco-editor/min/vs'],
  ['marked/lib/marked.umd.js', 'marked/lib/marked.umd.js'],
  ['dompurify/dist/purify.min.js', 'dompurify/dist/purify.min.js'],
  ['mermaid/dist/mermaid.min.js', 'mermaid/dist/mermaid.min.js'],
  // Licenses, also of `diff`, which is bundled into agentUi.js
  ...['monaco-editor', 'marked', 'dompurify', 'mermaid', 'diff'].flatMap((lib): [string, string][] =>
    fs.readdirSync(path.join(nodeModules, lib)).filter((f) => f.startsWith('LICENSE')).map((f) => [`${lib}/${f}`, `${lib}/${f}`])),
];

function copyAssets(): Plugin {
  return {
    name: 'agent-copy-assets',
    closeBundle() {
      for (const dir of ['res', 'media']) {
        fs.cpSync(path.join(__dirname, dir), path.join(outDir, dir), { recursive: true });
      }
      for (const [from, to] of VENDOR) {
        fs.cpSync(path.join(nodeModules, from), path.join(outDir, 'vendor', to), { recursive: true });
      }
    },
  };
}

const shim = (name: string) => path.resolve(__dirname, 'shims', name);

/**
 * The extension's code reads `process.platform` (pending tree, diff skeleton), but core's renderer
 * is sandboxed and has no `process`: such modules get the one in shims/node.ts.
 */
function injectProcess(): Plugin {
  const srcDir = path.join(__dirname, 'src') + path.sep;
  return {
    name: 'agent-inject-process',
    transform(code, id) {
      if (!id.startsWith(srcDir) || !/\bprocess\./.test(code)) {
        return null;
      }
      return { code: `import { process } from ${JSON.stringify(shim('node.ts'))};\n${code}`, map: null };
    },
  };
}

export default defineConfig({
  root: __dirname,
  plugins: [injectProcess(), copyAssets()],
  resolve: {
    alias: [
      { find: /^vscode$/, replacement: shim('vscode.ts') },
      { find: /^path$/, replacement: shim('path.ts') },
      { find: /^(fs|os|https|url|util|child_process)$/, replacement: shim('node.ts') },
    ],
  },
  logLevel: 'warn',
  build: {
    outDir,
    emptyOutDir: true,
    sourcemap: false,
    minify: false,
    lib: {
      entry: path.resolve(__dirname, 'index.ts'),
      formats: ['es'],
      fileName: () => 'agentUi.js',
    },
  },
});
