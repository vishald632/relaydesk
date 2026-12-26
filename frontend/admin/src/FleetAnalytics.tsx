import {useEffect,useState} from "react";
import type {DashboardController} from "./types";
import {Button,Status,formatTime} from "./ui";
import "./fleet-analytics.css";

type DeviceReport = {id:string;name:string;hostname?:string;online:boolean;lastSeenAt:number|null;agentVersion:string;updateStatus:string;collectedAt:number|null;healthAt:number|null;cpuPercent:number|null;memoryPercent:number|null;disks:{name:string;usedPercent:number|null}[];uptimeSeconds:number|null;health:string;windowsUpdate:{rebootRequired:boolean|null;lastSuccessfulInstall:number|null;collectedAt:number}|null};
type Report = {generatedAt:number;targetVersion:string|null;historyDeviceId:string|null;devices:DeviceReport[];versions:{version:string;count:number}[];updates:Record<string,number>;history:{deviceId:string;name:string;lastContactAt:number;resumedAt:number}[];quality:{deviceId:string;name:string;at:number;fps?:number;latencyMs?:number;lossPercent?:number;path?:string}[];historyDays:number};
const time=(v?:number|null)=>v==null?"—":formatTime(v);
const percent=(v?:number|null)=>v==null?"—":v.toFixed(v%1===0?0:1)+"%";
const duration=(s:number|null)=>s==null?"—":s<60?"< 1 min":s<3600?Math.floor(s/60)+" min":s<86400?Math.floor(s/3600)+"h "+Math.floor(s%3600/60)+"m":Math.floor(s/86400)+"d "+Math.floor(s%86400/3600)+"h";
const labels:Record<string,string>={current:"At or above target",completed:"Completed",offered:"Offered",downloading:"Downloading",installing:"Installing",failed:"Failed",rolled_back:"Rolled back",not_offered:"Not offered",unknown:"Unknown"};
const updateTone=(s:string)=>["completed","current"].includes(s)?"good":["failed","rolled_back","not_offered"].includes(s)?"warning":"neutral";

function Usage({value,label}:{value:number|null;label:string}){
  return <div className="analytics-usage"><span>{percent(value)}</span>{value!==null&&<progress max={100} value={value} aria-label={label} className={value>=90?"high":value>=75?"elevated":""}/>}</div>;
}

