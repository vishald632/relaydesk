// CSV quoting handles separators; the apostrophe separately marks risky cells as text.
// Apply this to every field, including whitespace/format-prefixed formula values.
export function csvCell(value) {
  const text = String(value ?? '');
  const safe = /^[\s\p{Cf}]*[=+\-@＝＋－＠]/u.test(text) || /^[\t\r\n]/.test(text) ? "'" + text : text;
  return '"' + safe.replace(/"/g, '""') + '"';
}
