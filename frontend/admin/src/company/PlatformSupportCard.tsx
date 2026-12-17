import {useCallback, useState} from "react";
import type {DashboardController} from "../types";
import {Button, formatTime} from "../ui";
import {useConsoleResource} from "../workspace/useConsoleResource";

type Grant = {email: string; canControl: number; canRecord: number; canDeleteRecordings: number; expiresAt: number};
const endpoint = "/api/admin/platform-support";

export function PlatformSupportCard({controller, active}: {controller: DashboardController | null; active: boolean}) {
  const load = useCallback(async (client: DashboardController, signal?: AbortSignal) =>
    await client.request(endpoint, {signal}) as {grants: Grant[]}, []);
  const resource = useConsoleResource(controller, active, load);
  const [email, setEmail] = useState("");
  const [canControl, setCanControl] = useState(false);
  const [canRecord, setCanRecord] = useState(false);
  const [canDeleteRecordings, setCanDeleteRecordings] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(method: "PUT" | "DELETE", ownerEmail: string) {
    if (!controller || saving) return;
    setSaving(true);
    setError("");
    try {
      await controller.request(endpoint, {method, headers: {"content-type": "application/json"}, body: JSON.stringify({email: ownerEmail, canControl, canRecord, canDeleteRecordings})});
      resource.refresh();
      controller.notify(method === "PUT" ? "Company support granted for one hour." : "Company support revoked.");
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not change company support access.");
    } finally { setSaving(false); }
  }

  return <section className="card settings-category">
    <h3>Platform support access</h3>
    <p>Grant a named platform owner one hour of access to your enrolled devices. You can revoke access at any time.</p>
    <form className="form-stack" onSubmit={event => {event.preventDefault(); void save("PUT", email);}}>
      <label>Platform owner email <input type="email" required value={email} onChange={event => setEmail(event.target.value)}/></label>
      <label><input type="checkbox" checked={canControl} onChange={event => {setCanControl(event.target.checked); if (!event.target.checked) setCanRecord(false);}}/> Allow keyboard and pointer control</label>
      <label><input type="checkbox" checked={canRecord} disabled={!canControl} onChange={event => setCanRecord(event.target.checked)}/> Allow recording and policy-permitted playback</label>
      <label><input type="checkbox" checked={canDeleteRecordings} onChange={event => setCanDeleteRecordings(event.target.checked)}/> Allow deletion of saved recordings</label>
      <Button className="primary" type="submit" disabled={saving || !email}>Grant support access</Button>
    </form>
    {(error || resource.error) && <p role="alert">{error || resource.error}</p>}
    {resource.data?.grants.map(grant => <div className="row-actions" key={grant.email}>
      <span>{grant.email} · expires {formatTime(grant.expiresAt)}</span>
      <Button disabled={saving} onClick={() => void save("DELETE", grant.email)}>Revoke</Button>
    </div>)}
  </section>;
}
