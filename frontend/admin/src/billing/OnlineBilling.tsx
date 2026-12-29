import {useCallback,useEffect,useRef,useState} from "react";
import type {DashboardController} from "../types";
import type {Summary} from "./types";
import {Button,Status} from "../ui";

const endpoint="/api/admin/billing/razorpay";
const money=(minor:number,currency="INR")=>new Intl.NumberFormat("en-IN",{style:"currency",currency,
  minimumFractionDigits:minor%100?2:0}).format(minor/100);
const date=(ms:number)=>new Intl.DateTimeFormat(undefined,{dateStyle:"medium",timeStyle:"short"}).format(ms);
const checkout=(id:string)=>"/billing/checkout#"+encodeURIComponent(id);
const title=(s:string)=>s.charAt(0).toUpperCase()+s.slice(1).replaceAll("_"," ");
type Terms={planId:string;amountMinor:number;interval:string;cycles:number;regularAmountMinor?:number;introCycles?:number;paymentMethods?:string[]};
type Offer=Terms & {name:string;devices:number;accounts:number};
type Order=Terms & {id:string;reference:string;status:string;paidThrough:number;checkoutUrl:string|null;canCancel:boolean;cancellationScheduled:boolean};
type Payment={id:string;amount_minor:number;cycle_end:number;access_applied:number;refunded:number};
type Invoice={id:string;number:string;amount:number;issued:number;status:string;payUrl:string|null;due:number|null;
  plan:string;start:number|null;end:number|null;paid:number|null;payment:string|null};
type InvoicePage={invoices:Invoice[];hasOlder:boolean;reference?:string};
type Billing={available:boolean;mode:"test"|"live";quote:(Terms & {name:string})|null;subscription:Order|null;canStart:boolean;
  activity:Payment[];needsReview:boolean;plans:Offer[];selectedPlan:string|null;canSelect:boolean};
type Props={controller:DashboardController|null;active:boolean;refreshAccess:(signal?:AbortSignal)=>Promise<void>;summary:Summary};
const closed=(sub:Order)=>["expired","cancelled","completed"].includes(sub.status);
const paid=(data:Billing)=>Number(data.subscription?.paidThrough)>Date.now();
const post=(body:object)=>({method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});

