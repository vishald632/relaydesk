import { permissionReason, type Access } from "./permissions";
import { Fragment, useEffect, useMemo, useState } from "react";
import { DeviceDrawer } from "./DeviceDrawer";
import { DeviceAnalytics, DeviceResourceSummary, FleetAnalyticsSummary, useFleetAnalytics } from "./FleetAnalytics";
import type { DashboardController, DashboardSnapshot, Device } from "./types";
import { DevicePreview } from "./DevicePreview";
import { Button, Empty, Icon, Status, formatTime } from "./ui";

export function needsAttention(device: Device): boolean {
  return !!device.updateAvailable || Object.values(device.diagnostics ?? {}).some((entry) => /^(failed|error|missing)$/i.test(entry?.state ?? ""));
}
export function FleetWorkspace({ snapshot, controller, access }: { snapshot: DashboardSnapshot; controller: DashboardController | null; access?: Access }) {
  const permissions = access ?? {features:snapshot.features, active:false, ready:false, role:snapshot.role};
  const reason = (device: Device, control = false) => permissionReason(permissions, control ? "remoteControl" : "remoteView", {device, control});
  const [thumbnails, setThumbnails] = useState(false);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [group, setGroup] = useState("all");
  const [disabledOpen, setDisabledOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [pendingRestore, setPendingRestore] = useState("");
  const fleet = snapshot.overview?.fleet;
  const selected = snapshot.devices.find(d=>d.id===snapshot.selectedId);
  const active = snapshot.ready && snapshot.currentView==="devices";
  const analytics = useFleetAnalytics(controller,active,(snapshot.workspace?.id||"workspace")+":"+snapshot.role,selected?.id||"");
  const metricsByDevice = useMemo(()=>new Map(analytics.report?.devices.map(d=>[d.id,d])||[]),[analytics.report]);
  const toggleDevice = (device:Device) => snapshot.selectedId===device.id?controller?.clearSelection():controller?.select(device.id);
  const detail = (device:Device) => <DeviceDrawer key={device.id} inline device={device} onClose={()=>{document.getElementById("fleet-device-"+device.id)?.focus();controller?.clearSelection();}} controller={controller} role={snapshot.role} features={permissions.features||snapshot.features} permissionsReady={permissions.ready!==false} subscriptionActive={permissions.active} analytics={<DeviceAnalytics report={analytics.report} error={analytics.error} deviceId={device.id}/>}/>;

  useEffect(() => {
    if (!controller?.setFleetQuery || snapshot.currentView !== "devices") return;
    const timer = setTimeout(() => controller.setFleetQuery?.({search:search.slice(0,160),group,status,page}), 180);
    return () => clearTimeout(timer);
  }, [controller,snapshot.currentView,search,group,status,page]);
  const localGroups = useMemo(() => [...new Map(snapshot.devices.flatMap((device) => device.groups ?? []).map((item) => [item.id, item])).values()].sort((a, b) => a.name.localeCompare(b.name)), [snapshot.devices]);
  const filtered = useMemo(() => snapshot.devices.filter((device) => {
    const text = [device.name, device.hostname, device.platform, device.agentVersion, ...(device.groups ?? []).map((item) => item.name)].join(" ").toLowerCase();
    return text.includes(search.toLowerCase()) && (group === "all" || device.groups?.some((item) => item.id === group)) && (status === "all" || status === "online" && device.online || status === "offline" && !device.online || status === "attention" && needsAttention(device));
  }), [snapshot.devices, search, group, status]);
  const groups = fleet?.groups ?? localGroups;
  const total = fleet?.total ?? filtered.length;
  const pages = fleet?.pages ?? Math.max(1, Math.ceil(total / 25));
  const currentPage = fleet?.page ?? Math.min(page, pages);
  const rows = fleet && snapshot.overview ? snapshot.overview.devices : filtered.slice((currentPage - 1) * 25, currentPage * 25);
  const online = snapshot.devices.filter((device) => device.online).length;
  const enrolled = fleet?.enrolled ?? snapshot.devices.length + snapshot.disabledDevices.length;
  const onlineCount = fleet?.online ?? online;
  const disabledCount = snapshot.disabledDevices.length;
  const managedCount = Math.max(0,enrolled-disabledCount);
  const offlineCount = Math.max(0,managedCount-onlineCount);
  const clearFilters = () => {setSearch("");setStatus("all");setGroup("all");setPage(1)};
  const selectStatus = (next:string) => {setStatus(next);setSearch("");setGroup("all");setPage(1)};
  const metrics = [
    { label: "Devices", value: enrolled, id: "metricDevices", detail: "Enrolled computers", icon: "devices" },
    { label: "Online", value: onlineCount, id: "metricOnline", detail: "Reporting recently", icon: "diagnostics" },
    { label: "Needs attention", value: fleet?.attention ?? snapshot.devices.filter(needsAttention).length, id: "metricAttention", detail: "Updates or reported issues", icon: "diagnostics" },
    { label: "Actions today", value: snapshot.overview?.actionsToday ?? 0, id: "metricActions", detail: "Audited operations", icon: "audit" },
  ];
  return <div className="fleet-workspace">
    <section className="fleet-metrics" aria-label="Fleet summary">{metrics.map((metric) => <article key={metric.id} className="fleet-metric"><span className="metric-icon"><Icon name={metric.icon}/></span><span>{metric.label}</span><strong id={metric.id}>{snapshot.ready ? metric.value : "—"}</strong><small>{metric.detail}</small></article>)}</section>
    {snapshot.ready&&<section className="card fleet-health-card" aria-label="Fleet health">
      <div className="fleet-health-heading"><div><h3>Fleet availability</h3><p className="muted">{managedCount ? Math.round(onlineCount/managedCount*100)+'% of managed devices reporting' : 'No active managed devices'} · {disabledCount} disabled</p></div><div className="fleet-health-count"><strong>{onlineCount}</strong><span> / {managedCount} online</span></div></div>
      {managedCount>0&&<progress aria-label="Online share of managed devices" value={Math.min(onlineCount,managedCount)} max={managedCount}/>}
      <div className="fleet-health-actions" aria-label="Quick device filters">
        <Button aria-pressed={status==="all"&&!search&&group==="all"} onClick={()=>selectStatus("all")}>All devices <strong>{managedCount}</strong></Button>
        <Button aria-pressed={status==="online"&&!search&&group==="all"} onClick={()=>selectStatus("online")}>Online <strong>{onlineCount}</strong></Button>
        <Button aria-pressed={status==="offline"&&!search&&group==="all"} onClick={()=>selectStatus("offline")}>Offline <strong>{offlineCount}</strong></Button>
        <Button aria-pressed={status==="attention"&&!search&&group==="all"} onClick={()=>selectStatus("attention")}>Needs attention <strong>{fleet?.attention??snapshot.devices.filter(needsAttention).length}</strong></Button>
      </div>
    </section>}
    {snapshot.ready&&<FleetAnalyticsSummary report={analytics.report} error={analytics.error} onRefresh={analytics.refresh}/>}
    {snapshot.overview?.architecture && <div className="network-strip" aria-label="Service status">{([
      ["Controller", snapshot.overview.architecture.nativeAgents],
      ["Media relay", snapshot.overview.architecture.mediaRelay],
      ["TURN", snapshot.overview.architecture.turnRelay],
      ["Signaling", snapshot.overview.architecture.sessionCoordinator],
    ] as const).map(([label, health]) => health && <div key={label} title={health.detail}><span>{label}</span><Status tone={health.state === "healthy" ? "good" : health.state === "setup" || health.state === "warning" ? "warning" : "neutral"}>{health.state === "healthy" ? "Available" : health.state === "fallback" ? "Polling" : health.state === "setup" ? "Setup needed" : health.state === "idle" ? "Idle" : "Attention"}</Status></div>)}</div>}
    <section className="fleet-table-card card">
      <div className="workspace-heading"><div><h2>Managed devices</h2><span className="muted">Select a computer to expand its details and tools.</span></div><div className="fleet-display-actions">{snapshot.role !== "viewer" && <a className="button small" href="/app/quick-support">Quick support</a>}<Button aria-pressed={thumbnails} onClick={() => setThumbnails(!thumbnails)}>{thumbnails ? "List view" : "Thumbnails"}</Button><Status>{rows.length} shown</Status></div></div>
      <div className="fleet-filters">
        <label className="search-field"><span className="sr-only">Search devices</span><Icon name="search"/><input aria-label="Search devices" value={search} maxLength={160} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search name, computer, group…" autoComplete="off"/></label>
        <label><span className="sr-only">Device status</span><select aria-label="Device status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}><option value="all">All statuses</option><option value="online">Online</option><option value="offline">Offline</option><option value="attention">Needs attention</option></select></label>
        <label><span className="sr-only">Device group</span><select aria-label="Device group" value={group} onChange={(event) => { setGroup(event.target.value); setPage(1); }}><option value="all">All groups</option>{groups.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        {(search||status!=="all"||group!=="all")&&<Button className="fleet-clear-filters" onClick={clearFilters}>Clear filters</Button>}
      </div>
      {active&&selected&&!rows.some(d=>d.id===selected.id)&&<div className="fleet-selection-outside"><p className="muted">Selected device outside the current filters</p>{detail(selected)}</div>}
      {thumbnails ? <div className="preview-grid">{rows.map(device => <Fragment key={device.id}><article className="preview-card"><button className="device-name" id={"fleet-device-"+device.id} onClick={() => toggleDevice(device)} aria-label={`Details for ${device.name}`} aria-expanded={snapshot.selectedId===device.id}><strong>{device.name}</strong><Status tone={device.online ? "good" : "neutral"}>{device.online ? "Online" : device.readiness?.serviceOnline ? "Service online · no desktop" : "Offline"}</Status></button><DeviceResourceSummary device={metricsByDevice.get(device.id)} report={analytics.report}/><DevicePreview device={device} controller={controller} permission={reason(device)}/><div className="preview-controls"><Button title={reason(device,true)} disabled={!!reason(device,true) || !controller} onClick={() => controller?.openViewer(device.id)}>Connect</Button><Button title={reason(device)} disabled={!!reason(device) || !controller} onClick={() => controller?.openViewer(device.id,true)}>View only</Button></div>{reason(device,true) && <p className="permission-feedback">{reason(device,true)}</p>}</article>{active&&snapshot.selectedId===device.id&&<div className="fleet-preview-detail">{detail(device)}</div>}</Fragment>)}</div> : <div className="table-wrap"><table className="fleet-table"><thead><tr><th>Device</th><th>Status</th><th>Groups</th><th>Agent</th><th>Last seen</th><th><span className="sr-only">Connect</span></th></tr></thead><tbody>
        {rows.map((device) => <Fragment key={device.id}><tr className={snapshot.selectedId === device.id ? "selected" : ""}>
          <td><button className="device-name" id={"fleet-device-"+device.id} onClick={() => toggleDevice(device)} aria-label={`Details for ${device.name}`} aria-expanded={snapshot.selectedId===device.id}><span className={`computer-avatar ${device.online ? "online" : ""}`}><Icon name="monitor"/></span><span><strong>{device.name}</strong><small>{device.hostname || device.platform || "Waiting for first connection"}</small></span></button><DeviceResourceSummary device={metricsByDevice.get(device.id)} report={analytics.report}/>{(reason(device,true)||reason(device)) && <small className="permission-feedback">{reason(device,true)||reason(device)}</small>}</td>
          <td><Status tone={device.online ? "good" : "neutral"}>{device.online ? "Online" : device.readiness?.serviceOnline ? "Service online · no desktop" : "Offline"}</Status></td>
          <td><span className="group-tags">{device.groups?.length ? device.groups.map((item) => <span key={item.id}>{item.name}</span>) : <span className="muted">Ungrouped</span>}</span></td>
          <td><span className="agent-version">{device.agentVersion || "Not reported"}</span>{device.agentVersion && device.updateAvailable && <span className="update-label">Update available</span>}</td>
          <td className="last-seen">{formatTime(device.lastSeenAt)}</td>
          <td onDoubleClick={event => event.stopPropagation()}><div className="fleet-row-actions"><Button className="small" title={reason(device)} disabled={!!reason(device) || !controller} onClick={event => { event.stopPropagation(); controller?.openViewer(device.id, true); }}>View only</Button><Button className="small connect-button" title={reason(device,true)} disabled={!!reason(device,true) || !controller} onClick={(event) => { event.stopPropagation(); controller?.openViewer(device.id); }}><Icon name="sessions"/><span>Connect</span></Button></div></td>
        </tr>{active&&snapshot.selectedId===device.id&&<tr className="fleet-inline-detail"><td colSpan={6}>{detail(device)}</td></tr>}</Fragment>)}
      </tbody></table></div>}
      {!rows.length && <Empty title={snapshot.loading ? "Loading your devices…" : search || status !== "all" || group !== "all" ? "No devices match" : "No enrolled devices"}>{!snapshot.loading && (search || status !== "all" || group !== "all" ? "Try a different search or filter." : "Enroll a computer to begin remote support.")}</Empty>}
      {!rows.length&&!snapshot.loading&&!search&&status==="all"&&group==="all"&&snapshot.role==="administrator"&&<div className="fleet-empty-action"><Button className="primary" title={permissionReason(permissions,"enrollment",{administrator:true})} disabled={!controller||!!permissionReason(permissions,"enrollment",{administrator:true})} onClick={()=>controller?.enroll()}><Icon name="plus"/>Enroll your first computer</Button></div>}
      <div className="table-footer"><span>{total ? `${(currentPage - 1) * 25 + 1}–${Math.min(currentPage * 25, total)} of ${total}` : "0 devices"}</span><div className="fleet-pagination"><span className="sr-only" aria-live="polite">Page {currentPage} of {pages}</span>{pages > 1 && <><Button className="small" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>Previous</Button><span className="page-count">{currentPage} / {pages}</span><Button className="small" disabled={currentPage >= pages} onClick={() => setPage(currentPage + 1)}>Next</Button></>}</div></div>
    </section>
    {!!snapshot.disabledDevices.length && <section className="card disabled-fleet"><Button className="disabled-fleet-toggle" aria-expanded={disabledOpen} onClick={() => setDisabledOpen(!disabledOpen)}><span>Disabled devices <Status>{snapshot.disabledDevices.length}</Status></span><span>{disabledOpen ? "Hide" : "Show"}</span></Button>{disabledOpen && <div className="disabled-fleet-rows">{snapshot.disabledDevices.map((device) => <div key={device.id}><span><strong>{device.name}</strong><small>Disabled {formatTime(device.revokedAt)}</small></span><Button className="small" disabled={!controller || !!pendingRestore} onClick={async () => { setPendingRestore(device.id); try { await controller?.restore(device.id); } finally { setPendingRestore(""); } }}>{pendingRestore === device.id ? "Restoring…" : "Restore"}</Button></div>)}</div>}</section>}
  </div>;
}

