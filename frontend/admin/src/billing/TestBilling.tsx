import {useEffect,useState} from "react";
import type {DashboardController} from "../types";
import {Button,formatTime} from "../ui";

type Subscription = {status:string;amount:number;currency:string;interval:string;checkoutUrl:string|null};
type TestBillingState = {
  available:boolean;
  canStart:boolean;
  testSubscription:Subscription|null;
  activity:Array<{event_type:string;provider_payment_id:string|null;amount_minor:number|null;event_at:number}>;
};
const endpoint="/api/admin/billing/test";
const closed=new Set(["cancelled","completed","expired","failed"]);
const money=(minor:number,currency:string)=>new Intl.NumberFormat("en-IN",{style:"currency",currency}).format(minor/100);

export function TestBilling({controller,active}:{controller:DashboardController|null;active:boolean}) {
  const [state,setState]=useState<TestBillingState>();
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [refresh,setRefresh]=useState(0);
  useEffect(()=>{
    if(!controller||!active)return;
    const abort=new AbortController();
    // Cancel work before dispatch, or ignore a late read after leaving the view.
    // Do not abort an already-issued GET during WebKit navigation.
    const timer=setTimeout(()=>{
      void controller.request(endpoint).then(value=>{
        if(!abort.signal.aborted)setState(value as TestBillingState);
      }).catch(problem=>{if(!abort.signal.aborted)setError(problem instanceof Error?problem.message:"Could not load test billing.")});
    },0);
    return ()=>{clearTimeout(timer);abort.abort();};
  },[controller,active,refresh]);
  if(!state?.available)return null;
  const subscription=state.testSubscription;
  async function start(){
    if(!controller||busy)return;
    setBusy(true);
    setError("");
    try{await controller.request(endpoint,{method:"POST",headers:{"content-type":"application/json"},body:"{}"});}
    catch(problem){setError(problem instanceof Error?problem.message:"Could not open test checkout.")}
    finally{setBusy(false);setRefresh(value=>value+1);}
  }
  return <section className="card">
    <h3>Test subscription checkout</h3>
    <p>Use test payment details. Company access is managed separately.</p>
    {subscription&&<p>{money(subscription.amount,subscription.currency)} per {subscription.interval} · {subscription.status}</p>}
    {subscription?.status==="review"&&<p role="status">Checkout is awaiting provider confirmation. Refresh after checking the test account.</p>}
    {subscription?.checkoutUrl&&<a className="button" href={subscription.checkoutUrl} target="_blank" rel="noreferrer">Open test checkout</a>}
    {state.canStart&&(!subscription||closed.has(subscription.status))&&<Button disabled={busy} onClick={()=>void start()}>Create test checkout</Button>}
    <Button className="small" disabled={busy} onClick={()=>setRefresh(value=>value+1)}>Refresh test activity</Button>
    {error&&<p role="alert">{error}</p>}
    {state.activity.length>0&&<ul>{state.activity.map((event,index)=><li key={index}>
      {event.event_type.replaceAll("."," ")} · {formatTime(event.event_at*1000)}{event.amount_minor!==null?" · "+money(event.amount_minor,"INR"):""}
    </li>)}</ul>}
  </section>;
}
