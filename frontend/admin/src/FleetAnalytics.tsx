import {useEffect,useState} from "react";
import type {DashboardController} from "./types";
import {Button,Status,formatTime} from "./ui";
import "./fleet-analytics.css";

export type DeviceReport = {id:string;name:string;hostname?:string;online:boolean;lastSeenAt:number|null;agentVersion:string;updateStatus:string;collectedAt:number|null;healthAt:number|null;cpuPercent:number|null;memoryPercent:number|null;disks:{name:string;usedPercent:number|null}[];uptimeSeconds:number|null;health:string;windowsUpdate:{rebootRequired:boolean|null;lastSuccessfulInstall:number|null;collectedAt:number}|null};
export type FleetReport = {generatedAt:number;targetVersion:string|null;historyDeviceId:string|null;devices:DeviceReport[];versions:{version:string;count:number}[];updates:Record<string,number>;history:{deviceId:string;name:string;lastContactAt:number;resumedAt:number}[];quality:{deviceId:string;name:string;at:number;fps?:number;latencyMs?:number;lossPercent?:number;path?:string}[];historyDays:number};
const time=(v?:number|null)=>v==null?"Not reported":formatTime(v);
const percent=(v?:number|null)=>v==null?"—":v.toFixed(v%1===0?0:1)+"%";
const duration=(s:number|null)=>s==null?"Not reported":s<60?"< 1 min":s<3600?Math.floor(s/60)+" min":s<86400?Math.floor(s/3600)+"h "+Math.floor(s%3600/60)+"m":Math.floor(s/86400)+"d "+Math.floor(s%86400/3600)+"h";
const labels:Record<string,string>={current:"At or above target",completed:"Completed",offered:"Offered",downloading:"Downloading",installing:"Installing",failed:"Failed",rolled_back:"Rolled back",not_offered:"Not offered",unknown:"Unknown"};
const updateTone=(s:string)=>["completed","current"].includes(s)?"good":["failed","rolled_back","not_offered"].includes(s)?"warning":"neutral";
const fresh=(at:number|null,d:DeviceReport,report:FleetReport,maxAge=120000)=>d.online&&at!==null&&report.generatedAt-at>=0&&report.generatedAt-at<=maxAge;
const diskMax=(d:DeviceReport)=>{const values=d.disks.flatMap(v=>v.usedPercent===null?[]:[v.usedPercent]);return values.length?Math.max(...values):null;};

type ReportState={scope:string;report:FleetReport|null;error:string};
// A single bounded refresh supplies the fleet summary, list readings, and history
// for the open computer. The API enforces workspace and device visibility.
export function useFleetAnalytics(controller:DashboardController|null,active:boolean,scope:string,deviceId:string){
  const [state,setState]=useState<ReportState>({scope:"",report:null,error:""});
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    if(!active||!controller)return;
    const abort=new AbortController();
    let pending=false;
    const load=async()=>{
      if(pending)return;
      pending=true;
      try{
        const data=await controller.request("/api/admin/fleet-analytics"+(deviceId?"?deviceId="+encodeURIComponent(deviceId):""),{signal:abort.signal}) as FleetReport;
        if(!abort.signal.aborted)setState({scope,report:data,error:""});
      }catch(e){if(!abort.signal.aborted)setState({scope,report:null,error:e instanceof Error?e.message:"Analytics unavailable."});}
      finally{pending=false;}
    };
    void load();
    const timer=setInterval(()=>{if(!document.hidden)void load()},30000);
    return()=>{abort.abort();clearInterval(timer)};
  },[controller,active,scope,deviceId,refresh]);
  return {report:active&&state.scope===scope?state.report:null,error:active&&state.scope===scope?state.error:"",refresh:()=>setRefresh(n=>n+1)};
}

function Usage({value,label}:{value:number|null;label:string}){
  return <div className="analytics-usage"><span>{percent(value)}</span>{value!==null&&<progress max={100} value={value} aria-label={label} className={value>=90?"high":value>=75?"elevated":""}/>}</div>;
}

