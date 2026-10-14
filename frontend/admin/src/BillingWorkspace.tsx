import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { DashboardController } from "./types";
import { Button, Empty, Icon, Status, formatTime } from "./ui";

type Plan = { id: string; name: string; deviceLimit: number; technicianLimit: number; trialDays: number; features: Record<string,boolean>; priceMinor: number | null; currency: string; billingInterval: string };
type Subscription = { planId: string; planName: string; status: string; storedStatus: string; expiresAt: number; revision: number; active: boolean; features:Record<string,boolean>; priceMinor:number|null; currency:string; billingInterval:string; limits: {devices: number; technicians: number} };
type Company = {id: string; name: string; status: string; needsSetup: boolean; subscription: Subscription; usage: {devices: number; technicians: number}};
type Summary = {workspace: {id: string; name: string; status: string}; subscription: Subscription; usage: Company["usage"]; plans: Plan[]; platformAdmin: boolean; featureDefinitions:Record<string,string>; events: {action: string; detail: Record<string, unknown>; createdAt: number}[]};
type Setup = {setupUrl: string; setupExpiresAt: number; trialExpiresAt?: number};
const message = (error: unknown) => error instanceof Error ? error.message : "Billing could not complete this request.";

export function BillingWorkspace({active, controller}: {active: boolean; controller: DashboardController | null}) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [readiness,setReadiness]=useState<{expectedAgentVersion:string;publishedVersion:string|null;productionSigned:boolean;bootstrapReady:boolean;realtimeConfigured:boolean;durableSignaling:boolean}|null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [selected, setSelected] = useState<Company | null>(null);
  const [search, setSearch] = useState("");
  const [companyDraft, setCompanyDraft] = useState({name: "", adminName: "", adminEmail: "", planId: "starter"});
  const [planDraft, setPlanDraft] = useState<Plan>({id: "starter", name: "Starter", deviceLimit: 10, technicianLimit: 2, trialDays: 14,features:{},priceMinor:null,currency:"INR",billingInterval:"month"});
  const [licenseDraft, setLicenseDraft] = useState({planId: "starter", status: "active", workspaceStatus: "active", endDate: "", reason: ""});
  const dialog = useRef<HTMLDialogElement>(null);
  const setupInput = useRef<HTMLTextAreaElement>(null);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    if (!controller) return;
    try {
      const next = await controller.request("/api/admin/subscription", {signal}) as Summary;
      const fleet = next.platformAdmin ? await controller.request("/api/admin/saas/workspaces", {signal}) as {workspaces: Company[]} : {workspaces: []};
      const release = next.platformAdmin ? await controller.request("/api/admin/release-readiness",{signal}) as NonNullable<typeof readiness> : null;
      if (!signal?.aborted) {setReadiness(release);setSummary(next); setCompanies(fleet.workspaces); setError("");}
    } catch (problem) {if (!signal?.aborted) setError(message(problem));}
  }, [controller]);
  useEffect(() => {
    if (!active) return;
    const abort = new AbortController(); void refresh(abort.signal);
    return () => abort.abort();
  }, [active, refresh]);
  useEffect(() => {
    if (selected) dialog.current?.showModal(); else dialog.current?.close();
  }, [selected]);
  useEffect(() => {if (!active) setSelected(null);}, [active]);
  async function mutate(action: () => Promise<void>) {
    if (busy || !controller) return;
    setBusy(true); setError("");
    try {await action(); await refresh();} catch (problem) {setError(message(problem));}
    finally {setBusy(false);}
  }
  async function createCompany(event: FormEvent) {
    event.preventDefault();
    await mutate(async () => {
      const result = await controller!.request("/api/admin/saas/workspaces", {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify(companyDraft)}) as Setup;
      setSetup(result); setCompanyDraft({...companyDraft, name: "", adminName: "", adminEmail: ""});
      controller!.notify("Company trial created. Share its administrator setup link securely.");
    });
  }
  async function renewSetup(company: Company) {
    await mutate(async () => {
      const result = await controller!.request(`/api/admin/saas/workspaces/${encodeURIComponent(company.id)}/setup-link`, {method: "POST", headers: {"content-type": "application/json"}, body: "{}"}) as Setup;
      setSetup(result); controller!.notify("New setup link created. The previous link is invalid.");
    });
  }
  function editCompany(company: Company) {
    setLicenseDraft({planId: company.subscription.planId, status: company.subscription.storedStatus, workspaceStatus: company.status,
      endDate: new Date(Math.max(company.subscription.expiresAt, Date.now()+86400000)).toISOString().slice(0,10), reason: ""});
    setSelected(company);
  }
  async function saveSubscription(event: FormEvent) {
    event.preventDefault(); if (!selected) return;
    await mutate(async () => {
      await controller!.request(`/api/admin/saas/subscriptions/${encodeURIComponent(selected.id)}`, {method: "PATCH", headers: {"content-type": "application/json"}, body: JSON.stringify({
        planId: licenseDraft.planId, status: licenseDraft.status, workspaceStatus: licenseDraft.workspaceStatus, reason: licenseDraft.reason,
        expiresAt: Date.parse(licenseDraft.endDate+"T23:59:59Z"), revision: selected.subscription.revision,
      })});
      setSelected(null); controller!.notify("Subscription access saved. No payment was collected.");
    });
  }
  async function savePlan(event: FormEvent) {
    event.preventDefault();
    await mutate(async () => {
      const {id, ...body} = planDraft;
      await controller!.request(`/api/admin/saas/plans/${encodeURIComponent(id)}`, {method: "PUT", headers: {"content-type": "application/json"}, body: JSON.stringify(body)});
      controller!.notify("Plan saved.");
    });
  }
  async function copySetup() {
    if (!setup) return;
    try {await navigator.clipboard.writeText(setup.setupUrl); controller?.notify("Setup link copied.");}
    catch {setupInput.current?.focus(); setupInput.current?.select(); controller?.notify("Select and copy the setup link.");}
  }
  const visible = companies.filter(company => `${company.name} ${company.subscription.planName} ${company.subscription.status}`.toLowerCase().includes(search.toLowerCase()));
  return <div className="billing-workspace">
    <div className="section-intro"><h2>Company & subscription</h2><Button disabled={busy} onClick={() => void refresh()}><Icon name="refresh"/>Refresh</Button></div>
    <div className="billing-mode card"><Status tone="neutral">Subscription management</Status><p>{summary?.platformAdmin ? "Activations and renewals are managed here. Online checkout and automatic renewal are not configured." : "Your provider manages your subscription. Contact them for renewal or changes."}</p></div>
    {error && <div className="inline-error" role="alert">{error}<Button className="small" disabled={busy} onClick={() => void refresh()}>Retry</Button></div>}
    {!summary ? <Empty title="Loading subscription…"/> : <>
      <section className="card billing-summary"><div><span className="eyebrow">Your company</span><h3>{summary.workspace.name}</h3><p>{summary.subscription.planName} · <Status tone={summary.subscription.active ? "good" : "danger"}>{summary.workspace.status === "suspended" ? "Company suspended" : summary.subscription.status}</Status></p><p>{summary.subscription.planId === "internal" ? "Owner access" : `Access ends ${formatTime(summary.subscription.expiresAt)} (your local time)`}</p></div>
        {summary.subscription.priceMinor!==null && <p>{(summary.subscription.priceMinor/100).toFixed(2)} {summary.subscription.currency} / {summary.subscription.billingInterval}</p>}<div className="usage-grid">{(["devices", "technicians"] as const).map(key => <div key={key}><strong>{summary.usage[key]} / {summary.subscription.limits[key]}</strong><span>{key === "devices" ? "Active devices" : "Enabled accounts"}</span><progress value={Math.min(summary.usage[key], summary.subscription.limits[key])} max={summary.subscription.limits[key]} aria-label={`${key} usage`}/></div>)}</div>
        {!summary.subscription.active && <p className="inline-error">Remote connections and new enrollments are paused. Contact the platform administrator to renew this company’s access.</p>}
      </section>
      <section className="card"><h3>Included features</h3><div className="plan-grid">{Object.entries(summary.featureDefinitions).filter(([key])=>summary.subscription.features[key]).map(([key,label])=><div key={key}>{label}</div>)}</div><p>Features are subject to your user role, device permissions and company policy.</p></section>
      {summary.platformAdmin && <section className="card"><div className="section-intro"><h3>Subscription plans</h3></div><div className="plan-grid">{summary.plans.map(plan => <article className="plan-card" key={plan.id}><h3>{plan.name}</h3><strong>{plan.deviceLimit} devices</strong><p>{plan.technicianLimit} enabled accounts</p><p>{plan.trialDays}-day trial</p><small>{plan.priceMinor===null ? "Price not set" : `${(plan.priceMinor/100).toFixed(2)} ${plan.currency} / ${plan.billingInterval}`}</small>{summary.platformAdmin && <Button className="small" disabled={busy} onClick={() => setPlanDraft(plan)}>Edit limits</Button>}</article>)}</div></section>}
      {summary.events.length > 0 && <details className="card"><summary>Subscription history</summary><div className="table-wrap"><table className="fleet-table"><thead><tr><th>Time</th><th>Action</th><th>Reference</th></tr></thead><tbody>{summary.events.map((event,index) => <tr key={`${event.createdAt}-${index}`}><td>{formatTime(event.createdAt)}</td><td>{event.action}</td><td>{typeof event.detail.reason === "string" ? event.detail.reason : typeof event.detail.planId === "string" ? event.detail.planId : "—"}</td></tr>)}</tbody></table></div></details>}
      {summary.platformAdmin && <>
        {readiness && <section className="card"><h3>Release readiness</h3><p>Published installer: {readiness.publishedVersion||"Not published"} · Expected agent: {readiness.expectedAgentVersion}</p><p>{readiness.productionSigned ? "Production signing reported" : "Production signing not confirmed"} · {readiness.bootstrapReady ? "Matching small launcher ready" : "Matching small launcher not ready"}</p><p>Realtime: {readiness.realtimeConfigured ? "Configured" : "Needs configuration"} · Live signaling: {readiness.durableSignaling ? "Bound" : "Polling fallback"}</p><p>Subscriptions are administered manually. Online payment collection requires a configured provider. Retention cleanup runs hourly after deployment.</p></section>}
        <section className="card"><div className="section-intro"><h3>Customer companies</h3><Status tone="good">Platform administrator</Status></div><label className="search-field"><Icon name="search"/><span className="sr-only">Search companies</span><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search company, plan or status…"/></label><div className="table-wrap"><table className="fleet-table"><thead><tr><th>Company</th><th>Plan / access</th><th>Usage</th><th>Ends</th><th>Action</th></tr></thead><tbody>{visible.map(company => <tr key={company.id}><td><strong>{company.name}</strong><small>{company.status}</small></td><td>{company.subscription.planName}<small>{company.subscription.status}</small></td><td>{company.usage.devices} / {company.subscription.limits.devices} devices<small>{company.usage.technicians} / {company.subscription.limits.technicians} accounts</small></td><td>{company.id === "global" ? "Owner access" : formatTime(company.subscription.expiresAt)}</td><td><Button className="small" disabled={company.id === "global" || busy} onClick={() => editCompany(company)}>Manage access</Button>{company.id !== "global" && company.needsSetup && <Button className="small" disabled={busy} onClick={() => void renewSetup(company)}>Create setup link</Button>}</td></tr>)}</tbody></table></div>{!visible.length && <Empty title="No companies found"/>}</section>
        <section className="card"><h3>Create a customer company</h3><form className="billing-form" onSubmit={event => void createCompany(event)}><label>Company name<input required maxLength={120} value={companyDraft.name} onChange={event => setCompanyDraft({...companyDraft,name:event.target.value})}/></label><label>Administrator name<input required maxLength={100} value={companyDraft.adminName} onChange={event => setCompanyDraft({...companyDraft,adminName:event.target.value})}/></label><label>Administrator email<input type="email" required maxLength={200} value={companyDraft.adminEmail} onChange={event => setCompanyDraft({...companyDraft,adminEmail:event.target.value})}/></label><label>Trial plan<select value={companyDraft.planId} onChange={event => setCompanyDraft({...companyDraft,planId:event.target.value})}>{summary.plans.map(plan => <option key={plan.id} value={plan.id}>{plan.name}</option>)}</select></label><button type="submit" className="button primary" disabled={busy}>{busy ? "Saving…" : "Create company trial"}</button></form></section>
        {setup && <section className="card setup-result" role="status"><h3>Administrator setup link</h3><p>This single-use link expires {formatTime(setup.setupExpiresAt)}. The administrator uses it to choose their own password.</p><textarea ref={setupInput} aria-label="Administrator setup link" readOnly value={setup.setupUrl}/><div className="row-actions"><Button onClick={() => void copySetup()}>Copy setup link</Button><Button onClick={() => setSetup(null)}>Dismiss link</Button></div></section>}
        <details className="card" open><summary>Configure plan and feature permissions</summary><form className="billing-form" onSubmit={event => void savePlan(event)}><label>Plan ID<input required pattern="[a-z][a-z0-9_-]{1,39}" value={planDraft.id} onChange={event => setPlanDraft({...planDraft,id:event.target.value})}/></label><label>Plan name<input required maxLength={80} value={planDraft.name} onChange={event => setPlanDraft({...planDraft,name:event.target.value})}/></label>{([['deviceLimit','Device limit'],['technicianLimit','Enabled-account limit'],['trialDays','Trial days']] as const).map(([key,label]) => <label key={key}>{label}<input type="number" required min={1} max={key === "trialDays" ? 90 : 1000000} step={1} value={planDraft[key]} onChange={event => setPlanDraft({...planDraft,[key]:Number(event.target.value)})}/></label>)}<label>Price ({planDraft.currency}, major units)<input type="number" min={0} max={10000000} step="0.01" value={planDraft.priceMinor===null ? "" : planDraft.priceMinor/100} onChange={event=>setPlanDraft({...planDraft,priceMinor:event.target.value===""?null:Math.round(Number(event.target.value)*100)})}/></label><label>Currency<input required pattern="[A-Z]{3}" maxLength={3} value={planDraft.currency} onChange={event=>setPlanDraft({...planDraft,currency:event.target.value.toUpperCase()})}/></label><label>Billing period<select aria-label="Billing period" value={planDraft.billingInterval} onChange={event=>setPlanDraft({...planDraft,billingInterval:event.target.value})}><option value="month">Monthly</option><option value="year">Yearly</option></select></label><fieldset><legend>Customer feature permissions</legend><p>All features start enabled. Roles and device policy still apply.</p><div className="feature-switches">{Object.entries(summary.featureDefinitions).map(([key,label])=><label key={key}><input type="checkbox" checked={planDraft.features[key]!==false} onChange={event=>setPlanDraft({...planDraft,features:{...planDraft.features,[key]:event.target.checked}})}/>{label}</label>)}</div></fieldset><button type="submit" className="button" disabled={busy}>Save plan</button></form></details>
      </>}
    </>}
    <dialog ref={dialog} className="dialog billing-dialog" onCancel={() => setSelected(null)} onClose={() => setSelected(null)}><div className="dialog-head"><h2>{selected?.name} · subscription access</h2><Button disabled={busy} onClick={() => setSelected(null)}>Close</Button></div><form className="dialog-body billing-form" onSubmit={event => void saveSubscription(event)}><label>Plan<select value={licenseDraft.planId} onChange={event => setLicenseDraft({...licenseDraft,planId:event.target.value})}>{summary?.plans.map(plan => <option key={plan.id} value={plan.id}>{plan.name}</option>)}</select></label><label>Subscription status<select aria-label="Subscription status" value={licenseDraft.status} onChange={event => setLicenseDraft({...licenseDraft,status:event.target.value})}><option value="active">Active</option><option value="trialing">Trial</option><option value="past_due">Past due · access paused</option><option value="cancelled">Cancelled · access paused</option></select></label><label>Company status<select value={licenseDraft.workspaceStatus} onChange={event => setLicenseDraft({...licenseDraft,workspaceStatus:event.target.value})}><option value="active">Active</option><option value="suspended">Suspended</option></select></label><label>Access ends on (UTC)<input type="date" required value={licenseDraft.endDate} onChange={event => setLicenseDraft({...licenseDraft,endDate:event.target.value})}/></label><label>Reason / billing reference<textarea required minLength={5} maxLength={300} value={licenseDraft.reason} onChange={event => setLicenseDraft({...licenseDraft,reason:event.target.value})}/></label><p>Saving this form changes access immediately. It does not collect a payment.</p>{error && <p className="inline-error" role="alert">{error}</p>}<button type="submit" className="button primary" disabled={busy}>{busy ? "Saving…" : "Save access"}</button></form></dialog>
  </div>;
}
