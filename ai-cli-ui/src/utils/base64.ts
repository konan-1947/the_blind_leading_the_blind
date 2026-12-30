/** A blob: URL for base64 bytes; revoke it when it is no longer shown. Undefined when they are not valid base64. */
export function base64BlobUrl(mediaType: string, base64: string): string | undefined {
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: mediaType }));
  } catch {
    return undefined;
  }
}
