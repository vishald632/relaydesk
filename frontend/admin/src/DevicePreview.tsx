import { useEffect, useRef, useState } from "react";
import type { DashboardController, Device } from "./types";
import { Button } from "./ui";

export function DevicePreview({ device, controller, permission = "" }: { device: Device; controller: DashboardController | null; permission?: string }) {
  const [image, setImage] = useState("");
  const [capturedAt, setCapturedAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  const objectUrl = useRef("");
  useEffect(() => () => { const task = active.current; active.current = null; task?.abort(); if (objectUrl.current) URL.revokeObjectURL(objectUrl.current); }, [device.id]);
  async function refresh() {
    if (!controller || busy) return;
    active.current?.abort();
    const task = new AbortController(); active.current = task;
    const { signal } = task;
    setBusy(true); setError("");
    const deadline = window.setTimeout(() => task.abort(), 20000);
    try {
      const result = await controller.request(`/api/admin/devices/${encodeURIComponent(device.id)}/preview`, { method: "POST", signal }) as {commandId: string; previousFrameAt: number};
      while (!signal.aborted) {
        const command = await controller.request(`/api/admin/commands/${encodeURIComponent(result.commandId)}`, { signal }) as {status: string; result?: {message?: string}};
        if (["failed", "denied", "expired"].includes(command.status)) throw new Error(command.result?.message || "The computer could not capture a preview.");
        if (command.status === "completed") {
          const response = await fetch(`/api/admin/devices/${encodeURIComponent(device.id)}/frame`, { signal, cache: "no-store" });
          if (!response.ok) throw new Error("The captured image is unavailable. Refresh again.");
          const captured = Number(response.headers.get("x-relaydesk-captured-at"));
          const received = Number(response.headers.get("x-relaydesk-received-at"));
          if (!received || received <= result.previousFrameAt) throw new Error("A fresh preview has not arrived. Refresh again.");
          const blob = await response.blob();
          if (signal.aborted) return;
          if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
          objectUrl.current = URL.createObjectURL(blob); setImage(objectUrl.current);
          setCapturedAt(new Date(captured || received).toLocaleString());
          break;
        }
        await new Promise<void>((resolve, reject) => {
          const timer = window.setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, 700);
          function abort() { clearTimeout(timer); reject(new Error("Preview timed out. Check that the desktop agent is running.")); }
          signal.addEventListener("abort", abort, {once: true});
        });
      }
    } catch (problem) {
      if (active.current === task) setError(problem instanceof Error && problem.name !== "AbortError" ? problem.message : "Preview timed out. Try again when the computer is online.");
    } finally { clearTimeout(deadline); if (active.current === task) { active.current = null; setBusy(false); } }
  }
  return <section className="device-preview" aria-label={`Screen preview for ${device.name}`}>
    <div className="preview-image">{image ? <img src={image} alt={`Last captured screen of ${device.name}`}/> : <span>Refresh to capture a screen preview</span>}</div>
    <div className="preview-controls"><Button className="small" disabled={!!permission || !device.online || !controller || busy} onClick={() => void refresh()}>{busy ? "Capturing…" : "Refresh preview"}</Button><small>{capturedAt ? `Captured ${capturedAt}` : "No preview captured"}</small></div>
    {permission && <p className="permission-feedback">{permission}</p>}
    {error && <p role="status" className="inline-error">{error}</p>}
  </section>;
}
