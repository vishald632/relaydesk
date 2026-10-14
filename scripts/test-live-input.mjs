import assert from 'node:assert/strict';
import vm from 'node:vm';
import {sqlite,env,request,owner,b,bravoDevice} from './test-saas.mjs';
import {liveInputAuthority,normalizeLiveInput} from '../worker/live-input.js';
import {LiveInputHub} from '../worker/input-hub.js';
import {liveInputClientScript} from '../worker/live-input-client.js';
const deviceId=bravoDevice.agentId;
sqlite.prepare("INSERT INTO technicians(id,user_id,email,name,role,status,created_at,workspace_id) VALUES('live-backup','live-backup-user','live-backup@example.test','Backup','administrator','active',?,?)").run(Date.now(),b.workspaceId);
const security=await (await request('/api/admin/security',{cookie:b.cookie})).json();
const principal={role:'input-viewer',id:'viewer-channel',deviceId,workspaceId:b.workspaceId,technicianId:b.administratorId,sessionId:security.current.sessionId,userId:security.current.userId,sequence:0,rateAt:Date.now(),rateCount:0};
await request(`/api/admin/devices/${deviceId}/control/acquire`,{cookie:b.cookie,method:'POST',body:{}});
await liveInputAuthority(env,principal);
function socket(identity){return {identity,sent:[],closed:false,deserializeAttachment(){return this.identity;},serializeAttachment(v){this.identity={...v};},send(v){this.sent.push(JSON.parse(v));},close(){this.closed=true;}};}
const hash=sqlite.prepare('SELECT secret_hash FROM devices WHERE id=?').get(deviceId).secret_hash;
const agent=socket({role:'input-agent',id:'agent-channel',deviceId,workspaceId:b.workspaceId,secretHash:hash});
const viewer=socket({...principal});const hub=new LiveInputHub({getWebSockets:()=>[agent,viewer]},env);
const key=(pressed)=>({action:'key-state',key:'A',pressed});
const batch={type:'input.batch',sequence:1,events:[key(true),key(false)]};
const before=sqlite.prepare('SELECT COUNT(*) AS n FROM commands').get().n;
await hub.message(viewer,JSON.stringify(batch));
assert.deepEqual(agent.sent.at(-1).events,[key(true),key(false)]);
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM commands').get().n,before,'Live input entered the durable command queue');
assert.equal(viewer.sent.at(-1).type,'input.accepted');
await hub.message(agent,JSON.stringify({type:'input.result',channelId:principal.id,sequence:1,ok:true,executionMs:1}));
assert.equal(viewer.sent.at(-1).type,'input.result');
const audit=sqlite.prepare("SELECT detail_json FROM audit_events WHERE action='live_input.activity' ORDER BY created_at DESC LIMIT 1").get();assert.deepEqual(JSON.parse(audit.detail_json),{eventCount:2});
await hub.message(viewer,JSON.stringify(batch));assert.equal(viewer.closed,true,'Duplicate sequence accepted');
for(const mutation of [
 ()=>sqlite.prepare("UPDATE workspace_subscriptions SET expires_at=0 WHERE workspace_id=?").run(b.workspaceId),
 ()=>sqlite.prepare("UPDATE subscription_plans SET features_json=? WHERE id='mini'").run(JSON.stringify({remoteControl:false})),
 ()=>sqlite.prepare("UPDATE device_control_leases SET session_id='other-controller' WHERE device_id=?").run(deviceId),
 ()=>sqlite.prepare("UPDATE technicians SET status='disabled' WHERE id=?").run(b.administratorId),
 ()=>sqlite.prepare("UPDATE security_sessions SET revoked_at=1 WHERE id=?").run(principal.sessionId),
]){
 // Last-admin DB guard is deliberately kept; use role downgrade instead for the technician case.
 const original={expiry:sqlite.prepare('SELECT expires_at FROM workspace_subscriptions WHERE workspace_id=?').get(b.workspaceId).expires_at,features:sqlite.prepare("SELECT features_json FROM subscription_plans WHERE id='mini'").get().features_json};
 try{mutation();}catch(error){assert.match(error.message,/LAST_ADMIN/);sqlite.prepare("UPDATE technicians SET role='viewer' WHERE id=?").run(b.administratorId);}
 await assert.rejects(liveInputAuthority(env,principal));
 sqlite.prepare('UPDATE workspace_subscriptions SET expires_at=? WHERE workspace_id=?').run(original.expiry,b.workspaceId);
 sqlite.prepare("UPDATE subscription_plans SET features_json=? WHERE id='mini'").run(original.features);
 sqlite.prepare('UPDATE device_control_leases SET session_id=? WHERE device_id=?').run(principal.sessionId,deviceId);
 sqlite.prepare("UPDATE technicians SET role='administrator',status='active' WHERE id=?").run(b.administratorId);
 sqlite.prepare('UPDATE security_sessions SET revoked_at=NULL WHERE id=?').run(principal.sessionId);
}
await assert.rejects(liveInputAuthority(env,{...principal,workspaceId:'global'}));
for(const invalid of [{action:'move',button:'left',x:Infinity,y:0},{action:'key-state',key:'A',pressed:'false'},{action:'shell',text:'no'},{action:'type',text:'x'.repeat(2001)}])assert.throws(()=>normalizeLiveInput(invalid));
const launch=await (await request(`/api/admin/devices/${deviceId}/native-launch`,{cookie:b.cookie,method:'POST',body:{viewOnly:false}})).json();
assert.ok(launch.uri);
const redemption=await (await request('/api/native/launch/redeem',{method:'POST',body:{ticket:new URL(launch.uri).searchParams.get('ticket')}})).json();
const native=sqlite.prepare('SELECT * FROM native_launch_sessions WHERE device_id=? AND redeemed_at IS NOT NULL ORDER BY created_at DESC LIMIT 1').get(deviceId);
const nativeIdentity={...principal,nativeLaunchId:native.id,sessionId:'native:'+native.id};
const acquired=await request(`/api/admin/devices/${deviceId}/control/acquire`,{method:'POST',headers:{authorization:'RelayDesk-Launch '+redemption.sessionToken},body:{force:true}});assert.equal(acquired.status,200);
await liveInputAuthority(env,nativeIdentity);
sqlite.prepare('UPDATE native_launch_sessions SET view_only=1 WHERE id=?').run(native.id);await assert.rejects(liveInputAuthority(env,nativeIdentity));sqlite.prepare('UPDATE native_launch_sessions SET view_only=0 WHERE id=?').run(native.id);
sqlite.prepare('UPDATE security_sessions SET revoked_at=1 WHERE id=?').run(native.parent_session_id);await assert.rejects(liveInputAuthority(env,nativeIdentity));sqlite.prepare('UPDATE security_sessions SET revoked_at=NULL WHERE id=?').run(native.parent_session_id);
sqlite.prepare("UPDATE subscription_plans SET features_json=? WHERE id='mini'").run(JSON.stringify({nativeViewer:false}));await assert.rejects(liveInputAuthority(env,nativeIdentity));
sqlite.prepare("UPDATE subscription_plans SET features_json='{}' WHERE id='mini'").run();

