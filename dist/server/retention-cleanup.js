// Expired content stays inaccessible while its storage deletion is retried.
// Preserve the only object reference until deletion has actually succeeded.
export async function cleanupExpiredPayloads(env, kind, recordingId = null) {
  const table = kind === 'recordings' ? 'session_recordings' : kind === 'transfers' ? 'file_transfers' : null;
  if (!table) throw new Error('Unknown retention kind.');
  const now = Date.now();
  const rows = (await (recordingId
    ? env.DB.prepare("SELECT id, object_key FROM session_recordings WHERE id = ? AND status = 'deleted' AND object_key IS NOT NULL").bind(recordingId)
    : env.DB.prepare(`SELECT id, object_key FROM ${table} WHERE expires_at <= ?
        AND (status NOT IN ('expired', 'deleted') OR object_key IS NOT NULL)
        ORDER BY CASE WHEN status IN ('expired', 'deleted') THEN 1 ELSE 0 END, expires_at, id LIMIT 25`).bind(now)).all()).results || [];
  let deleted = 0, pending = 0;
  for (const row of rows) {
    let failed = false;
    if (row.object_key) {
      try { if (!env.BUCKET) throw new Error('Storage unavailable.'); await env.BUCKET.delete(row.object_key); }
      catch { failed = true; }
    }
    const updated = kind === 'transfers' ? ', updated_at = ?' : '';
    if (failed) {
      pending++;
      await env.DB.prepare(`UPDATE ${table} SET status = CASE WHEN status = 'deleted' THEN 'deleted' ELSE 'expired' END, error_message = ?${updated} WHERE id = ? AND expires_at <= ? AND object_key IS ?`).bind('Stored payload deletion pending. Automatic cleanup will retry.', ...(kind === 'transfers' ? [now] : []), row.id, now, row.object_key).run();
      continue;
    }
    await env.DB.prepare(`UPDATE ${table} SET status = CASE WHEN status = 'deleted' THEN 'deleted' ELSE 'expired' END, object_key = NULL, error_message = NULL${updated} WHERE id = ? AND expires_at <= ? AND object_key IS ?`).bind(...(kind === 'transfers' ? [now] : []), row.id, now, row.object_key).run();
    deleted++;
  }
  if (pending) console.warn('Retention deletion pending', {kind, pending});
  return {deleted, pending};
}
