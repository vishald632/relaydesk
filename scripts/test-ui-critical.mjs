import assert from 'node:assert/strict';
import {sqlite,request,owner,a,b,bravoDevice} from './test-saas.mjs';
async function result(path,options={},expected=200){const response=await request(path,options);assert.equal(response.status,expected,await response.clone().text());return response.json();}
const plan=(await result('/api/admin/subscription',{cookie:owner})).plans.find(p=>p.id==='mini');
assert.ok(Number.isSafeInteger(plan.updatedAt));
const {id,updatedAt,...values}=plan;
await result(`/api/admin/saas/plans/${id}`,{cookie:owner,method:'PUT',body:{...values,name:'Mini edited',expectedUpdatedAt:updatedAt}});
await result(`/api/admin/saas/plans/${id}`,{cookie:owner,method:'PUT',body:{...values,name:'Stale overwrite',expectedUpdatedAt:updatedAt}},409);
await result(`/api/admin/saas/plans/${id}`,{cookie:owner,method:'PUT',body:{...values,name:'Duplicate create',createOnly:true}},409);
assert.equal(sqlite.prepare('SELECT name FROM subscription_plans WHERE id=?').get(id).name,'Mini edited');
const company=(await result('/api/admin/saas/workspaces',{cookie:owner})).workspaces.find(c=>c.id===b.workspaceId);
const expired=Date.now()-10000;
await result(`/api/admin/saas/subscriptions/${b.workspaceId}`,{cookie:owner,method:'PATCH',body:{planId:'mini',status:'active',workspaceStatus:'suspended',expiresAt:expired,revision:company.subscription.revision,reason:'Suspend already expired access'}});
assert.equal((await result('/api/admin/subscription',{cookie:b.cookie})).subscription.active,false);
const revision=company.subscription.revision+1;
await result(`/api/admin/saas/subscriptions/${b.workspaceId}`,{cookie:owner,method:'PATCH',body:{planId:'mini',status:'active',workspaceStatus:'active',expiresAt:expired,revision,reason:'Cannot resume expired access'}},400);
for(const type of ['privacy-screen','local-input']){
 await result(`/api/admin/devices/${bravoDevice.agentId}/commands`,{cookie:b.cookie,method:'POST',headers:{'x-relaydesk-view-only':'1'},body:{type,payload:{enabled:false}}},202);
 await result(`/api/admin/devices/${bravoDevice.agentId}/commands`,{cookie:b.cookie,method:'POST',headers:{'x-relaydesk-view-only':'1'},body:{type,payload:{enabled:true}}},403);
}
// A view-only technician may restore safety controls only on a granted device.
const employee=sqlite.prepare("SELECT * FROM technicians WHERE email='alpha-employee@example.test'").get();
sqlite.prepare('UPDATE technicians SET user_id=?,password_hash=(SELECT password_hash FROM technicians WHERE id=?) WHERE id=?').run('ui-viewer-user',b.administratorId,employee.id);employee.user_id='ui-viewer-user';
const token='ui-viewer-token',hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('hex');
sqlite.prepare('INSERT INTO security_sessions(id,user_id,token_hash,created_at,last_seen_at,expires_at,ip_hash) VALUES(?,?,?,?,?,?,?)').run('ui-session',employee.user_id,hash,Date.now(),Date.now(),Date.now()+3600000,sqlite.prepare('SELECT ip_hash FROM security_sessions LIMIT 1').get().ip_hash);
sqlite.prepare("UPDATE security_sessions SET auth_method='password' WHERE id='ui-session'").run();
sqlite.prepare("UPDATE technicians SET role='viewer' WHERE id=?").run(employee.id);
const cookie='rd_session='+token;
const overview=await result('/api/admin/overview',{cookie});assert.equal(overview.devices[0].permissions.canControl,false);
await result(`/api/admin/devices/${overview.devices[0].id}/commands`,{cookie,method:'POST',headers:{'x-relaydesk-view-only':'1'},body:{type:'local-input',payload:{enabled:false}}},202);
await result(`/api/admin/devices/${bravoDevice.agentId}/commands`,{cookie,method:'POST',headers:{'x-relaydesk-view-only':'1'},body:{type:'local-input',payload:{enabled:false}}},404);
sqlite.prepare("UPDATE technicians SET role='technician' WHERE id=?").run(employee.id);
assert.equal((await result('/api/admin/overview',{cookie})).devices[0].permissions.canControl,true);
sqlite.prepare('UPDATE device_permissions SET can_control=0 WHERE technician_id=?').run(employee.id);
assert.equal((await result('/api/admin/overview',{cookie})).devices[0].permissions.canControl,false);
const {permissionReason}=await import("../dist/dashboard-tests/fixture.js");
const access={active:true,role:'administrator',features:{remoteView:true,remoteControl:true}};
assert.equal(permissionReason(access,'remoteControl',{control:true,device:{online:true,permissions:{canControl:false}}}),'Your device permission allows viewing only. Use View only.');
assert.match(permissionReason({...access,active:false},'remoteView'),/paused/);
assert.match(permissionReason({...access,role:'viewer'},'remoteControl',{control:true}),/viewing only/);
console.log('Critical UI integration passed: optimistic plan edits, duplicate-plan protection, expired suspension/resume, view-only safety release, company scope and effective device grants.');
