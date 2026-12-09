import { pathToFileURL } from 'url';
import type * as ClaudeAgentSdk from '@anthropic-ai/claude-agent-sdk';

type SdkModule = typeof ClaudeAgentSdk;

let cached: Promise<SdkModule> | undefined;

/**
 * The Agent SDK is ESM-only while the extension host is CommonJS. A literal
 * `import()` is rewritten to `require()` by TypeScript/bundlers targeting
 * CommonJS, which fails on an ESM package, so the call is hidden behind
 * `new Function`.
 *
 * Code inside `new Function` has no module of its own, so a bare specifier
 * would not resolve from the extension's `node_modules`. The entry file is
 * resolved here (works both from `out/` when running dev and from `dist/`
 * when packaged) and imported by file URL.
 */
const dynamicImport = new Function('specifier', 'return import(specifier)') as (
  specifier: string
) => Promise<SdkModule>;

function sdkEntryUrl(): string {
  // The package's "exports" has a "default" condition, so require.resolve finds sdk.mjs.
  return pathToFileURL(require.resolve('@anthropic-ai/claude-agent-sdk')).href;
}

export function loadClaudeSdk(): Promise<SdkModule> {
  if (!cached) {
    cached = Promise.resolve().then(() => dynamicImport(sdkEntryUrl())).catch((error: unknown) => {
      // Do not cache a failure: the user may fix the installation and retry.
      cached = undefined;
      throw error;
    });
  }
  return cached;
}

/** Test hook: forget the cached module (used by unit tests). */
export function resetClaudeSdkCache(): void {
  cached = undefined;
}
