import { useEffect, useState } from "react";
import { Button } from "./ui";
type Timing = {path: string; durationMs: number; serverTiming: string; status: number};
function read() { return (window as unknown as {relaydeskRequestTimings?: Timing[]}).relaydeskRequestTimings || []; }
export function StartupDiagnostics() {
  const [stages, setStages] = useState<Record<string, number>>({});
  const [rows, setRows] = useState<Timing[]>([]);
  useEffect(() => { const timer = setInterval(() => {setRows([...read()]);setStages({...((window as unknown as {relaydeskStartupTiming?: {times?: Record<string, number>}}).relaydeskStartupTiming?.times || {})});}, 1000); return () => clearInterval(timer); }, []);
  function download() {
    const diagnostics = window as unknown as {relaydeskStartupTiming?: unknown; relaydeskVideoDiagnostics?: unknown};
    const data = {requests: read(), startup: diagnostics.relaydeskStartupTiming, video: diagnostics.relaydeskVideoDiagnostics};
    const url = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)], {type:"application/json"}));
    const link = document.createElement("a"); link.href=url; link.download="RelayDesk-Connection-Speed.json"; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <details className="startup-diagnostics"><summary>Connection speed details</summary><p className="muted">Request times include the network. Server times identify database and SFU work; overlapping times do not add up to total startup.</p><div className="table-wrap"><table className="startup-timing"><thead><tr><th>Connection stage</th><th>Seconds from Connect</th></tr></thead><tbody>{Object.entries({start_accepted:"Request accepted",subscriber_session_prepared:"Receiving session prepared",publisher_ready_hint:"Agent readiness signal received",publisher_hint_fallback:"Readiness signal fallback",publisher_ready:"Agent video ready",browser_transport_ready:"Browser transport ready",transport_fallback:"Using media-only connection",subscribed:"Video subscribed",answer_accepted:"Browser negotiation accepted",first_frame:"First screen displayed",input_ready:"Mouse and keyboard ready"}).filter(([key]) => Number.isFinite(stages[key])).map(([key,label]) => <tr key={key}><td>{label}</td><td>{(stages[key]/1000).toFixed(2)}</td></tr>)}</tbody></table></div><Button className="small" onClick={download}>Download speed report</Button><div className="table-wrap"><table className="startup-timing"><thead><tr><th>Request</th><th>Seconds</th><th>Status</th><th>Server timing (ms)</th></tr></thead><tbody>{rows.map((row,index) => <tr key={index}><td>{row.path.split("/").pop()}</td><td>{(row.durationMs/1000).toFixed(2)}</td><td>{row.status}</td><td>{row.serverTiming || "—"}</td></tr>)}</tbody></table></div></details>;
}
