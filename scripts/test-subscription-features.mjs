import assert from 'node:assert/strict';
import {sqlite,request,owner,a,b,bravoDevice} from './test-saas.mjs';
import worker from '../dist/server/index.js';
import {env} from './test-saas.mjs';
import {featureDefinitions,commandFeature} from '../worker/plan-features.js';
const result=async(path,options={},status=200)=>{const r=await request(path,options);assert.equal(r.status,status,await r.clone().text());return r.json()};
const summary=await result('/api/admin/subscription',{cookie:b.cookie});
assert.deepEqual(summary.plans.map(plan=>plan.id),['mini'],'Customer received other plans');
assert.ok(Object.values(summary.subscription.features).every(Boolean),'Existing plan lost features during migration');
assert.equal((await request('/api/admin/release-readiness',{cookie:b.cookie})).status,403);
assert.equal((await request('/api/admin/installer-package',{cookie:b.cookie,method:'POST',body:{}})).status,403);
const device=sqlite.prepare('SELECT id FROM devices WHERE workspace_id=?').get(b.workspaceId).id;
const features=Object.fromEntries(Object.keys(featureDefinitions).map(key=>[key,true]));
const save=async(next)=>result('/api/admin/saas/plans/mini',{cookie:owner,method:'PUT',body:{name:'Starter test',deviceLimit:1,technicianLimit:2,trialDays:14,features:next,priceMinor:49900,currency:'INR',billingInterval:'month'}});
for(const [feature,path,body] of [
 ['screenBlank',`/api/admin/devices/${device}/commands`,{type:'privacy-screen',payload:{enabled:true}}],
 ['localInputBlock',`/api/admin/devices/${device}/commands`,{type:'local-input',payload:{enabled:true}}],
 ['clipboard',`/api/admin/devices/${device}/commands`,{type:'clipboard-set',payload:{text:'test'}}],
 ['remoteControl',`/api/admin/devices/${device}/control/acquire`,{}],
 ['remoteView',`/api/admin/devices/${device}/realtime/start`,{}],
 ['nativeViewer',`/api/admin/devices/${device}/native-launch`,{}],
 ['fileTransfer',`/api/admin/devices/${device}/files/request`,{remotePath:'C:\\test.txt'}],
 ['recording','/api/admin/recordings',{deviceId:device,reason:'test'}],
 ['automation','/api/admin/automations',{}],
 ['operations',`/api/admin/devices/${device}/operations`,{}],
 ['operations',`/api/admin/devices/${device}/repair`,{}],
 ['wakeOnLan',`/api/admin/devices/${device}/wake`,{}],
 ['enrollment','/api/admin/install-invites',{name:'denied'}],
]) {
 await save({...features,[feature]:false});
 await result(path,{cookie:b.cookie,method:'POST',body},403);
 assert.equal((await result('/api/admin/subscription',{cookie:b.cookie})).subscription.features[feature],false);
}
await save({...features,screenBlank:false,localInputBlock:false,clipboard:false});
sqlite.prepare("INSERT INTO commands(id,device_id,actor_user_id,type,payload_json,status,created_at,attempts) VALUES('feature-stale',?,'test','clipboard-set','{}','pending',?,0)").run(device,Date.now());
const delivered=await result(`/api/agent/commands?agentId=${device}`,{headers:{authorization:'Bearer '+bravoDevice.config.secret}});
assert.ok(!delivered.commands.some(command=>command.id==='feature-stale'));
assert.equal(sqlite.prepare("SELECT status FROM commands WHERE id='feature-stale'").get().status,'expired');
const safety=await result(`/api/admin/devices/${device}/commands`,{cookie:b.cookie,method:'POST',body:{type:'privacy-screen',payload:{enabled:false}}},202);
assert.ok(safety.commandId,'Feature removal blocked safety release');
await result(`/api/admin/devices/${device}/commands`,{cookie:b.cookie,method:'POST',body:{type:'local-input',payload:{enabled:false}}},202);
const configured=await result('/api/admin/subscription',{cookie:b.cookie});
assert.equal(configured.subscription.priceMinor,49900);
assert.equal(configured.subscription.currency,'INR');
assert.equal(configured.plans.length,1);
assert.equal(commandFeature('operation-run',{automationJobId:'job'}),'automation');
assert.equal(commandFeature('file-upload',{}),'fileTransfer');
await result('/api/admin/saas/plans/mini',{cookie:owner,method:'PUT',body:{name:'bad',deviceLimit:1,technicianLimit:2,trialDays:14,features:{platformAdmin:true}}},400);
await result('/api/admin/saas/plans/mini',{cookie:b.cookie,method:'PUT',body:{name:'bad'}},403);
await save(features);
const launch=await result(`/api/admin/devices/${device}/native-launch`,{cookie:b.cookie,method:'POST',body:{viewOnly:true}});
const redeemed=await result('/api/native/launch/redeem',{method:'POST',body:{ticket:new URL(launch.uri).searchParams.get('ticket')}});
// Downgrade reconciliation cancels queued commands, invalidates native sessions,
// and releases control/privacy without revoking the customer's login or agent.
sqlite.prepare("INSERT INTO device_control_leases(device_id,session_id,technician_id,technician_name,acquired_at,last_seen_at,expires_at) VALUES(?,?,?,?,?,?,?)").run(device,'fake-session',b.administratorId,'fake-user',Date.now(),Date.now(),Date.now()+30000);
sqlite.prepare("INSERT INTO commands(id,device_id,actor_user_id,type,payload_json,status,created_at,attempts) VALUES('before-restriction',?,'fake-user','input','{}','pending',?,0)").run(device,Date.now());
await save({...features,remoteView:false});
assert.equal(sqlite.prepare("SELECT status FROM commands WHERE id='before-restriction'").get().status,'expired');
await result(`/api/admin/devices/${device}/commands`,{cookie:b.cookie,method:'POST',body:{type:'input',payload:{action:'click',x:0.5,y:0.5}}},403);
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM device_control_leases WHERE device_id=?').get(device).n,0);
assert.equal((await request(`/api/admin/devices/${device}/viewer-bootstrap`,{headers:{authorization:'RelayDesk-Launch '+redeemed.sessionToken}})).status,401);
assert.equal((await request('/api/admin/overview',{cookie:b.cookie})).status,200);
assert.equal(sqlite.prepare('SELECT revoked_at FROM devices WHERE id=?').get(device).revoked_at,null);
await save(features);
// Hourly cleanup is independent of a customer visiting the recordings page.
const pending=[];
await worker.scheduled({},env,{waitUntil:promise=>pending.push(promise)});
await Promise.all(pending);
console.log('Subscription features passed: default access, assigned-plan privacy, owner-only publishing/readiness, all feature gates, pricing, plan edits, safety releases, downgrade reconciliation and scheduled cleanup.');
