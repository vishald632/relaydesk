import assert from 'node:assert/strict';
import {sqlite,env,request,a,b,alphaDevice,bravoDevice} from './test-saas.mjs';
const deviceId=alphaDevice.agentId;
const actor=sqlite.prepare("SELECT id,COALESCE(user_id,'hardening-user') user_id FROM technicians WHERE workspace_id=? AND role!='administrator' LIMIT 1").get(a.workspaceId);
assert.ok(actor);
sqlite.prepare("UPDATE technicians SET user_id=?,role='technician',status='active' WHERE id=?").run(actor.user_id,actor.id);
sqlite.prepare("UPDATE workspaces SET status='active' WHERE id=?").run(a.workspaceId);
sqlite.prepare("UPDATE workspace_subscriptions SET status='active',expires_at=? WHERE workspace_id=?").run(Date.now()+3600000,a.workspaceId);
sqlite.prepare("UPDATE subscription_plans SET features_json='{}' WHERE id='mini'").run();
sqlite.prepare("UPDATE devices SET revoked_at=NULL,last_seen_at=? WHERE id=?").run(Date.now(),deviceId);
sqlite.prepare('DELETE FROM commands WHERE device_id=?').run(deviceId);
sqlite.prepare('DELETE FROM group_permissions WHERE technician_id=?').run(actor.id);
function grant(){sqlite.prepare('INSERT OR REPLACE INTO device_permissions(technician_id,device_id,can_view,can_control) VALUES(?,?,1,1)').run(actor.id,deviceId);}
let sequence=0;
function queue(type='file-download',payload={transferId:'fixture-transfer'},user=actor.user_id,status='pending') {
 const id='hardening-command-'+(++sequence);
 sqlite.prepare('INSERT INTO commands(id,device_id,actor_user_id,type,payload_json,status,created_at,delivered_at,attempts) VALUES(?,?,?,?,?,?,?,?,0)').run(id,deviceId,user,type,JSON.stringify(payload),status,Date.now(),Date.now()-31000);
 return id;
}
async function poll(){const response=await request('/api/agent/commands?agentId='+deviceId,{headers:{authorization:'Bearer '+alphaDevice.config.secret}});assert.equal(response.status,200,await response.clone().text());return (await response.json()).commands;}
async function rejected(id){assert.ok(!(await poll()).some(c=>c.id===id));assert.equal(sqlite.prepare('SELECT status FROM commands WHERE id=?').get(id).status,'expired');}
grant();let id=queue();assert.ok((await poll()).some(c=>c.id===id),'Active technician with control grant rejected');
sqlite.prepare("UPDATE technicians SET status='disabled' WHERE id=?").run(actor.id);await rejected(queue());
sqlite.prepare("UPDATE technicians SET status='active' WHERE id=?").run(actor.id);
sqlite.prepare('DELETE FROM device_permissions WHERE technician_id=?').run(actor.id);await rejected(queue());
grant();sqlite.prepare("UPDATE technicians SET role='viewer' WHERE id=?").run(actor.id);await rejected(queue());
sqlite.prepare("UPDATE technicians SET role='technician' WHERE id=?").run(actor.id);
await rejected(queue('operation-run',{operationId:'none',operationType:'processes'}));
const foreign=sqlite.prepare('SELECT user_id FROM technicians WHERE id=?').get(b.administratorId);await rejected(queue('file-download',{},foreign.user_id));
await rejected(queue('file-download',{},'missing-actor'));
await rejected(queue('input',{action:'key',key:'A'}));
sqlite.prepare('INSERT OR REPLACE INTO device_control_leases(device_id,session_id,technician_id,technician_name,acquired_at,last_seen_at,expires_at) VALUES(?,?,?,?,?,?,?)').run(deviceId,'hardening-session',actor.id,'Test technician',Date.now(),Date.now(),Date.now()+60000);
id=queue('input',{action:'key',key:'A'});assert.ok((await poll()).some(c=>c.id===id),'Current controller input rejected');
sqlite.prepare('UPDATE device_control_leases SET expires_at=1 WHERE device_id=?').run(deviceId);await rejected(queue('input',{action:'key',key:'A'}));

