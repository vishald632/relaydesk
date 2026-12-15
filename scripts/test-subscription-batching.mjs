import assert from 'node:assert/strict';
import {sqlite,env,request,owner} from './test-saas.mjs';
const created=await request('/api/admin/agents',{cookie:owner,method:'POST',body:{name:'Subscription race fixture'}});
assert.equal(created.status,201);const device=await created.json(),root='/api/admin/devices/'+device.agentId;
await request('/api/agent/heartbeat?agentId='+device.agentId,{method:'POST',headers:{authorization:'Bearer '+device.config.secret},body:{hostname:'BATCH-TEST',platform:'Windows',agentVersion:'2.6.15',monitors:[{id:'display-0',width:1920,height:1080,primary:true}]}});
sqlite.prepare('UPDATE realtime_streams SET agent_seen_at=? WHERE device_id=?').run(Date.now(),device.agentId);
env.REALTIME_SFU_APP_ID='fixture-only';env.REALTIME_SFU_BEARER_TOKEN='fixture-only';
const originalFetch=globalThis.fetch;let counter=0,mutate=null;
globalThis.fetch=async(input,options)=>{
 const url=String(input);
 assert.ok(url.startsWith('https://rtc.live.cloudflare.com/'));
 if(url.endsWith('/sessions/new'))return Response.json({sessionId:'batch-sfu-'+(++counter)});
 if(url.endsWith('/datachannels/establish')){mutate?.('prepare');return Response.json({dataChannel:{id:7},sessionDescription:{type:'offer',sdp:'transport'}})}
 if(url.endsWith('/tracks/new')){mutate?.('subscribe');return Response.json({tracks:[{mid:'1'}],sessionDescription:{type:'offer',sdp:'video'}})}
 if(url.endsWith('/tracks/close'))return Response.json({tracks:JSON.parse(options.body).tracks});
 if(url.endsWith('/datachannels/close'))return Response.json({dataChannels:JSON.parse(options.body).dataChannels});
 return Response.json({ok:true});
};
async function call(action,body,status=200){const r=await request(root+'/'+action,{cookie:owner,method:'POST',body});assert.equal(r.status,status,await r.clone().text());return r.json();}
try{
 await call('realtime/start',{viewerId:'batch-viewer'},202);
 const current=sqlite.prepare('SELECT * FROM realtime_streams WHERE device_id=?').get(device.agentId);
 sqlite.prepare("UPDATE realtime_streams SET publisher_session_id='batch-publisher',publisher_connected_at=? WHERE device_id=?").run(Date.now(),device.agentId);
 mutate=phase=>{if(phase==='prepare')sqlite.prepare("UPDATE realtime_viewer_leases SET subscriber_session_id='newer-prepare' WHERE id='batch-viewer'").run()};
 await call('realtime/subscribe',{viewerId:'batch-viewer',prepareOnly:true,transport:true},409);
 assert.equal(sqlite.prepare("SELECT subscriber_session_id FROM realtime_viewer_leases WHERE id='batch-viewer'").get().subscriber_session_id,'newer-prepare');
 mutate=null;
 for(const race of ['publisher','receiver','expiry','pause']){
  sqlite.prepare("UPDATE realtime_streams SET desired_active=1,local_paused=0,publisher_session_id='batch-publisher',lease_until=? WHERE device_id=?").run(Date.now()+60000,device.agentId);
  sqlite.prepare("UPDATE realtime_viewer_leases SET expires_at=?,subscriber_session_id=NULL,generation=? WHERE id='batch-viewer'").run(Date.now()+60000,current.generation);
  const prepared=await call('realtime/subscribe',{viewerId:'batch-viewer',prepareOnly:true,transport:true});
  await call('realtime/answer',{viewerId:'batch-viewer',subscriberSessionId:prepared.preparedSessionId,transportOnly:true,sessionDescription:{type:'answer',sdp:'answer'}});
  mutate=phase=>{if(phase!=='subscribe')return;
   if(race==='publisher')sqlite.prepare("UPDATE realtime_streams SET publisher_session_id='replacement' WHERE device_id=?").run(device.agentId);
   if(race==='receiver')sqlite.prepare("UPDATE realtime_viewer_leases SET subscriber_session_id='newer-subscribe' WHERE id='batch-viewer'").run();
   if(race==='expiry')sqlite.prepare("UPDATE realtime_viewer_leases SET expires_at=1 WHERE id='batch-viewer'").run();
   if(race==='pause')sqlite.prepare('UPDATE realtime_streams SET local_paused=1 WHERE device_id=?').run(device.agentId);
  };
  await call('realtime/subscribe',{viewerId:'batch-viewer',preparedSessionId:prepared.preparedSessionId},409);
  const track=sqlite.prepare('SELECT * FROM realtime_tracks WHERE session_id=?').get(prepared.preparedSessionId);
  assert.ok(!track||track.close_pending,'Rejected subscription must be removed or queued for cleanup');
  if(race==='receiver')assert.equal(sqlite.prepare("SELECT subscriber_session_id FROM realtime_viewer_leases WHERE id='batch-viewer'").get().subscriber_session_id,'newer-subscribe');
  mutate=null;
 }
 console.log('Subscription batching passed: stale preparation, publisher replacement, receiver replacement, viewer expiry, local pause and failed-track cleanup.');
}finally{globalThis.fetch=originalFetch}
