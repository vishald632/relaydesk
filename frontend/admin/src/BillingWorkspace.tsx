import { TestBilling } from "./billing/TestBilling";
import { OnlineBilling } from "./billing/OnlineBilling";
import {lifecycleFilters} from './billing/SubscriptionHealth';
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { DashboardController } from "./types";
import { Button, Empty, Icon, Status, formatTime } from "./ui";

import type {Plan, Company, Summary} from "./billing/types";
import type {EmailStatus,ReleaseReadiness} from "./settings/types";
import {EmailStatusCard,ReleaseReadinessCard} from "./settings/StatusCards";
import {PlanCatalog} from "./billing/PlanCatalog";
import {loadEmailStatus,loadReleaseReadiness} from "./settings/api";
type Setup = {setupUrl?: string;setupDelivery?:string;workspaceId?:string; setupExpiresAt: number};
type AccessAction = "activate" | "renew" | "extend" | "suspend" | "resume";
const actionLabels: Record<AccessAction,string> = {activate:"Activate",renew:"Renew",extend:"Extend",suspend:"Suspend",resume:"Resume"};
function exactTime(value: number) {return new Intl.DateTimeFormat(undefined,{dateStyle:"full",timeStyle:"long"}).format(value);}
function localDateInput(value: number) {const d=new Date(value);return new Date(value-d.getTimezoneOffset()*60000).toISOString().slice(0,19);}
const emptyPlan: Plan = {id:"",name:"",deviceLimit:10,technicianLimit:2,trialDays:14,features:{},priceMinor:null,currency:"INR",billingInterval:"month"};
const message = (error: unknown) => error instanceof Error ? error.message : "Billing could not complete this request.";

