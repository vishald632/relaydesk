import {HistoryWorkspace} from '../history/HistoryWorkspace';
import {SecurityPolicyWorkspace} from './SecurityPolicyWorkspace';
import {ActiveLoginsWorkspace} from './ActiveLoginsWorkspace';
import {lazy,Suspense,useState} from 'react';
import type {DashboardController,FeatureNode,Device} from '../types';
import {ConsoleBoundary,FeatureSurface} from '../ui';
import {DeviceAccessWorkspace} from './DeviceAccessWorkspace';
import {UsersWorkspace} from './UsersWorkspace';
import {WorkspaceTabs} from '../workspace/WorkspaceUI';
const TeamInvitations=lazy(()=>import('./TeamInvitations').then(module=>({default:module.TeamInvitations})));
const sections=[{id:'team-users',label:'Users'},{id:'team-invitations',label:'Invitations'},{id:'team-groups',label:'Device groups'},{id:'team-access',label:'Device access'},{id:'team-policy',label:'Security policy'},{id:'team-sessions',label:'Active logins'},{id:'team-events',label:'Security events'}];
export function TeamAccessWorkspace({controller,active,node,workspaceId,devices}:{controller:DashboardController|null;active:boolean;node:FeatureNode;workspaceId?:string;devices:Device[]}){
 const [section,setSection]=useState(()=>{if(typeof location==='undefined')return 'team-users';const id=new URL(location.href).searchParams.get('section');return sections.some(item=>item.id===id)?id!:'team-users'});
 function select(id:string){setSection(id);requestAnimationFrame(()=>{const target=document.getElementById(id);target?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'});target?.focus({preventScroll:true})})}
 return <div className="team-access-workspace" data-section={section} hidden={!active}>
  <div className="workspace-context"><span className="context-dot"/>Company administration<span>Changes apply to this workspace</span></div>
  <WorkspaceTabs label="Team and access sections" items={sections} current={section} onSelect={select}/>
  <div id="team-invitations" tabIndex={-1} hidden={section!=='team-invitations'}>{active&&<ConsoleBoundary><Suspense fallback={<p role="status">Loading team invitations…</p>}><TeamInvitations controller={controller} active={active&&section==='team-invitations'}/></Suspense></ConsoleBoundary>}</div>
  <FeatureSurface node={node}/>
  <div hidden={section!=='team-events'}><HistoryWorkspace controller={controller} active={active&&section==='team-events'} workspaceId={workspaceId} mode="security"/></div>
  <div hidden={section!=='team-policy'}><SecurityPolicyWorkspace controller={controller} active={active&&section==='team-policy'} workspaceId={workspaceId}/></div>
  <div hidden={section!=='team-sessions'}><ActiveLoginsWorkspace controller={controller} active={active&&section==='team-sessions'} workspaceId={workspaceId}/></div>
  <div hidden={section!=='team-groups'&&section!=='team-access'}><DeviceAccessWorkspace controller={controller} active={active&&(section==='team-groups'||section==='team-access')} section={section} workspaceId={workspaceId} devices={devices}/></div>
  <div hidden={section!=='team-users'}><UsersWorkspace controller={controller} active={active&&section==='team-users'} workspaceId={workspaceId}/></div>
 </div>;
}
