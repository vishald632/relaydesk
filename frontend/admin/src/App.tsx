import { useModalFocus } from "./useModalFocus";
import { permissionReason } from "./permissions";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { initializeController } from "./generated/controller";
import { featureTree } from "./generated/feature-tree";
import type { DashboardController, DashboardSnapshot, View } from "./types";
import { Button, FeatureSurface, Icon } from "./ui";
import { FleetWorkspace } from "./FleetWorkspace";
import { DeviceDrawer } from "./DeviceDrawer";
import { DiagnosticsWorkspace } from "./DiagnosticsWorkspace";
import { RecordingsWorkspace } from "./RecordingsWorkspace";
import { StartupDiagnostics } from "./StartupDiagnostics";
import {ThemePicker} from "./ThemePicker";
import { BillingWorkspace } from "./BillingWorkspace";
import { ConnectionTimeline } from "./ConnectionTimeline";

const initial: DashboardSnapshot = { devices: [], disabledDevices: [], selectedId: "", currentView: "devices", overview: null, loading: true, error: "", role: "viewer", ready: false };
const navigation: Array<{ id: View; label: string; group: string }> = [
  { id: "devices", label: "Devices", group: "Workspace" }, { id: "sessions", label: "Live support", group: "Workspace" },
  { id: "recordings", label: "Recordings", group: "Workspace" }, { id: "diagnostics", label: "Diagnostics", group: "Workspace" },
  { id: "automation", label: "Automation", group: "Manage" }, { id: "security", label: "Security", group: "Manage" }, { id: "audit", label: "Audit history", group: "Manage" }, { id: "billing", label: "Company & billing", group: "Manage" },
];
const descriptions: Record<View, string> = { billing: "Company access, plans, capacity and subscriptions and feature access.", devices: "Your computers, ready when you need them.", sessions: "Attended support and customer screen sharing.", recordings: "Saved sessions and recording policies.", diagnostics: "Connection events, agent reports, and recovery.", automation: "Approved background jobs across your fleet.", security: "Technicians, permissions, and active logins.", audit: "Search and export administrative activity." };

