import type {StagedInstaller} from './types';
import type {DashboardController} from '../types';
import {Button,Empty,Icon,Status} from '../ui';
import {SectionHeading} from '../workspace/WorkspaceUI';
import {EmailStatusCard,ReleaseReadinessCard} from './StatusCards';
import {loadEmailStatus,loadReleaseReadiness} from './api';
import {useConsoleResource} from '../workspace/useConsoleResource';
type Mode='settings'|'email'|'operations';
function ResourceState({loading,error,retry,label}:{loading:boolean;error:string;retry:()=>void;label:string}){
 if(error)return <div className="inline-error" role="alert"><span>{error}</span><Button onClick={retry}>Retry {label}</Button></div>;
 return loading?<div role="status"><Empty title={`Loading ${label}…`}/></div>:null;
}
function StagedInstallerCard({candidate}:{candidate:StagedInstaller|undefined}){
 const staged=candidate?.status==='staged'?candidate:null;
 const message=candidate?.status==='unavailable'?'Staging metadata or package files could not be verified.':candidate?.status==='empty'?'No verified GitHub build has been staged yet.':'Automatic staging has not been configured.';
 return <section className="card settings-guidance"><h3>Automated agent releases</h3>
   {staged?<><Status tone="warning">Controlled test · Not published</Status>
    <p><strong>Version {staged.version}</strong> · {new Date(staged.createdAt).toLocaleString()}</p>
    <p className="muted">GitHub finished uploading these files to private staging storage. The active installer is unchanged.</p>
    <ul>{Object.entries(staged.files).map(([kind,file])=><li key={kind}>{kind==='full'?'Full setup':kind==='msi'?'MSI':'Bootstrap'} — {(file.size/1000000).toFixed(1)} MB</li>)}</ul>
    <p>Production publication is unavailable for this development-signed build. Verify Windows compatibility and publisher identity before approving a release.</p>
    <a href={'https://github.com/vishald632/relaydesk/actions/runs/'+staged.runId} target="_blank" rel="noopener noreferrer">View GitHub build</a>
   </>:<><Status tone="warning">Staging {candidate?.status==='empty'?'empty':'not ready'}</Status><p className="muted">{message}</p></>}
 </section>;
}
export function PlatformSettingsWorkspace({controller,active,mode}:{controller:DashboardController|null;active:boolean;mode:Mode}){
 // Each page loads only its own status. Overview failures remain independent.
 const email=useConsoleResource(controller,active&&mode!=='operations',loadEmailStatus);
 const release=useConsoleResource(controller,active&&mode!=='email',loadReleaseReadiness);
 function refresh(){if(mode!=='operations')email.refresh();if(mode!=='email')release.refresh()}
 return <div className="console-stack settings-workspace">
  <SectionHeading eyebrow="Platform administration" title={mode==='settings'?'Platform settings':mode==='email'?'Account email operations':'Platform operations'} description={mode==='settings'?'Review configuration and open the settings area you need.':mode==='email'?'Account notifications, delivery queues and subscription signup readiness.':'Published agent packages, signing evidence and connection services.'} action={<Button onClick={refresh} disabled={(mode!=='operations'&&email.loading)||(mode!=='email'&&release.loading)}><Icon name="refresh"/>Refresh settings</Button>}/>
  {mode==='settings'?<div className="settings-grid">
   <section className="card settings-category"><div className="settings-category-title"><Icon name="email"/><h3>Email &amp; signup</h3></div><ResourceState {...email} retry={email.refresh} label="account emails"/>{email.data&&<><Status tone={email.data.configured?'good':'warning'}>{email.data.configured?'Email configured':'Email setup required'}</Status><p className="muted">Verification, recovery, invitations and account notifications.</p><p>Public signup: {email.data.signupEnabled?'Enabled':'Disabled'}</p></>}<Button onClick={()=>controller?.navigate('email')}>Open email settings</Button></section>
   <section className="card settings-category"><div className="settings-category-title"><Icon name="operations"/><h3>Releases &amp; connectivity</h3></div><ResourceState {...release} retry={release.refresh} label="release readiness"/>{release.data&&<><Status tone={release.data.productionSigned?'good':'warning'}>{release.data.productionSigned?'Production signing reported':'Signing needs review'}</Status><p className="muted">Published installers, signaling and realtime configuration.</p><p>Published agent: {release.data.publishedVersion||'Not published'}</p></>}<Button onClick={()=>controller?.navigate('operations')}>Open release settings</Button></section>
   <section className="card settings-category"><div className="settings-category-title"><Icon name="security"/><h3>Your workspace security</h3></div><p className="muted">Manage your internal team, device assignments and account policies.</p><p>These controls apply to your workspace.</p><Button onClick={()=>controller?.navigate('security')}>Open team and access</Button></section>
   <section className="card settings-category"><div className="settings-category-title"><Icon name="plans"/><h3>Plans &amp; pricing</h3></div><p className="muted">Manage plan features, account limits and prices.</p><p>Plan changes affect assigned customer companies.</p><Button onClick={()=>controller?.navigate('plans')}>Open plans and pricing</Button></section>
  </div>:<>
   <ResourceState {...(mode==='email'?email:release)} retry={mode==='email'?email.refresh:release.refresh} label={mode==='email'?'account emails':'release readiness'}/>
   {mode==='email'&&email.data&&<EmailStatusCard status={email.data}/>}
   {mode==='operations'&&release.data&&<><ReleaseReadinessCard readiness={release.data}/><StagedInstallerCard candidate={release.data.stagedInstaller}/></>}
   <section className="card settings-guidance"><h3>{mode==='email'?'Manage email configuration':'Review release configuration'}</h3><p className="muted">{mode==='email'?'Sender credentials and signup configuration are managed in your deployment settings. This page reports their current status; delivery and bounce details are shown on the related invitation or enquiry.':'Publish agent packages from the device enrollment tools. Signing status and service configuration do not certify performance or reliability on every device.'}</p><div className="row-actions"><Button onClick={()=>controller?.navigate('settings')}>All platform settings</Button><Button onClick={()=>controller?.navigate(mode==='email'?'enquiries':'devices')}>{mode==='email'?'Review enquiries':'Open my devices'}</Button></div></section>
  </>}
 </div>;
}