export function BillingWorkspace({active, controller,mode="legacy"}: {active: boolean; controller: DashboardController | null;mode?:"legacy"|"company"|"plans"|"subscriptions"|"create"}) {
  const companyMode=mode==="legacy"||mode==="company",plansMode=mode==="legacy"||mode==="plans",customersMode=mode==="legacy"||mode==="subscriptions",createMode=mode==="legacy"||mode==="create";
  const [summary, setSummary] = useState<Summary | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [readiness,setReadiness]=useState<ReleaseReadiness|null>(null);
  const [emailStatus,setEmailStatus]=useState<EmailStatus|null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [selected, setSelected] = useState<Company | null>(null);
  const [search, setSearch] = useState("");
  const [lifecycle,setLifecycle]=useState("all");
  const [pages,setPages]=useState<Array<string|null>>([null]);
  const [nextPage,setNextPage]=useState<string|null>(null);
  const [setupDelivery,setSetupDelivery]=useState(mode==='create'?'email':'manual');
  const [companyPreview,setCompanyPreview]=useState(false);
  const [companyDraft, setCompanyDraft] = useState({name: "", adminName: "", adminEmail: "", planId: "starter"});
  const [planDraft, setPlanDraft] = useState<Plan>(emptyPlan);
  const [licenseDraft, setLicenseDraft] = useState({planId: "starter", status: "active", workspaceStatus: "active", endDate: "", reason: ""});
  const [planOriginal,setPlanOriginal] = useState<Plan | null>(null);
  const [planOpen,setPlanOpen] = useState(false);
  const [planPreview,setPlanPreview] = useState(false);
  const [discard,setDiscard] = useState(false);
  const [pendingView,setPendingView] = useState<Parameters<DashboardController["navigate"]>[0] | null>(null);
  const [accessAction,setAccessAction] = useState<AccessAction>("activate");
  const [accessPreview,setAccessPreview] = useState(false);
  const planDialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const planDirty = planOpen && JSON.stringify(planDraft)!==JSON.stringify(planOriginal ?? emptyPlan);
  const dialog = useRef<HTMLDialogElement>(null);
  const setupInput = useRef<HTMLTextAreaElement>(null);
  const refresh = useCallback(async (signal?: AbortSignal) => {
    if (!controller) return;
    try {
      const next = await controller.request("/api/admin/subscription", {signal}) as Summary;
      const [fleet,release,email] = await Promise.all([
        next.platformAdmin && mode==="subscriptions" ? controller.request('/api/owner/companies?'+new URLSearchParams({query:search,status:lifecycle,...(pages.at(-1)?{cursor:pages.at(-1)!}:{})}),{signal}).then(value=>{const data=value as {companies:Company[];nextCursor:string|null};return {workspaces:data.companies,nextCursor:data.nextCursor}}) : next.platformAdmin && mode==="legacy" ? controller.request("/api/admin/saas/workspaces", {signal}) as Promise<{workspaces: Company[];nextCursor?:string|null}> : Promise.resolve({workspaces: [] as Company[],nextCursor:null}),
        next.platformAdmin && mode==="legacy" ? loadReleaseReadiness(controller,signal) : Promise.resolve(null),
        next.platformAdmin && (mode==="legacy"||mode==="create") ? loadEmailStatus(controller,signal) : Promise.resolve(null),
      ]);
      if (!signal?.aborted) {setEmailStatus(email);setReadiness(release);setSummary(next); setCompanies(fleet.workspaces);setNextPage(fleet.nextCursor||null); setError("");}
    } catch (problem) {if (!signal?.aborted) setError(message(problem));}
  }, [controller,mode,search,pages,lifecycle]);
  useEffect(() => {
    if (!active) return;
    const abort = new AbortController();const timer=setTimeout(()=>void refresh(abort.signal),mode==="subscriptions"&&search?250:0);
    return () => {abort.abort();clearTimeout(timer)};
  }, [active, refresh]);
  useEffect(() => {
    if (selected) dialog.current?.showModal(); else dialog.current?.close();
  }, [selected]);
  useEffect(() => {if (!active) setSelected(null);}, [active]);
  useEffect(() => {
    const modal=planDialog.current;
    if(planOpen){if(modal&&!modal.open)modal.showModal();return;}
    modal?.close();
    // Restore only after closing the modal and re-enabling its opening button.
    if(!busy&&opener.current){const trigger=opener.current;opener.current=null;if(trigger.isConnected)trigger.focus();}
  },[planOpen,busy]);
  useEffect(() => {
    if(!planDirty) return;
    const unload=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue="";};
    const navigation=(event:MouseEvent)=>{const target=event.target instanceof Element?event.target.closest<HTMLElement>("[data-view]"):null;if(target?.dataset.view){event.preventDefault();event.stopImmediatePropagation();setPendingView(target.dataset.view as Parameters<DashboardController["navigate"]>[0]);setDiscard(true);}};
    window.addEventListener("beforeunload",unload);document.addEventListener("click",navigation,true);
    return()=>{window.removeEventListener("beforeunload",unload);document.removeEventListener("click",navigation,true);};
  },[planDirty]);
  function openPlan(plan?:Plan,trigger?:HTMLButtonElement) {opener.current=trigger??document.activeElement as HTMLElement;setPlanDraft(plan?{...plan,features:{...plan.features}}:{...emptyPlan,features:{}});setPlanOriginal(plan??null);setPlanOpen(true);setPlanPreview(false);setDiscard(false);setError("");}
  function closePlan(force=false) {if(busy)return;if(planDirty&&!force){setDiscard(true);return;}setPlanOpen(false);setDiscard(false);setPlanPreview(false);if(pendingView){controller?.navigate(pendingView);setPendingView(null);}}
  function configureAction(action:AccessAction,company=selected) {
    if(!company)return;setAccessAction(action);setAccessPreview(false);setError("");
    setLicenseDraft({planId:company.subscription.planId,status:(action==="activate"||action==="renew")?"active":company.subscription.storedStatus,workspaceStatus:action==="suspend"?"suspended":action==="activate"||action==="renew"||action==="resume"?"active":company.status,endDate:localDateInput(action==="activate"||action==="renew"||action==="extend"?Math.max(company.subscription.expiresAt,Date.now())+30*86400000:company.subscription.expiresAt),reason:""});
  }

  async function mutate(action: () => Promise<void>) {
    if (busy || !controller) return;
    setBusy(true); setError("");
    try {await action(); await refresh();} catch (problem) {setError(message(problem));}
    finally {setBusy(false);}
  }
  async function createCompany(event: FormEvent) {
    event.preventDefault();
    if(setupDelivery==='email'&&!companyPreview){setCompanyPreview(true);return;}
    await mutate(async () => {
      const result = await controller!.request("/api/admin/saas/workspaces", {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify({...companyDraft,setupDelivery})}) as Setup;
      setCompanyPreview(false);setSetup(result); setCompanyDraft({...companyDraft, name: "", adminName: "", adminEmail: ""});
      controller!.notify(result.setupDelivery==='email'?"Company created. Payment required. Administrator setup email queued.":"Company created. Payment required. Share its administrator setup link securely.");
    });
  }
  async function renewSetup(company: Company) {
    await mutate(async () => {
      const result = await controller!.request(`/api/admin/saas/workspaces/${encodeURIComponent(company.id)}/setup-link`, {method: "POST", headers: {"content-type": "application/json"}, body: "{}"}) as Setup;
      setSetup(result); controller!.notify("New setup link created. The previous link is invalid.");
    });
  }
  function editCompany(company: Company) {
    setSelected(company);configureAction("activate",company);
  }
  useEffect(()=>{if(mode!=="subscriptions"||!active||!controller)return;const id=new URL(location.href).searchParams.get("company");if(!id)return;const abort=new AbortController();void controller.request('/api/owner/companies/'+encodeURIComponent(id),{signal:abort.signal}).then(value=>{if(!abort.signal.aborted){const company=(value as {company:Company}).company;if(company.id!=="global")editCompany(company)}}).catch(e=>{if(!abort.signal.aborted)setError(message(e))});return()=>abort.abort()},[mode,active,controller]);
  const draftExpiry = selected && localDateInput(selected.subscription.expiresAt) === licenseDraft.endDate ? selected.subscription.expiresAt : Date.parse(licenseDraft.endDate);
  const accessError = !selected ? "" : !Number.isFinite(draftExpiry) ? "Choose a valid expiry." : (accessAction === "extend"||accessAction==="renew") && draftExpiry <= selected.subscription.expiresAt ? "The new expiry must be later than the current expiry." : (accessAction !== "suspend" && draftExpiry <= Date.now()) ? "Access has expired. Activate with a future expiry before resuming." : "";
  async function saveSubscription(event: FormEvent) {
    event.preventDefault(); if (!selected || busy) return;if(accessError){setError(accessError);return;}if(!accessPreview){setAccessPreview(true);return;}
    await mutate(async () => {
      await controller!.request(`/api/admin/saas/subscriptions/${encodeURIComponent(selected.id)}`, {method: "PATCH", headers: {"content-type": "application/json"}, body: JSON.stringify({
        operation:accessAction,planId: licenseDraft.planId, status: licenseDraft.status, workspaceStatus: licenseDraft.workspaceStatus, reason: licenseDraft.reason,
        expiresAt: draftExpiry, revision: selected.subscription.revision,
      })});
      setSelected(null); controller!.notify("Subscription access saved. No payment was collected.");
    });
  }
  async function savePlan(event: FormEvent) {
    event.preventDefault();if(busy)return;if(!planPreview){setPlanPreview(true);return;}
    await mutate(async () => {
      const {id, updatedAt: _updatedAt, ...values} = planDraft;
      const body={...values,...(planOriginal?{expectedUpdatedAt:planOriginal.updatedAt}:{createOnly:true})};
      await controller!.request(`/api/admin/saas/plans/${encodeURIComponent(id)}`, {method: "PUT", headers: {"content-type": "application/json"}, body: JSON.stringify(body)});
      setPlanOpen(false);setPlanPreview(false);controller!.notify("Plan saved.");
    });
  }
  async function copySetup() {
    if (!setup?.setupUrl) return;
    try {await navigator.clipboard.writeText(setup.setupUrl); controller?.notify("Setup link copied.");}
    catch {setupInput.current?.focus(); setupInput.current?.select(); controller?.notify("Select and copy the setup link.");}
  }
  const visible = mode==="subscriptions"?companies:companies.filter(company => `${company.name} ${company.subscription.planName} ${company.subscription.status}`.toLowerCase().includes(search.toLowerCase()));
  return <div className="billing-workspace">
    <div className="section-intro"><h2>{({legacy:"Company & subscription",company:"Company & subscription",plans:"Plans & pricing",subscriptions:"Manual subscriptions",create:"Create a customer company"})[mode]}</h2><Button disabled={busy} onClick={() => void refresh()}><Icon name="refresh"/>Refresh</Button></div>
    {summary?.platformAdmin && <div className="billing-mode card"><Status tone="neutral">Subscription management</Status><p>Manage company plans, access and manual renewals.</p></div>}
    {error && <div className="inline-error" role="alert">{error}<Button className="small" disabled={busy} onClick={() => void refresh()}>Retry</Button></div>}
    {!summary ? <Empty title={error ? "Subscription unavailable" : "Loading subscription…"}/> : <>
      {companyMode&&summary.subscription.planId==="internal"&&<section className="card billing-summary"><div><span className="eyebrow">Your company</span><h3>{summary.workspace.name}</h3><p>{summary.subscription.planName} · <Status tone={summary.subscription.active ? "good" : "danger"}>{summary.workspace.status === "suspended" ? "Company suspended" : summary.subscription.status==="past_due"?"Awaiting payment":summary.subscription.status}</Status></p><p>{summary.subscription.planId === "internal" ? "Owner access" : !summary.subscription.expiresAt ? "Access starts after payment" : `Access ends ${exactTime(summary.subscription.expiresAt)} (your local time)`}</p></div>
        {summary.subscription.priceMinor!==null && <p>{(summary.subscription.priceMinor/100).toFixed(2)} {summary.subscription.currency} / {summary.subscription.billingInterval}</p>}<div className="usage-grid">{(["devices", "technicians"] as const).map(key => <div key={key}><strong>{summary.usage[key]} / {summary.subscription.limits[key]}</strong><span>{key === "devices" ? "Active devices" : "Enabled accounts"}</span><progress value={Math.min(summary.usage[key], summary.subscription.limits[key])} max={summary.subscription.limits[key]} aria-label={`${key} usage`}/></div>)}</div>
        {!summary.subscription.active && <p className="inline-error">Remote connections and new enrollments are paused until the subscription is active.</p>}
      </section>}
      {companyMode&&summary.subscription.planId!=="internal"&&<OnlineBilling summary={summary} controller={controller} active={active} refreshAccess={refresh}/>}
      {companyMode&&<section className="card"><h3>Included features</h3><div className="plan-grid">{Object.entries(summary?.featureDefinitions??{}).filter(([key])=>key!=="nativeViewer"&&summary.subscription.features[key]).map(([key,label])=><div key={key}>{label}</div>)}</div><p>Features are subject to your user role, device permissions and company policy.</p></section>}
      {summary.platformAdmin && plansMode && <PlanCatalog plans={summary.plans} busy={busy} edit={openPlan} create={trigger=>openPlan(undefined,trigger)}/>}
      {/* Internal owner access has no payable plan. Avoid starting provider reads when
          the owner opens/closes the billing workspace, especially during WebKit navigation. */}
      {companyMode&&summary.subscription.planId!=="internal"&&<TestBilling controller={controller} active={active}/>}
      {companyMode && summary.events.length > 0 && <details className="card"><summary>Subscription history</summary><div className="table-wrap"><table className="fleet-table"><thead><tr><th>Time</th><th>Action</th><th>Reference</th></tr></thead><tbody>{summary.events.map((event,index) => <tr key={`${event.createdAt}-${index}`}><td>{formatTime(event.createdAt)}</td><td>{({"subscription.plan_selected":"Next plan selected","subscription.payment_confirmed":"Payment confirmed","subscription.email_verified":"Email verified","subscription.awaiting_payment":"Awaiting payment","subscription.updated":"Access updated"} as Record<string,string>)[event.action]??event.action}</td><td>{typeof event.detail.reason === "string" ? event.detail.reason : typeof event.detail.planId === "string" ? event.detail.planId : "—"}</td></tr>)}</tbody></table></div></details>}
      {summary.platformAdmin && <>
        {readiness && <ReleaseReadinessCard readiness={readiness}/>}
        {emailStatus && <EmailStatusCard status={emailStatus}/>}
        {customersMode&&<section className="card"><div className="section-intro"><h3>Customer companies</h3><Status tone="good">Platform administrator</Status></div><label className="search-field"><Icon name="search"/><span className="sr-only">Search companies</span><input value={search} onChange={event => {setSearch(event.target.value);setPages([null])}} placeholder={mode==="subscriptions"?"Search company, administrator email or ID…":"Search company, plan or status…"}/></label>{mode==="subscriptions"&&<label>Subscription filter<select aria-label="Subscription filter" value={lifecycle} onChange={e=>{setLifecycle(e.target.value);setPages([null])}}>{lifecycleFilters.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>}<div className="table-wrap"><table className="fleet-table customer-table"><thead><tr><th>Company</th><th>Plan / access</th><th>Usage</th><th>Ends</th><th>Action</th></tr></thead><tbody>{visible.map(company => <tr key={company.id}><td data-label="Company"><strong>{company.name}</strong><small>{company.status}</small></td><td data-label="Plan / access">{company.subscription.planName}<small>{company.subscription.status==="past_due"?"Awaiting payment":company.subscription.status}</small></td><td data-label="Usage">{company.usage.devices} / {company.subscription.limits.devices} devices<small>{company.usage.technicians} / {company.subscription.limits.technicians} accounts</small></td><td data-label="Ends">{company.id === "global" ? "Owner access" : company.subscription.expiresAt ? formatTime(company.subscription.expiresAt) : "—"}</td><td data-label="Action"><Button className="small" disabled={company.id === "global" || busy} onClick={() => editCompany(company)}>Manage access</Button>{company.id !== "global" && company.needsSetup && <Button className="small" disabled={busy} onClick={() => {if(mode==='subscriptions'){history.pushState(null,'','/owner/customers/'+encodeURIComponent(company.id));window.dispatchEvent(new Event('relaydesk:console-route'));}else void renewSetup(company);}}>{mode==='subscriptions'?'Administrator setup':'Create setup link'}</Button>}</td></tr>)}</tbody></table></div>{!visible.length && <Empty title="No companies found"/>}</section>}
        {mode==="subscriptions"&&<div className="row-actions"><Button disabled={pages.length===1} onClick={()=>setPages(list=>list.slice(0,-1))}>Previous page</Button><span>Page {pages.length}</span><Button disabled={!nextPage} onClick={()=>setPages(list=>[...list,nextPage])}>Next page</Button></div>}
        {createMode&&<section className="card"><h3>Create a customer company</h3><form className="billing-form" onChange={()=>setCompanyPreview(false)} onSubmit={event => void createCompany(event)}><label>Company name<input required maxLength={120} value={companyDraft.name} onChange={event => setCompanyDraft({...companyDraft,name:event.target.value})}/></label><label>Administrator name<input required maxLength={100} value={companyDraft.adminName} onChange={event => setCompanyDraft({...companyDraft,adminName:event.target.value})}/></label><label>Administrator email<input type="email" required maxLength={200} value={companyDraft.adminEmail} onChange={event => setCompanyDraft({...companyDraft,adminEmail:event.target.value})}/></label><label>Subscription plan<select value={companyDraft.planId} onChange={event => setCompanyDraft({...companyDraft,planId:event.target.value})}>{summary.plans.map(plan => <option key={plan.id} value={plan.id}>{plan.name}</option>)}</select></label><label>Administrator setup delivery<select aria-label="Administrator setup delivery" value={setupDelivery} disabled={busy} onChange={event=>setSetupDelivery(event.target.value)}><option value="email">Email setup invitation</option><option value="manual">Manual setup link</option></select></label>{setupDelivery==='email'&&emailStatus&&!emailStatus.configured&&<p role="status">Account email is not configured. Configure it before creating an emailed setup invitation, or explicitly choose manual setup.</p>}{companyPreview&&<section className="change-preview" aria-label="Company setup email review"><h4>Review company and setup email</h4><p>{companyDraft.name} · {companyDraft.adminName} · {companyDraft.adminEmail}</p><p>The first administrator will receive a one-use password setup invitation. Service starts after payment. It grants no platform owner access.</p><Button onClick={()=>setCompanyPreview(false)}>Edit company details</Button></section>}<button type="submit" className="button primary" disabled={busy||setupDelivery==='email'&&!emailStatus?.configured}>{busy ? "Saving…" : setupDelivery==='email'?(companyPreview?'Confirm create and send setup':'Review company setup'):'Create company'}</button></form></section>}
        {setup?.setupDelivery==='email'&&<section className="card" role="status"><h3>Company created · setup email queued</h3><p>Delivery and password completion are tracked in the customer’s overview. No setup link is shown here.</p><Button onClick={()=>{history.pushState(null,'','/owner/customers/'+encodeURIComponent(setup.workspaceId||''));window.dispatchEvent(new Event('relaydesk:console-route'));}}>Review customer setup</Button><Button onClick={()=>setSetup(null)}>Dismiss setup result</Button></section>}
        {setup?.setupUrl && <section className="card setup-result" role="status"><h3>Administrator setup link</h3><p>This single-use link expires {formatTime(setup.setupExpiresAt)}. The administrator uses it to choose their own password.</p><textarea ref={setupInput} aria-label="Administrator setup link" readOnly value={setup.setupUrl}/><div className="row-actions"><Button onClick={() => void copySetup()}>Copy setup link</Button><Button onClick={() => setSetup(null)}>Dismiss link</Button></div></section>}

      </>}
    </>}
    <dialog ref={planDialog} className="dialog billing-dialog" aria-labelledby="planEditorTitle" onCancel={event=>{event.preventDefault();closePlan();}}><div className="dialog-head"><h2 id="planEditorTitle">{planOriginal ? `Edit ${planOriginal.name}` : "Create subscription plan"}</h2><Button disabled={busy} onClick={() => closePlan()}>Close plan editor</Button></div>
      {discard ? <div className="dialog-body"><h3>Discard unsaved plan changes?</h3><p>Your changes have not been saved.</p><Button onClick={()=>{setDiscard(false);setPendingView(null);}}>Keep editing</Button><Button className="danger" onClick={()=>closePlan(true)}>Discard changes</Button></div> : <form onChange={() => setPlanPreview(false)} className="dialog-body billing-form" onSubmit={event => void savePlan(event)}><fieldset className="plan-fields" disabled={busy}>{planOriginal && <p>Editing {planOriginal.name}. Plan ID stays fixed; saving affects every company assigned to this plan.</p>}<label>Plan ID<input aria-label="Plan ID" readOnly={!!planOriginal} required pattern="[a-z][a-z0-9_-]{1,39}" value={planDraft.id} onChange={event => setPlanDraft({...planDraft,id:event.target.value})}/></label><label>Plan name<input required maxLength={80} value={planDraft.name} onChange={event => setPlanDraft({...planDraft,name:event.target.value})}/></label>{([['deviceLimit','Device limit'],['technicianLimit','Enabled-account limit']] as const).map(([key,label]) => <label key={key}>{label}<input type="number" required min={1} max={1000000} step={1} value={planDraft[key]} onChange={event => setPlanDraft({...planDraft,[key]:Number(event.target.value)})}/></label>)}<label>Price ({planDraft.currency}, major units)<input type="number" min={0} max={10000000} step="0.01" value={planDraft.priceMinor===null ? "" : planDraft.priceMinor/100} onChange={event=>setPlanDraft({...planDraft,priceMinor:event.target.value===""?null:Math.round(Number(event.target.value)*100)})}/></label><label>Currency<input required pattern="[A-Z]{3}" maxLength={3} value={planDraft.currency} onChange={event=>setPlanDraft({...planDraft,currency:event.target.value.toUpperCase()})}/></label><label>Billing period<select aria-label="Billing period" value={planDraft.billingInterval} onChange={event=>setPlanDraft({...planDraft,billingInterval:event.target.value})}><option value="month">Monthly</option><option value="year">Yearly</option></select></label><fieldset disabled={busy}><legend>Customer feature permissions</legend><p>All features start enabled. Roles and device policy still apply.</p><div className="feature-switches">{Object.entries(summary?.featureDefinitions??{}).map(([key,label])=><label key={key}><input type="checkbox" checked={planDraft.features[key]!==false} onChange={event=>setPlanDraft({...planDraft,features:{...planDraft.features,[key]:event.target.checked}})}/>{label}</label>)}</div></fieldset>{planPreview && <section className="change-preview" aria-label="Plan change preview"><h3>Review changes to {planDraft.name}</h3><p>{planDraft.deviceLimit} devices · {planDraft.technicianLimit} accounts</p><p>This plan applies to all assigned companies. Restrictions apply to ongoing sessions and queued actions.</p><p>Features being disabled: {Object.entries(summary?.featureDefinitions??{}).filter(([key])=>planDraft.features[key]===false && planOriginal?.features[key]!==false).map(([,label])=>label).join(", ") || "None"}</p><p>Features being enabled: {Object.entries(summary?.featureDefinitions??{}).filter(([key])=>planDraft.features[key]!==false && planOriginal?.features[key]===false).map(([,label])=>label).join(", ") || "None"}</p><p>Price: {planDraft.priceMinor===null?"Not configured":`${(planDraft.priceMinor/100).toFixed(2)} ${planDraft.currency} / ${planDraft.billingInterval}`}. This does not collect payments.</p></section>}{error && <p className="inline-error" role="alert">{error}</p>}<button type="submit" className="button" disabled={busy}>{planPreview ? "Confirm and save plan" : "Review plan changes"}</button></fieldset></form>}
    </dialog>
    <dialog ref={dialog} className="dialog billing-dialog" aria-labelledby="accessDialogTitle" onCancel={event => {if(busy)event.preventDefault();else setSelected(null);}} onClose={() => setSelected(null)}><div className="dialog-head"><h2 id="accessDialogTitle">{selected?.name} · subscription access</h2><Button disabled={busy} onClick={() => setSelected(null)}>Close</Button></div><form className="dialog-body billing-form" onChange={()=>setAccessPreview(false)} onSubmit={event => void saveSubscription(event)}>
      <p>Current access: {selected?.subscription.active ? "Available" : "Paused"} · {selected?.status} · {selected?.subscription.status==="past_due"?"Awaiting payment":selected?.subscription.status}</p>
      {selected && selected.subscription.expiresAt>0 && <p>Current expiry: {exactTime(selected.subscription.expiresAt)}<br/>UTC: {new Date(selected.subscription.expiresAt).toISOString()}</p>}
      <fieldset disabled={busy}><legend>Choose an access action</legend><div className="row-actions">{(Object.keys(actionLabels) as AccessAction[]).map(action=><Button key={action} aria-pressed={action===accessAction} onClick={()=>configureAction(action)}>{actionLabels[action]}</Button>)}</div></fieldset>
      <p>{accessAction==="activate" ? "Confirm payment was received before activating this plan. Enter the payment reference below. No payment is collected. This resumes a suspended company." : accessAction==="renew"?"Renew manual paid access from the later of today or the current expiry. This activates the company and subscription; no payment is collected.":accessAction==="extend" ? "Extend the current subscription. Existing suspension and subscription status remain unchanged." : accessAction==="suspend" ? "Pause company access immediately. Keep the assigned plan, subscription status and expiry." : "Remove company suspension. Expired, cancelled or past-due subscriptions still need activation."}</p>
      <label>Plan<select disabled={busy || accessAction!=="activate"&&accessAction!=="renew"} value={licenseDraft.planId} onChange={event => setLicenseDraft({...licenseDraft,planId:event.target.value})}>{summary?.plans.map(plan => <option key={plan.id} value={plan.id}>{plan.name}</option>)}</select></label>
      <label>Access expires (your local time)<input aria-label="Access expires (your local time)" type="datetime-local" step="1" required disabled={busy||accessAction==="suspend"||accessAction==="resume"} value={licenseDraft.endDate} onChange={event => setLicenseDraft({...licenseDraft,endDate:event.target.value})}/></label>
      {selected&&['activate','renew','extend'].includes(accessAction)&&<fieldset disabled={busy}><legend>Set a duration from the later of now or current expiry</legend><div className="row-actions">{[7,14,30,90].map(days=><Button key={days} onClick={()=>{setLicenseDraft({...licenseDraft,endDate:localDateInput(Math.max(selected.subscription.expiresAt,Date.now())+days*86400000)});setAccessPreview(false)}}>+{days} days</Button>)}</div></fieldset>}
      <label>Reason / billing reference<textarea required minLength={5} maxLength={300} disabled={busy} value={licenseDraft.reason} onChange={event => setLicenseDraft({...licenseDraft,reason:event.target.value})}/></label>
      {accessError && <p className="inline-error" role="alert">{accessError}</p>}
      {accessPreview && selected && Number.isFinite(draftExpiry) && <section className="change-preview" aria-label="Access change preview"><h3>Confirm {actionLabels[accessAction].toLowerCase()} for {selected.name}</h3><p>Plan: {summary?.plans.find(p=>p.id===licenseDraft.planId)?.name}. Company: {licenseDraft.workspaceStatus}. Subscription: {licenseDraft.status}.</p><p>Expiry: {exactTime(draftExpiry)}<br/>UTC: {new Date(draftExpiry).toISOString()}</p><p>Result: {licenseDraft.workspaceStatus==="active" && licenseDraft.status==="active" && draftExpiry>Date.now() ? "Access available" : "Access paused"}. Changes take effect immediately; restricted sessions and queued actions may stop.</p><p>No payment is collected.</p></section>}
      {error && <p className="inline-error" role="alert">{error}</p>}<button type="submit" className="button primary" disabled={busy||!!accessError}>{busy ? "Saving…" : accessPreview ? `Confirm ${actionLabels[accessAction].toLowerCase()}` : "Review access change"}</button>
    </form></dialog>
  </div>;
}