export function App({ popup = false, initialSnapshot = initial }: { popup?: boolean; initialSnapshot?: DashboardSnapshot }) {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot>(initialSnapshot);
  const [controller, setController] = useState<DashboardController | null>(null);
  const [entitlements,setEntitlements]=useState<{features:Record<string,boolean>;active:boolean}|null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    const update = (event: Event) => setSnapshot((event as CustomEvent<DashboardSnapshot>).detail);
    window.addEventListener("relaydesk:dashboard", update);
    const bridge = initializeController() as DashboardController;
    setController(bridge);
    return () => window.removeEventListener("relaydesk:dashboard", update);
  }, []);
  useEffect(() => { if (!popup) document.title = `${navigation.find((item) => item.id === snapshot.currentView)?.label ?? "Devices"} · RelayDesk`; setMenuOpen(false); }, [snapshot.currentView]);
  useEffect(()=>{const media=matchMedia("(min-width:851px)");const close=()=>{if(media.matches)setMenuOpen(false);};media.addEventListener("change",close);return()=>media.removeEventListener("change",close);},[]);
  const sidebar = useRef<HTMLElement>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useModalFocus(sidebar, menuOpen, closeMenu);
  useEffect(()=>{
    if(!controller||!snapshot.ready)return;
    const abort=new AbortController();
    const load=async()=>{try{const summary=await controller.request('/api/admin/subscription',{signal:abort.signal}) as {subscription:{features:Record<string,boolean>;active:boolean}};if(!abort.signal.aborted){setEntitlements({features:summary.subscription.features,active:summary.subscription.active});window.dispatchEvent(new CustomEvent('relaydesk:entitlements',{detail:summary.subscription}));}}catch{if(!abort.signal.aborted){setEntitlements(null);window.dispatchEvent(new CustomEvent('relaydesk:entitlements',{detail:{features:{},active:false}}));}}};
    void load();const timer=setInterval(()=>void load(),30000);return()=>{abort.abort();clearInterval(timer)};
  },[controller,snapshot.ready]);
  const access = {features:entitlements?.features, active:entitlements?.active ?? false, ready:!!entitlements, role:snapshot.role};
  const enrollReason = permissionReason(access,"enrollment",{administrator:true});
  const sessionReason = permissionReason(access,"remoteView",{control:true});
  const selected = snapshot.devices.find((device) => device.id === snapshot.selectedId);
  const title = navigation.find((item) => item.id === snapshot.currentView)?.label ?? "Devices";
  return <>
    {!popup && <a className="skip-link" href="#main-content">Skip to main content</a>}
    <div className={`admin control-room ${menuOpen ? "menu-open" : ""}`}>
      <aside ref={sidebar} className="sidebar" role={menuOpen ? "dialog" : undefined} aria-modal={menuOpen ? true : undefined} aria-label="Workspace navigation" tabIndex={-1}><div className="sidebar-top"><a className="brand sidebar-brand" href="/admin"><span className="brand-mark">RD</span><span><strong>RelayDesk</strong><small>Remote operations</small></span></a><Button className="close-navigation" aria-label="Close navigation" onClick={() => setMenuOpen(false)}><Icon name="close"/></Button></div>
        <nav className="nav" aria-label="Primary" onClick={()=>setMenuOpen(false)}>{navigation.filter(item=>item.id!=="recordings"&&item.id!=="automation" || entitlements?.features[item.id==="recordings"?"recording":"automation"]!==false).map((item, index) => <div key={item.id}>{(index === 0 || navigation[index - 1].group !== item.group) && <div className="sidebar-label">{item.group}</div>}<button type="button" className={`nav-button ${snapshot.currentView === item.id ? "active" : ""}`} data-view={item.id} aria-current={snapshot.currentView === item.id ? "page" : undefined}><Icon name={item.id}/><span>{item.label}</span>{item.id === "devices" && <b id="deviceCount">{snapshot.devices.length}</b>}</button></div>)}</nav>
        <div className="sidebar-foot"><div className="identity-state"><Icon name="security"/><div><strong>{snapshot.ready ? snapshot.role === "administrator" ? "Administrator" : snapshot.role === "technician" ? "Technician" : "View only" : "Verifying access…"}</strong><span id="adminIdentity">RelayDesk account</span></div></div><span className="dashboard-version">Dashboard 2.5.17</span></div>
      </aside>
      <main className="main" id="main-content" tabIndex={-1}><header className="topbar"><div className="page-heading"><div className="eyebrow">Workspace / {title}</div><h1 id="pageTitle">{title}</h1><p id="pageDescription">{descriptions[snapshot.currentView]}</p></div><div className="top-actions"><ThemePicker/><Button className="mobile-menu" aria-label="Toggle navigation" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}><Icon name="menu"/></Button><button className="button small" id="refreshButton" type="button" aria-label="Refresh dashboard"><Icon name="refresh"/><span>{snapshot.loading ? "Refreshing…" : "Refresh"}</span></button><button className="button small" id="newSessionButton" type="button" title={sessionReason} disabled={!snapshot.ready || !!sessionReason}>New session</button><button className="button primary small" id="enrollButton" type="button" title={enrollReason} disabled={!snapshot.ready || !!enrollReason}><Icon name="plus"/>Enroll device</button></div></header>
        <div className="view">{snapshot.error && !popup && <div className="inline-error" role="alert"><span>{snapshot.error}</span><Button className="small" onClick={() => void controller?.refresh()}>Retry</Button></div>}
          <section id="devicesView" hidden={snapshot.currentView !== "devices"}>{!popup && <FleetWorkspace snapshot={snapshot} controller={controller} access={access}/>}<FeatureSurface node={featureTree.viewer}/></section>
          {featureTree.sections.map((node) => <FeatureSurface node={node} key={String(node.attrs.id)}/>)}
          <section id="billingView" hidden={snapshot.currentView !== "billing"}><BillingWorkspace controller={controller} active={snapshot.ready && snapshot.currentView === "billing"}/></section>
          <section id="diagnosticsView" hidden={snapshot.currentView !== "diagnostics"}><DiagnosticsWorkspace devices={snapshot.devices} controller={controller} active={snapshot.ready && snapshot.currentView === "diagnostics"}/></section>
          <section id="recordingsView" hidden={snapshot.currentView !== "recordings"}><RecordingsWorkspace controller={controller} role={snapshot.role} active={snapshot.ready && snapshot.currentView === "recordings"}/></section>
        </div>
      </main>
    </div>
    {menuOpen && <button className="menu-scrim" type="button" aria-label="Close navigation" onClick={() => setMenuOpen(false)}/>}
    {!popup && snapshot.currentView === "devices" && selected && <DeviceDrawer device={selected} controller={controller} role={snapshot.role} features={entitlements?.features || snapshot.features} permissionsReady={!!entitlements} subscriptionActive={entitlements?.active ?? false}/>}
    {popup && selected && controller && document.getElementById("popupDetailsPanel") && createPortal(<><StartupDiagnostics/><ConnectionTimeline controller={controller} deviceId={selected.id} compact/></>, document.getElementById("popupDetailsPanel")!)}
    {featureTree.dialogs.map((node, index) => <FeatureSurface node={node} key={index}/>)}
    <div className="compat-only" aria-hidden="true"><div id="deviceList"/><div id="deviceEmpty"/><div id="disabledDevicesCard"><span id="disabledDeviceCount"/><button type="button" id="toggleDisabledDevices"/><div id="disabledDeviceList" hidden/></div></div>
    <div className="toast-stack" id="toasts" aria-live="polite"/>
  </>;
}


