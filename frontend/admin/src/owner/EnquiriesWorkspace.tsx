import {useEffect,useState} from 'react';
import type {DashboardController} from '../types';
import {Button,Empty,formatTime} from '../ui';
type Enquiry={id:string;name:string;email:string;company:string;topic:string;plan:string;devices:number|null;technicians:number|null;message:string;status:string;revision:number;createdAt:number;queueStatus:string|null;deliveryStatus:string|null};
type Listing={items:Enquiry[];nextCursor:string|null;notificationInbox:string|null;configured:boolean;retentionDays:number};
const topics:Record<string,string>={demo:'Product demo',pricing:'Plans & pricing',support:'Product support',rollout:'Device rollout'};
const deliveries:Record<string,string>={sent:'Provider accepted',pending:'Queued',sending:'Sending',failed:'Failed',cancelled:'Cancelled',delivered:'Delivered to mail server',delayed:'Delivery delayed',bounced:'Bounced',complained:'Spam complaint',provider_accepted:'Provider accepted'};
export function EnquiriesWorkspace({controller}:{controller:DashboardController|null}){
 const [filter,setFilter]=useState('all'),[pages,setPages]=useState<Array<string|null>>([null]),[revision,setRevision]=useState(0);
 const [data,setData]=useState<Listing|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[busy,setBusy]=useState('');
 const [drafts,setDrafts]=useState<Record<string,string>>({});
 useEffect(()=>{if(!controller)return;const abort=new AbortController();setLoading(true);setError('');
  controller.request('/api/owner/enquiries?'+new URLSearchParams({status:filter,...(pages.at(-1)?{cursor:pages.at(-1)!}:{})}),{signal:abort.signal}).then(result=>{if(!abort.signal.aborted){setData(result as Listing);setDrafts({});}}).catch(e=>{if(!abort.signal.aborted){setData(null);setError(e instanceof Error?e.message:'Enquiries could not be loaded.');}}).finally(()=>{if(!abort.signal.aborted)setLoading(false);});return()=>abort.abort();
 },[controller,filter,pages,revision]);
 async function update(item:Enquiry){if(!controller||busy)return;setBusy(item.id);setError('');try{await controller.request('/api/owner/enquiries/'+encodeURIComponent(item.id),{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({status:drafts[item.id]||item.status,revision:item.revision})});setRevision(n=>n+1);}catch(e){setError(e instanceof Error?e.message:'The enquiry could not be updated.');}finally{setBusy('');}}
 return <section className="card enquiries-card" aria-label="Website enquiries">
  <div className="section-intro"><h2>Enquiries</h2><Button disabled={loading||!!busy} onClick={()=>setRevision(n=>n+1)}>Refresh enquiries</Button></div>
  <p className="muted">Website enquiries stay here for 90 days. Notifications go to {data?.notificationInbox||'the configured company inbox'}. Provider acceptance does not confirm delivery or a reply.</p>
  {data&&!data.configured&&<p role="status" className="inline-error">Email setup is incomplete. The public form cannot accept enquiries yet. Verify the receiving inbox and sender domain.</p>}
  <label>Enquiry filter<select aria-label="Enquiry filter" disabled={!!busy} value={filter} onChange={e=>{setFilter(e.target.value);setPages([null]);}}>{['all','new','reviewed','closed'].map(value=><option key={value} value={value}>{value[0].toUpperCase()+value.slice(1)}</option>)}</select></label>
  {error&&<p role="alert" className="inline-error">{error}</p>}
  {loading?<p role="status">Loading enquiries…</p>:data&&!data.items.length?<Empty title="No enquiries found"/>:data?.items.map(item=><article key={item.id} className="enquiry-record">
   <div className="section-intro"><h3>{item.name}</h3><span>{topics[item.topic]||item.topic} · {formatTime(item.createdAt)}</span></div>
   <p><a href={'mailto:'+encodeURIComponent(item.email)}>{item.email}</a>{item.company?' · '+item.company:''}</p>
   <p className="muted">{item.devices??'Unspecified'} devices · {item.technicians??'Unspecified'} technicians{item.plan?' · Requested plan: '+item.plan:''}</p>
   <p className="enquiry-message">{item.message}</p>
   <p>Notification: <strong>{deliveries[item.deliveryStatus||item.queueStatus||'']||'History unavailable'}</strong></p>
   <div className="row-actions"><label>Status<select aria-label={'Enquiry status for '+item.id} value={drafts[item.id]||item.status} disabled={!!busy} onChange={e=>setDrafts(d=>({...d,[item.id]:e.target.value}))}>{['new','reviewed','closed'].map(value=><option key={value} value={value}>{value}</option>)}</select></label><Button disabled={!!busy||!drafts[item.id]||drafts[item.id]===item.status} onClick={()=>void update(item)}>Save status</Button></div>
   <small className="muted">Reference: {item.id}</small>
  </article>)}
  <div className="row-actions"><Button disabled={loading||!!busy||pages.length===1} onClick={()=>setPages(p=>p.slice(0,-1))}>Previous enquiries</Button><Button disabled={loading||!!busy||!data?.nextCursor} onClick={()=>setPages(p=>[...p,data!.nextCursor])}>Next enquiries</Button></div>
 </section>;
}
