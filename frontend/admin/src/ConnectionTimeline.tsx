import { Component, useCallback, useEffect, useState, type ReactNode } from "react";
import { ConnectionEventDetails } from "./ConnectionEventDetails";
import type { ConnectionEvent, DashboardController } from "./types";
import { Button, Empty, Status, formatTime } from "./ui";

function TimelineContent({ controller, deviceId, compact = false }: { controller: DashboardController | null; deviceId?: string; compact?: boolean }) {
  const [events, setEvents] = useState<ConnectionEvent[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [severity, setSeverity] = useState("all");
  const refresh = useCallback(async (signal?: AbortSignal) => {
    if (!controller) return;
    try {
      const data = await controller.request(`/api/admin/connection-events${deviceId ? `?deviceId=${encodeURIComponent(deviceId)}` : ""}`, { signal }) as { events: ConnectionEvent[] };
      if (!signal?.aborted) { setEvents(data.events); setError(""); }
    } catch (problem) { if (!signal?.aborted) setError(problem instanceof Error ? problem.message : "Connection history is unavailable."); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, [controller, deviceId]);
  useEffect(() => {
    const abort = new AbortController(); setEvents([]); setLoading(true); void refresh(abort.signal);
    const timer = window.setInterval(() => void refresh(abort.signal), 30_000);
    const changed = () => void refresh(abort.signal);
    window.addEventListener("relaydesk:connection-event", changed);
    return () => { abort.abort(); window.clearInterval(timer); window.removeEventListener("relaydesk:connection-event", changed); };
  }, [refresh]);
  const visible = events.filter((event) => severity === "all" || event.severity !== "info").slice(0, compact ? 15 : 100);
  return <section className={`card connection-history ${compact ? "compact" : ""}`}>
    <div className="workspace-heading"><div><h2>Connection timeline</h2><span className="muted">Reported events · last 7 days</span></div><Button className="small" onClick={() => void refresh()}>Refresh</Button></div>
    {!compact && <div className="timeline-filter"><label>Show<select value={severity} onChange={(event) => setSeverity(event.target.value)}><option value="all">All events</option><option value="attention">Warnings and errors</option></select></label></div>}
    {error && <div role="alert" className="inline-error">{error} <Button className="small" onClick={() => void refresh()}>Retry</Button></div>}
    {!visible.length && !error && <Empty title={loading ? "Loading connection events…" : "No connection events yet"}>{!loading && "Open a remote screen to begin collecting connection history."}</Empty>}
    <ol className="timeline">{visible.map((event) => <li key={event.id} data-severity={event.severity}><div className="timeline-marker"/><div className="timeline-content"><div><Status tone={event.severity === "error" ? "danger" : event.severity === "warning" ? "warning" : "info"}>{event.layer}</Status><time dateTime={new Date(event.createdAt).toISOString()}>{formatTime(event.createdAt)}</time></div><strong>{event.message}</strong>{!compact && <span className="muted">{event.deviceName} · {event.source === "browser" ? "Browser report" : "Agent report"}</span>}<ConnectionEventDetails event={event}/></div></li>)}</ol>
  </section>;
}

class TimelineBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (this.state.failed) return <div role="alert" className="inline-error">Connection history could not be displayed. The remote viewer remains available. <Button className="small" onClick={() => this.setState({ failed: false })}>Retry history</Button></div>;
    return this.props.children;
  }
}

export function ConnectionTimeline(props: { controller: DashboardController | null; deviceId?: string; compact?: boolean }) {
  return <TimelineBoundary key={props.deviceId || "all"}><TimelineContent {...props}/></TimelineBoundary>;
}
