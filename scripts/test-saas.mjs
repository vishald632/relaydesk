import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import worker from '../dist/server/index.js';
import {liveInputAuthority} from '../worker/live-input.js';
// Verify the additive migration preserves existing agents and grants one platform operator.
const legacy=new DatabaseSync(':memory:');
const migrations=(await readdir(new URL('../drizzle/',import.meta.url))).filter(name=>name.endsWith('.sql')).sort();
for(const name of migrations.filter(name=>name<'0017_saas_beta.sql'))legacy.exec((await readFile(new URL('../drizzle/'+name,import.meta.url),'utf8')).replaceAll('--> statement-breakpoint',''));
legacy.prepare("INSERT INTO technicians(id,user_id,email,name,role,status,created_at) VALUES('old-owner','old-user','old@example.test','Old owner','administrator','active',1),('old-admin','old-user-two','old-two@example.test','Old admin','administrator','active',2)").run();
legacy.prepare("INSERT INTO devices(id,owner_user_id,name,secret_hash,status,created_at) VALUES('old-device','old-user','Existing PC','existing-secret-hash','online',1)").run();
legacy.exec((await readFile(new URL('../drizzle/0017_saas_beta.sql',import.meta.url),'utf8')).replaceAll('--> statement-breakpoint',''));
assert.equal(legacy.prepare("SELECT secret_hash FROM devices WHERE id='old-device'").get().secret_hash,'existing-secret-hash');
assert.equal(legacy.prepare("SELECT workspace_id FROM devices WHERE id='old-device'").get().workspace_id,'global');
assert.equal(legacy.prepare("SELECT platform_admin FROM technicians WHERE id='old-owner'").get().platform_admin,1);
assert.equal(legacy.prepare("SELECT SUM(platform_admin) AS n FROM technicians").get().n,1);
legacy.close();
const sqlite=new DatabaseSync(':memory:');
for(const name of (await readdir(new URL('../drizzle/',import.meta.url))).filter(name=>name.endsWith('.sql')).sort())sqlite.exec((await readFile(new URL('../drizzle/'+name,import.meta.url),'utf8')).replaceAll('--> statement-breakpoint',''));
class Statement {
 constructor(sql){this.sql=sql;this.values=[];}
 bind(...values){this.values=values;return this;}
 async first(){return sqlite.prepare(this.sql).get(...this.values)||null;}
 async all(){return {results:sqlite.prepare(this.sql).all(...this.values)};}
 async run(){return this.runSync();}
 runSync(){const prepared=sqlite.prepare(this.sql);if(prepared.columns().length){const results=prepared.all(...this.values);return {success:true,results,meta:{changes:/^\s*SELECT\b/i.test(this.sql)?0:results.length}};}return {success:true,results:[],meta:{changes:Number(prepared.run(...this.values).changes)}};}
}
const DB={prepare:sql=>new Statement(sql),async batch(statements){sqlite.exec('BEGIN');try{const results=statements.map(statement=>statement.runSync());sqlite.exec('COMMIT');return results;}catch(error){sqlite.exec('ROLLBACK');throw error;}}};
const objects=new Map();
const BUCKET={async get(key){const bytes=objects.get(key);return bytes?{body:bytes}:null;},async put(key,body){objects.set(key,await new Response(body).text());},async delete(key){objects.delete(key);}};
const env={AUTH_MODE:'password',BOOTSTRAP_TOKEN:'a'.repeat(64),RELAYDESK_SECURITY_KEY:Buffer.alloc(32,7).toString('base64url'),DB,BUCKET};
async function request(path,{cookie='',method='GET',body,headers={},origin='https://support.example.test'}={}){
 return worker.fetch(new Request(origin+path,{method,headers:{...(cookie?{cookie}:{}),...(body!==undefined?{'content-type':'application/json'}:{}),...headers},...(body!==undefined?{body:JSON.stringify(body)}:{})}),env);
}
async function ok(path,options={},status=200){const response=await request(path,options);assert.equal(response.status,status,`${path}: ${await response.clone().text()}`);return response.json();}
const password='Beta-test-password-2026!';
await ok('/api/auth/bootstrap',{method:'POST',body:{token:env.BOOTSTRAP_TOKEN,email:'owner@example.test',password}});
async function login(email){const response=await request('/api/auth/login',{method:'POST',body:{email,password}});assert.equal(response.status,200,await response.clone().text());return response.headers.get('set-cookie').split(';')[0];}
const owner=await login('owner@example.test');
const ownerSummary=await ok('/api/admin/subscription',{cookie:owner});
assert.equal(ownerSummary.platformAdmin,true);assert.equal(ownerSummary.workspace.id,'global');assert.equal(ownerSummary.subscription.active,true);
await ok('/api/admin/saas/plans/mini',{cookie:owner,method:'PUT',body:{name:'Mini trial',deviceLimit:1,technicianLimit:2,trialDays:14}});
assert.equal((await request('/api/admin/saas/workspaces',{cookie:owner,method:'POST',headers:{origin:'https://evil.test'},body:{name:'bad',adminEmail:'bad@example.test'}})).status,403);
assert.equal((await request('/api/admin/saas/workspaces')).status,401);
async function company(name,email){
 const created=await ok('/api/admin/saas/workspaces',{cookie:owner,method:'POST',body:{name,adminEmail:email,planId:'mini'}},201);
 assert.equal(created.paymentRequired,true);
 const pending=sqlite.prepare('SELECT * FROM workspace_subscriptions WHERE workspace_id=?').get(created.workspaceId);
 assert.equal(pending.status,'past_due');assert.equal(pending.expires_at,0);
 const token=new URL(created.setupUrl).hash.slice('#token='.length);
 await ok('/api/auth/reset',{method:'POST',body:{token,password}});
 assert.equal((await request('/api/auth/reset',{method:'POST',body:{token,password}})).status,400,'Setup link replay accepted');
 const cookie=await login(email);
 assert.equal((await ok('/api/admin/subscription',{cookie})).subscription.active,false);
 const enroll=()=>request('/api/admin/agents',{cookie,method:'POST',body:{name:'Payment required'}});
 assert.equal((await enroll()).status,402);
 // A legacy future trial date cannot grant access either.
 sqlite.prepare("UPDATE workspace_subscriptions SET status='trialing',expires_at=?,updated_by='fixture' WHERE workspace_id=?").run(Date.now()+14*86400000,created.workspaceId);
 const legacy=(await ok('/api/admin/subscription',{cookie})).subscription;
 assert.equal(legacy.active,false);assert.equal(legacy.status,'past_due');assert.equal((await enroll()).status,402);
 sqlite.prepare("UPDATE workspace_subscriptions SET status='active' WHERE workspace_id=?").run(created.workspaceId);
 return {...created,cookie};
}
const a=await company('Company Alpha','alpha@example.test'),b=await company('Company Bravo','bravo@example.test');
assert.notEqual(a.workspaceId,b.workspaceId);
for(const c of [a,b]){
 const summary=await ok('/api/admin/subscription',{cookie:c.cookie});assert.equal(summary.workspace.id,c.workspaceId);assert.equal(summary.platformAdmin,false);assert.equal(summary.subscription.status,'active');assert.deepEqual(summary.usage,{devices:0,technicians:1});
 assert.equal((await request('/api/admin/saas/workspaces',{cookie:c.cookie})).status,403);
 assert.equal((await request('/api/admin/saas/plans/mini',{cookie:c.cookie,method:'PUT',body:{name:'cheat',deviceLimit:999,technicianLimit:999,trialDays:90}})).status,403);
 assert.equal((await request('/api/admin/saas/subscriptions/'+c.workspaceId,{cookie:c.cookie,method:'PATCH',body:{status:'active'}})).status,403);
}
const [one,two]=await Promise.all([request('/api/admin/agents',{cookie:a.cookie,method:'POST',body:{name:'Alpha race one'}}),request('/api/admin/agents',{cookie:a.cookie,method:'POST',body:{name:'Alpha race two'}})]);
assert.deepEqual([one.status,two.status].sort(),[201,409],'Simultaneous enrollments exceeded limit');
const alphaDevice=await (one.status===201?one:two).json();
const bravoDevice=await ok('/api/admin/agents',{cookie:b.cookie,method:'POST',body:{name:'Bravo device'}},201);
assert.equal(sqlite.prepare('SELECT workspace_id FROM devices WHERE id=?').get(alphaDevice.agentId).workspace_id,a.workspaceId);
for(const [current,foreign] of [[a,bravoDevice],[b,alphaDevice]]){
 const overview=await ok('/api/admin/overview',{cookie:current.cookie});assert.equal(overview.devices.length,1);assert.ok(!overview.devices.some(device=>device.id===foreign.agentId));
 for(const suffix of ['/viewer-bootstrap','/diagnostics','/operations','/wake-settings','/frame','/realtime/state','/control/state','/files/transfers'])assert.equal((await request('/api/admin/devices/'+foreign.agentId+suffix,{cookie:current.cookie})).status,404,`Cross-company ${suffix}`);
 const audit=await ok('/api/admin/audit',{cookie:current.cookie});assert.ok(!JSON.stringify(audit).includes(foreign.agentId));
 const csv=await request('/api/admin/audit.csv',{cookie:current.cookie});assert.equal(csv.status,200);assert.ok(!(await csv.text()).includes(foreign.agentId));
 assert.equal((await request('/api/admin/devices/'+foreign.agentId+'/revoke',{cookie:current.cookie,method:'POST',body:{}})).status,404);
}
const employee=await ok('/api/admin/security/technicians',{cookie:a.cookie,method:'POST',body:{email:'alpha-employee@example.test',name:'Alpha employee',role:'technician',workspaceId:b.workspaceId,platformAdmin:true}});
const stored=sqlite.prepare('SELECT * FROM technicians WHERE id=?').get(employee.technicianId);assert.equal(stored.workspace_id,a.workspaceId);assert.equal(stored.platform_admin,0);
assert.equal((await request('/api/admin/security/technicians',{cookie:a.cookie,method:'POST',body:{email:'alpha-extra@example.test',role:'viewer'}})).status,409);
assert.equal((await request('/api/admin/security/technicians',{cookie:a.cookie,method:'POST',body:{email:'bravo@example.test',role:'administrator'}})).status,409);
assert.equal((await request('/api/admin/security/technicians/'+b.administratorId,{cookie:a.cookie,method:'PATCH',body:{role:'viewer',status:'disabled'}})).status,404);
const securityA=await ok('/api/admin/security',{cookie:a.cookie}),securityB=await ok('/api/admin/security',{cookie:b.cookie});
assert.ok(securityA.technicians.every(tech=>!tech.email.includes('bravo')));assert.equal(securityA.current.platformAdmin,false);
assert.equal((await request('/api/admin/security/sessions/'+securityB.current.sessionId+'/revoke',{cookie:a.cookie,method:'POST',body:{}})).status,404);
assert.equal((await request('/api/admin/security/password-link',{cookie:a.cookie,method:'POST',body:{technicianId:b.administratorId,currentPassword:password}})).status,404);
const groupB=await ok('/api/admin/security/groups',{cookie:b.cookie,method:'POST',body:{name:'Bravo group',deviceIds:[bravoDevice.agentId]}});
assert.equal((await request('/api/admin/security/groups',{cookie:a.cookie,method:'POST',body:{id:groupB.groupId,name:'Alpha overwrite',deviceIds:[]}})).status,404);
assert.equal((await request('/api/admin/security/groups',{cookie:a.cookie,method:'POST',body:{name:'Bad cross group',deviceIds:[bravoDevice.agentId]}})).status,404);
await ok('/api/admin/security/permissions',{cookie:a.cookie,method:'POST',body:{technicianId:employee.technicianId,deviceIds:[alphaDevice.agentId],canControl:true}});
assert.equal((await request('/api/admin/security/permissions',{cookie:a.cookie,method:'POST',body:{technicianId:employee.technicianId,deviceIds:[bravoDevice.agentId],canControl:true}})).status,404);
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM device_permissions WHERE technician_id=?').get(employee.technicianId).n,1,'Invalid request erased prior permissions');
assert.equal((await request('/api/admin/security/permissions',{cookie:a.cookie,method:'POST',body:{technicianId:employee.technicianId,groupIds:[groupB.groupId]}})).status,404);
await ok('/api/admin/security/settings',{cookie:a.cookie,method:'POST',body:{sessionTimeoutMinutes:90,ipAllowlist:''}});
assert.equal((await ok('/api/admin/security',{cookie:b.cookie})).settings.sessionTimeoutMinutes,30);
await ok('/api/admin/recording-policy',{cookie:a.cookie,method:'POST',body:{enabled:true,retentionDays:14,allowDownload:true,maxDurationMinutes:20}});
assert.equal((await ok('/api/admin/recording-policy',{cookie:b.cookie})).enabled,false);
const now=Date.now();
for(const [c,d] of [[a,alphaDevice],[b,bravoDevice]]){
 sqlite.prepare("INSERT INTO session_recordings(id,device_id,actor_user_id,status,started_at,expires_at) VALUES(?,?,?,'recording',?,?)").run('record-'+c.workspaceId,d.agentId,c.workspaceId,now,now+86400000);
 sqlite.prepare("INSERT INTO automation_jobs(id,name,operation_type,created_by,created_at,workspace_id) VALUES(?,?,'inventory-refresh',?,?,?)").run('job-'+c.workspaceId,'job '+c.workspaceId,c.workspaceId,now,c.workspaceId);
 sqlite.prepare("INSERT INTO connection_events(id,device_id,viewer_id,generation,source,layer,code,severity,message,detail_json,created_at) VALUES(?,?,?,1,'browser','media','first_frame','info','ready','{}',?)").run('event-'+c.workspaceId,d.agentId,'test-viewer',now);
}
for(const c of [a,b]){
 assert.equal((await ok('/api/admin/recordings',{cookie:c.cookie})).recordings.length,1);
 assert.equal((await ok('/api/admin/automations',{cookie:c.cookie})).jobs.length,1);
 assert.equal((await ok('/api/admin/connection-events',{cookie:c.cookie})).events.length,1);
 assert.equal((await request('/api/admin/installer-package',{cookie:c.cookie})).status,200,'Customer cannot check shared installer readiness');
 assert.equal((await request('/api/admin/installer-package',{cookie:c.cookie,method:'POST',body:{}})).status,403);
 assert.equal((await request('/api/admin/update-rollout',{cookie:c.cookie,method:'POST',body:{}})).status,403);
}
// A platform owner needs a current grant from the company before opening screens or deleting recordings.
const support = "/api/admin/platform-support";
const scoped = (path, company = a) => path + "?supportCompany=" + encodeURIComponent(company.workspaceId);
const alphaViewer = "/api/admin/devices/" + alphaDevice.agentId + "/viewer-bootstrap";
const bravoViewer = "/api/admin/devices/" + bravoDevice.agentId + "/viewer-bootstrap";
const savedId = "saved-company-recording", savedKey = "recordings/test/saved.webm";
sqlite.prepare("INSERT INTO session_recordings(id,device_id,actor_user_id,status,started_at,expires_at,object_key) VALUES(?,?,?,'completed',?,?,?)").run(savedId,alphaDevice.agentId,a.workspaceId,now,now+60_000,savedKey);
await env.BUCKET.put(savedKey, "test data");
const savedPath = "/api/admin/recordings/" + savedId;
assert.equal((await request(scoped(alphaViewer), {cookie:owner})).status,403);
assert.equal((await request(savedPath, {cookie:b.cookie,method:"DELETE"})).status,404);
assert.equal((await request(scoped(alphaViewer), {cookie:a.cookie})).status,403);
assert.equal((await request(support, {cookie:owner, method:"PUT",body:{email:"owner@example.test"}})).status,403);
await ok(support,{cookie:a.cookie,method:"PUT",body:{email:"owner@example.test"}});
let delegated = await ok(scoped(alphaViewer),{cookie:owner});
assert.equal(delegated.current.role,"viewer");
assert.equal(delegated.device.permissions.canControl,false);
// The company grant is reused for each attach. Different signed-in viewers share one publisher.
env.REALTIME_SFU_APP_ID = "fixture-realtime-app";
env.REALTIME_SFU_BEARER_TOKEN = "fixture-realtime-token";
sqlite.prepare("UPDATE realtime_streams SET desired_active=1, generation=21, lease_until=? WHERE device_id=?")
  .run(Date.now()+60_000,alphaDevice.agentId);