export function FleetAnalytics({controller,active,workspaceId}:{controller:DashboardController|null;active:boolean;workspaceId?:string}){
  const [report,setReport]=useState<Report|null>(null);
  const [error,setError]=useState("");
  const [device,setDevice]=useState("");
  const [search,setSearch]=useState("");
  const [page,setPage]=useState(1);
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    if(!active||!controller)return;
    const abort=new AbortController();
    let pending=false;
    const load=async()=>{
      if(pending)return;
      pending=true;
      try{
        const data=await controller.request("/api/admin/fleet-analytics"+(device?"?deviceId="+encodeURIComponent(device):""),{signal:abort.signal}) as Report;
        if(!abort.signal.aborted){setReport(data);setError("");}
      }catch(e){if(!abort.signal.aborted){setReport(null);setError(e instanceof Error?e.message:"Analytics unavailable.");}}
      finally{pending=false;}
    };
    void load();
    const timer=setInterval(()=>{if(!document.hidden)void load()},30000);
    const changed=()=>{if(!document.hidden)void load()};
    window.addEventListener("relaydesk:fleet-changed",changed);
    return()=>{abort.abort();clearInterval(timer);window.removeEventListener("relaydesk:fleet-changed",changed)};
  },[controller,active,workspaceId,device,refresh]);
  const rows=report?.devices||[];
  const matching=rows.filter(d=>(!device||d.id===device)&&[d.name,d.hostname,d.agentVersion].join(" ").toLowerCase().includes(search.toLowerCase()));
  const pages=Math.max(1,Math.ceil(matching.length/25)), currentPage=Math.min(page,pages);
  const online=rows.filter(d=>d.online).length;
  const waitingHistory=report!==null&&report.historyDeviceId!==(device||null);
  const fresh=(at:number|null,d:DeviceReport)=>d.online&&at!==null&&report!==null&&report.generatedAt-at>=0&&report.generatedAt-at<=120000;
  const warnings=rows.filter(d=>fresh(d.healthAt,d)&&["warning","critical"].includes(d.health)).length;
  const high=rows.filter(d=>fresh(d.collectedAt,d)&&[d.cpuPercent,d.memoryPercent,...d.disks.map(v=>v.usedPercent)].some(v=>v!==null&&v>=90)).length;
  return <section className="fleet-analytics" aria-label="Fleet analytics">
    <header className="analytics-heading"><div><h2>Fleet analytics</h2><p className="muted">Resource utilization, availability, updates and connection quality.</p></div><Button className="small" onClick={()=>setRefresh(n=>n+1)} disabled={!controller}>Refresh analytics</Button></header>
    {error&&<p role="alert" className="inline-error">{error} <Button className="small" onClick={()=>{setDevice("");setRefresh(n=>n+1)}}>Retry all devices</Button></p>}
    {!report&&!error&&<p role="status">Loading fleet analytics…</p>}
    {report&&<>
      <div className="analytics-kpis">
        <article className="card"><span>Online now</span><strong>{online}<small> / {rows.length}</small></strong><span className="muted">Accessible enrolled devices</span></article>
        <article className="card"><span>High resource usage</span><strong>{high}</strong><span className="muted">Fresh reports · 90% or higher</span></article>
        <article className="card"><span>Health warnings</span><strong>{warnings}</strong><span className="muted">Fresh agent health reports</span></article>
        <article className="card"><span>Reboot indicated</span><strong>{rows.filter(d=>d.windowsUpdate?.rebootRequired===true&&d.online&&report.generatedAt-d.windowsUpdate.collectedAt<=20*60000).length}</strong><span className="muted">Windows Update reports</span></article>
      </div>
      <div className="analytics-grid">
        <article className="card analytics-panel"><h3>Agent version distribution</h3>{!rows.length&&<p className="muted">No enrolled devices.</p>}{report.versions.map(v=><div className="analytics-bar" key={v.version}><span>{v.version}</span><progress aria-label={"Devices on agent "+v.version} max={rows.length||1} value={v.count}/><strong>{v.count}</strong></div>)}</article>
        <article className="card analytics-panel"><h3>Agent update progress</h3><p className="muted">{report.targetVersion?"Published target: "+report.targetVersion:"No published target release reported"}</p>{Object.entries(report.updates).sort(([a],[b])=>a.localeCompare(b)).map(([status,count])=><div key={status} className="analytics-bar"><Status tone={updateTone(status)}>{labels[status]||status}</Status><progress aria-label={(labels[status]||status)+" devices"} max={rows.length||1} value={count}/><strong>{count}</strong></div>)}<p className="muted">Reported outcomes only. Rollout controls remain in Automation.</p></article>
      </div>
      <article className="card analytics-panel">
        <header className="analytics-heading"><div><h3>Device performance and health</h3><p className="muted">Latest agent report · stale when offline or older than two minutes.</p></div><span className="muted">Updated {time(report.generatedAt)}</span></header>
        <div className="analytics-filters"><label>Search devices<input value={search} placeholder="Name, host or version" onChange={e=>{setSearch(e.target.value);setPage(1)}}/></label><label>Device history<select value={device} onChange={e=>{setDevice(e.target.value);setPage(1)}}><option value="">All devices</option>{rows.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label></div>
        <div className="table-wrap"><table className="analytics-table"><thead><tr><th>Device / report</th><th>CPU</th><th>RAM</th><th>Disk used</th><th>System uptime</th><th>Health / Windows Update</th></tr></thead><tbody>{matching.slice((currentPage-1)*25,currentPage*25).map(d=><tr key={d.id}>
          <th scope="row"><strong>{d.name}</strong><small>{d.hostname}</small><Status tone={d.online?"good":"neutral"}>{d.online?"Online":"Offline"}</Status><small>{fresh(d.collectedAt,d)?"Current report":d.collectedAt?"Last report (stale)":"No inventory report"}</small><small>{time(d.collectedAt)}</small><small>Last contact: {time(d.lastSeenAt)}</small></th>
          <td><Usage value={d.cpuPercent} label={d.name+" CPU utilization"}/></td><td><Usage value={d.memoryPercent} label={d.name+" memory utilization"}/></td>
          <td>{d.disks.length?d.disks.map((disk,i)=><div key={i}><small>{disk.name}</small><Usage value={disk.usedPercent} label={d.name+" "+disk.name+" disk space used"}/></div>):"—"}</td>
          <td>{duration(d.uptimeSeconds)}<small>At last report</small></td>
          <td><Status tone={fresh(d.healthAt,d)&&d.health==="healthy"?"good":fresh(d.healthAt,d)&&d.health!=="unknown"?"warning":"neutral"}>{d.health==="unknown"?"Health not reported":d.health+(fresh(d.healthAt,d)?"":" (stale)")}</Status><small>Health report: {time(d.healthAt)}</small><small>{d.windowsUpdate?.rebootRequired==null?"Update reboot status not reported":d.windowsUpdate.rebootRequired?"Windows Update reboot indicated":"No Update reboot flag reported"}</small><small>Last successful install: {time(d.windowsUpdate?.lastSuccessfulInstall)}</small>{d.windowsUpdate&&<small>Update report: {time(d.windowsUpdate.collectedAt)}</small>}</td>
        </tr>)}</tbody></table></div>
        {!matching.length&&<p className="muted">No matching devices.</p>}
        <div className="analytics-heading"><span className="muted">{matching.length} devices · page {currentPage} of {pages}</span><div className="row-actions"><Button className="small" onClick={()=>setPage(currentPage-1)} disabled={currentPage===1}>Previous</Button><Button className="small" onClick={()=>setPage(currentPage+1)} disabled={currentPage===pages}>Next</Button></div></div>
        <p className="muted">CPU and Windows Update indicators require a supporting agent. Disk usage is occupied storage space, not disk activity. Windows Update reporting reads local indicators only; it does not scan for missing patches.</p>
      </article>
      <div className="analytics-grid">
        <article className="card analytics-panel"><h3>Recent connection quality</h3><p className="muted">Latest browser samples · up to 100 in {report.historyDays} days. RTT measures the browser media transport, not total mouse-to-screen delay.</p><div className="table-wrap"><table className="analytics-table"><thead><tr><th>Device / time</th><th>RTT</th><th>FPS</th><th>Packet loss</th></tr></thead><tbody>{(waitingHistory?[]:report.quality).map((q,i)=><tr key={i}><th scope="row">{q.name}<small>{time(q.at)}</small><small>{q.path}</small></th><td>{q.latencyMs==null?"—":q.latencyMs+" ms"}</td><td>{q.fps??"—"}</td><td>{percent(q.lossPercent)}</td></tr>)}</tbody></table></div>{waitingHistory?<p role="status">Loading selected history…</p>:!report.quality.length&&<p className="muted">No measured browser samples yet. Open a remote screen to collect supported statistics.</p>}</article>
        <article className="card analytics-panel"><h3>Offline history</h3><p className="muted">Up to 100 observed reporting gaps in {report.historyDays} days. Gaps are recorded on reconnection; they do not prove the PC was powered off.</p><div className="table-wrap"><table className="analytics-table"><thead><tr><th>Device</th><th>Last contact</th><th>Resumed</th><th>Gap</th></tr></thead><tbody>{(waitingHistory?[]:report.history).map((h,i)=><tr key={i}><th scope="row">{h.name}</th><td>{time(h.lastContactAt)}</td><td>{time(h.resumedAt)}</td><td>{duration((h.resumedAt-h.lastContactAt)/1000)}</td></tr>)}</tbody></table></div>{waitingHistory?<p role="status">Loading selected history…</p>:!report.history.length&&<p className="muted">No recorded reconnections yet.</p>}</article>
      </div>
    </>}
  </section>;
}
