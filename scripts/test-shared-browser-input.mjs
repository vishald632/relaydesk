import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {sqlite, env, request, owner, b, a, bravoDevice} from './test-saas.mjs';
import {liveInputAuthority} from '../worker/live-input.js';
import {LiveInputHub} from '../worker/input-hub.js';

const deviceId = bravoDevice.agentId;
const root = '/api/admin/devices/' + deviceId;
const scope = '?supportCompany=' + encodeURIComponent(b.workspaceId);
const grant = '/api/admin/platform-support';
const primaryViewer = 'company-primary-viewer';
const sharedViewer = 'platform-shared-viewer';
const viewerOnly = 'platform-watch-only-viewer';
const headers = {authorization:'Bearer ' + bravoDevice.config.secret};
const pos = (cookie, body) => ({method:'POST',cookie,body});
async function accept(path, options, status = 200) {
  const response = await request(path,options);
  assert.equal(response.status,status,await response.clone().text());
  return response.json();
}
await accept('/api/agent/heartbeat?agentId='+deviceId,{method:'POST',headers,body:{
  hostname:'Shared input fixture',platform:'Windows',agentVersion:'2.6.18',
  monitors:[{id:'display-0',name:'Primary',primary:true,width:1920,height:1080}],
  diagnostics:{capabilities:{commands:['input','shared-browser-input']}}
}});
await accept(root+'/viewer-bootstrap',{cookie:b.cookie});
sqlite.prepare('UPDATE realtime_streams SET agent_seen_at=? WHERE device_id=?').run(Date.now(),deviceId);
env.REALTIME_SFU_APP_ID = 'shared-input-fixture';
env.REALTIME_SFU_BEARER_TOKEN = randomUUID();
await accept(grant,{...pos(b.cookie,{email:'owner@example.test',canControl:true}),method:'PUT'});
const primary = await accept(root+'/realtime/start',pos(b.cookie,{viewerId:primaryViewer}),202);
const shared = await accept(root+'/realtime/start'+scope,pos(owner,{viewerId:sharedViewer}),202);
assert.ok(primary.control.isController);
assert.ok(shared.control.isController && shared.control.sharedInput);
assert.equal(primary.generation,shared.generation);
const observe = await accept(root+'/realtime/start'+scope,pos(owner,{viewerId:viewerOnly,viewOnly:true}),202);
assert.equal(observe.control.isController,false);
assert.equal((await accept(root+'/realtime/state'+scope+'&startup=1&viewerId='+sharedViewer,{cookie:owner})).control.sharedInput,true);
assert.equal((await accept(root+'/realtime/state'+scope+'&viewerId='+viewerOnly,{cookie:owner})).control.isController,false);
await accept(root+'/realtime/start',pos(a.cookie,{viewerId:'foreign',viewOnly:false}),404);
await accept(root+'/control/acquire'+scope,pos(owner,{viewerId:sharedViewer,force:true}));
const company = (await accept('/api/admin/security',{cookie:b.cookie})).current;
const platform = (await accept('/api/admin/security',{cookie:owner})).current;
const principal = (user, viewerId, name, supportAccess) => ({
  role:'input-viewer',id:name,deviceId,workspaceId:b.workspaceId,technicianId:user.technicianId,
  sessionId:user.sessionId,userId:user.userId,agentSocketId:'agent',viewerId,supportAccess,
  rateAt:Date.now(),rateCount:0,sequence:0
});
const p = principal(company,primaryViewer,'company',false);
const s = principal(platform,sharedViewer,'platform',true);
assert.equal((await liveInputAuthority(env,p)).sharedInput,false);
assert.equal((await liveInputAuthority(env,s)).sharedInput,true);
await assert.rejects(liveInputAuthority(env,{...s,viewerId:viewerOnly}),/permission expired/);
await assert.rejects(liveInputAuthority(env,{...s,supportAccess:false}),/permission expired/);

function socket(identity) {
  return {identity,sent:[],deserializeAttachment(){return this.identity;},serializeAttachment(v){this.identity={...v};},
    send(v){this.sent.push(JSON.parse(v));},close(){this.readyState=3;}};
}
const agent = socket({role:'input-agent',id:'agent',deviceId,sharedInput:true,secretHash:(await liveInputAuthority(env,p)).secret_hash});
const first = socket(p), second = socket(s);
const hub = new LiveInputHub({getWebSockets:()=>[agent,first,second]},env);
const batch = (sequence, events) => JSON.stringify({type:'input.batch',sequence,events});
await Promise.all([
  hub.message(first,batch(1,[{action:'key-state',key:'A',pressed:true}])),
  hub.message(second,batch(1,[{action:'click',button:'left',x:.2,y:.3}]))
]);
assert.deepEqual(agent.sent.map(msg=>[msg.channelId,msg.sequence]),[['company',1],['platform',1]]);
for (const channelId of ['company','platform'])
  await hub.message(agent,JSON.stringify({type:'input.result',channelId,sequence:1,ok:true}));
assert.equal(first.sent.at(-1).type,'input.result');
assert.equal(second.sent.at(-1).type,'input.result');
await hub.close(second);
assert.deepEqual(agent.sent.at(-1),{type:'input.release',channelId:'platform',closed:true});
await hub.message(first,batch(2,[{action:'key-state',key:'A',pressed:false}]));
assert.equal(agent.sent.at(-1).channelId,'company');
await accept(root+'/commands'+scope,pos(owner,{type:'input',payload:{action:'key',key:'A'}}),409);
await accept(root+'/control/release'+scope,pos(owner,{viewerId:sharedViewer}));
await assert.rejects(liveInputAuthority(env,s),/permission expired/);
assert.equal((await liveInputAuthority(env,p)).sharedInput,false);
await accept(root+'/control/acquire'+scope,pos(owner,{viewerId:sharedViewer}));
await accept(grant,{...pos(b.cookie,{email:'owner@example.test'}),method:'DELETE'});
await assert.rejects(liveInputAuthority(env,s),/permission expired/);
assert.equal((await liveInputAuthority(env,p)).sharedInput,false);

await accept(grant,{...pos(b.cookie,{email:'owner@example.test',canControl:true}),method:'PUT'});
const retained = await accept(root+'/realtime/start'+scope,pos(owner,{viewerId:sharedViewer}),202);
assert.equal(retained.control.sharedInput,true);
const stopped = await accept(root+'/realtime/stop',pos(b.cookie,{viewerId:primaryViewer,generation:primary.generation}));
assert.equal(stopped.streamStopped,false);
await assert.rejects(liveInputAuthority(env,p),/permission expired/);
assert.equal((await liveInputAuthority(env,s)).sharedInput,true,'Shared input must survive the first controller disconnecting');
console.log('Shared browser input passed: two authorized sessions, independent input and receipts, exact-socket disconnect, legacy command refusal, and release and grant revocation isolation.');
