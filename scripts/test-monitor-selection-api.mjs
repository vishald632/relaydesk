import assert from 'node:assert/strict';
import {sqlite,env,request,owner} from './test-saas.mjs';
async function result(path,options={},status=200){const response=await request(path,options);assert.equal(response.status,status,await response.clone().text());return response.json();}
const device=await result('/api/admin/agents',{cookie:owner,method:'POST',body:{name:'Two-screen switch fixture'}},201);
const root='/api/admin/devices/'+device.agentId;
const agentHeaders={authorization:'Bearer '+device.config.secret};
await result('/api/agent/heartbeat?agentId='+device.agentId,{method:'POST',headers:agentHeaders,body:{hostname:'TWO-SCREENS',platform:'Windows',agentVersion:'2.6.15',monitors:[{id:'display-0',name:'Main screen',width:1920,height:1080,primary:true,x:0,y:0},{id:'display-1',name:'Left screen',width:1920,height:1080,primary:false,x:-1920,y:0}]}});
await result(root+'/viewer-bootstrap',{cookie:owner});
sqlite.prepare('UPDATE realtime_streams SET agent_seen_at=? WHERE device_id=?').run(Date.now(),device.agentId);
env.REALTIME_SFU_APP_ID='fixture-only';env.REALTIME_SFU_BEARER_TOKEN='fixture-only';
const start=await result(root+'/realtime/start',{cookie:owner,method:'POST',body:{viewerId:'two-screen-viewer',monitorId:'display-0'}},202);
sqlite.prepare("UPDATE realtime_streams SET publisher_session_id='existing-publisher',publisher_mid='0',publisher_connected_at=? WHERE device_id=?").run(Date.now(),device.agentId);
for(const monitorId of ['display-1','display-0','display-1','display-0']){
 const switched=await result(root+'/realtime/switch',{cookie:owner,method:'POST',body:{monitorId}});
 assert.equal(switched.monitorId,monitorId);assert.equal(switched.generation,start.generation);
 const stream=sqlite.prepare('SELECT * FROM realtime_streams WHERE device_id=?').get(device.agentId);
 assert.equal(stream.monitor_id,monitorId);assert.equal(stream.publisher_session_id,'existing-publisher','Screen switch must retain the existing publication');
 assert.equal(sqlite.prepare('SELECT selected_monitor_id FROM devices WHERE id=?').get(device.agentId).selected_monitor_id,monitorId);
 const agentState=await result('/api/agent/realtime/state?agentId='+device.agentId,{headers:agentHeaders});
 assert.equal(agentState.monitorId,monitorId);assert.equal(agentState.monitor.id,monitorId);assert.equal(agentState.generation,start.generation);
}
for(const monitorId of ['all','missing-screen'])await result(root+'/realtime/switch',{cookie:owner,method:'POST',body:{monitorId}},400);
const login=await request('/api/auth/login',{method:'POST',body:{email:'owner@example.test',password:'Beta-test-password-2026!'}});assert.equal(login.status,200);
const second=login.headers.get('set-cookie').split(';')[0];
await result(root+'/realtime/start',{cookie:second,method:'POST',body:{viewerId:'two-screen-observer',viewOnly:true}},202);
await result(root+'/realtime/switch',{cookie:second,method:'POST',body:{monitorId:'display-1'}},409);
assert.equal(sqlite.prepare('SELECT monitor_id FROM realtime_streams WHERE device_id=?').get(device.agentId).monitor_id,'display-0','An observing browser cannot switch the shared publication');
console.log('Two-monitor API passed: repeated screen 1→2→1, agent state and device selection agreement, same generation/publication, invalid-monitor rejection and exclusive-control enforcement.');
