import { useCallback, useEffect, useRef, useState } from "react";
import type { DashboardController, RecordingPolicy, SavedRecording } from "./types";
import { Button, Empty, Icon, Status, formatTime } from "./ui";

type SupportRecordings = {workspaceId: string; canRecord: boolean; canDeleteRecordings: boolean};
function recordingUrl(path: string, workspaceId?: string) {
  if (!workspaceId) return path;
  return `${path}${path.includes("?") ? "&" : "?"}supportCompany=${encodeURIComponent(workspaceId)}`;
}
export function RecordingsWorkspace({ active, controller, role, support }: { active: boolean; controller: DashboardController | null; role: string; support?: SupportRecordings }) {
  const [rows, setRows] = useState<SavedRecording[]>([]);
  const [policy, setPolicy] = useState<RecordingPolicy | null>(null);
  const [draft, setDraft] = useState<RecordingPolicy | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [playing, setPlaying] = useState<SavedRecording | null>(null);
  const [playError, setPlayError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    if (!controller) return;
    try {
      const [list, configuration] = await Promise.all([
        controller.request(recordingUrl("/api/admin/recordings", support?.workspaceId), { signal }) as Promise<{ recordings: SavedRecording[] }>,
        controller.request(recordingUrl("/api/admin/recording-policy", support?.workspaceId), { signal }) as Promise<RecordingPolicy>,
      ]);
      if (!signal?.aborted) { setRows(list.recordings); setPolicy(configuration); setDraft((current) => current ?? configuration); setError(""); }
    } catch (problem) { if (!signal?.aborted) setError(problem instanceof Error ? problem.message : "Recordings could not load."); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, [controller, support?.workspaceId]);
  useEffect(() => {
    if (!active || !controller) return;
    const abort = new AbortController(); void refresh(abort.signal);
    const timer = window.setInterval(() => void refresh(abort.signal), 20_000);
    const changed = () => void refresh(abort.signal);
    window.addEventListener("relaydesk:recording-event", changed);
    return () => { abort.abort(); window.clearInterval(timer); window.removeEventListener("relaydesk:recording-event", changed); };
  }, [active, controller, refresh]);
  useEffect(() => {
    if (playing) { setPlayError(""); dialog.current?.showModal(); }
    else dialog.current?.close();
  }, [playing]);
  useEffect(() => { if (!active) setPlaying(null); }, [active]);
  async function savePolicy() {
    if (!draft || !controller) return;
    if (!Number.isInteger(draft.retentionDays) || draft.retentionDays < 1 || draft.retentionDays > 365 || !Number.isInteger(draft.maxDurationMinutes) || draft.maxDurationMinutes < 1 || draft.maxDurationMinutes > 120) { setError("Use 1–365 retention days and a 1–120 minute duration."); return; }
    setSaving(true);
    try {
      await controller.request("/api/admin/recording-policy", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(draft) });
      setPolicy(draft); controller.notify("Recording policy saved.");
    } catch (problem) { setError(problem instanceof Error ? problem.message : "Policy could not be saved."); }
    finally { setSaving(false); }
  }
  async function deleteRecording(recording: SavedRecording) {
    if (!controller || deleting || !window.confirm(`Permanently delete the saved recording for ${recording.deviceName}?`)) return;
    setDeleting(recording.id);
    setError("");
    try {
      const result = await controller.request(recordingUrl(`/api/admin/recordings/${encodeURIComponent(recording.id)}`, support?.workspaceId), { method: "DELETE" }) as { storageDeletionPending: boolean };
      if (playing?.id === recording.id) setPlaying(null);
      await refresh();
      controller.notify(result.storageDeletionPending ? "Recording access removed. Storage deletion will retry automatically." : "Recording deleted.");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The recording could not be deleted.");
    } finally { setDeleting(null); }
  }
  const visible = rows.filter((row) => `${row.deviceName} ${row.reason} ${row.status}`.toLowerCase().includes(search.toLowerCase()));
  const canRead = (support ? support.canRecord : role === "administrator") && policy?.allowDownload;
  const canDelete = support ? support.canDeleteRecordings : role === "administrator";
  return <div className="recordings-workspace">
    <div className="section-intro"><h2>Session recordings</h2><Button onClick={() => void refresh()}><Icon name="refresh"/>Refresh</Button></div>
    <div className="recording-summary card"><Icon name="recordings"/><div><strong>{!policy ? "Loading recording policy…" : policy.enabled ? "Recording enabled" : "Recording disabled"}</strong><span>{policy ? `${policy.retentionDays}-day retention · ${policy.maxDurationMinutes}-minute maximum` : "Loading policy…"}</span></div><Status tone={policy?.enabled ? "good" : "neutral"}>{!policy ? "Loading" : policy.enabled ? "Available" : "Off"}</Status></div>
    {error && <div className="inline-error" role="alert">{error}<Button className="small" onClick={() => void refresh()}>Retry</Button></div>}
    <section className="card"><div className="workspace-heading"><label className="search-field"><span className="sr-only">Search recordings</span><Icon name="search"/><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search device, reason, status…"/></label><span className="muted">{visible.length} recordings</span></div>
      <div className="table-wrap"><table className="fleet-table recordings-table"><thead><tr><th>Device / reason</th><th>Started</th><th>Status</th><th>Size</th><th>Expires</th><th>Actions</th></tr></thead><tbody>{visible.map((row) => <tr key={row.id}><td><strong>{row.deviceName}</strong><small>{row.reason || "No reason supplied"}</small>{row.errorMessage && <small className="error-copy">{row.errorMessage}</small>}</td><td>{formatTime(row.startedAt)}</td><td><Status tone={row.status === "completed" ? "good" : row.status === "failed" ? "danger" : row.status === "recording" ? "warning" : "neutral"}>{row.status === "completed" ? "Saved" : row.status === "uploading" ? "Uploading" : row.status === "failed" ? "Upload failed" : row.status === "expired" ? "Expired" : "Recording"}</Status></td><td>{row.sizeBytes ? `${(row.sizeBytes / 1024 / 1024).toFixed(1)} MB` : "—"}</td><td>{formatTime(row.expiresAt)}</td><td><div className="row-actions"><Button className="small" disabled={!canRead || row.status !== "completed"} title={!canRead ? "Playback requires administrator access and the recording download policy." : undefined} onClick={() => setPlaying(row)}>Play</Button>{canRead && row.status === "completed" && <a className="button small" href={recordingUrl(`/api/admin/recordings/${encodeURIComponent(row.id)}/content`, support?.workspaceId)}><Icon name="download"/><span>Download</span></a>}{canDelete && row.status === "completed" && <Button className="small danger" disabled={deleting !== null} onClick={() => void deleteRecording(row)}>{deleting === row.id ? "Deleting…" : "Delete"}</Button>}</div></td></tr>)}</tbody></table></div>
      {!visible.length && <Empty title={loading ? "Loading recordings…" : "No recordings found"}>{!loading && "Start a recording from the remote viewer’s tools panel."}</Empty>}
      {!canRead && <p className="policy-note">Playback and downloads require administrator access and an enabled download policy.</p>}
    </section>
    {!support && role === "administrator" && draft && <details className="card policy-editor"><summary>Recording policy</summary><div className="policy-fields"><label>Recording<select value={String(draft.enabled)} onChange={(event) => setDraft({ ...draft, enabled: event.target.value === "true" })}><option value="false">Disabled</option><option value="true">Enabled</option></select></label><label>Retention days<input type="number" min="1" max="365" value={draft.retentionDays} onChange={(event) => setDraft({ ...draft, retentionDays: Number(event.target.value) })}/></label><label>Maximum duration (minutes)<input type="number" min="1" max="120" value={draft.maxDurationMinutes} onChange={(event) => setDraft({ ...draft, maxDurationMinutes: Number(event.target.value) })}/></label><label>Technician reason<select value={String(draft.requireReason)} onChange={(event) => setDraft({ ...draft, requireReason: event.target.value === "true" })}><option value="true">Required</option><option value="false">Optional</option></select></label><label>Playback and downloads<select value={String(draft.allowDownload)} onChange={(event) => setDraft({ ...draft, allowDownload: event.target.value === "true" })}><option value="false">Disabled</option><option value="true">Administrators only</option></select></label><Button className="primary" disabled={saving || !controller} onClick={() => void savePolicy()}>{saving ? "Saving…" : "Save policy"}</Button></div></details>}
    <dialog ref={dialog} className="dialog recording-player" onCancel={() => setPlaying(null)} onClose={() => setPlaying(null)}><div className="dialog-head"><h2>{playing?.deviceName}</h2><Button onClick={() => setPlaying(null)}>Close</Button></div>{playing && <div className="dialog-body"><video src={recordingUrl(`/api/admin/recordings/${encodeURIComponent(playing.id)}/content?playback=1`, support?.workspaceId)} controls playsInline preload="metadata" onError={() => setPlayError("Playback failed or this browser does not support the recording format. Try downloading the saved file.")}/>{playError && <p role="alert" className="inline-error">{playError}</p>}<p className="muted">{playing.reason}</p></div>}</dialog>
  </div>;
}
