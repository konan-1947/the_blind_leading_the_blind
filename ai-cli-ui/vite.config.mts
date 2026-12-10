import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Claude chat UI (the uic Vue app), shown in the Claude UI and OMP tabs of the Agent page.
 *
 * Output: src/vs/workbench/contrib/aiCli/browser/media/claude-ui/ (gitignored), which the core
 * build copies to out/ like any other resource. The bundle is not loaded by URL: the Agent page
 * (ai-cli-ui/agent/res/webview/claudeFrame.js) fetches main.js and style.css once and inlines them
 * into each tab's `<iframe srcdoc>`. An about:srcdoc document has no base URL of its own, so the
 * build is a single chunk with every asset (fonts) inlined as a data: URI. Mermaid diagrams are
 * drawn by the page around the iframe (res/webview/preview/mermaid.js).
 */

/** Keep only the woff2 source of the Material Design Icons font (drops eot/woff/ttf). */
function mdiWoff2Only(): Plugin {
  return {
    name: 'mdi-woff2-only',
    enforce: 'pre',
    transform(code, id) {
      if (!id.includes('materialdesignicons') || !id.endsWith('.css')) {
        return null;
      }
      return code.replace(
        /@font-face\{font-family:"Material Design Icons";[^}]*\}/,
        '@font-face{font-family:"Material Design Icons";src:url("../fonts/materialdesignicons-webfont.woff2?v=7.4.47") format("woff2");font-weight:normal;font-style:normal}'
      );
    },
  };
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: __dirname,
  plugins: [
    mdiWoff2Only(),
    vue(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      // Protocol types shared with the chat backend (type-only imports)
      '@shared': path.resolve(__dirname, '../src/vs/platform/aiCli/node/claude/shared'),
      // uic ships its own codicon build (extra glyphs such as arrow-up-two, at-sign,
      // asterisk); the @vscode/codicons package lacks them, so keep this alias.
      '@vscode/codicons/dist/codicon.css': path.resolve(__dirname, 'assets/codicons/codicon.css'),
      '@vscode/codicons/dist/codicon.ttf': path.resolve(__dirname, 'assets/codicons/codicon.ttf'),
    },
  },
  base: '',
  logLevel: 'warn',
  build: {
    outDir: path.resolve(__dirname, '../src/vs/workbench/contrib/aiCli/browser/media/claude-ui'),
    emptyOutDir: true,
    assetsDir: '',
    sourcemap: false,
    // Fonts and images as data: URIs: the stylesheet needs no URL of its own
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 8192,
    rolldownOptions: {
      input: path.resolve(__dirname, 'src/main.ts'),
      output: {
        entryFileNames: 'main.js',
        codeSplitting: false,
        assetFileNames: (assetInfo) => {
          const name = assetInfo.names?.[0] ?? '';
          return name.endsWith('.css') ? 'style.css' : '[name][extname]';
        },
      },
    },
  },
});