const startPath = "/api/admin/devices/" + alphaDevice.agentId + "/realtime/start";
try {
  const viewers = await Promise.all([
    ok(scoped(startPath), {cookie:owner,method:"POST",body:{viewerId:"approved-owner-view"}},202),
    ok(startPath, {cookie:a.cookie,method:"POST",body:{viewerId:"company-view",viewOnly:true}},202),
    ok(scoped(startPath), {cookie:owner,method:"POST",body:{viewerId:"approved-owner-second-view"}},202),
  ]);
  assert.ok(viewers.every(viewer=>viewer.generation===21 && !viewer.control.isController));
  const attached = sqlite.prepare("SELECT owner_user_id FROM realtime_viewer_leases WHERE device_id=?").all(alphaDevice.agentId);
  assert.equal(attached.length,3);
  assert.equal(new Set(attached.map(viewer=>viewer.owner_user_id)).size,2);
  const stopped = await ok(scoped(startPath.replace(/start$/, "stop")), {cookie:owner,method:"POST",body:{viewerId:"approved-owner-view",generation:21}});
  assert.equal(stopped.streamStopped,false);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM realtime_viewer_leases WHERE device_id=?").get(alphaDevice.agentId).count,2);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM device_control_leases WHERE device_id=?").get(alphaDevice.agentId).count,0);
} finally {
  delete env.REALTIME_SFU_APP_ID;
  delete env.REALTIME_SFU_BEARER_TOKEN;
  sqlite.prepare("DELETE FROM realtime_viewer_leases WHERE device_id=?").run(alphaDevice.agentId);
  sqlite.prepare("UPDATE realtime_streams SET desired_active=0, generation=0, lease_until=0 WHERE device_id=?").run(alphaDevice.agentId);
}

