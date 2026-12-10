/**
 * OMP2 UI: syntax colours from a Monaco in the page around this iframe
 * (`window.parent.aiCliColorize`), the way utils/mermaid.ts reaches the
 * parent's mermaid. The CP13 Agent page had one; the OMP editor's page has
 * none, so lines stay plain (null).
 */
interface HostColorize {
  lines(text: string, lang: string): Promise<string[] | null>;
  langOfPath(path: string): string;
}

function host(): HostColorize | undefined {
  try {
    return (window.parent as unknown as { aiCliColorize?: HostColorize }).aiCliColorize;
  } catch {
    return undefined;
  }
}

export function colorizeLines(text: string, lang: string): Promise<string[] | null> {
  const h = host();
  return h && lang ? h.lines(text, lang) : Promise.resolve(null);
}

export function langOfPath(path: unknown): string {
  return host()?.langOfPath(String(path || '')) ?? '';
}
