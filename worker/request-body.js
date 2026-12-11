// Enforce limits on bytes received, even when Content-Length is absent or false.
export async function readBoundedBody(request, maxBytes, tooLarge) {
  if (Number(request.headers.get('content-length')) > maxBytes) throw tooLarge();
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks = [];
  // Large uploads use one bounded buffer, avoiding a second full-size copy.
  let storage = null;
  let size = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      if (value.byteLength > maxBytes - size) {
        try { await reader.cancel(); } catch { /* Preserve the limit error. */ }
        throw tooLarge();
      }
      if (!storage && maxBytes >= 16 * 1024 * 1024 && size + value.byteLength > 1024 * 1024) {
        storage = new Uint8Array(maxBytes);
        let offset = 0;
        for (const chunk of chunks) { storage.set(chunk, offset); offset += chunk.byteLength; }
        chunks.length = 0;
      }
      if (storage) storage.set(value, size);
      else chunks.push(value);
      size += value.byteLength;
    }
  } finally { reader.releaseLock(); }
  if (storage) return storage.subarray(0, size);
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

export async function readBoundedJson(request, maxBytes, HttpError) {
  const bytes = await readBoundedBody(request, maxBytes, () => new HttpError(413, 'Request body is too large.'));
  const source = new TextDecoder().decode(bytes);
  try { return source ? JSON.parse(source) : {}; }
  catch { throw new HttpError(400, 'Request body must be valid JSON.'); }
}
