import type {DashboardController,Device} from '../types';
import {parseUserDirectory} from './api';
export type AccessLevel='none'|'view'|'control';
export type AccessGrant={id:string;canControl:boolean};
export type AccessDraft={technicianId:string;deviceGrants:AccessGrant[];groupGrants:AccessGrant[]};
export type DeviceGroup={id:string;name:string;deviceIds:string[]};
export function parseAccessDirectory(raw:unknown,workspaceId?:string){
 const users=parseUserDirectory(raw,workspaceId);
 const groups=(raw as {groups:unknown[]}).groups.map(value=>{
  const group=value as Record<string,unknown>;
  if(!Array.isArray(group.deviceIds)||!group.deviceIds.every(id=>typeof id==='string'))throw Error('Invalid device group membership.');
  return {id:group.id as string,name:group.name as string,deviceIds:group.deviceIds as string[]};
 });return {...users,groups};
}
export async function loadAccessDirectory(controller:DashboardController,signal?:AbortSignal,workspaceId?:string){return parseAccessDirectory(await controller.request('/api/admin/security',{signal}),workspaceId)}
export function accessDraft(data:ReturnType<typeof parseAccessDirectory>,technicianId:string):AccessDraft{return {technicianId,deviceGrants:data.devicePermissions.filter(p=>p.technicianId===technicianId).map(p=>({id:p.deviceId,canControl:p.canControl})),groupGrants:data.groupPermissions.filter(p=>p.technicianId===technicianId).map(p=>({id:p.groupId,canControl:p.canControl}))}}
export function setGrant(grants:AccessGrant[],id:string,level:AccessLevel):AccessGrant[]{return [...grants.filter(p=>p.id!==id),...(level==='none'?[]:[{id,canControl:level==='control'}])]}
export function effectiveAccess(draft:AccessDraft,groups:DeviceGroup[],devices:Device[],role:string){return devices.map(device=>{
 const direct=draft.deviceGrants.find(p=>p.id===device.id),inherited=draft.groupGrants.filter(p=>groups.find(g=>g.id===p.id)?.deviceIds.includes(device.id));
 const sources=[...(direct?['Direct assignment']:[]),...inherited.map(p=>groups.find(g=>g.id===p.id)!.name)];
 const level:AccessLevel=role==='administrator'?'control':!sources.length?'none':role==='viewer'?'view':direct?.canControl||inherited.some(p=>p.canControl)?'control':'view';return {device,sources,level};
 })}
function validGrants(grants:AccessGrant[]){if(!Array.isArray(grants)||grants.some(p=>!p||typeof p.id!=='string'||!p.id||typeof p.canControl!=='boolean')||new Set(grants.map(p=>p.id)).size!==grants.length)throw Error('Invalid device assignments.');return grants.map(p=>({id:p.id,canControl:p.canControl}))}
export async function saveAccess(controller:DashboardController,draft:AccessDraft){if(!draft.technicianId)throw Error('Choose an account.');const result=await controller.request('/api/admin/security/permissions',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({technicianId:draft.technicianId,deviceGrants:validGrants(draft.deviceGrants),groupGrants:validGrants(draft.groupGrants)})}) as {ok?:boolean};if(result?.ok!==true)throw Error('Assignments were not confirmed. Refresh before retrying.')}
export async function saveGroup(controller:DashboardController,draft:{id?:string;name:string;deviceIds:string[]}){if(!draft.name.trim()||draft.name.trim().length>100)throw Error('Enter a group name up to 100 characters.');const result=await controller.request('/api/admin/security/groups',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...(draft.id?{id:draft.id}:{}),name:draft.name.trim(),deviceIds:[...new Set(draft.deviceIds)]})}) as {ok?:boolean};if(result?.ok!==true)throw Error('The group change was not confirmed. Refresh before retrying.')}
