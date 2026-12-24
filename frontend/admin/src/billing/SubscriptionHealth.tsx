import type {Company,Subscription} from './types';
import {Status,formatTime} from '../ui';
export const lifecycleFilters=[['all','All companies'],['trial_expiring','Trials ending within 7 days'],['renewal_due','Renewals due within 7 days'],['needs_setup','Setup incomplete'],['trialing','Active trials'],['active','Active subscriptions'],['expired','Expired'],['suspended','Suspended'],['past_due','Past due'],['cancelled','Cancelled']] as const;
export function SubscriptionHealth({subscription,workspaceStatus,usage}:{subscription:Subscription;workspaceStatus:string;usage?:Company['usage']}){
 if(subscription.planId==='internal')return null;
 const remaining=subscription.expiresAt-Date.now(),days=Math.max(0,Math.ceil(remaining/86400000)),trial=subscription.storedStatus==='trialing';
 const label=workspaceStatus==='suspended'?'Company suspended':!['active','trialing'].includes(subscription.storedStatus)?subscription.status:remaining<=0?(trial?'Trial expired':'Subscription expired'):`${days} ${days===1?'day':'days'} until ${trial?'trial ends':'renewal'}`;
 const due=remaining>0&&remaining<=7*86400000;
 return <section className="subscription-health" aria-label="Subscription timeline"><Status tone={!subscription.active||due?'warning':'good'}>{label}</Status><p>Access ends {formatTime(subscription.expiresAt)} · displayed in your local time.</p>{due&&subscription.active&&<p>Arrange renewal before expiry to keep remote access available.</p>}{!subscription.active&&<p>Remote access is paused. Company records remain available; contact your provider to arrange renewal.</p>}{usage&&<div className="usage-grid">{(['devices','technicians'] as const).map(key=><div key={key}><strong>{usage[key]} / {subscription.limits[key]}</strong><span>{key==='devices'?'Devices':'Enabled accounts'}</span><progress value={Math.min(usage[key],subscription.limits[key])} max={subscription.limits[key]} aria-label={key+' capacity'}/>{usage[key]>=subscription.limits[key]&&<small>Limit reached · upgrade or free capacity before adding more.</small>}</div>)}</div>}<p className="muted">Trials do not convert automatically. Renewals require an approved recurring subscription or manual activation.</p></section>;
}
export function SubscriptionChange({detail}:{detail:Record<string,unknown>}){
 const before=detail.before as {planId?:string;status?:string;workspaceStatus?:string;expiresAt?:number}|undefined;
 return <>{typeof detail.reason==='string'&&<span>{detail.reason}</span>}{before&&<small>{String(detail.operation||'manual')} · {before.planId} / {before.workspaceStatus} / {before.status} → {String(detail.planId)} / {String(detail.workspaceStatus)} / {String(detail.status)}<br/>Expiry: {formatTime(before.expiresAt)} → {formatTime(Number(detail.expiresAt))}</small>}</>;
}
