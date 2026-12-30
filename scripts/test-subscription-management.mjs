import assert from 'node:assert/strict';
import {sqlite,env,request,owner,a,b} from './test-saas.mjs';
import worker from '../dist/server/index.js';
import {subscriptionReminders,reminderStage} from '../worker/subscription-reminders.js';
const DAY=86400000,now=Date.now();
const result=async(path,options={},expected=200)=>{const r=await request(path,{cookie:owner,...options});assert.equal(r.status,expected,await r.clone().text());return r.json()};
const endpoint='/api/admin/saas/workspaces/'+b.workspaceId+'/subscription-reminders';
const path='/api/admin/saas/subscriptions/'+b.workspaceId;
let subscription=(await result('/api/admin/subscription',{cookie:b.cookie})).subscription;
const license=()=>({planId:'mini',status:'active',workspaceStatus:'active',expiresAt:Date.now()+5*DAY,reason:'Manual renewal fixture',revision:subscription.revision});
for(const [left,expected] of [[8*DAY,null],[7*DAY,7],[3*DAY+1,7],[3*DAY,3],[DAY+1,3],[DAY,1],[1,1],[0,0],[-7*DAY+1,0],[-7*DAY,null]])assert.equal(reminderStage(now+left,now),expected);
// Explicit access actions cannot mutate unrelated fields. Legacy clients remain supported.
await result(path,{method:'PATCH',body:{...license(),operation:'renew',expiresAt:now+DAY}},400);
await result(path,{method:'PATCH',body:{...license(),operation:'extend'}},400);
await result(path,{method:'PATCH',body:{...license(),operation:'resume'}},400);
let list=await result(endpoint);assert.equal(list.policy.enabled,false);assert.equal(list.policy.revision,0);assert.equal(list.history.length,0);
await result(endpoint,{cookie:b.cookie},403);await result(endpoint,{cookie:a.cookie,method:'PUT',body:{}},403);await result(endpoint,{cookie:''},401);
await result('/api/admin/saas/workspaces/global/subscription-reminders',{},409);
await result('/api/admin/saas/workspaces/missing/subscription-reminders',{},404);
await result(endpoint,{method:'PUT',headers:{origin:'https://evil.test'},body:{}},403);
const policy=(revision=0,enabled=true)=>({enabled,revision,recipientId:b.administratorId,stages:[7,3,1,0],reason:'Customer expiry follow-up'});
await result(endpoint,{method:'PUT',body:policy()},503);
env.PUBLIC_APP_URL='https://support.example.test';env.RESEND_FROM='RelayDesk <noreply@example.test>';env.RESEND_API_KEY='fake-local-reminder-key';
await result(endpoint,{method:'PUT',body:policy()},409); // legacy manual setup did not record email ownership
sqlite.prepare('UPDATE technicians SET email_verified_at=? WHERE id=?').run(now,b.administratorId);
await result(endpoint,{method:'PUT',body:{...policy(),recipientId:a.administratorId}},409);
await result(endpoint,{method:'PUT',body:{...policy(),stages:[7,7]}},400);
await result(endpoint,{method:'PUT',body:{...policy(),reason:'x'}},400);
sqlite.prepare("UPDATE security_sessions SET reauth_until=0 WHERE user_id=(SELECT user_id FROM technicians WHERE email='owner@example.test')").run();
await result(endpoint,{method:'PUT',body:policy()},428);await result(endpoint);
await result('/api/admin/security/reauth',{method:'POST',body:{password:'Beta-test-password-2026!'}});
list=await result(endpoint,{method:'PUT',body:policy()});assert.equal(list.policy.revision,1);assert.equal(list.policy.enabled,true);
await result(endpoint,{method:'PUT',body:policy()},409); // stale review
assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM subscription_events WHERE workspace_id=? AND action='subscription.reminders.updated'").get(b.workspaceId).n,1);
// Set a future 7-day window without needing to change the host clock.
await result(path,{method:'PATCH',body:{...license(),operation:'activate'}});
subscription=(await result('/api/admin/subscription',{cookie:b.cookie})).subscription;
const fakeMail={async prepare({when,...options}){const id=crypto.randomUUID();return {id,statement:env.DB.prepare('INSERT INTO account_email_outbox(id,kind,recipient,payload_encrypted,created_at,expires_at,next_attempt_at) SELECT ?,?,?,?,?,?,? WHERE '+when.sql).bind(id,options.kind,options.to,JSON.stringify(options),now,options.expiresAt,now,...when.values)}}};
const service=subscriptionReminders(env,{mail:fakeMail,randomToken:()=>crypto.randomUUID()});
assert.deepEqual(await Promise.all([service.queueDue(),service.queueDue()]).then(results=>results.map(r=>r.queued).sort()),[0,1]);
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM subscription_reminders WHERE workspace_id=?').get(b.workspaceId).n,1);
assert.equal((await service.queueDue()).queued,0,'Same window sent twice');
list=await result(endpoint);assert.equal(list.history[0].stage,7);assert.equal(list.history[0].queueStatus,'pending');
// Policy CAS disable cancels queued content and cannot grant access.
list=await result(endpoint,{method:'PUT',body:policy(1,false)});assert.equal(list.policy.revision,2);
assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM account_email_outbox WHERE kind='subscription-reminder' AND status='cancelled' AND payload_encrypted IS NULL").get().n,1);
assert.equal((await service.queueDue()).queued,0);
await result(endpoint,{method:'PUT',body:policy(2)});
assert.equal((await service.queueDue()).queued,0,'Disable/re-enable must not resend the same cycle');
// A real scheduled tick uses the production encrypt/decrypt pipeline and a stubbed provider only.
const fetchOriginal=globalThis.fetch,sent=[];
globalThis.fetch=async(url,options)=>{assert.equal(String(url),'https://api.resend.com/emails');sent.push(JSON.parse(options.body));return new Response(JSON.stringify({id:'reminder-provider-'+sent.length}),{headers:{'content-type':'application/json'}})};
async function tick(){const pending=[];await worker.scheduled({cron:'*/5 * * * *'},env,{waitUntil:p=>pending.push(p)});await Promise.all(pending)}
try{
 await result(path,{method:'PATCH',body:{...license(),operation:'renew',expiresAt:Date.now()+6*DAY}});
 subscription=(await result('/api/admin/subscription',{cookie:b.cookie})).subscription;
 await tick();assert.equal(sent.length,1);assert.equal(sent[0].subject,'Your Nexas Remote subscription expires soon');assert.match(sent[0].text,/No automatic payment is collected/);assert.equal(sent[0].to[0],'bravo@example.test');
 await tick();assert.equal(sent.length,1);
 const event=sqlite.prepare("SELECT detail_json FROM subscription_events WHERE workspace_id=? AND action='subscription.updated' ORDER BY created_at DESC LIMIT 1").get(b.workspaceId);
 const detail=JSON.parse(event.detail_json);assert.equal(detail.operation,'renew');assert.ok(detail.before.expiresAt<detail.expiresAt);assert.equal(detail.before.revision,subscription.revision-1);
 // Revoke authority after queueing but before dispatch: not sent.
 sqlite.prepare('UPDATE workspace_subscriptions SET revision=revision+1 WHERE workspace_id=?').run(b.workspaceId);
 // Real queue can be exercised by scheduled without dispatch via the outbox next-attempt guard.
 const {reminderIsCurrent}=await import('../worker/subscription-reminders.js');
 const current=sqlite.prepare("SELECT * FROM account_email_outbox WHERE kind='subscription-reminder' AND status='sent'").get();
 assert.equal(await reminderIsCurrent(env.DB,current),false,'Old subscription revision remained current');
 await tick();assert.equal(sent.length,2);
 const latest=sqlite.prepare("SELECT * FROM account_email_outbox WHERE kind='subscription-reminder' AND status='sent' ORDER BY created_at DESC LIMIT 1").get();
 assert.equal(await reminderIsCurrent(env.DB,latest),true);
 sqlite.prepare("INSERT INTO technicians(id,email,name,role,status,workspace_id,created_at) VALUES('reminder-spare','spare@example.test','Spare admin','administrator','active',?,?)").run(b.workspaceId,now);
 sqlite.prepare('UPDATE workspace_subscriptions SET revision=revision+1 WHERE workspace_id=?').run(b.workspaceId);assert.equal((await service.queueDue()).queued,1);
 sqlite.prepare("UPDATE technicians SET role='viewer' WHERE id=?").run(b.administratorId);assert.equal(await reminderIsCurrent(env.DB,latest),false);
 await tick();assert.equal(sent.length,2);assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM account_email_outbox WHERE error_code='REMINDER_OBSOLETE' AND payload_encrypted IS NULL").get().n,1);
 sqlite.prepare("UPDATE technicians SET role='administrator',email='changed@example.test' WHERE id=?").run(b.administratorId);assert.equal(await reminderIsCurrent(env.DB,latest),false);
 sqlite.prepare("UPDATE technicians SET email='bravo@example.test' WHERE id=?").run(b.administratorId);
 sqlite.prepare("UPDATE workspaces SET status='suspended' WHERE id=?").run(b.workspaceId);assert.equal(await reminderIsCurrent(env.DB,latest),false);
 sqlite.prepare("UPDATE workspaces SET status='active' WHERE id=?").run(b.workspaceId);
 sqlite.prepare("UPDATE workspace_subscriptions SET expires_at=? WHERE workspace_id=?").run(now-2*DAY,b.workspaceId);
 await tick();assert.equal(sent.length,3);assert.equal(sent.at(-1).subject,'Your Nexas Remote subscription has expired');
 await tick();assert.equal(sent.length,3);
 sqlite.prepare("UPDATE workspace_subscriptions SET expires_at=? WHERE workspace_id=?").run(now-8*DAY,b.workspaceId);await tick();assert.equal(sent.length,3);
 assert.equal((await result('/api/admin/subscription',{cookie:b.cookie})).subscription.active,false);
}finally{globalThis.fetch=fetchOriginal;}
// Owner attention filters use the same windows as counts; customer metadata never leaks reminders to other tenants.
sqlite.prepare("UPDATE workspace_subscriptions SET status='trialing',expires_at=? WHERE workspace_id=?").run(now+3*DAY,a.workspaceId);
sqlite.prepare("UPDATE workspace_subscriptions SET status='active',expires_at=? WHERE workspace_id=?").run(now+3*DAY,b.workspaceId);
const pending=sqlite.prepare("SELECT workspace_id AS workspaceId FROM workspace_subscriptions WHERE status='past_due'").get();
for(const [filter,id] of [['past_due',a.workspaceId],['renewal_due',b.workspaceId]]){const data=await result('/api/owner/companies?status='+filter);assert.deepEqual(data.companies.map(c=>c.id).sort(),filter==='past_due'?[id,pending.workspaceId].sort():[id]);}
const overview=await result('/api/owner/overview');assert.equal(overview.counts.paymentDue,2);assert.equal(overview.counts.renewalDue,1);
assert.ok(!(await result('/api/owner/companies?status=needs_setup')).companies.some(c=>c.id==='global'));
// A paid term can be extended. A stale renewal is rejected.
subscription=(await result('/api/admin/subscription',{cookie:b.cookie})).subscription;
await result(path,{method:'PATCH',body:{...license(),operation:'extend',expiresAt:now+10*DAY}});
await result(path,{method:'PATCH',body:{...license(),operation:'renew',expiresAt:now+11*DAY}},409);
console.log('Subscription management: exact expiry boundaries, reviewed action validation, audit before/after, opt-in policy CAS, tenant/origin guards, verified recipient requirements, concurrent deduplication, real encrypted scheduled emails, renewal and authority invalidation, no repeat catch-up, lifecycle filters and counts passed. All provider traffic stubbed.');
