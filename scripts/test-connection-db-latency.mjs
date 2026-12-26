import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import currentWorker from '../dist/server/index.js';
import {sqlite,env,request,owner} from './test-saas.mjs';
const latencyMs=Number(process.env.RELAYDESK_DB_TEST_DELAY_MS||0);
const baseline=process.env.RELAYDESK_BASELINE_WORKER_PATH ? (await import(pathToFileURL(process.env.RELAYDESK_BASELINE_WORKER_PATH))).default : null;
const originalDB=env.DB,originalFetch=globalThis.fetch;
let trips=0,statements=0,sessions=0,sfuCalls=0;
const tick=async(n=1)=>{trips++;statements+=n;if(latencyMs)await new Promise(resolve=>setTimeout(resolve,latencyMs))};
env.DB={prepare(sql){const statement=originalDB.prepare(sql);return {_statement:statement,bind(...values){statement.bind(...values);return this},async first(){await tick();return statement.first()},async all(){await tick();return statement.all()},async run(){await tick();return statement.run()}}},async batch(items){await tick(items.length);return originalDB.batch(items.map(item=>item._statement))}};
const deviceResponse=await request('/api/admin/agents',{cookie:owner,method:'POST',body:{name:'Database round-trip fixture'}});assert.equal(deviceResponse.status,201);
const device=await deviceResponse.json(),root='/api/admin/devices/'+device.agentId;
await request('/api/agent/heartbeat?agentId='+device.agentId,{method:'POST',headers:{authorization:'Bearer '+device.config.secret},body:{hostname:'DB-FIXTURE',platform:'Windows',agentVersion:'2.6.15',monitors:[{id:'display-0',width:1920,height:1080,primary:true}]}});
sqlite.prepare('UPDATE realtime_streams SET agent_seen_at=? WHERE device_id=?').run(Date.now(),device.agentId);
env.REALTIME_SFU_APP_ID='fixture-only';env.REALTIME_SFU_BEARER_TOKEN='fixture-only';
globalThis.fetch=async(input,options)=>{
 const url=new URL(typeof input==='string'?input:input.url);
 if(url.hostname!=='rtc.live.cloudflare.com')return originalFetch(input,options);
 sfuCalls++;
 if(url.pathname.endsWith('/sessions/new'))return Response.json({sessionId:'db-sfu-'+(++sessions)});
 if(url.pathname.endsWith('/datachannels/establish'))return Response.json({dataChannel:{id:7},sessionDescription:{type:'offer',sdp:'transport-offer'}});
 if(url.pathname.endsWith('/datachannels/close'))return Response.json({dataChannels:JSON.parse(options.body).dataChannels});
 if(url.pathname.endsWith('/tracks/new'))return Response.json({tracks:[{mid:'1'}],sessionDescription:{type:'offer',sdp:'video-offer'}});
 if(url.pathname.endsWith('/tracks/close'))return Response.json({tracks:JSON.parse(options.body).tracks});
 if(url.pathname.endsWith('/renegotiate'))return Response.json({ok:true});
 throw Error('Unexpected fixture SFU operation');
};
const results=[];
try{
 for(const [name,worker] of [...(baseline?[['baseline',baseline]]:[]),['optimized',currentWorker]]){
  const invoke=async(action,body,expected=200)=>{
   const response=await worker.fetch(new Request('https://support.example.test'+root+'/'+action,{method:body===undefined?'GET':'POST',headers:{cookie:owner,...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})}),env);
   assert.equal(response.status,expected,await response.clone().text());return response;
  };
  sqlite.prepare('DELETE FROM realtime_viewer_leases WHERE device_id=?').run(device.agentId);
  sqlite.prepare('DELETE FROM device_control_leases WHERE device_id=?').run(device.agentId);
  sqlite.prepare("UPDATE realtime_streams SET desired_active=0,local_paused=0,generation=0,publisher_session_id=NULL,publisher_connected_at=NULL,lease_until=0,agent_seen_at=? WHERE device_id=?").run(Date.now(),device.agentId);
  const viewerId='db-viewer-'+name;
  const measure=async(key,action,body,expected=200)=>{
   // Compare requests where the same 5s activity throttle does not need a write.
   sqlite.prepare('UPDATE security_sessions SET last_seen_at=? WHERE revoked_at IS NULL').run(Date.now());
   trips=0;statements=0;const start=performance.now();const response=await invoke(action,body,expected);
   const sample={version:name,route:key,roundTrips:trips,statements,elapsedMs:Math.round(performance.now()-start)};results.push(sample);
   if(name==='optimized'){
    const header=response.headers.get('server-timing');assert.match(header,/db_roundtrips;desc="\d+"/);assert.match(header,/db_slowest;dur=/);
    assert.equal(Number(header.match(/db_roundtrips;desc="(\d+)"/)[1]),trips,'Reported helper round trips must match actual binding calls in this fixture');
   }
   return response;
  };
  await measure('cold bootstrap','viewer-bootstrap');
  await measure('cold start','realtime/start',{viewerId,monitorId:'display-0',fps:30,maxWidth:1920},202);
  await measure('active attach','realtime/start',{viewerId:viewerId+'-attached',monitorId:'display-0',fps:30,maxWidth:1920},202);
  await invoke('realtime/close',{viewerId:viewerId+'-attached'});
  sqlite.prepare("UPDATE realtime_streams SET publisher_session_id='fixture-publisher',publisher_connected_at=?,quality_profile='ultra' WHERE device_id=?").run(Date.now(),device.agentId);
  const prepared=await (await measure('cold transport prepare','realtime/subscribe',{viewerId,prepareOnly:true,transport:true})).json();
  await measure('cold transport answer','realtime/answer',{viewerId,subscriberSessionId:prepared.preparedSessionId,transportOnly:true,sessionDescription:{type:'answer',sdp:'transport-answer'}});
  const state=await (await measure('startup state','realtime/state?startup=1')).json();
  assert.equal(state.publisherReady,true);assert.equal(state.control.mode,'controller');
  const subscription=await (await measure('cold subscribe','realtime/subscribe',{viewerId,preparedSessionId:prepared.preparedSessionId})).json();
  await measure('answer','realtime/answer',{viewerId,subscriberSessionId:subscription.subscriberSessionId,sessionDescription:{type:'answer',sdp:'media-answer'}});
  const keepalive=await (await measure('keepalive','realtime/keepalive',{viewerId,generation:state.generation,summaryOnly:true})).json();
  assert.equal(keepalive.publisherSessionId,'fixture-publisher');assert.equal(keepalive.control.mode,'controller');
  const repeatViewer=viewerId+'-repeat';
  await measure('repeat bootstrap','viewer-bootstrap');
  await measure('repeat start','realtime/start',{viewerId:repeatViewer},202);
  const repeat=await (await measure('repeat transport prepare','realtime/subscribe',{viewerId:repeatViewer,prepareOnly:true,transport:true})).json();
  await invoke('realtime/answer',{viewerId:repeatViewer,subscriberSessionId:repeat.preparedSessionId,transportOnly:true,sessionDescription:{type:'answer',sdp:'repeat-transport-answer'}});
  const repeated=await (await measure('repeat subscribe','realtime/subscribe',{viewerId:repeatViewer,preparedSessionId:repeat.preparedSessionId})).json();
  await invoke('realtime/answer',{viewerId:repeatViewer,subscriberSessionId:repeated.subscriberSessionId,sessionDescription:{type:'answer',sdp:'repeat-answer'}});
  await invoke('realtime/close',{viewerId:repeatViewer,subscriberSessionId:repeated.subscriberSessionId});
  await invoke('realtime/close',{viewerId,subscriberSessionId:subscription.subscriberSessionId});
  // Model a retained publisher after all viewers leave, independently of active attach.
  const savedViewers=sqlite.prepare('SELECT * FROM realtime_viewer_leases WHERE device_id=?').all(device.agentId);
  sqlite.prepare('DELETE FROM realtime_viewer_leases WHERE device_id=?').run(device.agentId);
  const resumed=await (await measure('warm resume start','realtime/start',{viewerId:viewerId+'-warm'},202)).json();
  assert.equal(resumed.warmResume,true);
  const warmViewer=viewerId+'-warm';
  const warmPrepared=await (await measure('warm receiver prepare','realtime/subscribe',{viewerId:warmViewer,prepareOnly:true})).json();
  const warmSubscription=await (await measure('warm subscribe','realtime/subscribe',{viewerId:warmViewer,preparedSessionId:warmPrepared.preparedSessionId})).json();
  await measure('warm answer','realtime/answer',{viewerId:warmViewer,subscriberSessionId:warmSubscription.subscriberSessionId,sessionDescription:{type:'answer',sdp:'warm-answer'}});
  await invoke('realtime/close',{viewerId:warmViewer,subscriberSessionId:warmSubscription.subscriberSessionId});
  if(name==='optimized'){
   // The remote customer can pause while a receiving session is allocated.
   // Preparation must not attach the new session after that pause.
   const before=sqlite.prepare('SELECT subscriber_session_id FROM realtime_viewer_leases WHERE id=?').get(warmViewer);
   const fixtureFetch=globalThis.fetch;let pausedDuringAllocation=false;
   globalThis.fetch=async(input,options)=>{
    const response=await fixtureFetch(input,options);
    if(new URL(typeof input==='string'?input:input.url).pathname.endsWith('/sessions/new')){
     sqlite.prepare('UPDATE realtime_streams SET local_paused=1 WHERE device_id=?').run(device.agentId);
     pausedDuringAllocation=true;
    }
    return response;
   };
   try{
    await invoke('realtime/subscribe',{viewerId:warmViewer,prepareOnly:true},409);
    assert.ok(pausedDuringAllocation);
    assert.deepEqual(sqlite.prepare('SELECT subscriber_session_id FROM realtime_viewer_leases WHERE id=?').get(warmViewer),before,'A paused stream cannot attach a newly prepared receiver');
    const calls=sfuCalls;
    await invoke('realtime/subscribe',{viewerId:warmViewer,preparedSessionId:warmSubscription.subscriberSessionId},409);
    assert.equal(sfuCalls,calls,'A paused stream must refuse subscription before contacting SFU');
   }finally{globalThis.fetch=fixtureFetch;sqlite.prepare('UPDATE realtime_streams SET local_paused=0 WHERE device_id=?').run(device.agentId);}
  }
  sqlite.prepare('DELETE FROM realtime_viewer_leases WHERE device_id=?').run(device.agentId);
  for(const saved of savedViewers){const keys=Object.keys(saved);sqlite.prepare('INSERT INTO realtime_viewer_leases('+keys.join(',')+') VALUES('+keys.map(()=>'?').join(',')+')').run(...keys.map(key=>saved[key]));}

 }
 const optimized=results.filter(row=>row.version==='optimized');
 const budgets={'cold bootstrap':4,'repeat bootstrap':4,'cold start':10,'repeat start':6,'warm resume start':6,'active attach':6,'startup state':3,'cold transport prepare':8,'cold transport answer':5,'cold subscribe':6,'repeat transport prepare':8,'repeat subscribe':6,answer:3,keepalive:6,'warm receiver prepare':5,'warm subscribe':5,'warm answer':3};
 for(const row of optimized)assert.ok(row.roundTrips<=budgets[row.route],row.route+' exceeded its round-trip budget: '+row.roundTrips);
 if(baseline)for(const row of optimized){const before=results.find(r=>r.version==='baseline'&&r.route===row.route);assert.ok(row.roundTrips<=before.roundTrips,'No measured route may increase binding round trips');if(['active attach','repeat start','warm resume start'].includes(row.route))assert.ok(row.roundTrips<before.roundTrips,'Warm attachment must reduce actual binding round trips')}
 // A local pause after the initial snapshot must still block attachment.
 const originalBatch=env.DB.batch;
 const beforePausedLease=sqlite.prepare('SELECT lease_until FROM realtime_streams WHERE device_id=?').get(device.agentId).lease_until;
 let pausedDuringStart=false;
 env.DB.batch=async function(items){
  const result=await originalBatch.call(this,items);
  if(!pausedDuringStart && items.some(item=>item._statement.sql==='SELECT * FROM realtime_streams WHERE device_id = ?')){
   sqlite.prepare('UPDATE realtime_streams SET local_paused=1 WHERE device_id=?').run(device.agentId);
   pausedDuringStart=true;
  }
  return result;
 };
 try{
  const paused=await request(root+'/realtime/start',{cookie:owner,method:'POST',body:{viewerId:'paused-during-attach'}});
  assert.ok(pausedDuringStart);
  assert.equal(paused.status,409);
  assert.equal(sqlite.prepare('SELECT id FROM realtime_viewer_leases WHERE id=?').get('paused-during-attach'),undefined);
  assert.equal(sqlite.prepare('SELECT lease_until FROM realtime_streams WHERE device_id=?').get(device.agentId).lease_until,beforePausedLease,'A rejected warm attach must not extend the stream lease');
 }finally{
  env.DB.batch=originalBatch;
  sqlite.prepare('UPDATE realtime_streams SET local_paused=0 WHERE device_id=?').run(device.agentId);
 }
 // Expired control is ignored by a read-only state request, without taking or deleting another lease.
 sqlite.prepare('UPDATE device_control_leases SET expires_at=? WHERE device_id=?').run(Date.now()-1,device.agentId);
 const state=await request(root+'/realtime/state?startup=1',{cookie:owner});assert.equal(state.status,200);assert.equal((await state.json()).control.mode,'available');
 assert.ok(sqlite.prepare('SELECT * FROM device_control_leases WHERE device_id=?').get(device.agentId),'Read-only state must not mutate expired control');
 const sessionBefore=sqlite.prepare('SELECT * FROM realtime_viewer_leases WHERE id=?').get('db-viewer-optimized');
 sqlite.prepare('UPDATE realtime_streams SET desired_active=0 WHERE device_id=?').run(device.agentId);
 const denied=await request(root+'/realtime/keepalive',{cookie:owner,method:'POST',body:{viewerId:'db-viewer-optimized',generation:sessionBefore.generation,summaryOnly:true}});assert.equal(denied.status,409);
 assert.equal(sqlite.prepare('SELECT expires_at FROM realtime_viewer_leases WHERE id=?').get(sessionBefore.id).expires_at,sessionBefore.expires_at,'Rejected keepalive cannot extend a viewer lease inside its batch');
 // A cached permission result must never survive into the next HTTP request.
 const technician=sqlite.prepare("SELECT * FROM technicians WHERE email='owner@example.test'").get();
 sqlite.prepare("INSERT INTO technicians(id,user_id,email,name,role,status,created_at,workspace_id) VALUES('db-fixture-backup-admin','db-fixture-backup-user','db-backup@example.test','Fixture backup','administrator','active',?,?)").run(Date.now(),technician.workspace_id);
 sqlite.prepare("UPDATE technicians SET role='technician' WHERE id=?").run(technician.id);
 sqlite.prepare('INSERT INTO device_permissions(technician_id,device_id,can_view,can_control) VALUES(?,?,1,0)').run(technician.id,device.agentId);
 assert.equal((await request(root+'/realtime/state?startup=1',{cookie:owner})).status,200);
 sqlite.prepare('UPDATE device_permissions SET can_view=0 WHERE technician_id=? AND device_id=?').run(technician.id,device.agentId);
 assert.equal((await request(root+'/realtime/state?startup=1',{cookie:owner})).status,403,'Revoked permission must be read again on the very next request');
 const deniedSfuCalls=sfuCalls;
 assert.equal((await request(root+'/realtime/subscribe',{cookie:owner,method:'POST',body:{viewerId:'db-viewer-optimized',prepareOnly:true}})).status,403,'Concurrent read checks must preserve immediate device permission revocation');
 assert.equal((await request(root+'/realtime/answer',{cookie:owner,method:'POST',body:{viewerId:'db-viewer-optimized',subscriberSessionId:'not-authorized',sessionDescription:{type:'answer',sdp:'denied'}}})).status,403,'Concurrent answer checks must return the permission denial before the snapshot error');
 assert.equal(sfuCalls,deniedSfuCalls,'Denied negotiation must never contact SFU');
 sqlite.prepare('UPDATE technicians SET role=? WHERE id=?').run(technician.role,technician.id);
 sqlite.prepare('DELETE FROM device_permissions WHERE technician_id=? AND device_id=?').run(technician.id,device.agentId);
 sqlite.prepare("UPDATE technicians SET status='disabled' WHERE id=?").run(technician.id);
 assert.equal((await request(root+'/realtime/state?startup=1',{cookie:owner})).status,401,'Joined authentication must reject a disabled technician immediately');
 sqlite.prepare('UPDATE technicians SET status=? WHERE id=?').run(technician.status,technician.id);
 sqlite.prepare("DELETE FROM technicians WHERE id='db-fixture-backup-admin'").run();
 // Simulate another session acquiring control after the optimistic read but
 // before our guarded INSERT. RETURNING must never report false ownership.
 sqlite.prepare('DELETE FROM device_control_leases WHERE device_id=?').run(device.agentId);
 sqlite.prepare('UPDATE realtime_streams SET desired_active=0 WHERE device_id=?').run(device.agentId);
 const racePrepare=env.DB.prepare;
 let injected=false;
 env.DB.prepare=function(sql){
  const statement=racePrepare.call(this,sql);
  if(sql.startsWith('INSERT INTO device_control_leases')){
   const first=statement.first;
   statement.first=async function(){
    if(!injected){injected=true;sqlite.prepare('INSERT INTO device_control_leases(device_id,session_id,technician_id,technician_name,acquired_at,last_seen_at,expires_at) VALUES(?,?,?,?,?,?,?)').run(device.agentId,'racing-session',technician.id,'Concurrent controller',Date.now(),Date.now(),Date.now()+60000)}
    return first.call(this);
   };
  }
  return statement;
 };
 try{
  const loser=await request(root+'/realtime/start',{cookie:owner,method:'POST',body:{viewerId:'racing-viewer'}});
  assert.ok(injected);assert.equal(loser.status,409,await loser.clone().text());
  assert.equal(sqlite.prepare('SELECT session_id FROM device_control_leases WHERE device_id=?').get(device.agentId).session_id,'racing-session');
  assert.equal(sqlite.prepare('SELECT desired_active FROM realtime_streams WHERE device_id=?').get(device.agentId).desired_active,0,'A losing controller cannot start capture');
 }finally{env.DB.prepare=racePrepare}
 const takeover=await request(root+'/control/acquire',{cookie:owner,method:'POST',body:{force:true}});
 assert.equal(takeover.status,200);assert.equal((await takeover.json()).isController,true,'Explicit administrator takeover must still work');
 const audit=sqlite.prepare("SELECT workspace_id FROM audit_events WHERE target_id=? AND action='realtime.started' ORDER BY created_at DESC LIMIT 1").get(device.agentId);
 assert.equal(audit.workspace_id,technician.workspace_id,'Batched startup audit retains the validated company');
 const compatibility=sqlite.prepare("SELECT payload_json FROM commands WHERE device_id=? AND type='stream-config' ORDER BY created_at DESC LIMIT 1").get(device.agentId);
 assert.equal(JSON.parse(compatibility.payload_json).active,false,'Compatibility capture stops before native streaming');
 console.log(JSON.stringify({artificialDatabaseDelayMs:latencyMs,requests:results},null,2));
 console.log('Database connection regression passed: binding-call budgets, joined authority reads, expiry handling, guarded lease batch and server timing. Simulated latency is not a production measurement.');
}finally{env.DB=originalDB;globalThis.fetch=originalFetch}
