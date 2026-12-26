import type {DashboardController} from '../types';
export type SecurityPolicy={sessionTimeoutMinutes:number;ipAllowlist:string};
export type LoginSession={id:string;name:string;email:string;browser:string;createdAt:number;lastSeenAt:number;expiresAt:number;current:boolean};
export type SecurityDirectory={workspaceId:string;currentIp:string;policy:SecurityPolicy;sessions:LoginSession[]};
function record(value:unknown):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid security response. Reload to try again.');return value as Record<string,unknown>}
function text(value:unknown):string{if(typeof value!=='string')throw Error('Invalid security information.');return value}
function time(value:unknown):number{if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0)throw Error('Invalid login timestamp.');return value}
export function parseSecurityDirectory(value:unknown,workspaceId?:string):SecurityDirectory{
 const raw=record(value),current=record(raw.current),settings=record(raw.settings);
 if(current.role!=='administrator')throw Error('Administrator access is required.');
 if(workspaceId&&current.workspaceId!==workspaceId)throw Error('The company context changed. Reload before editing security.');
 if(!Array.isArray(raw.sessions)||!Array.isArray(raw.technicians))throw Error('Incomplete login information.');
 const technicians=raw.technicians.map(record);
 const timeout=time(settings.sessionTimeoutMinutes);if(timeout<5||timeout>720)throw Error('Invalid session timeout.');
 return {workspaceId:text(current.workspaceId),currentIp:text(settings.currentIp),policy:{sessionTimeoutMinutes:timeout,ipAllowlist:text(settings.ipAllowlist)},sessions:raw.sessions.map(value=>{
  const session=record(value),tech=technicians.find(t=>t.user_id===session.user_id);if(typeof session.current!=='boolean')throw Error('Invalid current login flag.');
  return {id:text(session.id),name:tech?text(tech.name):'Company account',email:tech?text(tech.email):'',browser:session.user_agent==null?'Not reported':text(session.user_agent).slice(0,512),createdAt:time(session.created_at),lastSeenAt:time(session.last_seen_at),expiresAt:time(session.expires_at),current:session.current};
 })};
}
export async function loadSecurityDirectory(controller:DashboardController,signal?:AbortSignal,workspaceId?:string){return parseSecurityDirectory(await controller.request('/api/admin/security',{signal}),workspaceId)}
export async function saveSecurityPolicy(controller:DashboardController,policy:SecurityPolicy,expectedPolicy:SecurityPolicy){
 if(!Number.isInteger(policy.sessionTimeoutMinutes)||policy.sessionTimeoutMinutes<5||policy.sessionTimeoutMinutes>720)throw Error('Choose a whole number from 5 to 720 minutes.');
 if(typeof policy.ipAllowlist!=='string'||policy.ipAllowlist.length>4096)throw Error('Enter at most 50 IP addresses or IPv4 networks.');
 const response=record(await controller.request('/api/admin/security/settings',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({sessionTimeoutMinutes:policy.sessionTimeoutMinutes,ipAllowlist:policy.ipAllowlist,expectedPolicy:{sessionTimeoutMinutes:expectedPolicy.sessionTimeoutMinutes,ipAllowlist:expectedPolicy.ipAllowlist}})}));
 if(response.ok!==true)throw Error('The policy change was not confirmed. Reload before retrying.');
}
export async function revokeLogin(controller:DashboardController,id:string){
 if(!id)throw Error('Choose a login session.');const response=record(await controller.request('/api/admin/security/sessions/'+encodeURIComponent(id)+'/revoke',{method:'POST'}));
 if(response.ok!==true||typeof response.current!=='boolean')throw Error('The session change was not confirmed. Reload to check its status.');return response.current;
}
