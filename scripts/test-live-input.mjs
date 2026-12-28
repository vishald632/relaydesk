import assert from 'node:assert/strict';
import vm from 'node:vm';
import {sqlite,env,request,owner,b,bravoDevice} from './test-saas.mjs';
import {liveInputAuthority,normalizeLiveInput} from '../worker/live-input.js';
import {LiveInputHub} from '../worker/input-hub.js';
import {liveInputClientScript} from '../worker/live-input-client.js';
const deviceId=bravoDevice.agentId;
sqlite.prepare("INSERT INTO technicians(id,user_id,email,name,role,status,created_at,workspace_id) VALUES('live-backup','live-backup-user',?,'Backup','administrator','active',?,?)").run(crypto.randomUUID()+'@example.test',Date.now(),b.workspaceId);
const security=await (await request('/api/admin/security',{cookie:b.cookie})).json();
const principal={role:'input-viewer',id:'viewer-channel',deviceId,workspaceId:b.workspaceId,technicianId:b.administratorId,sessionId:security.current.sessionId,userId:security.current.userId,sequence:0,rateAt:Date.now(),rateCount:0};
await request(`/api/admin/devices/${deviceId}/control/acquire`,{cookie:b.cookie,method:'POST',body:{}});
await liveInputAuthority(env,principal);
env.ADMIN_MFA_REQUIRED='true';await assert.rejects(()=>liveInputAuthority(env,principal),/permission expired/);env.ADMIN_MFA_REQUIRED='false';
function socket(identity){return {identity,sent:[],closed:false,deserializeAttachment(){return this.identity;},serializeAttachment(v){this.identity={...v};},send(v){this.sent.push(JSON.parse(v));},close(){this.closed=true;}};}
const hash=sqlite.prepare('SELECT secret_hash FROM devices WHERE id=?').get(deviceId).secret_hash;
const agent=socket({role:'input-agent',id:'agent-channel',deviceId,workspaceId:b.workspaceId,secretHash:hash});
const viewer=socket({...principal,agentSocketId:'agent-channel'});const hub=new LiveInputHub({getWebSockets:()=>[agent,viewer]},env);
// The video transport and the control lease can both survive an agent channel replacement.
for(const stale of [false,true]){
 const remote=socket({...agent.identity,id:stale?'paired':'replacement',lastPulse:Date.now()-(stale?9000:0)});
 const client=socket({...principal,agentSocketId:'paired',id:'old-viewer'});
 const testHub=new LiveInputHub({getWebSockets:()=>[remote,client]},env);
 await testHub.message(client,JSON.stringify({type:'input.ping'}));
 assert.equal(client.sent.at(-1).code,'INPUT_AGENT_OFFLINE');
 assert.equal(client.closed,true);assert.equal(remote.sent.length,stale?1:0);
 if(stale){
   await testHub.message(remote,JSON.stringify({type:'input.ping'}));
   const next=socket({...principal,agentSocketId:'paired',id:'new-viewer'});
   await testHub.message(next,JSON.stringify({type:'input.ping'}));
   assert.equal(next.sent.at(-1).type,'input.pong');
   await testHub.close(next);assert.equal(remote.sent.at(-1).closed,true);
 }
}
const key=(pressed)=>({action:'key-state',key:'A',pressed});
const batch={type:'input.batch',sequence:1,events:[key(true),key(false)]};
const before=sqlite.prepare('SELECT COUNT(*) AS n FROM commands').get().n;
await hub.message(viewer,JSON.stringify(batch));
assert.deepEqual(agent.sent.at(-1).events,[key(true),key(false)]);
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM commands').get().n,before,'Live input entered the durable command queue');
assert.equal(viewer.sent.at(-1).type,'input.accepted');
const rogue=socket({...agent.identity,id:'different-agent'});
await hub.message(rogue,JSON.stringify({type:'input.result',channelId:principal.id,sequence:1,ok:true,executionMs:1}));
assert.equal(viewer.sent.at(-1).type,'input.accepted','A different agent completed a batch');
await hub.message(agent,JSON.stringify({type:'input.result',channelId:principal.id,sequence:1,ok:true,code:'private diagnostic text',executionMs:1}));
assert.equal(viewer.sent.at(-1).type,'input.result');
assert.equal(viewer.sent.at(-1).code,undefined,'Arbitrary agent error text was forwarded');
const audit=sqlite.prepare("SELECT detail_json FROM audit_events WHERE action='live_input.activity' ORDER BY created_at DESC LIMIT 1").get();assert.deepEqual(JSON.parse(audit.detail_json),{eventCount:2});
await hub.message(viewer,JSON.stringify(batch));assert.equal(viewer.closed,true,'Duplicate sequence accepted');
// Heartbeats and completion receipts do not block on another D1 validation or audit write.
const fastHub=new LiveInputHub({getWebSockets:()=>[agent]}, {DB:{prepare(){throw Error('Heartbeat queried D1')}}});
await fastHub.message(agent,JSON.stringify({type:'input.ping'}));assert.equal(agent.sent.at(-1).type,'input.pong');
let releaseAudit,releaseAuth,authStarted;
const auditGate=new Promise(r=>releaseAudit=r),authGate=new Promise(r=>releaseAuth=r),entered=new Promise(r=>authStarted=r);
let holdAuth=false;const auditViewer=socket({...principal,id:'audit-viewer',agentSocketId:'agent-channel'});const work=[];
const delayedDb={prepare(sql){const statement=env.DB.prepare(sql);return {bind(...args){statement.bind(...args);return this},async first(){if(holdAuth&&sql.includes('FROM devices d')){authStarted();await authGate;}return statement.first()},async run(){if(sql.startsWith('INSERT INTO audit_events'))await auditGate;return statement.run()}}}};
const delayedHub=new LiveInputHub({getWebSockets:()=>[agent,auditViewer],waitUntil:p=>work.push(p)}, {...env,DB:delayedDb});
await Promise.race([delayedHub.message(auditViewer,JSON.stringify(batch)),new Promise((_,reject)=>setTimeout(()=>reject(Error('Audit blocked input acceptance')),100))]);
assert.equal(auditViewer.sent.at(-1).type,'input.accepted');
holdAuth=true;const second=delayedHub.message(auditViewer,JSON.stringify({...batch,sequence:2}));await entered;
await delayedHub.message(agent,JSON.stringify({type:'input.result',channelId:'audit-viewer',sequence:1,ok:true,executionMs:1}));
assert.equal(auditViewer.sent.at(-1).type,'input.result','Completion waited behind authorization');
releaseAuth();await second;assert.deepEqual(auditViewer.identity.pending.map(p=>p.sequence),[2],'Awaited authorization resurrected an old receipt');
releaseAudit();await Promise.all(work);
// A 650 ms database authorization must not be labeled queue backlog.
const realNow=Date.now;let offset=0;
const slowViewer=socket({...principal,id:'slow-database-viewer',agentSocketId:'agent-channel'});
const slowDb={prepare(sql){const statement=env.DB.prepare(sql);return {bind(...args){statement.bind(...args);return this},async first(){const value=await statement.first();if(sql.includes('FROM devices d'))offset+=650;return value},run:()=>statement.run()}}};
const slowHub=new LiveInputHub({getWebSockets:()=>[agent,slowViewer]}, {...env,DB:slowDb});
try{
 Date.now=()=>realNow()+offset;
 await slowHub.message(slowViewer,JSON.stringify({type:'input.batch',sequence:1,events:[{action:'move',x:.2,y:.3},key(true),key(false)]}));
 assert.equal(slowViewer.closed,false,'Slow authorization incorrectly stopped input');
 assert.deepEqual(agent.sent.at(-1).events,[key(true),key(false)],'Stale motion was not discarded separately from reliable keys');
 await slowHub.message(slowViewer,JSON.stringify({type:'input.batch',sequence:2,events:[{action:'move',x:.3,y:.4}]}));
 assert.equal(slowViewer.sent.at(-1).type,'input.result');assert.equal(slowViewer.sent.at(-1).discarded,true);assert.equal(slowViewer.closed,false);
}finally{Date.now=realNow;}
// A later batch must not erase a still-valid delayed completion receipt.
const receiptViewer=socket({...principal,id:'delayed-receipt-viewer',agentSocketId:'agent-channel'});
const receiptHub=new LiveInputHub({getWebSockets:()=>[agent,receiptViewer]},env);
try{
 let receiptClock=realNow();Date.now=()=>receiptClock;
 await receiptHub.message(receiptViewer,JSON.stringify(batch));
 receiptClock+=2500;
 await receiptHub.message(receiptViewer,JSON.stringify({...batch,sequence:2}));
 await receiptHub.message(agent,JSON.stringify({type:'input.result',channelId:'delayed-receipt-viewer',sequence:1,ok:false,code:'INPUT_DESKTOP_NOT_READY',executionMs:1}));
 assert.equal(receiptViewer.sent.at(-1).type,'input.result','A valid delayed acknowledgement was silently lost');
 assert.equal(receiptViewer.sent.at(-1).sequence,1);assert.equal(receiptViewer.sent.at(-1).code,'INPUT_DESKTOP_NOT_READY');
 assert.equal(receiptViewer.closed,false);
}finally{Date.now=realNow;}
const retired=socket({...agent.identity,id:'retired-agent'});await delayedHub.close(retired);assert.equal(auditViewer.closed,false,'Retired agent closed a new viewer');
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
assert.deepEqual(normalizeLiveInput({action:'move',x:.2,y:.3}),{action:'move',button:'left',x:.2,y:.3});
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
let clock=0;const timers=[];const sockets=[];class WS{constructor(){this.readyState=1;this.bufferedAmount=0;this.sent=[];sockets.push(this);}send(v){this.sent.push(JSON.parse(v));}close(){this.readyState=3;}}
const ctx=vm.createContext({WebSocket:WS,URL,location:{href:'https://example.test/admin'},state:{selected:{agentVersion:'2.6.12'}},document:{getElementById:()=>null},performance:{now:()=>clock},setTimeout:(fn,ms)=>{timers.push({fn,ms});return timers.length},clearTimeout(){},setInterval:()=>1,clearInterval(){},window:{},Error});
vm.runInContext(liveInputClientScript.slice(0,liveInputClientScript.indexOf('  const liveInput='))+';globalThis.Pump=LiveInputPump;',ctx);
let faults=0;const pump=new ctx.Pump({fallback:()=>{throw Error('Unexpected HTTP fallback')},failed:()=>faults++});pump.start(deviceId);
assert.equal(timers[0].ms,5000);
await pump.send(key(true));assert.equal(pump.queue.length,0,'Pre-ready input was buffered for replay');assert.equal(sockets[0].sent.length,0);
clock=951;sockets[0].onmessage({data:JSON.stringify({type:'input.ready'})});
await pump.send(key(true));await pump.send(key(false));pump.flush();assert.deepEqual(JSON.parse(JSON.stringify(sockets[0].sent[0].events)),[key(true),key(false)]);
for(let i=0;i<100;i++)await pump.send({action:'move',button:'left',x:i/100,y:0});assert.equal(pump.queue.length,1);
clock=959;sockets[0].onmessage({data:JSON.stringify({type:'input.accepted',sequence:1,authorizationMs:4,serverQueueMs:1})});assert.equal(sockets[0].sent[1].events[0].x,.99);
clock=961;sockets[0].onmessage({data:JSON.stringify({type:'input.result',sequence:1,ok:true,executionMs:1})});assert.equal(ctx.window.relaydeskInputStats.medianMs,10);assert.equal(ctx.window.relaydeskInputStats.acceptanceMedianMs,8);assert.equal(ctx.window.relaydeskInputStats.authorizationMedianMs,4);assert.equal(ctx.window.relaydeskInputStats.serverQueueMedianMs,1);assert.equal(ctx.window.relaydeskInputStats.executionMedianMs,1);
sockets[0].onclose();assert.equal(faults,1);await assert.rejects(pump.send(key(true)));assert.equal(pump.queue.length,0);pump.start(deviceId);assert.equal(sockets.length,2,'Closed socket prevented reconnect');assert.equal(pump.blocked,false);
// A normal >500 ms acceptance RTT must not disconnect queued reliable input.
pump.stop();pump.start(deviceId);const slow=sockets.at(-1);clock=2000;slow.onmessage({data:JSON.stringify({type:'input.ready'})});
await pump.send(key(true));pump.flush();await pump.send(key(false));pump.flush();
assert.equal(slow.sent.filter(m=>m.type==='input.batch').length,2,'Second batch waits unnecessarily for network acceptance');
clock=2050;await pump.send({action:'key',key:'ENTER'});pump.flush();assert.equal(pump.queue.length,1,'Acceptance window must stay bounded at two');
clock=2700;slow.onmessage({data:JSON.stringify({type:'input.accepted',sequence:1})});
assert.equal(pump.blocked,false,'650 ms queue wait caused a needless reconnect');
assert.equal(slow.sent.at(-1).events[0].key,'ENTER');
await pump.send({action:'move',button:'left',x:.2,y:.4});clock=3301;
slow.onmessage({data:JSON.stringify({type:'input.accepted',sequence:2})});
assert.equal(pump.queue.length,0,'Stale pointer moves must be discarded');assert.equal(pump.blocked,false,'Discarding stale motion must not disconnect keys');
// A genuinely stale reliable event is still rejected, never replayed.
pump.stop();pump.start(deviceId);const stalled=sockets.at(-1);clock=4000;stalled.onmessage({data:JSON.stringify({type:'input.ready'})});
await pump.send(key(true));pump.flush();await pump.send(key(false));pump.flush();await pump.send({action:'key',key:'ENTER'});
clock=6101;stalled.onmessage({data:JSON.stringify({type:'input.accepted',sequence:1})});assert.equal(pump.blocked,true);assert.equal(pump.queue.length,0);
assert.equal(stalled.sent.filter(m=>m.type==='input.batch').length,2,'Expired key was sent after a stall');
console.log('Live input passed: no command writes, ordered events, acknowledgements, count-only audit, replay denial, current permission/revocation/takeover checks, pointer coalescing, metrics and no fallback after disconnect.');

// A socket that throws during a batch send follows bounded transport recovery.
pump.stop();pump.start(deviceId);const broken=sockets.at(-1);broken.onmessage({data:JSON.stringify({type:'input.ready'})});
let failureCode;pump.options.failed=(_message,code)=>failureCode=code;
broken.send=()=>{throw Error('Connection closed')};await pump.send(key(true));pump.flush();
assert.equal(failureCode,'INPUT_TRANSPORT');assert.equal(pump.queue.length,0);assert.equal(pump.pending.size,0);

pump.stop();pump.start(deviceId);const hanging=sockets.at(-1);
hanging.onmessage({data:JSON.stringify({type:'input.ready'})});
clock+=6000;hanging.onmessage({data:JSON.stringify({type:'input.pong'})});
clock+=1200;assert.equal(pump.checkConnection(),true);clock+=5500;
assert.equal(pump.checkConnection(),false);assert.equal(pump.blocked,true);
assert.equal(pump.queue.length,0);assert.equal(pump.pending.size,0);
