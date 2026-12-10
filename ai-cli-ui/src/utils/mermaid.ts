/**
 * Mermaid diagrams in chat messages.
 *
 * The library (~3 MB) is a separate chunk of the bundle, loaded the first time a message has a
 * diagram. Diagrams are drawn in an off-screen node and kept as SVG strings.
 */

type MermaidTheme = 'default' | 'dark';


export interface MermaidResult {
  svg?: string;
  error?: string;
}

/** Keyed by theme + source: one render per diagram, shared by every message and re-render */
const cache = new Map<string, MermaidResult>();
const inFlight = new Map<string, Promise<void>>();

let appliedTheme: MermaidTheme | undefined;
let counter = 0;

async function renderSvg(source: string, theme: MermaidTheme): Promise<string> {
  const mermaid = (await import('mermaid')).default;
  if (theme !== appliedTheme) {
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme });
    appliedTheme = theme;
  }
  const id = `ai-cli-mermaid-${++counter}`;
  // Without a host element mermaid draws its temp node in <body>, visible below the content
  const scratch = document.createElement('div');
  scratch.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden;';
  document.body.appendChild(scratch);
  try {
    return (await mermaid.render(id, source, scratch)).svg;
  } finally {
    // A failed render leaves its temp element behind
    document.getElementById(`d${id}`)?.remove();
    scratch.remove();
  }
}

/** Light or dark from the transcript's own background (Claude UI can override the VS Code theme) */
export function currentMermaidTheme(): MermaidTheme {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;background:var(--vscode-editor-background)';
  document.body.appendChild(probe);
  const bg = getComputedStyle(probe).backgroundColor;
  probe.remove();
  const m = bg.match(/rgba?\(([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
  if (!m) {
    const light = document.body.classList.contains('vscode-light') || document.body.classList.contains('vscode-high-contrast-light');
    return light ? 'default' : 'dark';
  }
  const [r, g, b] = [m[1], m[2], m[3]].map(Number);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 140 ? 'default' : 'dark';
}

export function mermaidKey(source: string, theme: MermaidTheme): string {
  return theme + '\n' + source;
}

/** The finished render, if any (synchronous: lets the markdown emit the SVG with no flash) */
export function cachedMermaid(key: string): MermaidResult | undefined {
  return cache.get(key);
}

/** Renders once per key; resolves when cachedMermaid(key) is filled */
export function renderMermaid(source: string, theme: MermaidTheme): Promise<void> {
  const key = mermaidKey(source, theme);
  if (cache.has(key)) return Promise.resolve();
  let job = inFlight.get(key);
  if (!job) {
    job = renderSvg(source, theme)
      .then(
        svg => { cache.set(key, { svg }); },
        (e: unknown) => {
          const message = e instanceof Error ? e.message : String(e);
          cache.set(key, { error: message.split('\n')[0] || 'Could not render the diagram' });
        }
      )
      .finally(() => inFlight.delete(key));
    inFlight.set(key, job);
  }
  return job;
}
