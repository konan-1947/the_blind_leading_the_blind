// Local images in chat markdown (`![x](/tmp/shot.png)`, `![x](docs/a.png)`):
// the iframe runs from srcdoc, so a file path cannot load there. The host reads
// the file and sends it back as a data: URL. Its bytes are kept outside the page's
// memory, as a blob: URL cached here for every message of the conversation shown.

import { shallowRef, type ShallowRef } from 'vue';
import { base64BlobUrl } from './base64';

/** path → its URL; null: the host could not read it as an image; undefined: not loaded yet */
const cache = new Map<string, ShallowRef<string | null | undefined>>();
const inflight = new Set<ShallowRef>();

/** A src the iframe cannot load by itself: a file path, not a URL */
export function isLocalImageSrc(src: string): boolean {
  const s = src.trim();
  if (!s || s.startsWith('#') || s.startsWith('//')) return false;
  if (/^file:/i.test(s)) return true;
  // a Windows drive path (C:\x, C:/x) looks like a URL scheme
  if (/^[a-z]:[\\/]/i.test(s)) return true;
  return !/^[a-z][a-z0-9+.-]*:/i.test(s);
}

function entry(src: string): ShallowRef<string | null | undefined> {
  let ref = cache.get(src);
  if (!ref) {
    ref = shallowRef();
    cache.set(src, ref);
  }
  return ref;
}

/** undefined: not loaded yet; null: failed. Whoever reads it re-renders when this image arrives, not for others. */
export function cachedLocalImage(src: string): string | null | undefined {
  return entry(src).value;
}

export function loadLocalImage(src: string, read: (path: string) => Promise<{ dataUrl?: string } | undefined>): void {
  const ref = entry(src);
  if (ref.value !== undefined || inflight.has(ref)) return;
  inflight.add(ref);
  read(src)
    .then(res => (typeof res?.dataUrl === 'string' ? toBlobUrl(res.dataUrl) : null), () => null)
    .then(url => {
      inflight.delete(ref);
      // Asked for by a conversation that is gone
      if (cache.get(src) !== ref) revoke(url);
      else ref.value = url;
    });
}

/** Another conversation is shown: its messages load the images they need */
export function clearLocalImages(): void {
  for (const ref of cache.values()) revoke(ref.value);
  cache.clear();
}

function toBlobUrl(dataUrl: string): string {
  const match = /^data:([^;,]+);base64,/.exec(dataUrl);
  return (match && base64BlobUrl(match[1], dataUrl.slice(match[0].length))) || dataUrl;
}

function revoke(url: string | null | undefined): void {
  if (url?.startsWith('blob:')) URL.revokeObjectURL(url);
}
