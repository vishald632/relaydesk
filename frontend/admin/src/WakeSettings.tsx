import { permissionReason } from "./permissions";
import { useEffect, useState } from "react";
import type { DashboardController, Device } from "./types";
import { Button, formatTime } from "./ui";

type Attempt = { id: string; status: string; relayName?: string; createdAt: number; result?: { message?: string } };
export function WakeSettings({ device, controller, role, features = {}, subscriptionActive = true }: { device: Device; controller: DashboardController | null; role: string; features?: Record<string,boolean>; subscriptionActive?: boolean }) {
  const [mac, setMac] = useState(device.wakeOnLan?.macAddress || "");
  const [broadcast, setBroadcast] = useState(device.wakeOnLan?.broadcastAddress || "");
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const base = `/api/admin/devices/${encodeURIComponent(device.id)}`;
  const adapters = device.capabilities?.networkAdapters || [];
  useEffect(() => { setMac(device.wakeOnLan?.macAddress || ""); setBroadcast(device.wakeOnLan?.broadcastAddress || ""); setMessage(""); }, [device.id, device.wakeOnLan?.macAddress, device.wakeOnLan?.broadcastAddress]);
  useEffect(() => {
    let active = true;
    async function refresh() { try { const data = await controller?.request(base + "/wake") as { attempts?: Attempt[] } | undefined; if (active) setAttempts(data?.attempts || []); } catch (error) { if (active) setMessage(error instanceof Error ? error.message : "Could not load wake history."); } }
    void refresh(); const timer = setInterval(refresh, 5000); return () => { active = false; clearInterval(timer); };
  }, [base, controller]);
  async function run(save: boolean) {
    if (!controller || permissionReason({features,active:subscriptionActive,role},"wakeOnLan",{control:true})) return;
    setBusy(true); setMessage("");
    try {
      const result = await controller.request(base + (save ? "/wake-settings" : "/wake"), { method: "POST", headers: { "content-type": "application/json" }, ...(save ? { body: JSON.stringify({ macAddress: mac, broadcastAddress: broadcast }) } : {}) }) as { message?: string };
      setMessage(result.message || "Wake settings saved."); await controller.refresh();
      const history = await controller.request(base + "/wake") as { attempts: Attempt[] }; setAttempts(history.attempts);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Wake request failed."); } finally { setBusy(false); }
  }
  const denied = device.permissions?.canControl===false ? "Your device permission allows viewing only." : permissionReason({features,active:subscriptionActive,role},"wakeOnLan",{control:true});
  const labels: Record<string, string> = { pending: "Queued", sent: "Packet sent · waiting for device", online: "Device online", timed_out: "Timed out", failed: "Failed", denied: "Denied" };
  return <section className="drawer-section wake-settings"><h3>Wake-on-LAN</h3><p className="muted">Requires a wake-enabled computer and another online RelayDesk agent on the same network.</p>
    {role === "administrator" && <><label>Network adapter<select aria-label="Wake network adapter" defaultValue="" onChange={event => { const adapter = adapters[Number(event.target.value)]; if (adapter) { setMac(adapter.macAddress); setBroadcast(adapter.broadcast); } }}><option value="" disabled>Select reported adapter</option>{adapters.map((a, i) => <option key={a.address} value={i}>{a.name} · {a.address}</option>)}</select></label>
    <label>MAC address<input value={mac} onChange={e => setMac(e.target.value)} placeholder="AA:BB:CC:DD:EE:FF"/></label><label>Subnet broadcast address<input value={broadcast} onChange={e => setBroadcast(e.target.value)} placeholder="192.168.1.255"/></label><Button disabled={!!denied || busy || !controller || !mac || !broadcast} onClick={() => void run(true)}>Save wake settings</Button></>}
    {role !== "viewer" && <Button disabled={!!denied || busy || !controller || device.online || !device.wakeOnLan?.macAddress} onClick={() => void run(false)}>{device.online ? "Already online" : "Wake computer"}</Button>}
    {denied && <p className="permission-feedback">{denied}</p>}
    <p role="status">{message}</p><ol className="wake-history">{attempts.slice(0,5).map(a => <li key={a.id}><strong>{labels[a.status] || a.status}</strong><span>{formatTime(a.createdAt)} · {a.relayName || "Relay"}</span>{a.result?.message && <span>{a.result.message}</span>}</li>)}</ol>
  </section>;
}