id=queue('file-download',{},actor.user_id,'delivered');sqlite.prepare("UPDATE technicians SET status='disabled' WHERE id=?").run(actor.id);await rejected(id);
sqlite.prepare("UPDATE workspace_subscriptions SET status='active',expires_at=1 WHERE workspace_id=?").run(a.workspaceId);
for(const [type,payload] of [['privacy-screen',{enabled:false}],['local-input',{enabled:false}],['stream-config',{active:false}]]) {id=queue(type,payload,'system');assert.ok((await poll()).some(c=>c.id===id),'Safety release blocked');}
console.log('Queued command authorization passed: disable, role/grant removal, cross-company/missing actor, lease loss, retries and safety releases.');
// Exercise authenticated heartbeat normalization and rollback reconciliation.
sqlite.prepare('DELETE FROM agent_update_attempts WHERE device_id=?').run(deviceId);
const attempt='hardening-update';
sqlite.prepare("INSERT INTO agent_update_attempts(id,device_id,target_version,status,offered_at) VALUES(?,?,?,'installing',?)").run(attempt,deviceId,'9.0.0',Date.now());
async function heartbeat(update,version='2.6.15') {const response=await request('/api/agent/heartbeat?agentId='+deviceId,{method:'POST',headers:{authorization:'Bearer '+alphaDevice.config.secret},body:{agentVersion:version,hostname:'TEST',platform:'windows',diagnostics:{update}}});assert.equal(response.status,200,await response.clone().text());}
await heartbeat({state:'rolled_back',message:'Old attempt',attemptId:'old-attempt'});
assert.equal(sqlite.prepare('SELECT status FROM agent_update_attempts WHERE id=?').get(attempt).status,'installing');
await heartbeat({state:'rolled_back',message:'Rollback confirmed',attemptId:attempt,version:'2.6.15'});
assert.equal(sqlite.prepare('SELECT status FROM agent_update_attempts WHERE id=?').get(attempt).status,'rolled_back');
assert.equal(sqlite.prepare('SELECT message FROM agent_update_attempts WHERE id=?').get(attempt).message,'Rollback confirmed');
const diagnostics=JSON.parse(sqlite.prepare('SELECT diagnostics_json FROM devices WHERE id=?').get(deviceId).diagnostics_json);
assert.equal(diagnostics.update.state,'rolled_back');assert.equal(diagnostics.update.attemptId,attempt);
sqlite.prepare("UPDATE agent_update_attempts SET status='completed' WHERE id=?").run(attempt);
await heartbeat({status:'failed',error:'Legacy status failure',attemptId:attempt},'9.0.0');
assert.equal(sqlite.prepare('SELECT status FROM agent_update_attempts WHERE id=?').get(attempt).status,'failed');
console.log('Update heartbeat tests passed: normalized native/legacy fields, attempt binding and rollback after initial completion.');

// Stream through actual authenticated handlers, with no declared length.
const worker=(await import('../dist/server/index.js')).default;
for(const [path,size,contentType] of [['heartbeat',64*1024,'application/json'],['frame',4*1024*1024,'image/jpeg']]) {
 let cancelled=false,pulls=0;
 const body=new ReadableStream({pull(controller){pulls++;controller.enqueue(new Uint8Array(size));},cancel(){cancelled=true;}},{highWaterMark:0});
 const response=await worker.fetch(new Request('https://support.example.test/api/agent/'+path+'?agentId='+deviceId,{method:'POST',headers:{authorization:'Bearer '+alphaDevice.config.secret,'content-type':contentType},body,duplex:'half'}),env);
 assert.equal(response.status,413,await response.clone().text());assert.ok(cancelled);assert.equal(pulls,2);
}
console.log('Authenticated JSON and JPEG handlers reject and cancel oversized chunked uploads.');

// Simulate a Windows PC and its service through the actual Worker API. No
// Windows calls, policy changes or real remote commands occur in this fixture.
{
 const id=bravoDevice.agentId,root='/api/admin/devices/'+id;
 const service=(action,data)=>request('/api/agent/'+action+'?agentId='+id,{headers:{authorization:'Bearer '+bravoDevice.config.secret},...(data?{method:'POST',body:data}:{})});
 const admin=(path,body)=>request(root+path,{cookie:b.cookie,...(body?{method:'POST',body}:{})});
 const send=()=>admin('/commands',{type:'secure-attention',payload:{}});
 const report=async allowed=>{
   const commands=['input',...(allowed?['secure-attention']:[])];
   const response=await service('heartbeat',{platform:'Windows',agentVersion:'2.6.23',hostname:'TESTPC',diagnostics:{capabilities:{commands,privilegedReady:true,serviceReady:true}}});
   assert.equal(response.status,200);
   const viewer=await (await admin('/viewer-bootstrap')).json();
   assert.deepEqual(viewer.device.capabilities.commands,commands);
 };
 await report(false);
 assert.equal((await admin('/control/acquire',{})).status,200);
 assert.equal((await send()).status,409);
 await report(true);
 const r=await send();assert.equal(r.status,202,await r.clone().text());
 const {commandId}=await r.json();
 assert.ok((await (await service('commands')).json()).commands.some(c=>c.id===commandId&&c.type==='secure-attention'));
 const authorized=await service('service/authorize',{commandId});
 assert.equal(authorized.status,200,await authorized.clone().text());
 assert.equal((await service('results',{commandId,status:'completed',message:'Requested'})).status,200);
 const status=await (await request('/api/admin/commands/'+commandId,{cookie:b.cookie})).json();
 assert.equal(status.status,'completed');assert.equal(status.deviceId,id);assert.equal(status.type,'secure-attention');
 const again=await (await send()).json();
 assert.equal((await admin('/control/release',{})).status,200);
 assert.equal((await service('service/authorize',{commandId:again.commandId})).status,409);
 assert.equal((await send()).status,409);
}
console.log('Secure attention passed from heartbeat to authorized Windows service request, status and lease release.');
