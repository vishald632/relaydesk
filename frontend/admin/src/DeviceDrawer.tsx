import { useModalFocus } from "./useModalFocus";
import { permissionReason } from "./permissions";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { DashboardController, Device } from "./types";
import { Button, Icon, Status, formatTime } from "./ui";
import { DeviceReadiness } from "./DeviceReadiness";
import { DevicePreview } from "./DevicePreview";
import { WakeSettings } from "./WakeSettings";
import { createNativeLaunch } from "./api";
import { ConnectionTimeline } from "./ConnectionTimeline";

export function DeviceDrawer({ device, controller, role, features = {}, subscriptionActive = true, permissionsReady = true, inline = false, analytics, onClose }: { device: Device; controller: DashboardController | null; role: string; features?: Record<string,boolean>; subscriptionActive?: boolean; permissionsReady?: boolean; inline?: boolean; analytics?: ReactNode; onClose?: () => void }) {
  const update = device.diagnostics?.update;
  const caps = device.capabilities;
  const attention = !device.online ? "Offline" :
    !Array.isArray(caps?.commands) || caps.reported === false ? "Awaiting report" :
    caps.privilegedReady === false ? "Service unavailable" :
    device.readiness?.desktopState === "no-user-signed-in" ? "No active desktop" :
    caps.commands.includes("secure-attention") ? "Supported by agent" : "Permission unconfirmed";
  const [busy, setBusy] = useState("");
  const [repairMessage, setRepairMessage] = useState("");
  useEffect(() => {
    setRepairMessage("");
    const update = (event: Event) => { const detail = (event as CustomEvent<{deviceId:string;message:string}>).detail; if(detail?.deviceId===device.id)setRepairMessage(detail.message); };
    window.addEventListener("relaydesk:repair-status",update);
    return () => window.removeEventListener("relaydesk:repair-status",update);
  }, [device.id]);
  const [removal, setRemoval] = useState("");
  const [updateRing, setUpdateRing] = useState(device.updateRing || "general");
  useEffect(() => { setRemoval(""); setUpdateRing(device.updateRing || "general"); }, [device.id, device.updateRing]);
  async function checkRemoval() {
    const result = await controller!.request(`/api/admin/devices/${encodeURIComponent(device.id)}/uninstall`) as {status: string; result?: {message?: string}};
    setRemoval(`${result.status.replaceAll("_", " ")}${result.result?.message ? " · " + result.result.message : ""}`);
  }
  async function uninstall() {
    const confirmName = window.prompt(`Uninstall RelayDesk from ${device.name}? Remote access will end. Offline computers must reconnect within seven days. Type the device name to confirm.`);
    if (confirmName !== device.name) return;
    const result = await controller!.request(`/api/admin/devices/${encodeURIComponent(device.id)}/uninstall`, { method: "POST", headers: {"content-type":"application/json"}, body: JSON.stringify({confirmName}) }) as {message: string};
    setRemoval(result.message); controller?.notify(result.message);
  }
  const drawer = useRef<HTMLElement>(null);
  const [modal, setModal] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width:1499px)").matches);
  useEffect(() => {const media=matchMedia("(max-width:1499px)");const update=()=>setModal(media.matches);media.addEventListener("change",update);return()=>media.removeEventListener("change",update);}, []);
  const close = useCallback(() => {if(onClose)onClose();else controller?.clearSelection();}, [controller,onClose]);
  useModalFocus(drawer, !inline && modal, close);
  const access = {features, active:subscriptionActive, ready:permissionsReady, role};
  const viewReason = permissionReason(access,"remoteView",{device});
  const controlReason = permissionReason(access,"remoteControl",{device,control:true});
  const repairReason = permissionReason(access,"operations",{device}) || (role === "viewer" ? "Your role allows viewing only." : device.permissions?.canControl === false ? "Control permission is required to reset video." : device.capabilities?.commands && !device.capabilities.commands.includes("diagnose-repair") ? "Upgrade this agent for video reset." : "");
  async function action(label: string, run: () => Promise<unknown>) {
    setBusy(label); try { await run(); } catch (problem) { controller?.notify(problem instanceof Error ? problem.message : "Action failed.", true); } finally { setBusy(""); }
  }
  return <aside ref={drawer} className={inline?"device-inline-panel":"device-drawer"} role={!inline && modal ? "dialog" : undefined} aria-modal={!inline && modal ? true : undefined} tabIndex={-1} aria-label={`Device details for ${device.name}`} onKeyDown={inline?event=>{if(event.key==="Escape"&&!document.querySelector("dialog[open]")){event.preventDefault();close();}}:undefined}>
    <header><span className={`computer-avatar ${device.online ? "online" : ""}`}><Icon name="monitor"/></span><div><span className="eyebrow">Device details</span><h2>{device.name}</h2></div><button className="icon-button" aria-label="Close device details" onClick={close}><Icon name="close"/></button></header>
    <div className="drawer-body"><div className={inline?"inline-device-actions":"drawer-action-wrapper"}><div className="drawer-status"><Status tone={device.online ? "good" : "neutral"}>{device.online ? "Online" : device.readiness?.serviceOnline ? "Service online · no desktop" : "Offline"}</Status>{device.agentVersion && device.updateAvailable && <Status tone="warning">Agent update available</Status>}</div>
      <Button className="primary drawer-connect" title={controlReason} disabled={!!controlReason || !controller} onClick={() => controller?.openViewer(device.id)}><Icon name="sessions"/>Open remote screen</Button>
      <Button title={viewReason} disabled={!!viewReason || !controller} onClick={() => controller?.openViewer(device.id, true)}>View only</Button>
      {(controlReason||viewReason) && <p className="permission-feedback">{controlReason||viewReason}</p>}
      {Object.entries({nativeViewer:"Native viewer",operations:"Remote operations",clipboard:"Clipboard",fileTransfer:"File transfer"}).filter(([key])=>features[key]===false).map(([key,label])=><p className="permission-feedback" key={key}>{label} is not included in your assigned plan.</p>)}
      </div>
      {analytics}
      <div className={inline?"inline-device-tools":"drawer-action-wrapper"}>
      {features.nativeViewer!==false && features.remoteView!==false && subscriptionActive && <section className="drawer-section"><h3>Native Windows viewer · preview</h3><p className="muted">Install the separate RelayDesk Native Viewer on your Windows technician computer first. Browser viewing stays available.</p><div className="drawer-actions">
        {role !== "viewer" && features.remoteControl!==false && <Button title={controlReason} disabled={!!controlReason || !!busy} onClick={() => void action("native", async () => { const uri = await createNativeLaunch(device.id); window.location.assign(uri); })}>Windows app (preview)</Button>}
        <Button title={viewReason} disabled={!!viewReason || !!busy} onClick={() => void action("native-view", async () => { const uri = await createNativeLaunch(device.id, true); window.location.assign(uri); })}>Windows app · view only</Button>
      </div></section>}
      <DeviceReadiness key={`readiness:${device.id}`} device={device} controller={controller} role={role} features={features} subscriptionActive={subscriptionActive}/>
      <DevicePreview key={`preview:${device.id}`} device={device} controller={controller} permission={viewReason}/>
      <dl className="device-properties"><dt>Computer</dt><dd>{device.hostname || "Not reported"}</dd><dt>System</dt><dd>{device.platform || "Not reported"}</dd><dt>Desktop agent</dt><dd>{device.agentVersion || "Not reported"}</dd><dt>Windows service</dt><dd>{device.readiness?.serviceVersion || "Not reported"}</dd><dt>Ctrl+Alt+Delete</dt><dd>{attention}</dd><dt>Latest agent</dt><dd>{device.latestAgentVersion || "—"}</dd><dt>Last seen</dt><dd>{formatTime(device.lastSeenAt)}</dd><dt>Displays</dt><dd>{device.monitors?.length || "Not reported"}</dd><dt>Groups</dt><dd>{device.groups?.map((group) => group.name).join(", ") || "Ungrouped"}</dd></dl>
      <section className="drawer-section"><h3>Agent health</h3>{["controller", "autoHd", "update"].map((key) => <div className="drawer-health" key={key}><span>{key === "autoHd" ? "Auto HD" : key === "update" ? "Updater" : "Controller"}</span><Status tone={/running|capturing|healthy/i.test(device.diagnostics?.[key]?.state ?? "") ? "good" : "neutral"}>{device.diagnostics?.[key]?.state || "Not reported"}</Status></div>)}{update?.version && <p>Last reported update · {update.version}{update.updatedAt ? " · " + update.updatedAt : ""}</p>}
      {update?.state === "rolled_back" && <p role="status">The agent reported a rollback. Verify the running versions above.</p>}
      {role === "administrator" && (update?.error || update?.message) && <p className="muted" style={{overflowWrap:"anywhere"}}>{update.error || update.message}</p>}
      {device.agentVersion && device.updateAvailable && <p className="muted">{device.automaticUpdateConfigured ? "A signed automatic update is configured." : "No automatic update is configured. Ask an administrator for an approved installer."}</p>}</section>
      <section className="drawer-section"><h3>Diagnostics</h3><p className="muted">Check recent health reports first. Reset video only when needed; active viewers will briefly disconnect.</p><div className="drawer-actions"><a className="button" href={`/api/admin/devices/${encodeURIComponent(device.id)}/diagnostics`}><Icon name="download"/>Download log</a><Button disabled={!!busy || !controller || !permissionsReady} onClick={() => void action("diagnose", () => controller!.repair())}>{busy === "diagnose" ? "Checking…" : "Diagnose"}</Button><Button title={repairReason} disabled={!!repairReason || !!busy || !controller?.resetVideo} onClick={() => void action("repair", () => controller!.resetVideo!())}>{busy === "repair" ? "Waiting for result…" : "Reset video…"}</Button></div>{repairReason && <p className="permission-feedback">{repairReason}</p>}<p role="status" aria-live="polite">{repairMessage}</p></section>
      {!!device.inventory && Object.keys(device.inventory).length > 0 && <details className="inventory-details"><summary>Reported system inventory</summary><pre>{JSON.stringify(device.inventory, null, 2)}</pre></details>}
      <WakeSettings key={`wake:${device.id}`} device={device} controller={controller} role={role} features={features} subscriptionActive={subscriptionActive}/>
      <ConnectionTimeline controller={controller} deviceId={device.id} compact/>
      {role === "administrator" && <section className="drawer-section"><h3>Device management</h3><label>Automatic update ring<select value={updateRing} disabled={!!busy || !controller} onChange={(event) => { const ring = event.target.value as "canary" | "general" | "hold"; setUpdateRing(ring); void action("update-ring", () => controller!.request(`/api/admin/devices/${encodeURIComponent(device.id)}/update-ring`, {method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({ring})})); }}><option value="canary">Canary — always first</option><option value="general">General — percentage rollout</option><option value="hold">Hold — never update</option></select></label><div className="drawer-actions"><Button className="danger" disabled={!!busy || !controller} onClick={() => void action("disable", () => controller!.disable())}>Disable device</Button><Button className="danger" disabled={!!busy || !controller || !device.capabilities?.commands?.includes("agent-uninstall")} onClick={() => void action("uninstall", uninstall)}>Uninstall agent…</Button><Button disabled={!!busy || !controller} onClick={() => void action("removal-status", checkRemoval)}>Check uninstall status</Button></div>{!device.capabilities?.commands?.includes("agent-uninstall") && <p className="muted">Install or repair agent 2.6.10 with administrator approval to provision service-backed uninstall.</p>}<p role="status">{removal}</p></section>}
      </div>
    </div>
  </aside>;
}
