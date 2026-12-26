import type { ConnectionEvent } from "./types";

const startupLabels: Record<string, string> = {
  security_session: "Security session", viewer_bootstrap: "Device loaded", start_requested: "Start requested", start_accepted: "Start accepted", subscriber_session_prepared: "Receiving session prepared", publisher_ready_hint: "Agent readiness signal received", publisher_hint_fallback: "Readiness signal fallback", publisher_ready: "Publisher ready", subscribed: "SFU subscribed",
  browser_candidates_ready: "Network candidates ready", answer_accepted: "Answer accepted", first_frame: "First screen",
};

function detailText(value: unknown): string {
  if (value == null) return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string" || typeof value === "number") return String(value);
  try { return JSON.stringify(value, null, 2) ?? "—"; } catch { return "Details unavailable"; }
}

export function ConnectionEventDetails({ event }: { event: ConnectionEvent }) {
  const detail = event.detail && typeof event.detail === "object" ? event.detail : {};
  return <details><summary>Event details</summary><dl>
    <dt>Incident</dt><dd className="mono">{event.viewerId || event.id}</dd>
    <dt>Generation</dt><dd>{event.generation}</dd><dt>Code</dt><dd>{event.code}</dd>
    {Object.entries(detail).map(([key, value]) => {
      if (key === "startupStages" && value && typeof value === "object" && !Array.isArray(value)) {
        const stages = Object.entries(value).filter(([stage, ms]) => Object.hasOwn(startupLabels, stage) && typeof ms === "number" && Number.isFinite(ms) && ms >= 0);
        return <div key={key} className="detail-pair"><dt>Startup timing</dt><dd><table className="startup-timing"><caption>Elapsed time from Connect</caption><thead><tr><th scope="col">Stage</th><th scope="col">Seconds</th></tr></thead><tbody>{stages.map(([stage, ms]) => <tr key={stage}><td>{startupLabels[stage]}</td><td>{(Number(ms) / 1000).toFixed(2)}</td></tr>)}</tbody></table></dd></div>;
      }
      return <div key={key} className="detail-pair"><dt>{key === "warmResume" ? "Warm reconnect" : key}</dt><dd>{value && typeof value === "object" ? <pre className="event-detail-json">{detailText(value)}</pre> : detailText(value)}</dd></div>;
    })}
  </dl></details>;
}
