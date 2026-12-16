// Keep Unicode in payloads/storage; HTTP header values must remain ASCII.
export function transferFilenameHeader(headers) {
  const encoded = headers.get('x-relaydesk-filename-utf8');
  if (encoded !== null) {
    try { return decodeURIComponent(encoded); }
    catch { return null; }
  }
  return headers.get('x-relaydesk-filename');
}

export function asciiTransferFilename(filename) {
  return filename.replace(/[^\x20-\x7e]|["\\]/g, '_');
}

export function encodedTransferFilename(filename) {
  return encodeURIComponent(filename).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

export function transferDisposition(filename) {
  return `attachment; filename="${asciiTransferFilename(filename)}"; filename*=UTF-8''${encodedTransferFilename(filename)}`;
}
