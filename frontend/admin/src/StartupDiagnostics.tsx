import { useEffect, useState } from "react";
import { Button } from "./ui";
type Timing = {path: string; durationMs: number; serverTiming: string; status: number};
function read() { return (window as unknown as {relaydeskRequestTimings?: Timing[]}).relaydeskRequestTimings || []; }
export function StartupDiagnostics() {
  const [rows, setRows] = useState<Timing[]>([]);
  useEffect(() => { const timer = setInterval(() => setRows([...read()]), 1000); return () => clearInterval(timer); }, []);
  function download() {
    const diagnostics = window as unknown as {relaydeskStartupTiming?: unknown; relaydeskVideoDiagnostics?: unknown};
    const data = {requests: read(), startup: diagnostics.relaydeskStartupTiming, video: diagnostics.relaydeskVideoDiagnostics};
    const url = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)], {type:"application/json"}));
    const link = document.createElement("a"); link.href=url; link.download="RelayDesk-Connection-Speed.json"; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <details className="startup-diagnostics"><summary>Connection speed details</summary><p className="muted">Request times include the network. Server times identify database and SFU work; overlapping times do not add up to total startup.</p><Button className="small" onClick={download}>Download speed report</Button><div className="table-wrap"><table className="startup-timing"><thead><tr><th>Request</th><th>Seconds</th><th>Status</th><th>Server timing (ms)</th></tr></thead><tbody>{rows.map((row,index) => <tr key={index}><td>{row.path.split("/").pop()}</td><td>{(row.durationMs/1000).toFixed(2)}</td><td>{row.status}</td><td>{row.serverTiming || "—"}</td></tr>)}</tbody></table></div></details>;
}