assert.equal((await request(scoped(bravoViewer),{cookie:owner})).status,404);
assert.equal((await request(scoped(bravoViewer,b),{cookie:owner})).status,403);
assert.equal((await request(scoped("/api/admin/security"),{cookie:owner})).status,403);
assert.equal((await request(scoped(savedPath),{cookie:owner,method:"DELETE"})).status,403);
await ok(support,{cookie:a.cookie,method:"PUT",body:{email:"owner@example.test",canControl:true,canRecord:true,canDeleteRecordings:true}});
delegated = await ok(scoped(alphaViewer),{cookie:owner});
assert.equal(delegated.current.role,"technician");
assert.equal(delegated.device.permissions.canControl,true);
assert.equal((await request(scoped("/api/admin/recording-policy"),{cookie:owner,method:"POST",body:{enabled:false}})).status,403);
assert.equal((await request(scoped("/api/admin/devices/"+alphaDevice.agentId+"/commands"),{cookie:owner,method:"POST",body:{type:"privacy-screen",payload:{enabled:true}}})).status,403);
assert.equal((await ok(scoped("/api/admin/recordings"),{cookie:owner})).recordings.some(row=>row.id===savedId),true);
const originalDelete = env.BUCKET.delete;
env.BUCKET.delete = async key => { if (key === savedKey) throw new Error("Temporary storage failure"); return originalDelete(key); };
try {
  const pending = await ok(scoped(savedPath),{cookie:owner,method:"DELETE"},202);
  assert.equal(pending.storageDeletionPending,true);
  assert.equal((await request(scoped(savedPath+"/content"),{cookie:owner})).status,404);
  assert.ok(await env.BUCKET.get(savedKey));
} finally { env.BUCKET.delete = originalDelete; }
await ok(scoped(savedPath),{cookie:owner,method:"DELETE"});
await ok(scoped(savedPath),{cookie:owner,method:"DELETE"});
assert.equal(await env.BUCKET.get(savedKey),null);
assert.equal((await request(scoped(savedPath+"/content"),{cookie:owner})).status,404);
assert.equal((await ok(scoped("/api/admin/recordings"),{cookie:owner})).recordings.some(row=>row.id===savedId),false);
assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM audit_events WHERE action='recording.deleted' AND workspace_id=?").get(a.workspaceId).count,1);
const controllingOwner = sqlite.prepare("SELECT id, user_id FROM technicians WHERE email = 'owner@example.test'").get();
const controllingSession = sqlite.prepare("SELECT id FROM security_sessions WHERE user_id=? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1").get(controllingOwner.user_id);
const inputIdentity = {supportAccess:true, workspaceId:a.workspaceId, deviceId:alphaDevice.agentId, technicianId:controllingOwner.id, sessionId:controllingSession.id, userId:controllingOwner.user_id};
sqlite.prepare(`INSERT OR REPLACE INTO device_control_leases
  (device_id, session_id, technician_id, technician_name, acquired_at, last_seen_at, expires_at) VALUES (?,?,?,?,?,?,?)`)
  .run(alphaDevice.agentId, controllingSession.id, controllingOwner.id, "Owner", Date.now(), Date.now(), Date.now()+20_000);
