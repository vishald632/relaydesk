import {useEffect,useState} from 'react';
import type {DashboardController} from '../types';
import {Button,Empty,Icon,formatTime} from '../ui';
import {MetricCard,SectionHeading} from '../workspace/WorkspaceUI';
type Business={activeTrials:number;activeNonTrial:number;verifiedPaid:number;otherActive:number;recurringCustomers:number;annualizedRunRateMinor:number;monthlyRunRateMinor:number;recordedGrossMinor:number;recordedRefundsMinor:number;recordedNetMinor:number;paymentsNeedingReview:number;billingAttention:number;maturedTrials:number;convertedTrials:number;trialConversionPercent:number|null;registeredDevices:number;onlineDevices:number;currency:'INR'};
const money=(minor:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(minor/100);
type Data={business?:Business;counts:{companies:number;paymentDue:number;active:number;expired:number;suspended:number;expiring:number;renewalDue:number};asOf:number};
export function OwnerOverview({controller,active}:{controller:DashboardController|null;active:boolean}){
 const [data,setData]=useState<Data|null>(null),[error,setError]=useState(''),[retry,setRetry]=useState(0),[cost,setCost]=useState('');
 useEffect(()=>{if(!active||!controller)return;const abort=new AbortController();setError('');void controller.request('/api/owner/overview',{signal:abort.signal}).then(value=>{if(!abort.signal.aborted)setData(value as Data)}).catch(e=>{if(!abort.signal.aborted)setError(e instanceof Error?e.message:'Platform information unavailable')});return()=>abort.abort()},[active,controller,retry]);
 function customers(filter:string){history.pushState(null,'','/owner/customers?status='+filter);window.dispatchEvent(new PopStateEvent('popstate'))}
 if(error)return <div className="inline-error" role="alert">{error}<Button onClick={()=>setRetry(n=>n+1)}>Retry platform overview</Button></div>;
 if(!data)return <div role="status"><Empty title="Loading platform overview…"/></div>;
 const business=data.business;
 const validCost=cost.trim()!==''&&Number.isFinite(Number(cost))&&Number(cost)>=0&&Number(cost)<=1000000000;
 const followUp=[{id:'past_due',label:'Awaiting payment',description:'Review companies waiting for payment.',count:data.counts.paymentDue},{id:'renewal_due',label:'Renewals due',description:'Review access before the renewal date.',count:data.counts.renewalDue},{id:'expired',label:'Expired companies',description:'Review expired access and follow up.',count:data.counts.expired}];
 return <div className="console-stack owner-workspace">
  <section className="card owner-welcome"><div><h2>Your customer operations</h2><p>Customer growth, billing health and platform operations.</p></div><Button className="primary" onClick={()=>controller?.navigate('customers')}><Icon name="customers"/>Manage customers</Button></section>
  <div className="workspace-metrics"><MetricCard label="Customers" value={data.counts.companies} detail="Excludes your internal workspace"/><MetricCard label="Awaiting payment" value={data.counts.paymentDue} detail="Payment required for access" tone="info"/><MetricCard label="Active access" value={data.counts.active} detail="Includes trials and manual access" tone="good"/><MetricCard label="Access ending within 7 days" value={data.counts.expiring} detail="Includes trial expiry" tone="warning"/></div>
  {business?<><section className="card console-stack">
   <SectionHeading title="Recurring revenue" description="Estimated current paid-cycle run rate from recorded live Razorpay payments. Not a renewal guarantee." action={<Button onClick={()=>setRetry(n=>n+1)}>Refresh metrics</Button>}/>
   <div className="workspace-metrics">
    <MetricCard label="Monthly run rate" value={money(business.monthlyRunRateMinor)} detail="Annual payments normalized over 12 months" tone="good"/>
    <MetricCard label="Annualized run rate" value={money(business.annualizedRunRateMinor)} detail="Current cycle price × 12 for monthly plans"/>
    <MetricCard label="Verified paid customers" value={business.verifiedPaid} detail="Current access backed by an applied live payment"/>
    <MetricCard label="Recurring customers" value={business.recurringCustomers} detail="Active recurring billing; excludes scheduled cancellations"/>
   </div>
   <div><label htmlFor="ownerMonthlyCosts">Estimated monthly operating costs (₹)</label><input id="ownerMonthlyCosts" type="number" min="0" max="1000000000" step="0.01" inputMode="decimal" value={cost} placeholder="Enter total monthly costs" onChange={e=>setCost(e.target.value)}/><p className="muted">Optional estimate, not saved. Include infrastructure, gateway fees, taxes where applicable, support and other operating costs.</p>
    <p><strong>Run rate less entered costs: {validCost?money(business.monthlyRunRateMinor-Math.round(Number(cost)*100)):'—'}</strong></p><p className="muted">This is a planning estimate, not actual profit, settlement or accounting revenue.</p></div>
  </section>
  <section className="card console-stack">
   <SectionHeading title="Payment reconciliation" description="All-time payments recorded by Nexas Remote; excludes test-mode and internal pilot payments." action={<Button onClick={()=>controller?.navigate('subscriptions')}>Subscriptions</Button>}/>
   <div className="workspace-metrics">
    <MetricCard label="Recorded gross payments" value={money(business.recordedGrossMinor)} detail="Captured payments recorded locally"/>
    <MetricCard label="Recorded refunds" value={money(business.recordedRefundsMinor)} detail="Refunds linked to recorded payments"/>
    <MetricCard label="Recorded net payments" value={money(business.recordedNetMinor)} detail="Gross less refunds, before fees and costs"/>
    <MetricCard label="Payments needing review" value={business.paymentsNeedingReview} detail="Recorded payment without applied access" tone={business.paymentsNeedingReview?'warning':'neutral'}/>
   </div>
   <p className="muted">{business.billingAttention} customers with pending, halted or review-state billing. Records may lag Razorpay; use the gateway for settlement totals.</p>
  </section>
  <section className="card console-stack">
   <SectionHeading title="Customer growth and devices" description="Trials, recorded conversions and active customer devices."/>
   <div className="workspace-metrics">
    <MetricCard label="Active free trials" value={business.activeTrials} detail="Current seven-day trial access"/>
    <MetricCard label="Trial conversion" value={business.trialConversionPercent===null?'—':business.trialConversionPercent+'%'} detail={business.convertedTrials+' of '+business.maturedTrials+' verified trials at least 7 days old'} tone="good"/>
    <MetricCard label="Other active access" value={business.otherActive} detail="Not backed by a currently matched live payment"/>
    <MetricCard label="Online devices" value={business.onlineDevices+' / '+business.registeredDevices} detail="Non-revoked devices in active customer workspaces; seen in last 30s"/>
   </div>
  </section></>:<p className="muted" role="status">Business metrics are not available from this server version.</p>}
  <div className="owner-columns"><section className="card attention-card"><SectionHeading eyebrow="Customer lifecycle" title="Needs attention" description="A focused list of your next customer actions."/><div className="attention-list">{followUp.map(item=><button className="attention-row" key={item.id} type="button" onClick={()=>customers(item.id)}><span className="attention-count">{item.count}</span><span><strong>{item.label}</strong><small>{item.description}</small></span><span aria-hidden="true">↗</span></button>)}</div><Button className="text-action" onClick={()=>customers('needs_setup')}>Review incomplete setup <span aria-hidden="true">→</span></Button><p className="muted">Ending soon means within seven days. Optional reminder emails are managed in each customer’s Subscription tab.</p></section>
  <section className="card shortcuts-card"><SectionHeading eyebrow="Administration" title="Platform tools"/><div className="workspace-shortcuts">{([{view:'plans',label:'Plans & pricing',detail:'Pricing, features and limits',icon:'plans'},{view:'email',label:'Account emails',detail:'Configuration and delivery status',icon:'email'},{view:'operations',label:'Release readiness',detail:'Installer and service configuration',icon:'operations'},{view:'devices',label:'Open my workspace',detail:'Your internal devices and team',icon:'devices'}] as const).map(item=><button type="button" key={item.view} onClick={()=>controller?.navigate(item.view)}><span className="shortcut-icon"><Icon name={item.icon}/></span><span><strong>{item.label}</strong><small>{item.detail}</small></span><span aria-hidden="true">→</span></button>)}</div></section></div>
  <div className="workspace-footnote"><span>{data.counts.suspended} suspended companies · {data.counts.expired} expired</span><span>Snapshot {formatTime(data.asOf)}</span></div><p className="muted">Subscription status describes access. This overview is read-only; it does not create payments or change customer access.</p>
 </div>;
}