export function OnlineBilling({controller,active,refreshAccess,summary}:Props){
  const [data,setData]=useState<Billing>();
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [checking,setChecking]=useState(false);
  const [compare,setCompare]=useState(false);
  const [choice,setChoice]=useState<Offer>();
  const [consent,setConsent]=useState(false);
  const [paymentMethod,setPaymentMethod]=useState("");
  const [cancel,setCancel]=useState(false);
  const [bills,setBills]=useState<(InvoicePage & {page:number})|null>(null);
  const review=useRef<HTMLDivElement>(null);
  const {subscription:access,workspace,usage}=summary;
  const reset=useCallback(()=>{setCancel(false);setChoice(undefined);setConsent(false);setPaymentMethod("");},[]);
  useEffect(()=>{if(choice||cancel)review.current?.focus();},[choice,cancel]);
  useEffect(()=>{
    if(!controller||!active)return;
    const abort=new AbortController(),signal=abort.signal;
    let timer:ReturnType<typeof setTimeout>;
    const load=async(attempt=0,outcome="")=>{
      if(signal.aborted)return;
      if(!attempt){
        const url=new URL(location.href);
        outcome=url.searchParams.get("checkout")||"";
        if(outcome){url.searchParams.delete("checkout");history.replaceState(history.state,"",url);}
        if(outcome==="closed")setNotice("Checkout closed. If you made a payment, check its status before trying again.");
        if(outcome==="returned"||outcome==="review")setChecking(true);
      }
      const check=["returned","review","closed"].includes(outcome);
      try{
        // Never infer payment from a redirect. Read our own account and reconcile
        // with the provider on return, then wait briefly for delayed webhooks.
        const next=await (check&&(attempt===0||attempt===4)
          ?controller.request(endpoint+"/refresh",post({})).catch(()=>controller.request(endpoint))
          :controller.request(endpoint)) as Billing;
        if(signal.aborted)return;
        setData(next);setError("");
        if(check && next.available && next.subscription){
          if(paid(next)){
            setNotice("Payment confirmed. Your paid period ends "+date(next.subscription.paidThrough)+".");
            await refreshAccess(signal);
            if(!signal.aborted)window.dispatchEvent(new Event("relaydesk:billing-updated"));
          }else if(outcome!=="closed" && attempt<4 && !closed(next.subscription)){
            timer=setTimeout(()=>void load(attempt+1,outcome),[1600,2500,4500,7000][attempt]);return;
          }else if(outcome!=="closed"){
            setNotice("Payment is still unconfirmed. If money was debited, refresh the status or contact support before paying again.");
          }
        }
      }catch(problem){
        if(!signal.aborted)setError(problem instanceof Error?problem.message:"Could not load billing. Refresh this page.");
      }
      if(!signal.aborted)setChecking(false);
    };
    timer=setTimeout(()=>void load(),0);
    return ()=>{clearTimeout(timer);abort.abort();};
  },[active,controller,refreshAccess]);

  async function submit(path:string,body:object){
    if(!controller||busy||checking)return;
    setBusy(true);setError("");setNotice("");
    try{
      const next=await controller.request(endpoint+path,post(body)) as Billing;
      setData(next);reset();setBills(null);setCompare(false);
      if(path==="" && next.subscription?.checkoutUrl && next.subscription.planId===choice?.planId &&
          next.subscription.amountMinor===choice?.amountMinor){
        location.assign(checkout(next.subscription.id));return;
      }
      if(path==="/cancel"&&next.subscription?.cancellationScheduled)
        setNotice(next.subscription.status==="cancelled"?"Subscription cancelled.":"Renewal stopped. Your current paid period is unchanged.");
      if(path==="/change"&&next.selectedPlan)setNotice("Next plan saved. Return when your current term ends to approve payment.");
      if(path==="/cancel"&&!next.subscription?.cancellationScheduled)
        setNotice("Cancellation has not been confirmed. Refresh the status or contact billing support.");
      if(path==="/refresh")setNotice(paid(next)?"Payment confirmed.":"Billing updated. Check the status below before paying again.");
      await refreshAccess();
      if(next.available&&paid(next)&&!access.active)window.dispatchEvent(new Event("relaydesk:billing-updated"));
    }catch(problem){
      setError(problem instanceof Error?problem.message:"Could not update billing. Refresh to check the latest status.");
    }finally{setBusy(false);}
  }
  async function invoices(page:number){
    if(!controller||busy)return;
    setBusy(true);setError("");
    try{const result=await controller.request(endpoint+"/invoices?page="+page) as InvoicePage;setBills({...result,page});}
    catch(problem){setError(problem instanceof Error?problem.message:"Could not load invoices.");}
    finally{setBusy(false);}
  }
  const sub=data?.subscription;
  const order=sub&&!closed(sub)?sub:null;
  const renewal=!!order&&order.status==="active"&&order.paidThrough>Date.now()&&!order.cancellationScheduled&&order.cycles>1;
  const ending=!!order?.cancellationScheduled;
  const disabled=checking||busy;
  const plans=data?.plans||[];
  const options=plans.length?plans:data?.quote?[{...data.quote,devices:access.limits.devices,accounts:access.limits.technicians}]:[];
  const planName=(id:string)=>options.find(p=>p.planId===id)?.name||(id===access.planId?access.planName:title(id));
  const showPlans=!!data?.canStart||compare;
  const freeTrial=access.planId==='trial_7d_v2';
  const status=workspace.status==="suspended"?"Company suspended":access.active?freeTrial?"Free trial":ending?"Ends this term":"Active":
    access.status==="past_due"?"Awaiting payment":title(access.status);
  const renewalLabel=ending?"Renewal stopped":renewal?"AutoPay on":order&&["pending","halted"].includes(order.status)?
    "Payment failed":order&&(!order.paidThrough||order.status!=="active")?"Awaiting confirmation":sub&&closed(sub)?title(sub.status):"No automatic renewal";
  const canSwitch=!!data?.canSelect&&options.some(p=>p.planId!==access.planId);
  const stop=!!order&&order.status==="active"&&!order.cancellationScheduled;
  const price=order?.planId===access.planId?order.amountMinor:access.priceMinor;
  const cutOff=access.expiresAt;
  const paused=workspace.status==="suspended"||access.status==="suspended";
  const action=order?.status==="created"?"Cancel checkout":order?.status==="active"?"Cancel renewal":"Cancel subscription";
  return <div className="customer-billing">
    {checking&&<p role="status" className="bill-note">Checking your payment with Razorpay. Please wait before paying again.</p>}
    {!checking&&notice&&<p role="status" className="bill-note">{notice}</p>}
    {error&&<div role="alert" className="inline-error">{error} <Button disabled={disabled} onClick={()=>location.reload()}>Reload billing</Button></div>}
    <section className="card bill-overview" aria-label="Subscription overview">
      <div className="bill-line"><h3 className="eyebrow">{workspace.name}</h3><Status tone={access.active&&!ending?"good":"warning"}>{status}</Status></div>
      <div className="bill-stats">
        <div><span>{access.active?"Current plan":"Assigned plan"}</span><h3>{access.planName}</h3>
          {freeTrial?<p>No payment or AutoPay required for the trial.</p>:price!==null&&<p>{money(price,access.currency)} per {access.billingInterval}</p>}</div>
        <div><span>{paused?"Subscription":renewal&&access.active?"Next renewal":access.active?"Access ends":cutOff?"Access ended":"Access starts"}</span>
          <strong>{paused?"Access paused":cutOff?date(cutOff):"After payment"}</strong><p>{paused?"Contact support":cutOff?"Your local time":"First payment due today"}</p></div>
        <div><span>Billing</span><strong>{!data?"Checking…":renewalLabel}</strong>
          <p>{data?.mode==="test"?"Razorpay test mode":sub?.reference||"Company administrator"}</p></div>
      </div>
      <div className="bill-usage">{(["devices","technicians"] as const).map(key=><div key={key}>
        <div className="bill-line"><span>{key==="devices"?"Active devices":"Enabled accounts"}</span><strong>{usage[key]} / {access.limits[key]}</strong></div>
        <progress value={Math.min(usage[key],access.limits[key])} max={access.limits[key]} aria-label={key+" usage"}/></div>)}</div>
      {!access.active&&<p>Remote connections and new enrollments are paused until the subscription is active.</p>}
      {data?.selectedPlan&&<p className="bill-note"><b>{planName(data.selectedPlan)} selected for the next term.</b> {access.active?"Return after "+date(cutOff)+" to review the price and pay.":"Choose your saved plan below to review payment."} Access changes after payment.</p>}
      {data?.needsReview&&<p role="status">A checkout, payment or refund needs review. <a href="/contact">Contact billing support</a> before paying again.</p>}
      {order&&!access.active&&<p><b>{planName(order.planId)} · {money(order.amountMinor)}</b> {order.status==="created"?
        "Checkout is open. To choose another plan, cancel this unpaid checkout first.":order.status==="pending"||order.status==="halted"?
        "Open invoices to check for a payment due.":"Waiting for payment confirmation. If you already paid, refresh the status before trying again."}</p>}
      {renewal&&order&&<p>AutoPay {order.introCycles&&order.regularAmountMinor?"includes "+order.introCycles+" introductory payments at "+money(order.amountMinor)+", then "+money(order.regularAmountMinor)+" per "+order.interval:"renews at "+money(order.amountMinor)+" per "+order.interval} for up to {order.cycles} payments including your first payment. You can stop renewal before the next charge.</p>}
      {order&&order.status==="created"&&<p>{order.introCycles&&order.regularAmountMinor?"First "+order.introCycles+" payments at "+money(order.amountMinor)+", then "+money(order.regularAmountMinor)+" per "+order.interval+".":order.cycles===1?"One payment only.":"Due today, then "+money(order.amountMinor)+" per "+order.interval+" for up to "+order.cycles+" payments including today."}</p>}
      <div className="bill-actions">
        {access.active&&<a className="button primary" href="/app/devices">Go to devices</a>}
        {order?.checkoutUrl&&!disabled&&!data?.needsReview&&<a className="button primary" href={checkout(order.id)}>Continue to Razorpay</a>}
        {!data?.canStart&&options.length>1&&<Button aria-expanded={compare} disabled={disabled} onClick={()=>{reset();setCompare(!compare);}}>{compare?"Hide plans":canSwitch?"Upgrade or change plan":"Compare plans"}</Button>}
        {data?.available&&<Button disabled={disabled} onClick={()=>void submit("/refresh",{})}>Refresh payment status</Button>}
        {order?.canCancel&&!cancel&&<Button disabled={disabled} onClick={()=>{reset();setCancel(true);}}>{action}</Button>}
      </div>
      {order&&cancel&&<div className="bill-review" role="region" aria-label="Review cancellation" ref={review} tabIndex={-1}>
        <h4>{action} for {planName(order.planId)}?</h4>
        <p>{money(order.amountMinor)} per {order.interval} · {order.reference}</p>
        <p>{order.status==="active"?"This stops future renewals at the end of this billing period.":"This cancels the current checkout or payment mandate immediately."} {access.active?"Your paid access continues through "+date(cutOff)+". ":""}No automatic refund is issued. To restart, you’ll need to approve a new payment.</p>
        <div className="bill-actions"><Button disabled={busy} onClick={reset}>Keep subscription</Button>
          <Button className="danger" disabled={busy} onClick={()=>void submit("/cancel",{id:order.id,review:{status:order.status,paidThrough:order.paidThrough}})}>Confirm cancellation</Button></div>
      </div>}
    </section>
    {data&&!data.available&&<section className="card"><h3>Payment options</h3><p>Online checkout is unavailable for this workspace. <a href="/contact">Contact billing support</a></p></section>}
    {showPlans&&!!options.length&&<section className="card bill-choices" aria-label="Compare subscription plans">
      <h3>{data?.canStart?"Choose a plan":"Compare plans"}</h3>
      <p>{data?.canStart?"Pay today to activate your plan. Each account limit includes the administrator.":canSwitch?
        "Keep your current access until the paid term ends. Choose a new plan and approve payment at your next renewal.":"Review your existing checkout or subscription before switching plans."}</p>
      <div className="bill-options">{options.map(p=>{
        const current=p.planId===access.planId,selected=choice?.planId===p.planId;
        const fits=p.devices>=usage.devices&&p.accounts>=usage.technicians;
        const saved=data?.selectedPlan===p.planId;
        return <div className={"bill-option"+(selected?" selected":"")} key={p.planId}>
          <div className="bill-line"><h4>{p.name}</h4>{saved?<Status tone="good">Saved</Status>:current&&<Status>{access.active?"Current":"Assigned"}</Status>}</div>
          <div><strong>{money(p.amountMinor)}</strong> / {p.interval}</div>
          {p.introCycles&&p.regularAmountMinor&&<p>First {p.introCycles} payment(s); then {money(p.regularAmountMinor)} / {p.interval}</p>}
          <p>{p.devices.toLocaleString()} devices · {p.accounts} accounts</p>
          {!fits?<p>Reduce usage to fit this plan.</p>:(data?.canStart||canSwitch&&!current&&!saved)&&
            <Button className={selected?"primary":""} disabled={disabled} aria-pressed={selected} onClick={()=>{reset();setChoice(p);}}>
              {data?.canStart?"Choose "+p.name:p.amountMinor>(price??0)?"Upgrade to "+p.name:"Switch to "+p.name}</Button>}
        </div>;
      })}</div>
      {choice&&<div ref={review} tabIndex={-1} className="bill-review" role="region" aria-label="Review plan">
        <h4>{choice.name} · {money(choice.amountMinor)} per {choice.interval}</h4>
        {data?.canStart?<p>{money(choice.amountMinor)} due today. {choice.introCycles&&choice.regularAmountMinor?"First "+choice.introCycles+" payments at this price, then "+money(choice.regularAmountMinor)+" per "+choice.interval+" for the remaining authorized cycles.":choice.cycles===1?"One payment only.":"Renews automatically for up to "+choice.cycles+" payments including today. You can cancel renewal here."} {choice.planId.includes("_launch_")&&!choice.introCycles?" After the launch term ends, choose a regular plan and approve payment separately.":""} Paid service starts after payment is confirmed.</p>:
          <p>No charge today. {stop?"This will stop AutoPay for "+access.planName+". ":""}Your current term ends {date(cutOff)}. Return then to approve the new price and AutoPay. Access pauses until payment is confirmed.</p>}
        {data?.canStart&&choice.paymentMethods&&<label>Payment method<select value={paymentMethod} disabled={disabled} onChange={e=>{setPaymentMethod(e.target.value);setConsent(false)}}><option value="">Choose UPI or card</option>{choice.paymentMethods.map(m=><option key={m} value={m}>{m==="upi"?"UPI AutoPay":"Credit or debit card"}</option>)}</select></label>}
        <label><input type="checkbox" checked={consent} disabled={disabled} onChange={e=>setConsent(e.target.checked)}/>
          {data?.canStart?choice.cycles===1?"I agree to pay now.":"I agree to pay now and authorize automatic renewals on these terms.":
           stop?"Stop my current renewal and save "+choice.name+" for my next payment.":"Save "+choice.name+" for my next payment."}</label>
        <div className="bill-actions"><Button className="primary" disabled={disabled||!consent||!!choice.paymentMethods&&!paymentMethod} onClick={()=>void (data?.canStart?
          submit("",{...choice,paymentMethod,payNow:true,autoPay:true}):submit("/change",{...choice,id:sub?.id||null,revision:access.revision,paidThrough:cutOff,stopRenewal:stop,confirmChange:true}))}>
          {data?.canStart?"Subscribe with Razorpay":stop?"Stop renewal and save plan":"Save next plan"}</Button>
          <Button disabled={disabled} onClick={reset}>Go back</Button></div>
      </div>}
    </section>}
    {data?.available&&<section className="card bill-history" aria-label="Billing history">
      <div className="bill-line"><h3>Invoices &amp; payments</h3>{sub&&<Button disabled={disabled} aria-expanded={!!bills} onClick={()=>bills?setBills(null):void invoices(0)}>{bills?"Hide invoices":"View invoices"}</Button>}</div>
      {bills&&<section aria-label="Subscription invoices"><h4>Invoices · {bills.reference}</h4>
        {!bills.invoices.length&&<p>No invoices found for this subscription.</p>}
        {bills.invoices.map(inv=><details key={inv.id}><summary><span>{inv.number} · {inv.issued?date(inv.issued):planName(inv.plan)}</span>
          <b>{money(inv.amount)}</b> <Status tone={inv.status==="paid"?"good":"neutral"}>{title(inv.status)}</Status></summary>
          <p>{workspace.name} · {planName(inv.plan)} {inv.start&&inv.end?" · "+date(inv.start)+" – "+date(inv.end):""}</p>
          <p>{inv.paid?"Paid "+date(inv.paid):inv.due!==null?"Balance "+money(inv.due):""} {inv.payment||""}</p>
          {inv.payUrl&&<a href={inv.payUrl} target="_blank" rel="noreferrer">Pay outstanding invoice</a>}</details>)}
        <div className="bill-actions">{bills.page>0&&<Button disabled={disabled} onClick={()=>void invoices(bills.page-1)}>Newer subscription</Button>}
          {bills.hasOlder&&<Button disabled={disabled} onClick={()=>void invoices(bills.page+1)}>Older subscription</Button>}</div>
      </section>}
      {data.activity.length?<><h4>Recent payments</h4>{data.activity.map(p=><div key={p.id} className="bill-entry">
        <span>{p.id}<small>Period ending {date(p.cycle_end)}</small></span><b>{money(p.amount_minor)}</b>
        <Status tone={p.refunded||!p.access_applied?"warning":"good"}>{p.refunded?"Refunded "+money(p.refunded):p.access_applied?"Confirmed":"Under review"}</Status>
      </div>)}</>:<p>Confirmed payments will appear here with their payment reference.</p>}
      <p>Questions about a charge? <a href="/contact">Contact billing support</a></p>
    </section>}
  </div>;
}
