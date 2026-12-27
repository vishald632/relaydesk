import {OnboardingProgress,type Onboarding} from './OnboardingProgress';
import {useEffect,useState} from 'react';
import type {DashboardController,DashboardSnapshot,View} from '../types';
import type {Summary} from '../billing/types';
import {needsAttention} from '../FleetWorkspace';
import {Button,Empty,Icon,Status,formatTime} from '../ui';
export function CompanyOverview({controller,snapshot,active}:{controller:DashboardController|null;snapshot:DashboardSnapshot;active:boolean}){
 const [summary,setSummary]=useState<Summary|null>(null),[onboarding,setOnboarding]=useState<Onboarding|null>(null),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 useEffect(()=>{if(!active||!controller)return;const abort=new AbortController();let pending=false;
  const load=async()=>{if(pending)return;pending=true;try{const [summary,progress]=await Promise.all([controller.request('/api/admin/subscription',{signal:abort.signal}),controller.request('/api/admin/onboarding',{signal:abort.signal})]);if(!abort.signal.aborted){setSummary(summary as Summary);setOnboarding(progress as Onboarding);setError('')}}catch(e){if(!abort.signal.aborted)setError(e instanceof Error?e.message:'Company information unavailable')}finally{pending=false}};
  void load();const timer=setInterval(()=>void load(),30000);return()=>{abort.abort();clearInterval(timer)};
 },[active,controller,retry]);
 if(error)return <div className="inline-error" role="alert">{error}<Button onClick={()=>setRetry(value=>value+1)}>Retry company overview</Button></div>;
 if(!summary||!onboarding)return <Empty title="Loading company overview…"/>;
 const subscription=summary.subscription;
 if(subscription.status==='past_due'&&summary.workspace.status==='active')return <div className="console-stack customer-command-center">
   <section className="card console-welcome customer-welcome">
     <div><span className="eyebrow">Payment required</span><h2>{summary.workspace.name}</h2>
       <p>Remote access is paused. Complete payment for {subscription.planName} to start using RelayDesk.</p>
       <p className="muted">Your company administrator can complete checkout in Company &amp; billing.</p>
     </div>
     <Button className="primary" onClick={()=>controller?.navigate('billing')}>Review payment</Button>
   </section>
 </div>;
 const fleet=snapshot.overview?.fleet;
 // The paged overview includes fleet-wide counts; the unpaged overview contains every active device.
 const overviewDevices=snapshot.overview&&!fleet?snapshot.overview.devices:undefined;
 const analytics=[
   {label:'Online devices',value:fleet?.online??overviewDevices?.filter(device=>device.online).length,detail:'Recently reporting'},
   {label:'Needs attention',value:fleet?.attention??overviewDevices?.filter(needsAttention).length,detail:'Agent updates or reported issues'},
   {label:'Open sessions',value:snapshot.overview?.openSessions,detail:'Current remote sessions'},
   {label:'Actions today',value:snapshot.overview?.actionsToday,detail:'Audited operations'}
 ];
 const actions:Array<{view:View;label:string;detail:string;feature?:string}>=[
   {view:'devices',label:'Manage devices',detail:'Search, connect and review computer health'},
   {view:'diagnostics',label:'Connection diagnostics',detail:'Investigate connection and agent issues'},
   {view:'recordings',label:'Session recordings',detail:'Review saved sessions',feature:'recording'},
   {view:'automation',label:'Fleet automation',detail:'Run approved jobs and review their results',feature:'automation'},
   {view:'security',label:'Manage team and security',detail:'Invite technicians and review device access'},
   {view:'audit',label:'Audit history',detail:'Inspect and export administrative activity'},
   {view:'company-settings',label:'Company settings',detail:'Manage company preferences and account security'},
   {view:'billing',label:'Plan and billing',detail:'View subscription, limits and usage'}
 ];
 const access=subscription.planId==='internal'?'Owner workspace':summary.workspace.status==='suspended'?'Suspended':subscription.status;
 return <div className="console-stack customer-command-center">
   <section className="card console-welcome customer-welcome">
     <div><span className="eyebrow">Your workspace</span><h2>{summary.workspace.name}</h2><p>Connect to your computers, organize your team and stay on top of device health.</p><Status tone={subscription.active?'good':'warning'}>{access}</Status></div>
     <div className="row-actions"><Button className="primary" onClick={()=>controller?.navigate('devices')}><Icon name="devices"/>Open devices</Button><Button disabled={!controller||!subscription.active||subscription.features.enrollment===false} onClick={()=>controller?.enroll()}><Icon name="plus"/>Enroll a computer</Button></div>
   </section>
   <section className="customer-live-metrics" aria-label="Workspace analytics">
     {analytics.map(metric=><article key={metric.label} className="card customer-stat"><span>{metric.label}</span><strong>{metric.value??'—'}</strong><small>{metric.value===undefined?'Waiting for fleet data':metric.detail}</small></article>)}
   </section>
   <div className="customer-overview-grid">
     <OnboardingProgress data={onboarding} controller={subscription.active&&subscription.features.enrollment!==false?controller:null}/>
     <section className="card trial-summary customer-plan" aria-label="Company access">
       <div className="section-intro"><div><h3>{subscription.planName}</h3><p className="muted">{subscription.planId!=='internal'?'Access ends '+formatTime(subscription.expiresAt):'Internal workspace access'}</p></div><Status tone={subscription.active?'good':'warning'}>{access}</Status></div>
       {!subscription.active&&<p role="status">Remote access is paused. Review your payment status in Company &amp; billing. Account and subscription information remain available.</p>}
       {[['Devices',summary.usage.devices,subscription.limits.devices],['Technician accounts',summary.usage.technicians,subscription.limits.technicians]].map(([label,used,limit])=><div className="customer-usage-meter" key={label}><div><strong>{label}</strong><span>{used} / {limit}</span></div>{Number(limit)>0&&<progress aria-label={String(label)+' capacity used'} value={Math.min(Number(used),Number(limit))} max={Number(limit)}/>}<small>{Math.max(0,Number(limit)-Number(used))} remaining</small></div>)}
       <div className="row-actions"><Button onClick={()=>controller?.navigate('billing')}>View plan and usage</Button>{subscription.planId!=='internal'&&<a className="button" href="/contact">Discuss an upgrade</a>}</div>
       <p className="muted">Review payments and manage renewals in Company &amp; billing.</p>
       <Button onClick={()=>{setRetry(n=>n+1);void controller?.refresh()}}>Refresh setup progress</Button>
     </section>
   </div>
   <section className="card customer-tools"><h3>Workspace actions</h3><div className="customer-action-grid">{actions.filter(action=>!action.feature||subscription.features[action.feature]!==false).map(action=><button type="button" className="customer-action" key={action.view} disabled={!controller} onClick={()=>controller?.navigate(action.view)}><span className="customer-action-icon"><Icon name={action.view}/></span><span><strong>{action.label}</strong><small>{action.detail}</small></span><span className="customer-action-arrow" aria-hidden="true">›</span></button>)}</div></section>
 </div>;
}

