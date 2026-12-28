import assert from 'node:assert/strict';
import {hashPassword} from '../worker/password-hash.js';
import {sqlite,env,request,owner,b} from './test-saas.mjs';
async function result(path,options={},status=200){const r=await request(path,options);assert.equal(r.status,status,await r.clone().text());return r.json();}
const device=await result('/api/admin/agents',{cookie:owner,method:'POST',body:{name:'Shared viewer fixture'}},201);
const root='/api/admin/devices/'+device.agentId;
await result('/api/agent/heartbeat?agentId='+device.agentId,{method:'POST',headers:{authorization:'Bearer '+device.config.secret},body:{hostname:'SHARED',platform:'Windows',agentVersion:'2.6.15',monitors:[{id:'display-0',name:'Primary',primary:true,width:1920,height:1080}]}});
await result(root+'/viewer-bootstrap',{cookie:owner});
sqlite.prepare('UPDATE realtime_streams SET agent_seen_at=? WHERE device_id=?').run(Date.now(),device.agentId);
env.REALTIME_SFU_APP_ID='fixture-only';env.REALTIME_SFU_BEARER_TOKEN='fixture-only';
// Three enabled accounts permit six viewer slots, rather than the former fixed four.
for(let i=0;i<2;i++)sqlite.prepare("INSERT INTO technicians(id,email,name,role,status,workspace_id,created_at) VALUES(?,?,?,'viewer','active','global',?)").run('shared-'+i,crypto.randomUUID()+'@example.test','Shared '+i,Date.now());
for(let i=0;i<6;i++)await result(root+'/realtime/start',{cookie:owner,method:'POST',body:{viewerId:'shared-viewer-'+i}},202);
await result(root+'/realtime/start',{cookie:owner,method:'POST',body:{viewerId:'shared-over-limit'}},409);
await result(root+'/realtime/start',{cookie:owner,method:'POST',body:{viewerId:'shared-viewer-0'}},202);
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM realtime_viewer_leases WHERE device_id=?').get(device.agentId).n,6);
await result(root+'/realtime/start',{cookie:b.cookie,method:'POST',body:{viewerId:'cross-company',viewOnly:true}},404);
// Exercise the actual receiver limits too, including a sixth transport allocation.
sqlite.prepare("UPDATE realtime_streams SET publisher_session_id='fixture-publisher',publisher_connected_at=?,quality_profile='balanced' WHERE device_id=?").run(Date.now(),device.agentId);
const originalFetch=globalThis.fetch;let sessionCount=0;
globalThis.fetch=async(url,options)=>{
 assert.ok(String(url).startsWith('https://rtc.live.cloudflare.com/'),'Only the test SFU may be called');
 if(String(url).endsWith('/sessions/new'))return Response.json({sessionId:'shared-sfu-'+(++sessionCount)});
 if(String(url).endsWith('/datachannels/establish'))return Response.json({dataChannel:{id:7},sessionDescription:{type:'offer',sdp:'transport-fixture'}});
 if(String(url).endsWith('/tracks/new'))return Response.json({tracks:[{mid:'0'}],sessionDescription:{type:'offer',sdp:'video-fixture'}});
 return Response.json({});
};
try{
 for(let i=0;i<5;i++)await result(root+'/realtime/subscribe',{cookie:owner,method:'POST',body:{viewerId:'shared-viewer-'+i}});
 await result(root+'/realtime/subscribe',{cookie:owner,method:'POST',body:{viewerId:'shared-viewer-5',prepareOnly:true,transport:true}});
 assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM realtime_tracks WHERE device_id=? AND role='viewer' AND close_pending=0").get(device.agentId).n,6);
}finally{globalThis.fetch=originalFetch;}
const password=crypto.randomUUID();
const {email}=sqlite.prepare("SELECT email FROM technicians WHERE platform_admin=1 AND workspace_id='global'").get();
sqlite.prepare("UPDATE technicians SET password_hash=? WHERE email=?").run(await hashPassword(password),email);
const login=await request('/api/auth/login',{method:'POST',body:{email,password}});
assert.equal(login.status,200);const second=login.headers.get('set-cookie').split(';')[0];
let lease=await result(root+'/control/acquire',{cookie:second,method:'POST',body:{force:false}});assert.equal(lease.isController,false);
const previous=sqlite.prepare('SELECT session_id FROM device_control_leases WHERE device_id=?').get(device.agentId).session_id;
await result(root+'/control/release',{cookie:second,method:'POST'});
assert.equal(sqlite.prepare('SELECT session_id FROM device_control_leases WHERE device_id=?').get(device.agentId).session_id,previous,'A viewing technician cannot release another session’s control');
await result(root+'/control/release',{cookie:owner,method:'POST'});
assert.equal(sqlite.prepare('SELECT * FROM device_control_leases WHERE device_id=?').get(device.agentId),undefined);
for(const type of ['privacy-screen','local-input']){
 const command=sqlite.prepare("SELECT payload_json FROM commands WHERE device_id=? AND type=? AND status='pending' ORDER BY created_at DESC LIMIT 1").get(device.agentId,type);
 assert.equal(JSON.parse(command.payload_json).enabled,false,'Releasing control restores local access');
}
lease=await result(root+'/control/acquire',{cookie:second,method:'POST',body:{force:false}});assert.equal(lease.isController,true);
// A plan downgrade must apply to both explicit acquisition and Connect’s internal acquisition.
const plan=sqlite.prepare("SELECT p.* FROM subscription_plans p JOIN workspace_subscriptions s ON s.plan_id=p.id WHERE s.workspace_id='global'").get();
sqlite.prepare('UPDATE subscription_plans SET features_json=? WHERE id=?').run(JSON.stringify({...JSON.parse(plan.features_json),remoteControl:false}),plan.id);
sqlite.prepare("DELETE FROM realtime_viewer_leases WHERE id='shared-viewer-5'").run();
const deniedControl=await result(root+'/realtime/start',{cookie:second,method:'POST',body:{viewerId:'restricted-start'}} ,202);
assert.equal(deniedControl.control.isController,false,'A stale control lease cannot be advertised as usable after a plan downgrade');
await result(root+'/control/release',{cookie:second,method:'POST'});
await result(root+'/control/acquire',{cookie:owner,method:'POST',body:{}},403);
await result(root+'/realtime/start',{cookie:owner,method:'POST',body:{viewerId:'shared-viewer-0'}},202);
assert.equal(sqlite.prepare('SELECT * FROM device_control_leases WHERE device_id=?').get(device.agentId),undefined,'Connect cannot bypass a remote-control feature restriction');
sqlite.prepare('UPDATE subscription_plans SET features_json=? WHERE id=?').run(plan.features_json,plan.id);
// Interleave a same-session replacement just before the old window releases control.
sqlite.prepare('DELETE FROM realtime_viewer_leases WHERE device_id=?').run(device.agentId);
await result(root+'/realtime/start',{cookie:owner,method:'POST',body:{viewerId:'race-window-old'}},202);
const replacement=sqlite.prepare("SELECT * FROM realtime_viewer_leases WHERE id='race-window-old'").get();
const prepare=env.DB.prepare;
let inserted=false;
try{
 env.DB.prepare=sql=>{
   if(!inserted&&sql.includes('DELETE FROM device_control_leases')&&sql.includes('last_seen_at<=')){
     sqlite.prepare(`INSERT INTO realtime_viewer_leases(id,device_id,owner_user_id,security_session_id,generation,expires_at,updated_at)
       VALUES('race-window-new',?,?,?,?,?,?)`).run(device.agentId,replacement.owner_user_id,replacement.security_session_id,
       replacement.generation,Date.now()+30000,Date.now());
     inserted=true;
   }
   return prepare(sql);
 };
 await result(root+'/realtime/stop',{cookie:owner,method:'POST',body:{viewerId:'race-window-old'}});
}finally{env.DB.prepare=prepare}
assert.ok(inserted);
assert.equal(sqlite.prepare('SELECT session_id FROM device_control_leases WHERE device_id=?').get(device.agentId).session_id,
 replacement.security_session_id,'A late viewer close released control held by the replacement viewer');
console.log('Shared viewing API passed: account-based limits, lease renewal at capacity, company isolation, exclusive control, safe release and immediate plan restrictions.');
