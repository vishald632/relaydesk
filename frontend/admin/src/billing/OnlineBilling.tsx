import {useCallback,useEffect,useState} from "react";
import type {DashboardController} from "../types";
import {Button,formatTime} from "../ui";

const endpoint = "/api/admin/billing/razorpay";
const rupees = (minor:number) => new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"}).format(minor/100);
type Quote = {planId:string;name:string;amountMinor:number;interval:"month"|"year";cycles:number};
type Subscription = {cycles:number;amountMinor:number;interval:"month"|"year";id:string;status:string;paidThrough:number;checkoutUrl:string|null;canCancel:boolean;cancellationScheduled:boolean};
type Payment = {id:string;amount_minor:number;cycle_end:number;access_applied:number;refunded:number};
type Invoice = {id:string;number:string;amount:number;issued:number;status:string;payUrl:string|null};
type InvoicePage = {invoices:Invoice[];hasOlder:boolean};
type Billing = {available:boolean;mode:"test"|"live";quote:Quote|null;subscription:Subscription|null;canStart:boolean;activity:Payment[];needsReview:boolean};

export function OnlineBilling({controller,active,refreshAccess}:{controller:DashboardController|null;active:boolean;refreshAccess:()=>Promise<void>}) {
  const [billing,setBilling] = useState<Billing>();
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const [accepted,setAccepted] = useState("");
  const [history,setHistory] = useState<(InvoicePage & {page:number})|null>(null);
  const [confirmCancel,setConfirmCancel] = useState(false);
  const refresh = useCallback(async (signal?:AbortSignal) => {
    if (!controller) return;
    try {
      // This is a read-only request. An inactive view ignores its result instead of
      // aborting the transport during WebKit navigation.
      const state = await controller.request(endpoint) as Billing;
      if (!signal?.aborted) {setBilling(state);setError("");}
    } catch (problem) {
      if (!signal?.aborted) setError(problem instanceof Error ? problem.message : "Could not load online billing.");
    }
  },[controller]);

  useEffect(() => {
    if (!active) return;
    setHistory(null);
    setAccepted("");
    setConfirmCancel(false);
    const abort = new AbortController();
    const timer = setTimeout(() => void refresh(abort.signal), 0);
    return () => { clearTimeout(timer); abort.abort(); };
  },[active,refresh]);

  async function submit(path:string,body:object) {
    if (!controller || busy) return;
    setBusy(true);
    setError("");
    try {
      const state = await controller.request(endpoint+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}) as Billing;
      setBilling(state);
      setConfirmCancel(false);
      setAccepted("");
      setHistory(null);
      await refreshAccess();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not update online billing.");
    } finally {setBusy(false);}
  }
  async function loadInvoices(page:number) {
    if (!controller || busy) return;
    setBusy(true);
    setError("");
    try {
      const data = await controller.request(endpoint+"/invoices?page="+page) as InvoicePage;
      setHistory({...data,page});
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not load invoices.");
    } finally {setBusy(false);}
  }
  if (!billing?.available) return error ? <p role="alert">{error}</p> : billing ? <section className="card"><h3>Payment options</h3><p>Online checkout is unavailable for this workspace. <a href="/contact">Contact billing support</a></p></section> : null;
  const {quote,subscription} = billing;
  const terms = JSON.stringify(quote);
  return <section className="card" aria-label="Online subscription">
    <h3>{billing.mode === "test" ? "Razorpay test subscription" : "Online subscription"}</h3>
    {quote && billing.canStart && <div>
      <p><strong>{quote.name} · {rupees(quote.amountMinor)} due today</strong></p>
      <p>Service starts after payment is confirmed. {quote.cycles===1?"One payment only.":<>Renews automatically at {rupees(quote.amountMinor)} per {quote.interval} for up to {quote.cycles} payments including today. Cancel renewal here before the next charge.</>}</p>
      <label><input type="checkbox" checked={accepted===terms} disabled={busy}
        onChange={event=>setAccepted(event.target.checked?terms:"")}/> {quote.cycles===1?"I agree to pay now.":"I agree to pay now and authorize automatic renewals on these terms."}</label>
      <div className="row-actions"><Button className="primary" disabled={busy||accepted!==terms} onClick={()=>void submit("",{...quote,payNow:true,autoPay:true})}>Subscribe with Razorpay</Button></div>
    </div>}
    {subscription && <div>
      <p>Subscription {subscription.status==="cancelled"?"cancelled":subscription.cancellationScheduled ? "ends after the current period" : subscription.status}.</p>
      {!subscription.paidThrough && !["expired","cancelled"].includes(subscription.status) && <p>{rupees(subscription.amountMinor)} {subscription.cycles===1?"once":"per "+subscription.interval}. Payment confirmation is pending. If you have already paid, refresh the status before trying again.</p>}
      {subscription.paidThrough>0 && <p>Paid through {formatTime(subscription.paidThrough)}.</p>}
      {subscription.checkoutUrl && <a className="button primary" href={subscription.checkoutUrl} target="_blank" rel="noreferrer">Continue to Razorpay</a>}
      {subscription.canCancel && !confirmCancel && <Button disabled={busy} onClick={()=>setConfirmCancel(true)}>Cancel renewal</Button>}
      {subscription.canCancel && confirmCancel && <div>
        <p>Confirm to stop future payments. Access continues through any paid period.</p>
        <Button disabled={busy} onClick={()=>void submit("/cancel",{id:subscription.id})}>Confirm cancellation</Button>
        <Button disabled={busy} onClick={()=>setConfirmCancel(false)}>Keep renewing</Button>
      </div>}
    </div>}
    {subscription && <div>
      <Button disabled={busy} onClick={()=>history?setHistory(null):void loadInvoices(0)}>{history?"Hide invoices":"View invoices"}</Button>
      {history && <section aria-label="Subscription invoices"><h4>Invoices</h4>
        {!history.invoices.length&&<p>No invoices found for this subscription.</p>}
        {history.invoices.map(invoice=><p key={invoice.id}>{invoice.number} · {invoice.issued?formatTime(invoice.issued)+" · ":""}{rupees(invoice.amount)} · {invoice.status}
          {invoice.payUrl && <> <a href={invoice.payUrl} target="_blank" rel="noreferrer">Pay outstanding invoice</a></>}</p>)}
        {history.page>0&&<Button disabled={busy} onClick={()=>void loadInvoices(history.page-1)}>Newer subscription</Button>}
        {history.hasOlder&&<Button disabled={busy} onClick={()=>void loadInvoices(history.page+1)}>Older subscription</Button>}
      </section>}
    </div>}
    {billing.needsReview && <p role="status">A payment or checkout needs review. Contact support before paying again.</p>}
    {billing.activity.length>0 && <ul>{billing.activity.map(payment=><li key={payment.id}>
      {rupees(payment.amount_minor)} · {payment.access_applied ? "confirmed" : "access pending review"}
      {payment.refunded>0 ? " · refunded "+rupees(payment.refunded) : ""}
    </li>)}</ul>}
    {error && <p role="alert">{error}</p>}
    <Button disabled={busy} onClick={()=>subscription?void submit("/refresh",{}):void Promise.all([refresh(),refreshAccess()])}>Refresh payment status</Button>
  </section>;
}
