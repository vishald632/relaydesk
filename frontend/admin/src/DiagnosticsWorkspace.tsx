import { useState } from "react";
import type { DashboardController, Device } from "./types";
import { Button, Empty, Icon, Status, formatTime } from "./ui";
import { ConnectionTimeline } from "./ConnectionTimeline";
import { needsAttention } from "./FleetWorkspace";

export function DiagnosticsWorkspace({ devices, controller, active }: { devices: Device[]; controller: DashboardController | null; active: boolean }) {
  const [filter, setFilter] = useState("");
  const selected = devices.find((device) => device.id === filter);
  return <div className="diagnostics-workspace">
    <div className="section-intro"><h2>Connection diagnostics</h2><label><span className="sr-only">Choose a device for diagnostics</span><select value={filter} onChange={(event) => setFilter(event.target.value)}><option value="">All devices</option>{devices.map((device) => <option key={device.id} value={device.id}>{device.name}</option>)}</select></label></div>
    <div className="diagnostic-summary"><article className="card"><span>Online controllers</span><strong>{devices.filter((device) => device.online).length}</strong></article><article className="card"><span>Need attention</span><strong>{devices.filter(needsAttention).length}</strong></article><article className="card"><span>Agent updates</span><strong>{devices.filter((device) => device.updateAvailable).length}</strong></article></div>
    <section className="card diagnostics-devices"><div className="workspace-heading"><h2>Device reports</h2><span className="muted">Availability is separate from video delivery</span></div>{devices.filter((device) => !filter || filter === device.id).map((device) => <div className="diagnostic-device" key={device.id}><span><strong>{device.name}</strong><small>Agent {device.agentVersion || "unknown"} · last seen {formatTime(device.lastSeenAt)}</small></span><Status tone={device.online ? "good" : "neutral"}>{device.online ? "Online" : "Offline"}</Status><a className="button small" href={`/api/admin/devices/${encodeURIComponent(device.id)}/diagnostics`}><Icon name="download"/>Diagnostic log</a><Button className="small" onClick={() => { controller?.navigate("devices"); controller?.select(device.id); }}>Details</Button></div>)}{!devices.length && <Empty title="No device reports"/>}</section>
    {active && <ConnectionTimeline key={selected?.id || "all"} controller={controller} deviceId={selected?.id}/>}
  </div>;
}
