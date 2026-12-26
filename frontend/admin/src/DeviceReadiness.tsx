import { useState } from "react";
import type { DashboardController, Device } from "./types";
import { Button, Status } from "./ui";

type Mode = "approval" | "unattended" | "disabled";
const desktopLabels: Record<string, string> = { ready: "Desktop ready", "no-user-signed-in": "No user signed in", "desktop-offline": "Desktop worker offline", "locked-or-secure-desktop": "Locked or secure desktop", "not-reported": "Upgrade agent for readiness" };
export function ConnectionReadiness({device}:{device:Device}) {
  const state=device.connectionReadiness?.state;
  if (!state||state==="offline") return null;
  const labels={paused:"Paused locally",checking:"Checking connection",warm:"Warm reconnect",active:"Active media session",prepared:"Local engine ready",ready:"Ready for connection"};
  return <Status tone={state==="paused"?"warning":["warm","active","prepared"].includes(state)?"good":"neutral"}>{labels[state]}</Status>;
}
export function DeviceReadiness({ device, controller, role, features = {}, subscriptionActive = true }: { device: Device; controller: DashboardController | null; role: string; features?: Record<string,boolean>; subscriptionActive?: boolean }) {
  const ready = device.readiness;
  const [clipboardMode, setClipboard] = useState<Mode>(device.accessPolicy?.clipboardMode || "approval");
  const [fileMode, setFiles] = useState<Mode>(device.accessPolicy?.fileMode || "approval");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const denied = !subscriptionActive ? "Subscription access is paused. Contact your provider." : features.clipboard === false || features.fileTransfer === false ? "Some capabilities are restricted by your plan. Device policy cannot enable them." : "";
  async function save() {
    if (!controller || !subscriptionActive) return;
    setBusy(true); setMessage("");
    try {
      const result = await controller.request(`/api/admin/devices/${encodeURIComponent(device.id)}/access-policy`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ clipboardMode, fileMode }) }) as { message: string };
      setMessage(result.message);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Policy could not be saved."); }
    finally { setBusy(false); }
  }
  return <section className="drawer-section device-readiness" aria-label="Device readiness">
    <h3>Device readiness</h3>
    <div className="drawer-health"><span>Windows service</span><Status tone={ready?.serviceOnline ? "good" : "neutral"}>{ready?.serviceOnline ? "Online" : "Not connected"}</Status></div>
    <div className="drawer-health"><span>Desktop session</span><Status tone={ready?.desktopState === "ready" ? "good" : "neutral"}>{desktopLabels[ready?.desktopState || "not-reported"] || "Not reported"}</Status></div>
    <div className="drawer-health"><span>Administrator operations</span><Status tone={ready?.privilegedReady ? "good" : "warning"}>{ready?.privilegedReady ? "Service ready" : "MSI repair or connection required"}</Status></div>
    {device.connectionReadiness&&device.online&&<div className="drawer-health"><span>Connection readiness</span><ConnectionReadiness device={device}/></div>}
    <div className="drawer-health"><span>Video pipeline</span><Status tone={ready?.videoState === "capturing" ? "good" : "neutral"}>{ready?.videoState || "Not reported"}</Status></div>
    {ready?.videoDetail && <p className="muted">{ready.videoDetail}</p>}
    <details><summary>Installed feature support</summary><ul className="capability-list">{[["system-restart", "Restart / shutdown"], ["agent-uninstall", "Remote uninstall"], ["secure-attention", "Ctrl+Alt+Delete"], ["file-upload", "File transfer"], ["rotate-secret", "Credential rotation"]].map(([command, label]) => <li key={command}><span>{label}</span><span>{device.capabilities?.commands?.includes(command) ? "Available" : command === "secure-attention" ? "Requires service and Windows SAS policy" : "Agent upgrade or service setup required"}</span></li>)}</ul></details>
    {role === "administrator" && <form className="device-policy" onSubmit={event => { event.preventDefault(); void save(); }}><h3>Unattended device policy</h3><p className="muted">Unattended access requires the original installation authorization. These settings apply on the next agent heartbeat.</p>
      <label>Clipboard<select value={clipboardMode} disabled={busy || !subscriptionActive} onChange={event => setClipboard(event.target.value as Mode)}><option value="approval">Ask locally</option><option value="unattended">Allow authorized technicians</option><option value="disabled">Disabled</option></select></label>
      <label>File transfer<select value={fileMode} disabled={busy || !subscriptionActive} onChange={event => setFiles(event.target.value as Mode)}><option value="approval">Ask locally</option><option value="unattended">Allow authorized technicians</option><option value="disabled">Disabled</option></select></label>
      {denied && <p className="permission-feedback">{denied}</p>}
      <Button type="submit" disabled={busy || !controller || !subscriptionActive}>{busy ? "Saving…" : "Save device policy"}</Button><p role="status">{message}</p>
    </form>}
  </section>;
}
