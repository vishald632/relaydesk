import {useCallback,useState} from 'react';
import type {DashboardController,Device} from '../types';
import {Button,Empty} from '../ui';
import {useConsoleResource} from '../workspace/useConsoleResource';
import {accessDraft,effectiveAccess,loadAccessDirectory,saveAccess,saveGroup,setGrant,type AccessDraft,type AccessGrant,type AccessLevel} from './device-access';
export function DeviceAccessWorkspace({controller,active,section,workspaceId,devices}:{controller:DashboardController|null;active:boolean;section:string;workspaceId?:string;devices:Device[]}){
 const load=useCallback((client:DashboardController,signal?:AbortSignal)=>loadAccessDirectory(client,signal,workspaceId),[workspaceId]);
 const resource=useConsoleResource(controller,active,load),data=resource.data;
 const [draft,setDraft]=useState<AccessDraft|null>(null),[group,setGroup]=useState<{id?:string;name:string;deviceIds:string[]}>({name:'',deviceIds:[]}),[review,setReview]=useState(false),[groupReview,setGroupReview]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const user=data?.users.find(u=>u.id===draft?.technicianId),isGroups=section==='team-groups';
 function choose(id:string){if(!data)return;setDraft(id?accessDraft(data,id):null);setReview(false);setError('');setNotice('')}
 function update(kind:'deviceGrants'|'groupGrants',id:string,level:AccessLevel){if(!draft)return;setDraft({...draft,[kind]:setGrant(draft[kind],id,level)});setReview(false)}
 async function save(kind:'group'|'access'){
  if(!controller||busy)return;setBusy(true);setError('');setNotice('');
  try{if(kind==='group'){await saveGroup(controller,group);setGroup({name:'',deviceIds:[]});setGroupReview(false)}else if(draft){await saveAccess(controller,draft);setDraft(null);setReview(false)}
   setNotice(kind==='group'?'Device group saved. Group members inherit its existing assignments.':'Device assignments saved.');resource.refresh();void controller.refreshSecurity?.();await controller.refresh();
  }catch(e){setError(e instanceof Error?e.message:'Changes could not be saved.')}finally{setBusy(false)}
 }
 const preview=draft&&data&&user?effectiveAccess(draft,data.groups,devices,user.role):[];
 return <section className="card data-card device-access-workspace" id={isGroups?'team-groups':'team-access'} tabIndex={-1} aria-label={isGroups?'Device groups':'Device assignments'}>
  <div className="section-intro"><div><h2>{isGroups?'Device groups':'Device access'}</h2><p className="muted">{isGroups?'Organize computers and manage shared access.':'Review direct and inherited access for each account.'}</p></div><Button disabled={busy||resource.loading} onClick={()=>{setDraft(null);setReview(false);setGroupReview(false);resource.refresh()}}>Refresh assignments</Button></div>
  {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}{resource.error&&<div role="alert">{resource.error}<Button onClick={()=>resource.refresh()}>Retry assignments</Button></div>}{resource.loading&&<p role="status">Loading device access…</p>}
  {data&&<><div hidden={!isGroups}>
   <p>Adding a computer to a group grants access to accounts assigned to that group. Removing it may leave direct access or access through another group.</p>
   <form onSubmit={e=>{e.preventDefault();if(groupReview)void save('group');else setGroupReview(true)}}><fieldset className="user-fields" disabled={busy||resource.loading}>
    <label>Group name<input required maxLength={100} value={group.name} onChange={e=>{setGroup({...group,name:e.target.value});setGroupReview(false)}}/></label>
    <div className="assignment-list" role="group" aria-label="Group computers">{devices.map(device=><label key={device.id}><input type="checkbox" checked={group.deviceIds.includes(device.id)} onChange={e=>{setGroup({...group,deviceIds:e.target.checked?[...group.deviceIds,device.id]:group.deviceIds.filter(id=>id!==device.id)});setGroupReview(false)}}/>{device.name}{device.revokedAt?' · Disabled':''}</label>)}{!devices.length&&<p>No computers enrolled in this company.</p>}</div>
    {groupReview&&<div className="change-preview" aria-label="Group change review"><h3>Review {group.id?'group update':'new group'}</h3><p>{group.name} · {group.deviceIds.length} computers</p><p>{group.deviceIds.map(id=>devices.find(d=>d.id===id)?.name||id).join(', ')||'Empty group'}</p><p>{group.id?data.groupPermissions.filter(p=>p.groupId===group.id).length:0} existing account assignments inherit this membership change.</p><Button onClick={()=>setGroupReview(false)}>Edit group change</Button></div>}
    <div className="row-actions"><button className="button primary" type="submit">{groupReview?'Confirm group change':'Review group change'}</button><Button onClick={()=>{setGroup({name:'',deviceIds:[]});setGroupReview(false)}}>New group / clear</Button></div>
   </fieldset></form>
   <div className="assignment-list">{data.groups.map(g=><article className="user-detail" key={g.id}><h3>{g.name}</h3><p>{g.deviceIds.length} computers · {data.groupPermissions.filter(p=>p.groupId===g.id).length} account assignments</p><p>{g.deviceIds.map(id=>devices.find(d=>d.id===id)?.name||id).join(', ')||'No computers'}</p><Button disabled={busy} onClick={()=>{setGroup({id:g.id,name:g.name,deviceIds:[...g.deviceIds]});setGroupReview(false)}}>Edit group {g.name}</Button></article>)}</div>
  </div><div hidden={isGroups}>
   <label>Account for device access<select disabled={busy} value={draft?.technicianId||''} onChange={e=>choose(e.target.value)}><option value="">Choose an account</option>{data.users.map(u=><option key={u.id} value={u.id}>{u.name} · {u.role} · {u.status}</option>)}</select></label>
   {user&&draft&&<><p>{user.email} · {user.role} · {user.status}</p>{user.status==='disabled'&&<p>This account is disabled. Assignments apply if it is enabled again.</p>}{user.role==='administrator'?<p>Administrators have company-wide device access. Assignments do not restrict administrator privileges.</p>:<>
    <p>Access from direct and group assignments is combined. Removing direct access does not remove access inherited from a group. {user.role==='viewer'?'The view-only role always blocks control, even if a saved assignment allows it.':''}</p>
    <fieldset className="user-fields" disabled={busy||resource.loading}>
     <h3>Direct assignments</h3><div className="assignment-list">{devices.map(d=><GrantChoice key={d.id} name={d.name+(d.revokedAt?' · Disabled':'')} grants={draft.deviceGrants} id={d.id} onChange={level=>update('deviceGrants',d.id,level)}/>)}</div>
     <h3>Group assignments</h3><div className="assignment-list">{data.groups.map(g=><GrantChoice key={g.id} name={g.name+' · Group'} grants={draft.groupGrants} id={g.id} onChange={level=>update('groupGrants',g.id,level)}/>)}</div>
     {!data.groups.length&&<p>No device groups yet.</p>}
     <p>Saving replaces this account’s direct and group assignments with the choices shown.</p>
     {review&&<div className="change-preview" aria-label="Device access review"><h3>Review access for {user.name}</h3><p>{draft.deviceGrants.length} direct assignments · {draft.groupGrants.length} group assignments</p><p>Changes affect future permission checks. An already open remote session may need to be closed separately.</p><Button onClick={()=>setReview(false)}>Edit assignments</Button><Button onClick={()=>void save('access')}>Confirm device access</Button></div>}
     {!review&&<Button onClick={()=>setReview(true)}>Review device access</Button>}
    </fieldset>
   </>}
   <h3>Effective access preview</h3><p className="muted">Saved roles and draft assignments only. Disabled computers, subscription limits, local consent and session controls can further restrict access.</p>
   <div className="table-wrap"><table className="fleet-table customer-table"><thead><tr><th>Computer</th><th>Access</th><th>Source</th></tr></thead><tbody>{preview.map(row=><tr key={row.device.id}><td data-label="Computer">{row.device.name}</td><td data-label="Access">{user.status==='disabled'?'Account disabled':row.level==='control'?'View and control':row.level==='view'?'View only':'No access'}</td><td data-label="Source">{user.role==='administrator'?'Administrator role':row.sources.join(', ')||'No assignment'}</td></tr>)}</tbody></table></div></>}
   {!user&&<Empty title="Choose an account">Review its assignments before making changes.</Empty>}
  </div></>}
 </section>;
}
function GrantChoice({name,id,grants,onChange}:{name:string;id:string;grants:AccessGrant[];onChange:(level:AccessLevel)=>void}){const grant=grants.find(p=>p.id===id);return <label>{name}<select aria-label={'Access for '+name} value={!grant?'none':grant.canControl?'control':'view'} onChange={e=>onChange(e.target.value as AccessLevel)}><option value="none">No assignment</option><option value="view">View only</option><option value="control">View and control</option></select></label>}
