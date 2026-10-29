import type {DashboardController} from '../types';
import type {UserRole,UserStatus,UserDirectory,ManualUserDraft} from './types';
function object(value:unknown):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid company user response. Refresh to try again.');return value as Record<string,unknown>}
function string(value:unknown):string{if(typeof value!=='string')throw Error('Invalid company user information.');return value}
function number(value:unknown):number{if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0)throw Error('Invalid company user timestamp or count.');return value}
function boolean(value:unknown):boolean{if(typeof value!=='boolean')throw Error('Invalid company user security flag.');return value}
function grant(value:unknown):boolean{if(value===true||value===1)return true;if(value===false||value===0)return false;throw Error('Invalid device permission.')}
function array(value:unknown):Array<Record<string,unknown>>{if(!Array.isArray(value))throw Error('Incomplete company user response.');return value.map(object)}
function role(value:unknown):UserRole{if(typeof value!=='string'||!['administrator','technician','viewer'].includes(value))throw Error('Unsupported company role.');return value as UserRole}
function status(value:unknown):UserStatus{if(value!=='active'&&value!=='disabled')throw Error('Unsupported account status.');return value}
export function parseUserDirectory(value:unknown,workspaceId?:string):UserDirectory{
 const raw=object(value),current=object(raw.current),policy=object(raw.settings);
 if(current.role!=='administrator')throw Error('Administrator access is required to manage company users.');
 if(workspaceId&&current.workspaceId!==workspaceId)throw Error('The company context changed. Refresh before managing users.');
 return {current:{technicianId:string(current.technicianId),workspaceId:string(current.workspaceId),email:string(current.email),role:role(current.role),twoFactorEnabled:boolean(current.twoFactorEnabled)},
 users:array(raw.technicians).map(user=>({id:string(user.id),name:string(user.name),email:string(user.email),role:role(user.role),status:status(user.status),totpEnabled:boolean(user.totpEnabled),createdAt:number(user.created_at),lastLoginAt:user.last_login_at==null?null:number(user.last_login_at)})),
 groups:array(raw.groups).map(group=>({id:string(group.id),name:string(group.name)})),
 devicePermissions:array(raw.devicePermissions).map(p=>({technicianId:string(p.technician_id),deviceId:string(p.device_id),canControl:grant(p.can_control)})),groupPermissions:array(raw.groupPermissions).map(p=>({technicianId:string(p.technician_id),groupId:string(p.group_id),canControl:grant(p.can_control)})),
 policy:{sessionTimeoutMinutes:number(policy.sessionTimeoutMinutes),ipAllowlist:string(policy.ipAllowlist)},activeLogins:array(raw.sessions).length};
}
export async function loadUserDirectory(controller:DashboardController,signal?:AbortSignal,workspaceId?:string){return parseUserDirectory(await controller.request('/api/admin/security',{signal}),workspaceId)}
export async function saveManualUser(controller:DashboardController,draft:ManualUserDraft){
 const name=draft.name.trim(),email=draft.email.trim();role(draft.role);
 if(!name||name.length>100||email.length>200||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw Error('Enter a valid name and email address.');
 const result=object(await controller.request('/api/admin/security/technicians',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name,email,role:draft.role})}));
 if(result.ok!==true)throw Error('The account change was not confirmed. Refresh before retrying.');return string(result.technicianId);
}
export async function changeUserStatus(controller:DashboardController,user:{id:string;role:UserRole;status:UserStatus},currentId:string,nextStatus:UserStatus){
 if(user.id===currentId)throw Error('Use another administrator to change your own access.');role(user.role);status(user.status);status(nextStatus);
 const result=object(await controller.request('/api/admin/security/technicians/'+encodeURIComponent(user.id),{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({status:nextStatus,expectedRole:user.role,expectedStatus:user.status})}));
 if(result.ok!==true)throw Error('The account status change was not confirmed. Refresh before retrying.');
}
