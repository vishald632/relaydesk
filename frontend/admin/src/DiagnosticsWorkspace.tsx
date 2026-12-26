import { useEffect, useState } from "react";
import type { DashboardController, Device } from "./types";
import { Button, Empty, Icon, Status, formatTime } from "./ui";
import { ConnectionTimeline } from "./ConnectionTimeline";
import { needsAttention } from "./FleetWorkspace";
import {FleetAnalytics} from "./FleetAnalytics";

type Stage = {samples:number;medianMs:number|null;p95Ms:number|null};
type Summary = {sampleSize:number;sampleCapped:boolean;days:number;firstFrame:Stage;inputReady:Stage;monitorFrame:Stage;reconnect:Stage;reconnectStarted:number;monitorTimeouts:number;monitorRejected:number};
const duration = (ms:number|null) => ms === null ? "—" : (ms/1000).toFixed(2) + " s";

export function DiagnosticsWorkspace({ devices, controller, active, workspaceId }: { devices: Device[]; controller: DashboardController | null; active: boolean; workspaceId?:string }) {
  const [filter, setFilter] = useState("");
  const selected = devices.find((device) => device.id === filter);
  const [summary,setSummary]=useState<Summary|null>(null);
  const [summaryError,setSummaryError]=useState("");
  useEffect(()=>{
    if(!active||!controller)return;
    const abort=new AbortController();
    setSummary(null);
    setSummaryError("");
    const endpoint="/api/admin/connection-events?summary=1"+(filter?"&deviceId="+encodeURIComponent(filter):"");
    controller.request(endpoint,{signal:abort.signal}).then(data=>{
      if(!abort.signal.aborted)setSummary(data as Summary);
    }).catch(error=>{if(!abort.signal.aborted)setSummaryError(error.message);});
    return ()=>abort.abort();
  },[controller,active,filter]);
  return <div className="diagnostics-workspace">
    <FleetAnalytics key={workspaceId||"workspace"} controller={controller} active={active} workspaceId={workspaceId}/>
    <div className="section-intro"><h2>Connection diagnostics</h2><label><span className="sr-only">Choose a device for diagnostics</span><select value={filter} onChange={(event) => setFilter(event.target.value)}><option value="">All devices</option>{devices.map((device) => <option key={device.id} value={device.id}>{device.name}</option>)}</select></label></div>
    <div className="diagnostic-summary"><article className="card"><span>Online controllers</span><strong>{devices.filter((device) => device.online).length}</strong></article><article className="card"><span>Need attention</span><strong>{devices.filter(needsAttention).length}</strong></article><article className="card"><span>Agent updates</span><strong>{devices.filter((device) => device.updateAvailable).length}</strong></article></div>
    <section className="card diagnostics-devices"><div className="workspace-heading"><h2>Device reports</h2><span className="muted">Availability is separate from video delivery</span></div>{devices.filter((device) => !filter || filter === device.id).map((device) => <div className="diagnostic-device" key={device.id}><span><strong>{device.name}</strong><small>Agent {device.agentVersion || "unknown"} · last seen {formatTime(device.lastSeenAt)}</small></span><Status tone={device.online ? "good" : "neutral"}>{device.online ? "Online" : "Offline"}</Status><a className="button small" href={`/api/admin/devices/${encodeURIComponent(device.id)}/diagnostics`}><Icon name="download"/>Diagnostic log</a><Button className="small" onClick={() => { controller?.navigate("devices"); controller?.select(device.id); }}>Details</Button></div>)}{!devices.length && <Empty title="No device reports"/>}</section>
    {summaryError&&<p role="status">Connection summary unavailable. {summaryError}</p>}
    {active&&summary&&<section className="card diagnostics-devices">
      <h3>Connection performance</h3>
      <p className="muted">{summary.sampleSize} recent browser reports over {summary.days} days{summary.sampleCapped?" (newest 500)":""}.</p>
      <div className="table-wrap"><table><thead><tr><th>Stage</th><th>Reports</th><th>Median</th><th>95th percentile</th></tr></thead><tbody>
        {([["First displayed frame",summary.firstFrame],["Input channel ready",summary.inputReady],["Frame after screen switch",summary.monitorFrame],["Video recovered",summary.reconnect]] as const).map(([label,stage])=>
          <tr key={label}><th scope="row">{label}</th><td>{stage.samples}</td><td>{duration(stage.medianMs)}</td><td>{duration(stage.p95Ms)}</td></tr>)}
      </tbody></table></div>
      <p>{summary.reconnect.samples} of {summary.reconnectStarted} observed reconnects reached a frame. {summary.monitorTimeouts} screen switch timeouts and {summary.monitorRejected} rejected requests.</p>
    </section>}
    {active && <ConnectionTimeline key={selected?.id || "all"} controller={controller} deviceId={selected?.id}/>}
  </div>;
}
