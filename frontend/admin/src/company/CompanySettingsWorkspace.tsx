import {PlatformSupportCard} from "./PlatformSupportCard";
import {useCallback} from 'react';
import type {DashboardController,DashboardSnapshot} from '../types';
import {Button,Empty,Status} from '../ui';
import {SectionHeading} from '../workspace/WorkspaceUI';
import {useConsoleResource} from '../workspace/useConsoleResource';
import {loadUserDirectory} from '../team/api';
export function CompanySettingsWorkspace({controller,snapshot,active}:{controller:DashboardController|null;snapshot:DashboardSnapshot;active:boolean}){
 const workspaceId=snapshot.workspace?.id;
 const load=useCallback((client:DashboardController,signal?:AbortSignal)=>loadUserDirectory(client,signal,workspaceId),[workspaceId]);
 const resource=useConsoleResource(controller,active,load),data=resource.data;
 return <div className="console-stack company-settings-workspace"><SectionHeading eyebrow="Company administration" title="Workspace settings" description="Settings and access for this company workspace." action={<Button disabled={resource.loading} onClick={resource.refresh}>Refresh company settings</Button>}/>
  {resource.error&&<div className="inline-error" role="alert">{resource.error}<Button onClick={resource.refresh}>Retry company settings</Button></div>}
  {resource.loading&&<div role="status"><Empty title="Loading company settings…"/></div>}
  {workspaceId && workspaceId!=="global" && <PlatformSupportCard key={workspaceId} controller={controller} active={active}/>}
  {data&&<><section className="card company-identity"><h3>{snapshot.workspace?.name||'Company workspace'}</h3><p className="muted">Workspace ID: {data.current.workspaceId}</p><Status tone="neutral">Company administrator</Status><p>{data.users.filter(user=>user.status==='active').length} active accounts · {data.activeLogins} active logins</p></section><div className="settings-grid">
   <section className="card settings-category"><h3>Team &amp; device access</h3><p className="muted">Manage company users, invitations and device assignments.</p><a className="button" href="/app/security?section=team-users">Manage company users</a></section>
   <section className="card settings-category"><h3>Session &amp; network policy</h3><p>Session timeout: {data.policy.sessionTimeoutMinutes} minutes</p><p className="muted">Allowed IPs or networks: {data.policy.ipAllowlist||'No IP restriction configured'}</p><a className="button" href="/app/security?section=team-policy">Manage company security policy</a></section>
   <section className="card settings-category"><h3>My account security</h3><p>{data.current.email}</p><p>MFA: {data.current.twoFactorEnabled?'Enabled':'Not enrolled'}</p><div className="row-actions"><a className="button" href="/account/mfa">Manage my MFA</a><a className="button" href="/account/password">Password &amp; sign out</a></div></section>
   <section className="card settings-category"><h3>Plan &amp; usage</h3><p className="muted">Review your company subscription, capacity and included features.</p><Button onClick={()=>controller?.navigate('billing')}>Open company billing</Button></section>
  </div></>}
 </div>;
}
