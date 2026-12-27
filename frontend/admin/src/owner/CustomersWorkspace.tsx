import {RecordingsWorkspace} from "../RecordingsWorkspace";
import {SubscriptionRemindersCard} from './SubscriptionRemindersCard';
import {SubscriptionHealth,SubscriptionChange,lifecycleFilters} from '../billing/SubscriptionHealth';
import {CompanySetupCard} from './CompanySetupCard';
import {InvitationTable,type Invitation} from '../team/TeamInvitations';
import {OnboardingProgress} from '../company/OnboardingProgress';
import {useEffect,useState} from 'react';
import type {DashboardController} from '../types';
import type {Company} from '../billing/types';
import {BillingWorkspace} from '../BillingWorkspace';
import {WorkspaceTabs} from '../workspace/WorkspaceUI';
import {Button,Empty,Icon,Status,formatTime} from '../ui';
type Listing={companies:Company[];nextCursor:string|null};
type Detail={supportGrant?: {canControl:number;canRecord:number;canDeleteRecordings:number;expiresAt:number}|null;invitationSummary?:{pending:number;accepted:number;revoked:number;expired:number;deliveryIssues:number};company:Company;tab:string;items:Array<Record<string,unknown>>;nextCursor:string|null};
const detailId=()=>{if(typeof location==="undefined")return "";const match=location.pathname.match(/^\/owner\/customers\/([^/]+)$/);try{return match?decodeURIComponent(match[1]):''}catch{return ''}};
function openCustomer(id:string){history.pushState(null,'','/owner/customers'+(id?'/'+encodeURIComponent(id):''));window.dispatchEvent(new Event('relaydesk:console-route'));}
export function CustomersWorkspace({controller,active}:{controller:DashboardController|null;active:boolean}){
 const [id,setId]=useState(detailId),[tab,setTab]=useState('overview'),[query,setQuery]=useState(''),[filter,setFilter]=useState(()=>new URL(location.href).searchParams.get('status')||'all'),[cursors,setCursors]=useState<Array<string|null>>([null]),[data,setData]=useState<Listing|null>(null),[detail,setDetail]=useState<Detail|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState(''),[retry,setRetry]=useState(0),[create,setCreate]=useState(false);
 useEffect(()=>{const route=()=>{setId(detailId());setFilter(new URL(location.href).searchParams.get('status')||'all');setTab('overview');setCursors([null]);setCreate(false)};window.addEventListener('popstate',route);window.addEventListener('relaydesk:console-route',route);return()=>{window.removeEventListener('popstate',route);window.removeEventListener('relaydesk:console-route',route)}},[]);
 useEffect(()=>{if(!active||!controller)return;const abort=new AbortController();setLoading(true);setError('');setDetail(null);setData(null);
  const timer=setTimeout(()=>{const params=new URLSearchParams(id?{tab}:{query,status:filter});const cursor=cursors.at(-1);if(cursor)params.set('cursor',cursor);
   void controller.request('/api/owner/companies'+(id?'/'+encodeURIComponent(id):'')+'?'+params,{signal:abort.signal}).then(value=>{if(!abort.signal.aborted){if(id)setDetail(value as Detail);else setData(value as Listing)}}).catch(e=>{if(!abort.signal.aborted)setError(e instanceof Error?e.message:'Customer information unavailable')}).finally(()=>{if(!abort.signal.aborted)setLoading(false)});
  },query&&!id?250:0);return()=>{abort.abort();clearTimeout(timer)};
 },[active,controller,id,tab,query,filter,cursors,retry]);
 const current=detail?.company.id===id&&detail.tab===tab?detail.company:undefined;
 const subscription = current?.subscription;
 const canView = Boolean(detail?.supportGrant && subscription?.active && subscription.features.remoteView);
 const canControl = Boolean(canView && detail?.supportGrant?.canControl && subscription?.features.remoteControl);
 function manage(){if(!current)return;history.pushState(null,'','/owner/subscriptions?company='+encodeURIComponent(current.id));window.dispatchEvent(new PopStateEvent('popstate'));}
 return <div className="console-stack customer-workspace"><div className="section-intro"><div><h2>{id?'Customer details':'Customer companies'}</h2><p className="muted">Manage customer onboarding, people, devices and subscription access.</p></div><div className="row-actions">{id?<Button onClick={()=>openCustomer('')}>Back to customers</Button>:<Button onClick={()=>setCreate(v=>!v)}>{create?'Close company form':'Create a company'}</Button>}<Button onClick={()=>setRetry(n=>n+1)}>Refresh customers</Button></div></div>
 {!id&&create&&<BillingWorkspace active={active} controller={controller} mode="create"/>}
 {!id&&<section className="card customer-filters"><label>Search companies<input value={query} maxLength={120} placeholder="Company, administrator email or ID" onChange={e=>{setQuery(e.target.value);setCursors([null])}}/></label><label>Company status<select aria-label="Company status" value={filter} onChange={e=>{setFilter(e.target.value);setCursors([null])}}>{lifecycleFilters.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label></section>}
 {error&&<div className="inline-error" role="alert">{error}<Button onClick={()=>setRetry(n=>n+1)}>Retry customers</Button></div>}
 {id&&<WorkspaceTabs label="Customer details" current={tab} items={['overview','users','invitations','devices','subscription','activity'].map(value=>({id:value,label:value[0].toUpperCase()+value.slice(1)}))} onSelect={value=>{setTab(value);setCursors([null])}}/>}
 {loading&&<div role="status"><Empty title="Loading customer information…"/></div>}
 {data&&!id&&!loading&&<section className="card"><div className="customer-list-heading"><strong>Customer directory</strong><span className="muted">{data.companies.length} on this page</span></div><div className="table-wrap"><table className="fleet-table customer-table"><thead><tr><th>Company</th><th>Plan / access</th><th>Usage</th><th>Ends</th><th>Action</th></tr></thead><tbody>{data.companies.map(company=><tr key={company.id}><td data-label="Company"><strong className="customer-name">{company.name}</strong><small className="customer-id">{company.id}</small>{company.onboarding&&<small>Setup: {company.onboarding.completed} / {company.onboarding.total}</small>}</td><td data-label="Plan / access">{company.subscription.planName}<br/><Status tone={company.subscription.active?'good':'warning'}>{company.status==='suspended'?'suspended':company.subscription.status==='past_due'?'Awaiting payment':company.subscription.status}</Status></td><td data-label="Usage">{company.usage.devices} devices · {company.usage.technicians} accounts</td><td data-label="Ends">{company.subscription.expiresAt?formatTime(company.subscription.expiresAt):'—'}</td><td data-label="Action"><Button onClick={()=>openCustomer(company.id)} aria-label={'Open '+company.name}>Open company</Button></td></tr>)}</tbody></table></div>{!data.companies.length&&<Empty title="No companies found">Change the search or status filter.</Empty>}</section>}
 {current&&!loading&&<section className="card"><div className="section-intro"><div className="customer-identity"><span className="customer-avatar" aria-hidden="true">{current.name.slice(0,2).toUpperCase()}</span><div><span className="eyebrow">Customer workspace</span><h3>{current.name}</h3><p className="muted customer-id">{current.id}</p></div></div><Status tone={current.subscription.active?'good':'warning'}>{current.status==='suspended'?'suspended':current.subscription.status==='past_due'?'Awaiting payment':current.subscription.status}</Status></div>
 {tab==='overview'&&<><div className="usage-grid"><div><strong>{current.usage.devices} / {current.subscription.limits.devices}</strong><span>Active devices</span></div><div><strong>{current.usage.technicians} / {current.subscription.limits.technicians}</strong><span>Enabled accounts</span></div></div><p>Plan: {current.subscription.planName} · {current.subscription.expiresAt?'Access ends '+formatTime(current.subscription.expiresAt):'Payment required'}</p><p className="muted">This view grants no remote-control access. Invitation email acceptance does not confirm inbox delivery.</p></>}
 {tab==='overview'&&current.id!=='global'&&<CompanySetupCard key={current.id} controller={controller} companyId={current.id}/>}
 {tab==='overview'&&detail?.invitationSummary&&<div><h4>Team onboarding</h4><p>{detail.invitationSummary.accepted} accepted · {detail.invitationSummary.pending} pending · {detail.invitationSummary.expired} expired · {detail.invitationSummary.revoked} revoked</p><p>{detail.invitationSummary.deliveryIssues} pending invitation(s) need delivery attention.</p><Button onClick={()=>{setTab('invitations');setCursors([null])}}>Review customer invitations</Button></div>}
 {tab==='overview'&&current.onboarding&&<OnboardingProgress data={current.onboarding}/>}
 {tab==='subscription'&&<><p>Plan: {current.subscription.planName}</p><SubscriptionHealth subscription={current.subscription} workspaceStatus={current.status} usage={current.usage}/><p>Customers can review payments in Company &amp; billing. Manual changes here do not collect payment.</p><Button disabled={current.id==='global'} onClick={manage}>Manage subscription</Button></>}
 {tab==='subscription'&&current.id!=='global'&&<SubscriptionRemindersCard key={current.id} controller={controller} companyId={current.id}/>}
 {tab==='users'&&<div className="table-wrap"><table className="fleet-table customer-table"><thead><tr><th>User</th><th>Role / status</th><th>Account security</th></tr></thead><tbody>{detail?.items.map(user=><tr key={String(user.id)}><td data-label="User">{String(user.name)}<small>{String(user.email)}</small></td><td data-label="Role / status">{String(user.role)} · {String(user.status)}</td><td data-label="Account security">{user.mfaEnabled?'MFA enrolled':'MFA not enrolled'} · {user.setupComplete?'Password configured':'Setup pending'}</td></tr>)}</tbody></table></div>}
 {tab==='invitations'&&<InvitationTable items={(detail?.items||[]) as unknown as Invitation[]}/>}
 {tab==='devices'&&<>
  {detail?.supportGrant
   ? <p><Status tone="good">Support access active</Status> Until {formatTime(detail.supportGrant.expiresAt)}. Multiple authorized users can watch the same screen at once.</p>
   : <p><Status tone="warning">Support access required</Status> An administrator at <strong>{current.name}</strong> can configure access for your platform account in <strong>Company settings → Platform support access</strong>. Select <strong>Refresh customers</strong> after access is granted.</p>}
  <div className="table-wrap">
   <table className="fleet-table customer-table">
    <thead><tr><th>Device</th><th>Status</th><th>Agent version</th><th>Last seen</th><th>Screen access</th></tr></thead>
    <tbody>{detail?.items.map(device => {
      const name = String(device.name);
      const online = Boolean(device.online && !device.revokedAt);
      const viewerUrl = `/admin?viewer=${encodeURIComponent(String(device.id))}&supportCompany=${encodeURIComponent(current.id)}`;
      const viewReason = device.revokedAt ? "Device disabled" : !online ? "Device offline" : !detail.supportGrant
        ? "Support access required" : !canView ? "Screen viewing is unavailable on this subscription" : "";
      const controlReason = viewReason || (!canControl ? "Keyboard and pointer control is unavailable" : "");
      return <tr key={String(device.id)}>
        <td data-label="Device"><strong>{name}</strong><small>{String(device.hostname||'')}</small></td>
        <td data-label="Status"><Status tone={online ? "good" : "neutral"}>{device.revokedAt ? "Disabled" : online ? "Online" : "Offline"}</Status></td>
        <td data-label="Agent version">{String(device.agentVersion||'Not reported')}</td>
        <td data-label="Last seen">{formatTime(Number(device.lastSeenAt)||undefined)}</td>
        <td data-label="Screen access">
          <div className="fleet-row-actions">
            {viewReason
              ? <Button className="small" disabled title={viewReason}>View only</Button>
              : <a className="button small" href={viewerUrl+"&access=view"} target="_blank" rel="noopener">View only</a>}
            {controlReason
              ? <Button className="small connect-button" disabled title={controlReason}><Icon name="sessions"/>Connect</Button>
              : <a className="button small connect-button" href={viewerUrl} target="_blank" rel="noopener"><Icon name="sessions"/>Connect</a>}
          </div>
        </td>
      </tr>;
    })}</tbody>
   </table>
  </div>
 </>}
 {(tab==='activity'||tab==='subscription')&&<div className="table-wrap"><table className="fleet-table customer-table"><thead><tr><th>Time</th><th>Subscription action</th><th>Reason / reference</th></tr></thead><tbody>{detail?.items.map(event=><tr key={String(event.id)}><td data-label="Time">{formatTime(Number(event.createdAt))}</td><td data-label="Subscription action">{String(event.action)}</td><td data-label="Reason / reference"><SubscriptionChange detail={(event.detail as Record<string,unknown>)||{}}/></td></tr>)}</tbody></table></div>}
 {tab==='devices'&&detail?.supportGrant&&(detail.supportGrant.canRecord||detail.supportGrant.canDeleteRecordings)?<RecordingsWorkspace key={current.id} controller={controller} role="technician" active={active} support={{workspaceId:current.id,canRecord:Boolean(detail.supportGrant.canRecord),canDeleteRecordings:Boolean(detail.supportGrant.canDeleteRecordings)}}/>:null}
 {tab!=='overview'&&!detail?.items.length&&<p className="muted">No records for this section.</p>}
 </section>}
 {!loading&&(data||detail)&&<div className="row-actions"><Button disabled={cursors.length===1} onClick={()=>setCursors(list=>list.slice(0,-1))}>Previous page</Button><span>Page {cursors.length}</span><Button disabled={!(detail||data)?.nextCursor} onClick={()=>setCursors(list=>[...list,(detail||data)!.nextCursor])}>Next page</Button></div>}
 </div>;
}