export function FleetAnalyticsSummary({report,error,onRefresh}:{report:FleetReport|null;error:string;onRefresh:()=>void}){
  const rows=report?.devices||[];
  const high=report?rows.filter(d=>fresh(d.collectedAt,d,report)&&[d.cpuPercent,d.memoryPercent,...d.disks.map(v=>v.usedPercent)].some(v=>v!==null&&v>=90)).length:0;
  const warnings=report?rows.filter(d=>fresh(d.healthAt,d,report)&&["warning","critical"].includes(d.health)).length:0;
  const reboot=report?rows.filter(d=>d.windowsUpdate?.rebootRequired===true&&fresh(d.windowsUpdate.collectedAt,d,report,20*60000)).length:0;
  return <section className="card fleet-insights" aria-label="Fleet analytics">
    <header className="analytics-heading"><div><h3>Fleet analytics</h3><p className="muted">Health and version distribution across your accessible devices.</p></div><Button className="small" onClick={onRefresh}>Refresh analytics</Button></header>
    {error&&<p role="alert" className="inline-error">{error}</p>}
    {!report&&!error&&<p role="status" className="muted">Waiting for fleet analytics…</p>}
    {report&&<>
      <div className="fleet-insight-stats">
        <div><span>High resource usage</span><strong>{high}</strong><small>Fresh samples ≥90%</small></div>
        <div><span>Health warnings</span><strong>{warnings}</strong><small>Fresh health reports</small></div>
        <div><span>Windows reboot indicated</span><strong>{reboot}</strong><small>Local update reports</small></div>
        <div><span>Agent versions</span><strong>{report.versions.length}</strong><small>{rows.length} accessible devices</small></div>
      </div>
      <details className="fleet-insight-breakdown"><summary>Agent versions and update progress</summary>
        <div className="analytics-grid">
          <div className="analytics-panel"><h4>Version distribution</h4>{!rows.length&&<p className="muted">No enrolled devices.</p>}{report.versions.map(v=><div className="analytics-bar" key={v.version}><span>{v.version}</span><progress aria-label={"Devices on agent "+v.version} max={rows.length||1} value={v.count}/><strong>{v.count}</strong></div>)}</div>
          <div className="analytics-panel"><h4>Update outcomes</h4><p className="muted">{report.targetVersion?"Published target: "+report.targetVersion:"No published target reported"}</p>{Object.entries(report.updates).sort(([a],[b])=>a.localeCompare(b)).map(([status,count])=><div key={status} className="analytics-bar"><Status tone={updateTone(status)}>{labels[status]||status}</Status><progress aria-label={(labels[status]||status)+" devices"} max={rows.length||1} value={count}/><strong>{count}</strong></div>)}<p className="muted">Reported outcomes only. Release controls remain in Automation.</p></div>
        </div>
      </details>
      <small className="muted">Report refreshed {time(report.generatedAt)}. Select a device to see its individual measurements and history.</small>
    </>}
  </section>;
}

export function DeviceResourceSummary({device,report}:{device:DeviceReport|undefined;report:FleetReport|null}){
  if(!device||!report)return <span className="device-resource-summary muted">Performance not reported</span>;
  const hasReport=device.collectedAt!==null;
  const isFresh=fresh(device.collectedAt,device,report);
  return <span className="device-resource-summary" aria-label={"Resource snapshot for "+device.name}>
    <span>CPU <b>{percent(device.cpuPercent)}</b></span>
    <span>RAM <b>{percent(device.memoryPercent)}</b></span>
    <span>Disk <b>{percent(diskMax(device))}</b></span>
    <span className="resource-freshness">{!hasReport?"Not reported":isFresh?"Recent":"Stale"}</span>
  </span>;
}

