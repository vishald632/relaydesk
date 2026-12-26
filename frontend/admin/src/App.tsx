
import {dashboardVersion} from "./generated/release-version";
import { useModalFocus } from "./useModalFocus";
import { permissionReason } from "./permissions";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { initializeController } from "./generated/controller";
import { featureTree } from "./generated/feature-tree";
import type { DashboardController, DashboardSnapshot, View } from "./types";
import { Button, ConsoleBoundary, FeatureSurface, Icon } from "./ui";
import { FleetWorkspace } from "./FleetWorkspace";
import { DeviceDrawer } from "./DeviceDrawer";




import {ThemePicker} from "./ThemePicker";



const DiagnosticsWorkspace=lazy(()=>import("./DiagnosticsWorkspace").then(module=>({default:module.DiagnosticsWorkspace})));
import { RecordingsWorkspace } from "./RecordingsWorkspace";
const BillingWorkspace=lazy(()=>import("./BillingWorkspace").then(module=>({default:module.BillingWorkspace})));
import { TeamAccessWorkspace } from "./team/TeamAccessWorkspace";
import { HistoryWorkspace } from "./history/HistoryWorkspace";
import { StartupDiagnostics } from "./StartupDiagnostics";
import { ConnectionTimeline } from "./ConnectionTimeline";
const EnquiriesWorkspace=lazy(()=>import("./owner/EnquiriesWorkspace").then(module=>({default:module.EnquiriesWorkspace})));
const OwnerOverview=lazy(()=>import("./owner/OwnerOverview").then(module=>({default:module.OwnerOverview})));
const CustomersWorkspace=lazy(()=>import("./owner/CustomersWorkspace").then(module=>({default:module.CustomersWorkspace})));
const PlatformSettingsWorkspace=lazy(()=>import('./settings/PlatformSettingsWorkspace').then(module=>({default:module.PlatformSettingsWorkspace})));
const CompanySettingsWorkspace=lazy(()=>import('./company/CompanySettingsWorkspace').then(module=>({default:module.CompanySettingsWorkspace})));
const CompanyOverview=lazy(()=>import("./company/CompanyOverview").then(module=>({default:module.CompanyOverview})));

const initial: DashboardSnapshot = { devices: [], disabledDevices: [], selectedId: "", currentView: "devices", overview: null, loading: true, error: "", role: "viewer", ready: false };
const navigation: Array<{ id: View; label: string; group: string }> = [
  { id: "devices", label: "Devices", group: "Workspace" },
  { id: "recordings", label: "Recordings", group: "Workspace" }, { id: "diagnostics", label: "Diagnostics", group: "Workspace" },
  { id: "automation", label: "Automation", group: "Manage" }, { id: "security", label: "Team & access", group: "Administration" }, { id: "company-settings", label: "Company settings", group: "Administration" }, { id: "audit", label: "Audit history", group: "Administration" }, { id: "billing", label: "Company & billing", group: "Administration" },
];
const descriptions: Record<View, string> = {enquiries:"Website enquiries and notification delivery.","owner-overview":"Company access, trials and manual subscriptions.",customers:"Customer accounts, usage and subscription details.",plans:"Published plans, features and trial limits.",subscriptions:"Review and manage manual subscription access.",email:"Account email configuration and provider acceptance.",operations:"Installer qualification and service configuration.",settings:"Platform configuration, account email and release status.","company-overview":"Your company access and workspace at a glance.","company-settings":"Company preferences, account security and team administration.", billing: "Your company, plan, usage and feature access.", devices: "Your computers, ready when you need them.", recordings: "Saved sessions and recording policies.", diagnostics: "Device performance, fleet updates, availability and connection health.", automation: "Approved background jobs across your fleet.", security: "Manage your people, device access and account security.", audit: "Search and export administrative activity." };

