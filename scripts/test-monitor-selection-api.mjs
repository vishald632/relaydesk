import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {sqlite,env,request,owner,b} from './test-saas.mjs';
async function result(path,options={},status=200){const response=await request(path,options);assert.equal(response.status,status,await response.clone().text());return response.json();}
const signals=[];
env.SIGNAL_HUB={idFromName:id=>id,get:id=>({fetch:async(url,options)=>{if(url.endsWith('/notify'))signals.push({deviceId:id,...JSON.parse(options.body)});return Response.json({ok:true});}})};
const device=await result('/api/admin/agents',{cookie:owner,method:'POST',body:{name:'Two-screen switch fixture'}},201);
const root='/api/admin/devices/'+device.agentId;
const agentHeaders={authorization:'Bearer '+device.config.secret};
const heartbeat=agentVersion=>result('/api/agent/heartbeat?agentId='+device.agentId,{method:'POST',headers:agentHeaders,body:{hostname:'TWO-SCREENS',platform:'Windows',agentVersion,monitors:[{id:'display-0',name:'Main screen',width:1920,height:1080,primary:true,x:0,y:0},{id:'display-1',name:'Left screen',width:1920,height:1080,primary:false,x:-1920,y:0}]}});
await heartbeat('2.6.15');
await result(root+'/viewer-bootstrap',{cookie:owner});
sqlite.prepare('UPDATE realtime_streams SET agent_seen_at=? WHERE device_id=?').run(Date.now(),device.agentId);
env.REALTIME_SFU_APP_ID='fixture-only';env.REALTIME_SFU_BEARER_TOKEN=randomUUID();
const start=await result(root+'/realtime/start',{cookie:owner,method:'POST',body:{viewerId:'two-screen-viewer',monitorId:'display-0'}},202);
sqlite.prepare("UPDATE realtime_streams SET publisher_session_id='existing-publisher',publisher_mid='0',publisher_connected_at=? WHERE device_id=?").run(Date.now(),device.agentId);
// Exercise the installed agent first, then the candidate with capture confirmations.
for(const [version,canConfirm] of [['2.6.15',false],['2.6.16',true]]){
 if(canConfirm) await heartbeat(version);
 for(const monitorId of ['display-1','display-0']){
  const beforeSignals=signals.length;
  const switched=await result(root+'/realtime/switch',{cookie:owner,method:'POST',body:{monitorId}});
  assert.equal(signals.length,beforeSignals+1,'Every accepted monitor switch must wake the agent immediately');
  assert.equal(signals.at(-1).type,'realtime.changed');assert.equal(signals.at(-1).monitorId,monitorId);assert.equal(signals.at(-1).monitorRevision,switched.monitorRevision);assert.equal(switched.notified,true);
  assert.equal(switched.captureConfirmation,canConfirm,'Unexpected capture confirmation support for '+version);
  assert.equal(switched.monitorId,monitorId);assert.equal(switched.generation,start.generation);
  const stream=sqlite.prepare('SELECT * FROM realtime_streams WHERE device_id=?').get(device.agentId);
  assert.equal(stream.monitor_id,monitorId);assert.equal(stream.publisher_session_id,'existing-publisher','Screen switch must retain the existing publication');
  assert.equal(sqlite.prepare('SELECT selected_monitor_id FROM devices WHERE id=?').get(device.agentId).selected_monitor_id,monitorId);
  const agentState=await result('/api/agent/realtime/state?agentId='+device.agentId,{headers:agentHeaders});
  assert.equal(agentState.monitorRevision,switched.monitorRevision);
  assert.equal(agentState.monitorId,monitorId);assert.equal(agentState.monitor.id,monitorId);assert.equal(agentState.generation,start.generation);
  if(!canConfirm) continue;
  const status={generation:start.generation,sessionId:'existing-publisher',connected:true,monitorId,monitorRevision:switched.monitorRevision,monitorReady:true,telemetry:{qualityProfile:'high'}};
  await result('/api/agent/realtime/status?agentId='+device.agentId,{method:'POST',headers:agentHeaders,body:status});
  assert.equal(signals.at(-1).type,'monitor.capture_ready');assert.equal(signals.at(-1).monitorRevision,switched.monitorRevision);
  const signalCount=signals.length;
  await result('/api/agent/realtime/status?agentId='+device.agentId,{method:'POST',headers:agentHeaders,body:{...status,monitorRevision:switched.monitorRevision-1}});
  assert.equal(signals.length,signalCount,'A stale A→B→A acknowledgement must not confirm the current selection');
 }
}
const acceptedSignalCount=signals.length;
for(const monitorId of ['all','missing-screen'])await result(root+'/realtime/switch',{cookie:owner,method:'POST',body:{monitorId}},400);
assert.equal(signals.length,acceptedSignalCount,'Invalid monitors must never wake capture');
await result(root+'/realtime/start',{cookie:owner,method:'POST',body:{viewerId:'two-screen-observer',viewOnly:true}},202);
const changeAsObserver = (monitorId, status = 200, cookie = owner) => result(root+'/realtime/switch',{
 cookie, method:'POST', body:{monitorId,viewerId:'two-screen-observer',viewOnly:true}
},status);
await changeAsObserver('display-1',409);
assert.equal(sqlite.prepare('SELECT monitor_id FROM realtime_streams WHERE device_id=?').get(device.agentId).monitor_id,'display-0','A read-only viewer cannot change a shared publication while someone else controls it');

await result(root+'/control/release',{cookie:owner,method:'POST'});
await changeAsObserver('display-1',409);
await result(root+'/realtime/stop',{cookie:owner,method:'POST',body:{viewerId:'two-screen-viewer',generation:start.generation}});
await changeAsObserver('display-1',404,b.cookie);
const viewerSwitch = await changeAsObserver('display-1');
assert.equal(viewerSwitch.generation,start.generation);
assert.equal(viewerSwitch.monitorId,'display-1');
assert.equal(sqlite.prepare('SELECT publisher_session_id FROM realtime_streams WHERE device_id=?').get(device.agentId).publisher_session_id,'existing-publisher');
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM device_control_leases WHERE device_id=?').get(device.agentId).n,0);
assert.equal((await changeAsObserver('display-0')).monitorId,'display-0');
console.log('Two-monitor API passed: controller and solo read-only switching, same generation and publication, stale confirmation rejection, and shared-view protection.');
