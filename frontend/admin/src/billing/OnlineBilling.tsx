import {useCallback,useEffect,useState} from "react";
import type {DashboardController} from "../types";
import {Button,formatTime} from "../ui";

const endpoint = "/api/admin/billing/razorpay";
const rupees = (minor:number) => new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"}).format(minor/100);
type Quote = {trialEnd?:number;planId:string;name:string;amountMinor:number;interval:"month"|"year";cycles:number};
type Subscription = {cycles:number;trialEnd?:number|null;amountMinor:number;interval:"month"|"year";id:string;status:string;paidThrough:number;checkoutUrl:string|null;canCancel:boolean;cancellationScheduled:boolean};
type Payment = {id:string;amount_minor:number;cycle_end:number;access_applied:number;refunded:number};
type Billing = {available:boolean;mode:"test"|"live";quote:Quote|null;subscription:Subscription|null;canStart:boolean;activity:Payment[];needsReview:boolean};

export function OnlineBilling({controller,active,refreshAccess}:{controller:DashboardController|null;active:boolean;refreshAccess:()=>Promise<void>}) {
  const [billing,setBilling] = useState<Billing>();
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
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
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Could not update online billing.");
    } finally {setBusy(false);}
  }
  if (!billing?.available) return error ? <p role="alert">{error}</p> : billing ? <section className="card"><h3>Payment options</h3><p>Online checkout is unavailable for this workspace. <a href="/contact">Contact billing support</a></p></section> : null;
  const {quote,subscription} = billing;
  return <section className="card" aria-label="Online subscription">
    <h3>{billing.mode === "test" ? "Razorpay test subscription" : "Online subscription"}</h3>
    {quote && billing.canStart && <div>
      <p>{quote.name} · {rupees(quote.amountMinor)} per {quote.interval} · up to {quote.cycles} payments.</p>
      {quote.trialEnd && <p>One-day trial with AutoPay. Approve by {formatTime((quote.trialEnd-86400)*1000)}. First automatic debit on {formatTime(quote.trialEnd*1000)}. Cancel before then to avoid the plan fee.</p>}
      <p>Billing starts when your first payment is confirmed. Approve recurring payments on Razorpay. Available methods may include cards, UPI AutoPay and eMandate, depending on your bank and account.</p>
      <Button disabled={busy} onClick={()=>void submit("",quote)}>{quote.trialEnd?"Agree and continue to Razorpay AutoPay":"Create Razorpay checkout"}</Button>
    </div>}
    {subscription && <div>
      <p>Subscription {subscription.status==="cancelled"?"cancelled":subscription.cancellationScheduled ? "ends after the current period" : subscription.status}.</p>
      {subscription.trialEnd && !subscription.paidThrough && !subscription.cancellationScheduled && !["expired","cancelled"].includes(subscription.status) && <p>{rupees(subscription.amountMinor)} {subscription.cycles===1?"once, without renewal":"per "+subscription.interval}. First scheduled debit on {formatTime(subscription.trialEnd*1000)}. Cancel before then to avoid the plan fee.</p>}
      {subscription.paidThrough>0 && <p>Paid through {formatTime(subscription.paidThrough)}.</p>}
      {subscription.checkoutUrl && <a className="button primary" href={subscription.checkoutUrl} target="_blank" rel="noreferrer">Continue to Razorpay</a>}
      {subscription.canCancel && !confirmCancel && <Button disabled={busy} onClick={()=>setConfirmCancel(true)}>Cancel renewal</Button>}
      {subscription.canCancel && confirmCancel && <div>
        <p>{subscription.trialEnd && !subscription.paidThrough ? "Cancel AutoPay now to stop the scheduled plan charge. Any active trial continues until its expiry." : "Access continues through the paid period. Confirm to stop future renewals."}</p>
        <Button disabled={busy} onClick={()=>void submit("/cancel",{id:subscription.id})}>Confirm cancellation</Button>
        <Button disabled={busy} onClick={()=>setConfirmCancel(false)}>Keep renewing</Button>
      </div>}
    </div>}
    {billing.needsReview && <p role="status">A payment or checkout needs review. Contact support before paying again.</p>}
    {billing.activity.length>0 && <ul>{billing.activity.map(payment=><li key={payment.id}>
      {rupees(payment.amount_minor)} · {payment.access_applied ? "confirmed" : "access pending review"}
      {payment.refunded>0 ? " · refunded "+rupees(payment.refunded) : ""}
    </li>)}</ul>}
    {error && <p role="alert">{error}</p>}
    <Button disabled={busy} onClick={()=>void Promise.all([refresh(),refreshAccess()])}>Refresh payment status</Button>
  </section>;
}