export function DeviceAnalytics({report,error,deviceId}:{report:FleetReport|null;error:string;deviceId:string}){
  const d=report?.devices.find(d=>d.id===deviceId);
  if(error)return <p className="inline-error" role="alert">Performance data unavailable: {error}</p>;
  if(!report||!d)return <p className="muted" role="status">Waiting for this device’s performance report.</p>;
  const scoped=report.historyDeviceId===deviceId;
  const quality=scoped?report.quality.filter(q=>q.deviceId===deviceId):[];
  const history=scoped?report.history.filter(h=>h.deviceId===deviceId):[];
  const latest=quality[0];
  const healthFresh=fresh(d.healthAt,d,report);
  const winFresh=d.windowsUpdate&&fresh(d.windowsUpdate.collectedAt,d,report,20*60000);
  return <section className="device-analytics" aria-label={"Performance and history for "+d.name}>
    <header className="analytics-heading"><div><h3>Performance &amp; health</h3><p className="muted">{fresh(d.collectedAt,d,report)?"Recent agent report":d.collectedAt?"Last report (stale)":"No inventory report"} · {time(d.collectedAt)}</p></div><Status tone={fresh(d.collectedAt,d,report)?"good":"neutral"}>{fresh(d.collectedAt,d,report)?"Recent":"Not live"}</Status></header>
    <div className="device-analytics-grid">
      <article className="device-stat-card"><h4>CPU utilization</h4><Usage value={d.cpuPercent} label={d.name+" CPU utilization"}/></article>
      <article className="device-stat-card"><h4>Memory usage</h4><Usage value={d.memoryPercent} label={d.name+" memory utilization"}/></article>
      <article className="device-stat-card"><h4>Storage used</h4>{d.disks.length?d.disks.map((disk,i)=><div key={i}><small>{disk.name}</small><Usage value={disk.usedPercent} label={d.name+" "+disk.name+" disk space used"}/></div>):<p className="muted">Not reported</p>}</article>
      <article className="device-stat-card"><h4>System uptime</h4><strong className="device-stat-value">{duration(d.uptimeSeconds)}</strong><small>At last report</small></article>
      <article className="device-stat-card"><h4>System health</h4><Status tone={healthFresh&&d.health==="healthy"?"good":healthFresh&&["warning","critical"].includes(d.health)?"warning":"neutral"}>{d.health==="unknown"?"Not reported":d.health+(healthFresh?"":" (stale)")}</Status><small>Reported {time(d.healthAt)}</small></article>
      <article className="device-stat-card"><h4>Windows Update</h4><strong>{d.windowsUpdate?.rebootRequired==null?"Not reported":d.windowsUpdate.rebootRequired?"Reboot indicated":"No reboot flag reported"}</strong><small>{d.windowsUpdate?(winFresh?"Recent":"Stale")+" · "+time(d.windowsUpdate.collectedAt):""}</small><small>Last successful install: {time(d.windowsUpdate?.lastSuccessfulInstall)}</small></article>
      <article className="device-stat-card"><h4>Agent update status</h4><Status tone={updateTone(d.updateStatus)}>{labels[d.updateStatus]||d.updateStatus}</Status><small>Installed: {d.agentVersion}</small><small>Published target: {report.targetVersion||"Not reported"}</small></article>
      <article className="device-stat-card"><h4>Last contact</h4><strong>{time(d.lastSeenAt)}</strong><small>Agent reporting, not proof of video delivery</small></article>
    </div>
    <p className="muted analytics-note">Missing values are not zero. CPU and Windows Update readings require a compatible agent. Storage means disk space occupied; Windows Update indicators do not scan for missing patches.</p>
    <div className="device-connection-summary">
      <header className="analytics-heading"><div><h3>Connection quality</h3><p className="muted">{latest?"Latest measured browser sample · "+time(latest.at):"No measured sample yet"}</p></div></header>
      <div className="device-analytics-grid connection-metrics">
        {[["Latency",latest?.latencyMs==null?"—":latest.latencyMs+" ms"],["FPS",latest?.fps??"—"],["Packet loss",percent(latest?.lossPercent)]].map(([name,value])=><article className="device-stat-card" key={name}><h4>{name}</h4><strong className="device-stat-value">{value}</strong></article>)}
      </div>
      <p className="muted analytics-note">Historic media samples, not live connection status. RTT is media transport latency, not total input delay.</p>
      {!scoped?<p role="status" className="muted">Loading this device’s history…</p>:<>
        <details className="device-history"><summary>Connection history ({quality.length})</summary><div className="table-wrap"><table className="analytics-table"><thead><tr><th>Sample time</th><th>RTT</th><th>FPS</th><th>Loss</th></tr></thead><tbody>{quality.map((q,i)=><tr key={i}><th scope="row">{time(q.at)}<small>{q.path}</small></th><td>{q.latencyMs==null?"—":q.latencyMs+" ms"}</td><td>{q.fps??"—"}</td><td>{percent(q.lossPercent)}</td></tr>)}</tbody></table></div>{!quality.length&&<p className="muted">No measured browser samples yet.</p>}</details>
        <details className="device-history"><summary>Offline history ({history.length})</summary><p className="muted">Up to 100 reporting gaps over {report.historyDays} days. Gaps do not prove that Windows was powered off.</p><div className="table-wrap"><table className="analytics-table"><thead><tr><th>Last contact</th><th>Resumed</th><th>Gap</th></tr></thead><tbody>{history.map((h,i)=><tr key={i}><td>{time(h.lastContactAt)}</td><td>{time(h.resumedAt)}</td><td>{duration((h.resumedAt-h.lastContactAt)/1000)}</td></tr>)}</tbody></table></div>{!history.length&&<p className="muted">No recorded reporting gaps.</p>}</details>
      </>}
    </div>
  </section>;
}