assert.ok(await liveInputAuthority(env,inputIdentity));
await assert.rejects(liveInputAuthority(env,{...inputIdentity,supportAccess:false}));
await ok(support,{cookie:a.cookie,method:"DELETE",body:{email:"owner@example.test"}});
await assert.rejects(liveInputAuthority(env,inputIdentity));
assert.equal((await request(scoped(alphaViewer),{cookie:owner})).status,403);
assert.equal((await request(alphaViewer,{cookie:a.cookie})).status,200);
console.log("Company support grants passed: tenant approval, simultaneous viewers, view/control separation, scoped recording deletion, audit, and revocation.");

// Expiry blocks new remote actions without removing agents, credentials or reports.
sqlite.prepare('UPDATE workspace_subscriptions SET expires_at=? WHERE workspace_id=?').run(now-1000,a.workspaceId);
assert.equal((await ok('/api/admin/subscription',{cookie:a.cookie})).subscription.status,'expired');
for(const path of ['/api/admin/agents','/api/admin/install-invites','/api/admin/sessions','/api/admin/devices/'+alphaDevice.agentId+'/realtime/start','/api/admin/devices/'+alphaDevice.agentId+'/commands'])assert.equal((await request(path,{cookie:a.cookie,method:'POST',body:{name:'expired',type:'screenshot-request',payload:{}}})).status,402,path);
assert.equal((await request('/api/admin/overview',{cookie:a.cookie})).status,200);
const agentResponse=await request('/api/agent/heartbeat?agentId='+alphaDevice.agentId,{method:'POST',headers:{authorization:'Bearer '+alphaDevice.config.secret},body:{hostname:'ALPHA',agentVersion:'2.6.11',platform:'windows'}});assert.equal(agentResponse.status,200,'Expiry broke agent health reporting');
assert.equal((await request('/api/admin/devices/'+alphaDevice.agentId+'/commands',{cookie:a.cookie,method:'POST',body:{type:'privacy-screen',payload:{enabled:false}}})).status,202,'Expiry blocked privacy release');
const companyBefore=(await ok('/api/admin/saas/workspaces',{cookie:owner})).workspaces.find(row=>row.id===a.workspaceId);
const change={revision:companyBefore.subscription.revision,planId:'mini',status:'active',workspaceStatus:'active',expiresAt:now+30*86400000,reason:'Manual beta renewal test'};
await ok('/api/admin/saas/subscriptions/'+a.workspaceId,{cookie:owner,method:'PATCH',body:change});
assert.equal((await request('/api/admin/saas/subscriptions/'+a.workspaceId,{cookie:owner,method:'PATCH',body:{...change,workspaceStatus:'suspended'}})).status,409,'Stale billing edit accepted');
assert.equal(sqlite.prepare('SELECT status FROM workspaces WHERE id=?').get(a.workspaceId).status,'active','Stale billing edit changed workspace');
assert.equal((await ok('/api/admin/subscription',{cookie:a.cookie})).subscription.active,true);
assert.ok(!(await ok('/api/admin/subscription',{cookie:a.cookie})).events.some(event=>event.detail.reason));
assert.ok((await ok('/api/admin/subscription',{cookie:a.cookie})).events.some(event=>event.detail.status==='active'));
assert.equal((await request('/api/admin/saas/subscriptions/global',{cookie:owner,method:'PATCH',body:change})).status,409);
assert.equal((await request('/api/admin/saas/workspaces/'+a.workspaceId+'/setup-link',{cookie:owner,method:'POST',body:{}})).status,409,'Onboarding link reset an existing password');
// A renewed onboarding link invalidates the old one and cannot reset configured accounts.
const pending=await ok('/api/admin/saas/workspaces',{cookie:owner,method:'POST',body:{name:'Pending setup',adminEmail:'pending@example.test',planId:'mini'}},201);
const renewed=await ok('/api/admin/saas/workspaces/'+pending.workspaceId+'/setup-link',{cookie:owner,method:'POST',body:{}});
assert.equal((await request('/api/auth/reset',{method:'POST',body:{token:new URL(pending.setupUrl).hash.slice(7),password}})).status,400);
await ok('/api/auth/reset',{method:'POST',body:{token:new URL(renewed.setupUrl).hash.slice(7),password}});
// Database guards also prevent unsafe moves and last-administrator loss.
assert.throws(()=>sqlite.prepare('UPDATE devices SET workspace_id=? WHERE id=?').run(b.workspaceId,alphaDevice.agentId),/SAAS_WORKSPACE_IMMUTABLE/);
assert.throws(()=>sqlite.prepare("UPDATE technicians SET status='disabled' WHERE id=?").run(b.administratorId),/SAAS_LAST_ADMIN/);
const beforeRevision=sqlite.prepare('SELECT revision FROM workspace_subscriptions WHERE workspace_id=?').get(a.workspaceId).revision;
const competing=await Promise.all([request('/api/admin/saas/subscriptions/'+a.workspaceId,{cookie:owner,method:'PATCH',body:{...change,revision:beforeRevision,reason:'Concurrent active renewal',workspaceStatus:'active'}}),request('/api/admin/saas/subscriptions/'+a.workspaceId,{cookie:owner,method:'PATCH',body:{...change,revision:beforeRevision,reason:'Concurrent suspension review',workspaceStatus:'suspended'}})]);
assert.deepEqual(competing.map(response=>response.status).sort(),[200,409]);
assert.equal(sqlite.prepare('SELECT revision FROM workspace_subscriptions WHERE workspace_id=?').get(a.workspaceId).revision,beforeRevision+1);
const winner=competing[0].status===200?'active':'suspended';assert.equal(sqlite.prepare('SELECT status FROM workspaces WHERE id=?').get(a.workspaceId).status,winner);
console.log('SaaS beta integration passed: atomic limits, company isolation across devices/security/groups/reports/recordings/automation, scoped policies, trials/expiry, safe releases, agent health, manual renewal and stale-edit protection.');

// Reused by the temporary browser verification server, never by the production Worker.
export {sqlite,env,request,owner,a,b,alphaDevice,bravoDevice};