const ownerNavigation: Array<{id:View;label:string;group:string}>=[
 {id:"owner-overview",label:"Overview",group:"Platform"},{id:"customers",label:"Customers",group:"Platform"},{id:"plans",label:"Plans & trials",group:"Platform"},{id:"subscriptions",label:"Subscriptions",group:"Platform"},{id:"enquiries",label:"Enquiries",group:"Operations"},{id:"settings",label:"Settings",group:"Administration"},{id:"email",label:"Account emails",group:"Administration"},{id:"operations",label:"Release readiness",group:"Administration"},
];
const allNavigation=[...ownerNavigation,{id:"company-overview" as View,label:"Overview",group:"Workspace"},...navigation];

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
  useEffect(() => { if (!popup) document.title = `${allNavigation.find((item) => item.id === snapshot.currentView)?.label ?? "Devices"} · RelayDesk`; setMenuOpen(false); }, [snapshot.currentView]);
  useEffect(()=>{const media=matchMedia("(min-width:851px)");const close=()=>{if(media.matches)setMenuOpen(false);};media.addEventListener("change",close);return()=>media.removeEventListener("change",close);},[]);
  const sidebar = useRef<HTMLElement>(null);
  const menuTrigger = useRef<HTMLElement>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useModalFocus(sidebar, menuOpen, closeMenu, menuTrigger);
  useEffect(()=>{
    if(!controller||!snapshot.ready)return;
    const abort=new AbortController();
    const load=async()=>{try{const summary=await controller.request('/api/admin/subscription',{signal:abort.signal}) as {subscription:{features:Record<string,boolean>;active:boolean}};if(!abort.signal.aborted){setEntitlements({features:summary.subscription.features,active:summary.subscription.active});window.dispatchEvent(new CustomEvent('relaydesk:entitlements',{detail:summary.subscription}));}}catch{if(!abort.signal.aborted){setEntitlements(null);window.dispatchEvent(new CustomEvent('relaydesk:entitlements',{detail:{features:{},active:false}}));}}};
    void load();const timer=setInterval(()=>void load(),30000);return()=>{abort.abort();clearInterval(timer)};
  },[controller,snapshot.ready]);
  const access = {features:entitlements?.features, active:entitlements?.active ?? false, ready:!!entitlements, role:snapshot.role};
  const enrollReason = permissionReason(access,"enrollment",{administrator:true});
  const isOwner=snapshot.platformAdmin===true&&snapshot.role==="administrator";
  const ownerMode=isOwner&&snapshot.consoleMode==="owner";
  const companyMode=snapshot.consoleMode==="company";
  const baseNavigation=ownerMode?ownerNavigation:companyMode?[...(snapshot.role==="administrator"?[{id:"company-overview" as View,label:"Overview",group:"Workspace"}]:[]),...navigation.filter(item=>snapshot.role==="administrator"||!["billing","security","company-settings","automation","audit"].includes(item.id)) ]:navigation.filter(item=>snapshot.role==="administrator"||!["billing","security","company-settings","automation","audit"].includes(item.id));
  const visibleNavigation = baseNavigation.filter(item => (item.id !== "recordings" && item.id !== "automation") || entitlements?.features[item.id === "recordings" ? "recording" : "automation"] !== false);
  const selected = snapshot.devices.find((device) => device.id === snapshot.selectedId);
  const title = allNavigation.find((item) => item.id === snapshot.currentView)?.label ?? "Devices";
  return <>
    {!popup && <a className="skip-link" href="#main-content">Skip to main content</a>}
    <div className={`admin control-room ${menuOpen ? "menu-open" : ""}`}>
      <aside ref={sidebar} className="sidebar" role={menuOpen ? "dialog" : undefined} aria-modal={menuOpen ? true : undefined} aria-label="Workspace navigation" tabIndex={-1}><div className="sidebar-top"><a className="brand sidebar-brand" href={ownerMode?"/owner/overview":companyMode?"/app/devices":"/admin"}><span className="brand-mark">RD</span><span><strong>{ownerMode?"RelayDesk Platform":"RelayDesk"}</strong><small>{ownerMode?"Customer operations":snapshot.workspace?.name||"Remote operations"}</small></span></a><Button className="close-navigation" aria-label="Close navigation" onClick={() => setMenuOpen(false)}><Icon name="close"/></Button></div>
        <nav className="nav" aria-label="Primary" onClick={()=>setMenuOpen(false)}>{visibleNavigation.map((item, index) => <div key={item.id}>{(index === 0 || visibleNavigation[index - 1].group !== item.group) && <div className="sidebar-label">{item.group}</div>}<button type="button" className={`nav-button ${snapshot.currentView === item.id ? "active" : ""}`} data-view={item.id} onClick={()=>controller?.navigate(item.id)} aria-current={snapshot.currentView === item.id ? "page" : undefined}><Icon name={item.id}/><span>{item.label}</span>{item.id === "devices" && <b id="deviceCount">{snapshot.devices.length}</b>}</button></div>)}</nav>
        {!popup&&isOwner&&snapshot.consoleMode!=="legacy"&&<div className="console-switch"><Button data-view={ownerMode?"devices":"owner-overview"} onClick={()=>controller?.navigate(ownerMode?"devices":"owner-overview")}>{ownerMode?"Open my workspace":"Back to platform"}</Button>{ownerMode&&<><Button data-view="security" onClick={()=>controller?.navigate("security")}>My team &amp; access</Button><Button data-view="audit" onClick={()=>controller?.navigate("audit")}>My workspace audit</Button></>}</div>}
        <div className="sidebar-foot"><div className="identity-state"><Icon name="security"/><div><strong>{snapshot.ready ? snapshot.role === "administrator" ? "Administrator" : snapshot.role === "technician" ? "Technician" : "View only" : "Verifying access…"}</strong><span id="adminIdentity">RelayDesk account</span></div></div><span className="dashboard-version">Dashboard {dashboardVersion}</span></div>
      </aside>
      <main className="main" id="main-content" tabIndex={-1}><header className="topbar"><div className="page-heading"><div className="eyebrow">{ownerMode?"RelayDesk Platform":snapshot.workspace?.name||"RelayDesk workspace"}</div><h1 id="pageTitle">{title}</h1><p id="pageDescription">{descriptions[snapshot.currentView]}</p></div><div className="top-actions"><ThemePicker/><Button className="mobile-menu" aria-label="Toggle navigation" aria-expanded={menuOpen} onClick={event => {menuTrigger.current=event.currentTarget;setMenuOpen(!menuOpen);}}><Icon name="menu"/></Button><button className="button small" id="refreshButton" type="button" aria-label="Refresh dashboard"><Icon name="refresh"/><span>{snapshot.loading ? "Refreshing…" : "Refresh"}</span></button><button className="button primary small" id="enrollButton" hidden={ownerMode} type="button" title={enrollReason} disabled={!snapshot.ready || !!enrollReason}><Icon name="plus"/>Enroll device</button></div></header>
        <div className="view">{snapshot.error && !popup && <div className="inline-error" role="alert"><span>{snapshot.error}</span><Button className="small" onClick={() => void controller?.refresh()}>Retry</Button></div>}
          <section id="devicesView" hidden={snapshot.currentView !== "devices"}>{!popup && <FleetWorkspace snapshot={snapshot} controller={controller} access={access}/>}<FeatureSurface node={featureTree.viewer}/></section>
          <TeamAccessWorkspace devices={[...snapshot.devices,...snapshot.disabledDevices]} controller={controller} active={snapshot.currentView==='security'&&snapshot.ready&&snapshot.role==='administrator'} workspaceId={snapshot.workspace?.id} node={featureTree.sections.find(node=>node.attrs.id==='securityView')!}/>
          <section id="auditView" hidden={snapshot.currentView!=='audit'}>{snapshot.role==='administrator'&&<HistoryWorkspace controller={controller} active={snapshot.ready&&snapshot.currentView==='audit'} workspaceId={snapshot.workspace?.id} mode="audit"/>}</section>
          {featureTree.sections.filter(node=>node.attrs.id!=='securityView').map((node) => <FeatureSurface node={node} key={String(node.attrs.id)}/>)}
          <section id="billingView" hidden={snapshot.currentView!=="billing"}>{snapshot.currentView==="billing"&&<ConsoleBoundary><Suspense fallback={<p role="status">Loading subscriptions…</p>}><BillingWorkspace key={snapshot.consoleMode} mode={companyMode?"company":"legacy"} controller={controller} active={snapshot.ready}/></Suspense></ConsoleBoundary>}</section>
          {isOwner&&<>
            <section id="enquiriesView" hidden={snapshot.currentView!=="enquiries"}>{snapshot.currentView==="enquiries"&&<ConsoleBoundary><Suspense fallback={<p role="status">Loading enquiries…</p>}><EnquiriesWorkspace controller={controller}/></Suspense></ConsoleBoundary>}</section>
            <section id="owner-overviewView" hidden={snapshot.currentView!=="owner-overview"}>{snapshot.currentView==="owner-overview"&&<ConsoleBoundary><Suspense fallback={<p role="status">Loading platform overview…</p>}><OwnerOverview controller={controller} active={snapshot.ready}/></Suspense></ConsoleBoundary>}</section>
            <section id="customersView" hidden={snapshot.currentView!=="customers"}>{snapshot.currentView==="customers"&&<ConsoleBoundary><Suspense fallback={<p role="status">Loading customers…</p>}><CustomersWorkspace controller={controller} active={snapshot.ready}/></Suspense></ConsoleBoundary>}</section>
            {(["plans","subscriptions"] as const).map(mode=><section key={mode} id={mode+"View"} hidden={snapshot.currentView!==mode}>{snapshot.currentView===mode&&<ConsoleBoundary><Suspense fallback={<p role="status">Loading subscriptions…</p>}><BillingWorkspace mode={mode} controller={controller} active={snapshot.ready}/></Suspense></ConsoleBoundary>}</section>)}
            {(["settings","email","operations"] as const).map(mode=><section key={mode} id={mode+"View"} hidden={snapshot.currentView!==mode}>{snapshot.currentView===mode&&<ConsoleBoundary><Suspense fallback={<p role="status">Loading platform settings…</p>}><PlatformSettingsWorkspace mode={mode} controller={controller} active={snapshot.ready}/></Suspense></ConsoleBoundary>}</section>)}
          </>}
          <section id="company-settingsView" hidden={snapshot.currentView!=="company-settings"}>{snapshot.role==="administrator"&&snapshot.currentView==="company-settings"&&<ConsoleBoundary><Suspense fallback={<p role="status">Loading company settings…</p>}><CompanySettingsWorkspace controller={controller} snapshot={snapshot} active={snapshot.ready}/></Suspense></ConsoleBoundary>}</section>
          <section id="company-overviewView" hidden={snapshot.currentView!=="company-overview"}>{snapshot.role==="administrator"&&snapshot.currentView==="company-overview"&&<ConsoleBoundary><Suspense fallback={<p role="status">Loading company overview…</p>}><CompanyOverview controller={controller} snapshot={snapshot} active={snapshot.ready}/></Suspense></ConsoleBoundary>}</section>
          <section id="diagnosticsView" hidden={snapshot.currentView !== "diagnostics"}>{snapshot.currentView==="diagnostics"&&<ConsoleBoundary><Suspense fallback={<p role="status">Loading diagnostics…</p>}><DiagnosticsWorkspace devices={snapshot.devices} controller={controller} active={snapshot.ready} workspaceId={snapshot.workspace?.id}/></Suspense></ConsoleBoundary>}</section>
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