// Browser protocol ordering/backpressure with a deterministic clock and fake socket.
let clock=0;const sockets=[];class WS{constructor(){this.readyState=1;this.bufferedAmount=0;this.sent=[];sockets.push(this);}send(v){this.sent.push(JSON.parse(v));}close(){this.readyState=3;}}
const ctx=vm.createContext({WebSocket:WS,URL,location:{href:'https://example.test/admin'},state:{selected:{agentVersion:'2.6.12'}},document:{getElementById:()=>null},performance:{now:()=>clock},setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,clearInterval(){},window:{},Error});
vm.runInContext(liveInputClientScript.slice(0,liveInputClientScript.indexOf('  const liveInput='))+';globalThis.Pump=LiveInputPump;',ctx);
let faults=0;const pump=new ctx.Pump({fallback:()=>{throw Error('Unexpected HTTP fallback')},failed:()=>faults++});pump.start(deviceId);
sockets[0].onmessage({data:JSON.stringify({type:'input.ready'})});
await pump.send(key(true));await pump.send(key(false));pump.flush();assert.deepEqual(JSON.parse(JSON.stringify(sockets[0].sent[0].events)),[key(true),key(false)]);
for(let i=0;i<100;i++)await pump.send({action:'move',button:'left',x:i/100,y:0});assert.equal(pump.queue.length,1);
sockets[0].onmessage({data:JSON.stringify({type:'input.accepted',sequence:1})});assert.equal(sockets[0].sent[1].events[0].x,.99);
clock=10;sockets[0].onmessage({data:JSON.stringify({type:'input.result',sequence:1,ok:true,executionMs:1})});assert.equal(ctx.window.relaydeskInputStats.medianMs,10);
sockets[0].onclose();assert.equal(faults,1);await assert.rejects(pump.send(key(true)));assert.equal(pump.queue.length,0);
console.log('Live input passed: no command writes, ordered events, acknowledgements, count-only audit, replay denial, current permission/revocation/takeover checks, pointer coalescing, metrics and no fallback after disconnect.');
