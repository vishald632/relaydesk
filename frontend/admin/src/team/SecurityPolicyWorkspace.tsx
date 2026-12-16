import {useCallback,useState,type FormEvent} from 'react';
import type {DashboardController} from '../types';
import {Button,Empty} from '../ui';
import {useConsoleResource} from '../workspace/useConsoleResource';
import {loadSecurityDirectory,saveSecurityPolicy,type SecurityPolicy} from './security-api';
export function SecurityPolicyWorkspace({controller,active,workspaceId}:{controller:DashboardController|null;active:boolean;workspaceId?:string}){
 const load=useCallback((client:DashboardController,signal?:AbortSignal)=>loadSecurityDirectory(client,signal,workspaceId),[workspaceId]);
 const resource=useConsoleResource(controller,active,load),data=resource.data;
 const [edit,setEdit]=useState<{workspaceId:string;draft:SecurityPolicy;expected:SecurityPolicy}|null>(null),[review,setReview]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const local=edit?.workspaceId===data?.workspaceId?edit:null,draft=local?.draft||data?.policy;
 function change(value:Partial<SecurityPolicy>){if(!data||!draft)return;setEdit({workspaceId:data.workspaceId,draft:{...draft,...value},expected:local?.expected||data.policy});setReview(false);setNotice('')}
 function reload(){setEdit(null);setReview(false);setError('');setNotice('');resource.refresh()}
 async function submit(event:FormEvent){event.preventDefault();if(!controller||!data||!draft||busy)return;if(!review){setReview(true);return}setBusy(true);setError('');setNotice('');try{await saveSecurityPolicy(controller,draft,local?.expected||data.policy);setEdit(null);setReview(false);setNotice('Security policy saved.');resource.refresh();void controller.refreshSecurity?.()}catch(e){setError(e instanceof Error?e.message:'The policy could not be saved.')}finally{setBusy(false)}}
 return <section className="card data-card security-policy-workspace" id="team-policy" tabIndex={-1} aria-label="Company security policy">
  <div className="section-intro"><div><h2>Session and network policy</h2><p className="muted">Protect company logins and review changes before applying them.</p></div><Button disabled={busy||resource.loading} onClick={reload}>Reload policy</Button></div>
  {resource.error&&<p role="alert">{resource.error}<Button onClick={reload}>Retry policy</Button></p>}{error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}{resource.loading&&<Empty title="Loading security policy…"/>}
  {data&&draft&&<><p>Your current address: <strong>{data.currentIp&&data.currentIp!=='unknown'?data.currentIp:'Not available'}</strong>. An IP restriction must allow this connection before it can be saved.</p>
   <form id="securitySettingsForm" onSubmit={event=>void submit(event)}><fieldset disabled={busy||resource.loading}>
    <label htmlFor="sessionTimeout">Session inactivity timeout (minutes)</label><input id="sessionTimeout" type="number" required min={5} max={720} step={1} value={draft.sessionTimeoutMinutes} onChange={e=>change({sessionTimeoutMinutes:Number(e.target.value)})}/>
    <p className="muted">5–720 minutes. Activity renews the login expiry using this timeout. Saving a shorter timeout does not immediately shorten every existing login; use Active logins to end access now.</p>
    <label htmlFor="ipAllowlist">Allowed IPs or IPv4 networks</label><textarea id="ipAllowlist" rows={4} maxLength={4096} value={draft.ipAllowlist} onChange={e=>change({ipAllowlist:e.target.value})} placeholder="Blank allows all; 203.0.113.7, 10.0.0.0/8"/>
    <p className="muted">Up to 50 entries, separated by spaces, commas or new lines. Exact IPv4 and IPv6 addresses and IPv4 CIDR networks are supported. IPv6 CIDR ranges are not supported. Clearing this field removes the network restriction.</p>
    <div className="policy-note"><h3>Sensitive-action confirmation</h3><p>Password and MFA confirmation, when enrolled, must be fresh within five minutes for sensitive changes. This protection is managed automatically.</p><a className="button" href="/account/mfa">Manage my MFA</a></div>
    {review&&<section className="change-preview" aria-label="Security policy review"><h3>Review company security policy</h3><p>Timeout: {data.policy.sessionTimeoutMinutes} → {draft.sessionTimeoutMinutes} minutes</p><p>IP restriction: {draft.ipAllowlist.trim()?'Enabled with the entries shown above':'No network restriction'}</p><p>This applies only to this company. Changes from another administrator are checked before saving.</p><Button onClick={()=>setReview(false)}>Edit policy change</Button></section>}
    <div className="row-actions"><button className="button primary" type="submit">{review?'Confirm security policy':'Review security policy'}</button>{local&&<Button onClick={reload}>Discard policy draft</Button>}</div>
   </fieldset></form></>}
 </section>;
}
