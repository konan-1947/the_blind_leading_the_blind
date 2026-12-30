const BINARY_TYPE = /^(?:image|audio|video)\/|^application\/pdf$/;

/**
 * Empties the base64 data (images, PDFs a tool read) inside a tool's result, in place. No card draws it, and the
 * screenshots of a long conversation take more memory than all the rest of it.
 */
export function dropBinaryData(value: unknown, depth = 0): void {
  if (!value || typeof value !== 'object' || depth > 8) return;
  if (Array.isArray(value)) {
    for (const item of value) dropBinaryData(item, depth + 1);
    return;
  }
  const obj = value as Record<string, unknown>;
  const type = obj.media_type ?? obj.mimeType;
  for (const key of Object.keys(obj)) {
    const child = obj[key];
    if (typeof child !== 'string') dropBinaryData(child, depth + 1);
    else if (key === 'base64' || (key === 'data' && (obj.type === 'base64' || (typeof type === 'string' && BINARY_TYPE.test(type))))) {
      obj[key] = '';
    }
  }
}
