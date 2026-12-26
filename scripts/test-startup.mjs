import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {sqlite,env,request,owner} from './test-saas.mjs';
async function result(path,options={},status=200){const r=await request(path,options);assert.equal(r.status,status,await r.clone().text());return r.json();}
const device=await result('/api/admin/agents',{cookie:owner,method:'POST',body:{name:'Startup fixture'}},201);
const root='/api/admin/devices/'+device.agentId;
await result('/api/agent/heartbeat?agentId='+device.agentId,{method:'POST',headers:{authorization:'Bearer '+device.config.secret},body:{hostname:'STARTUP',platform:'Windows',agentVersion:'2.6.12',monitors:[{id:'display-0',name:'Primary',primary:true,width:1920,height:1080}]}});
await result(root+'/viewer-bootstrap',{cookie:owner});
sqlite.prepare('UPDATE realtime_streams SET agent_seen_at=? WHERE device_id=?').run(Date.now(),device.agentId);
env.REALTIME_SFU_APP_ID='fixture-only';env.REALTIME_SFU_BEARER_TOKEN='fixture-only';
const originalPrepare=env.DB.prepare;let queries=[];
const originalHub=env.SIGNAL_HUB;const wakeObservations=[];
env.SIGNAL_HUB={idFromName:id=>id,get:id=>({fetch:async(_url,options)=>{
 const message=JSON.parse(options.body);
 if(id===device.agentId && message.type==='realtime.changed'){
  const stream=sqlite.prepare('SELECT * FROM realtime_streams WHERE device_id=?').get(id);
  const viewer=sqlite.prepare('SELECT * FROM realtime_viewer_leases WHERE device_id=? AND expires_at>?').get(id,Date.now());
  const control=sqlite.prepare('SELECT * FROM device_control_leases WHERE device_id=? AND expires_at>?').get(id,Date.now());
  assert.equal(stream.desired_active,1);assert.ok(viewer,'Wake must follow viewer ownership registration');assert.ok(control,'Wake must follow control authorization');
  wakeObservations.push({queries:[...queries],startedAudits:sqlite.prepare("SELECT COUNT(*) AS n FROM audit_events WHERE action='realtime.started' AND target_id=?").get(id).n});
 }
 return Response.json({delivered:1});
}})};
env.DB.prepare=sql=>{queries.push(sql);return originalPrepare(sql)};
try {
 queries=[];
 await result(root+'/realtime/start',{cookie:owner,method:'POST',body:{viewerId:'startup-fixture',monitorId:'display-0',fps:30,maxWidth:1920}},202);
 assert.equal(wakeObservations.length,1);
 assert.equal(wakeObservations[0].startedAudits,0,'Capture should start before stream audit bookkeeping');
 assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM audit_events WHERE action='realtime.started' AND target_id=?").get(device.agentId).n,1,'Start response must still await its durable audit record');
 const reads=queries.filter(sql=>sql.includes('SELECT s.*, w.name'));
 assert.equal(reads.length,1,'Start must reuse its license read across view, access and control checks');
 console.log(`Cold-start fixture: ${queries.length} SQL statements; ${reads.length} subscription read (previously 29 and 3).`);
 // No positive grant survives beyond its HTTP request, even using the same env.
 const plan=sqlite.prepare("SELECT p.* FROM subscription_plans p JOIN workspace_subscriptions s ON s.plan_id=p.id WHERE s.workspace_id='global'").get();
 const features=JSON.parse(plan.features_json);
 sqlite.prepare('UPDATE subscription_plans SET features_json=? WHERE id=?').run(JSON.stringify({...features,remoteView:false}),plan.id);
 await result(root+'/realtime/start',{cookie:owner,method:'POST',body:{viewerId:'startup-denied',monitorId:'display-0'}},403);
 sqlite.prepare('UPDATE subscription_plans SET features_json=? WHERE id=?').run(plan.features_json,plan.id);
 const subscription=sqlite.prepare("SELECT * FROM workspace_subscriptions WHERE workspace_id='global'").get();
 sqlite.prepare("UPDATE workspace_subscriptions SET expires_at=? WHERE workspace_id='global'").run(Date.now()-1);
 await result(root+'/realtime/start',{cookie:owner,method:'POST',body:{viewerId:'startup-expired',monitorId:'display-0'}},402);
 sqlite.prepare("UPDATE workspace_subscriptions SET expires_at=? WHERE workspace_id='global'").run(subscription.expires_at);
 await result(root+'/realtime/start',{method:'POST',body:{viewerId:'startup-unauthenticated'}},401);
 const tokenHash=createHash('sha256').update(owner.slice(owner.indexOf('=')+1)).digest('hex');
 const session=sqlite.prepare('SELECT * FROM security_sessions WHERE token_hash=?').get(tokenHash);
 assert.ok(session);
 sqlite.prepare('UPDATE security_sessions SET revoked_at=? WHERE id=?').run(Date.now(),session.id);
 await result(root+'/realtime/start',{cookie:owner,method:'POST',body:{viewerId:'startup-revoked'}},401);
 assert.equal(wakeObservations.length,1,'Denied starts must never wake capture');
 console.log('Startup API regression passed: request-local reuse, immediate feature downgrade/expiry enforcement and authentication.');
} finally {env.DB.prepare=originalPrepare;env.SIGNAL_HUB=originalHub;}
