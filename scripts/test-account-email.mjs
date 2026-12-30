import assert from 'node:assert/strict';
import {sqlite,env,request,owner} from './test-saas.mjs';
import worker from '../dist/server/index.js';
import {accountEmailConfig} from '../dist/server/account-email.js';
const password='Verified-account-password-2026!',nextPassword='Changed-account-password-2026!';
let ip=10;
const call=(path,body,extra={})=>request(path,{method:body===undefined?'GET':'POST',body,...extra,headers:{'cf-connecting-ip':'203.0.113.'+ip++,...extra.headers}});
assert.deepEqual(await (await call('/api/auth/options')).json(),{emailRecoveryAvailable:false,signupAvailable:false});
assert.equal((await call('/api/auth/signup',{email:'closed@example.test',name:'Closed',company:'Closed'})).status,503);
assert.equal((await call('/api/auth/forgot-password',{email:'closed@example.test'})).status,503);
const originalFetch=globalThis.fetch,calls=[];let providerStatus=200,providerThrows=false;
globalThis.fetch=async(url,options)=>{if(providerThrows)throw new TypeError('Private network details');assert.equal(url,'https://api.resend.com/emails');assert.equal(options.method,'POST');assert.equal(options.redirect,'manual');assert.equal(options.headers.authorization,'Bearer re_test_only');calls.push({key:options.headers['Idempotency-Key'],body:JSON.parse(options.body)});return Response.json(providerStatus===200?{id:'provider-'+calls.length}:{message:'private provider details'}, {status:providerStatus})};
assert.equal(accountEmailConfig({...env,PUBLIC_APP_URL:'https://support.example.test',RESEND_API_KEY:'re_test',RESEND_FROM:'a@example.test',RELAYDESK_SECURITY_KEY:'invalid'}),null,'Invalid encryption key must not enable email');
Object.assign(env,{RESEND_API_KEY:'re_test_only',RESEND_FROM:'RelayDesk <accounts@notify.example.test>',PUBLIC_APP_URL:'https://support.example.test',PUBLIC_SIGNUP_ENABLED:'true',PUBLIC_SIGNUP_PLAN_ID:'starter'});
try{
 assert.deepEqual(await (await call('/api/auth/options')).json(),{emailRecoveryAvailable:true,signupAvailable:true});
 assert.equal((await call('/api/auth/signup',{email:'evil@example.test',name:'Evil',company:'Evil'},{headers:{origin:'https://evil.test'}})).status,403);
 const before=sqlite.prepare('SELECT COUNT(*) AS n FROM workspaces').get().n;
 const signup=await call('/api/auth/signup',{email:'verified@example.test',name:'Verified admin',company:'<img src=x onerror=alert(1)>',platformAdmin:true,planId:'internal'});assert.equal(signup.status,202);
 const signupResponse=await signup.json();assert.deepEqual(Object.keys(signupResponse).sort(),['message','ok']);
 assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM technicians WHERE email='verified@example.test'").get().n,0,'Unverified signup created an active account');assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM workspaces').get().n,before);
 const verification=calls.at(-1);assert.ok(verification.body.html.includes('&lt;img'));assert.ok(!verification.body.html.includes('<img'));
 const link=new URL(verification.body.text.match(/https:\/\/\S+/)[0]),token=new URLSearchParams(link.hash.slice(1)).get('token');assert.equal(link.origin,'https://support.example.test');assert.equal(link.pathname,'/signup/verify');
 assert.equal((await call('/api/auth/login',{email:'verified@example.test',password})).status,401);
 assert.equal((await call('/api/auth/verify-email',{token,password})).status,200);
 const tech=sqlite.prepare("SELECT * FROM technicians WHERE email='verified@example.test'").get();assert.equal(tech.platform_admin,0);assert.equal(tech.role,'administrator');assert.ok(tech.email_verified_at>0);assert.notEqual(tech.workspace_id,'global');assert.equal(sqlite.prepare('SELECT plan_id FROM workspace_subscriptions WHERE workspace_id=?').get(tech.workspace_id).plan_id,'starter');
 assert.equal((await call('/api/auth/verify-email',{token,password})).status,400,'Verification replay created a second workspace');
 assert.equal(calls.at(-1).body.subject,'Welcome to Nexas Remote');
 const login=await call('/api/auth/login',{email:tech.email,password});assert.equal(login.status,200);const cookie=login.headers.get('set-cookie').split(';')[0];
 assert.equal((await call('/api/admin/saas/email-status',undefined,{cookie})).status,403);
 const status=await (await call('/api/admin/saas/email-status',undefined,{cookie:owner})).json();assert.equal(status.configured,true);assert.ok(!JSON.stringify(status).includes(env.RESEND_API_KEY));assert.ok(!JSON.stringify(status).includes(tech.email));
 const duplicate=await call('/api/auth/signup',{email:tech.email,name:'Again',company:'Again'});assert.deepEqual(await duplicate.json(),signupResponse,'Existing account was disclosed');
 const unknown=await call('/api/auth/forgot-password',{email:'unknown@example.test'});const reset=await call('/api/auth/forgot-password',{email:tech.email});assert.equal(reset.status,202);assert.deepEqual(await reset.json(),await unknown.json());
 const resetMail=calls.at(-1);assert.equal(resetMail.body.subject,'Reset your Nexas Remote password');const resetToken=new URLSearchParams(new URL(resetMail.body.text.match(/https:\/\/\S+/)[0]).hash.slice(1)).get('token');
 sqlite.prepare('UPDATE technicians SET totp_enabled=1 WHERE id=?').run(tech.id);assert.equal((await call('/api/auth/reset',{token:resetToken,password:nextPassword})).status,403,'Email reset bypassed existing MFA');sqlite.prepare('UPDATE technicians SET totp_enabled=0 WHERE id=?').run(tech.id);
 assert.equal((await call('/api/auth/reset',{token:resetToken,password:nextPassword})).status,200);assert.equal((await call('/api/auth/reset',{token:resetToken,password:nextPassword})).status,400);
 assert.equal((await call('/api/admin/subscription',undefined,{cookie})).status,401,'Password reset retained an old session');assert.equal((await call('/api/auth/login',{email:tech.email,password:nextPassword})).status,200);
 assert.equal(calls.at(-1).body.subject,'Your Nexas Remote password changed');
 // Provider failures retain an encrypted immutable payload and retry with the same key.
 providerStatus=503;
 assert.equal((await call('/api/auth/signup',{email:'retry@example.test',name:'Retry',company:'Retry'})).status,202);
 const pending=sqlite.prepare("SELECT * FROM account_email_outbox WHERE recipient='retry@example.test'").get();assert.equal(pending.status,'pending');assert.ok(pending.payload_encrypted);assert.ok(!pending.payload_encrypted.includes('https'));const firstRetry=calls.at(-1);
 sqlite.prepare('UPDATE account_email_outbox SET next_attempt_at=0 WHERE id=?').run(pending.id);providerStatus=200;
 const jobs=[];await worker.scheduled({cron:'*/5 * * * *'},env,{waitUntil:p=>jobs.push(p)});await Promise.all(jobs);
 assert.equal(calls.at(-1).key,firstRetry.key);assert.deepEqual(calls.at(-1).body,firstRetry.body);assert.equal(sqlite.prepare('SELECT status FROM account_email_outbox WHERE id=?').get(pending.id).status,'sent');
 // Parallel queue scans claim each message once.
 providerStatus=503;await call('/api/auth/signup',{email:'parallel@example.test',name:'Parallel',company:'Parallel'});const parallel=sqlite.prepare("SELECT * FROM account_email_outbox WHERE recipient='parallel@example.test'").get();sqlite.prepare('UPDATE account_email_outbox SET next_attempt_at=0 WHERE id=?').run(parallel.id);providerStatus=200;const count=calls.length;
 const work=[];await Promise.all([worker.scheduled({cron:'*/5 * * * *'},env,{waitUntil:p=>work.push(p)}),worker.scheduled({cron:'*/5 * * * *'},env,{waitUntil:p=>work.push(p)})]);await Promise.all(work);assert.equal(calls.length,count+1,'Concurrent retry sent duplicate email');
 // Permanent errors and expired/inactive tokens never retain plaintext links or keep sending.
 providerStatus=400;await call('/api/auth/signup',{email:'failed@example.test',name:'Failed',company:'Failed'});const failed=sqlite.prepare("SELECT * FROM account_email_outbox WHERE recipient='failed@example.test'").get();assert.equal(failed.status,'failed');assert.equal(failed.payload_encrypted,null);assert.equal(failed.error_code,'HTTP_400');
 providerStatus=503;await call('/api/auth/signup',{email:'expired@example.test',name:'Expired',company:'Expired'});const expired=sqlite.prepare("SELECT * FROM account_email_outbox WHERE recipient='expired@example.test'").get();sqlite.prepare('UPDATE account_signup_requests SET expires_at=0 WHERE token_hash=?').run(expired.token_hash);sqlite.prepare('UPDATE account_email_outbox SET next_attempt_at=0 WHERE id=?').run(expired.id);const oldCount=calls.length;const expiredJobs=[];await worker.scheduled({cron:'*/5 * * * *'},env,{waitUntil:p=>expiredJobs.push(p)});await Promise.all(expiredJobs);assert.equal(calls.length,oldCount);assert.equal(sqlite.prepare('SELECT status,payload_encrypted FROM account_email_outbox WHERE id=?').get(expired.id).status,'cancelled');
 const rateEmail='rate@example.test';for(let i=0;i<3;i++)assert.equal((await call('/api/auth/forgot-password',{email:rateEmail})).status,202);assert.equal((await call('/api/auth/forgot-password',{email:rateEmail})).status,429);
 // Transport and encrypted-payload failures remain distinguishable without exposing exceptions.
 providerThrows=true;await call('/api/auth/signup',{email:'network@example.test',name:'Network',company:'Network'});providerThrows=false;
 const network=sqlite.prepare("SELECT * FROM account_email_outbox WHERE recipient='network@example.test'").get();assert.equal(network.status,'pending');assert.equal(network.error_code,'NETWORK_FAILURE');
 providerStatus=503;await call('/api/auth/signup',{email:'payload@example.test',name:'Payload',company:'Payload'});
 const payloadRow=sqlite.prepare("SELECT * FROM account_email_outbox WHERE recipient='payload@example.test'").get();sqlite.prepare("UPDATE account_email_outbox SET payload_encrypted='corrupt',next_attempt_at=0 WHERE id=?").run(payloadRow.id);
 const payloadWork=[];await worker.scheduled({cron:'*/5 * * * *'},env,{waitUntil:p=>payloadWork.push(p)});await Promise.all(payloadWork);
 const badPayload=sqlite.prepare('SELECT * FROM account_email_outbox WHERE id=?').get(payloadRow.id);assert.equal(badPayload.status,'failed');assert.equal(badPayload.error_code,'PAYLOAD_DECRYPTION');assert.equal(badPayload.payload_encrypted,null);
 providerStatus=302;await call('/api/auth/signup',{email:'redirect@example.test',name:'Redirect',company:'Redirect'});assert.equal(sqlite.prepare("SELECT error_code FROM account_email_outbox WHERE recipient='redirect@example.test'").get().error_code,'HTTP_302');
 // Link origins are configured, not derived from the incoming Host.
 providerStatus=200;const poisoned=await worker.fetch(new Request('https://attacker.example/api/auth/signup',{method:'POST',headers:{'content-type':'application/json','cf-connecting-ip':'192.0.2.77'},body:JSON.stringify({email:'pinned@example.test',name:'Pinned',company:'Pinned'})}),env);assert.equal(poisoned.status,202);assert.ok(calls.at(-1).body.text.includes('https://support.example.test/signup/verify#'));assert.ok(!calls.at(-1).body.text.includes('attacker.example'));
 assert.ok(!JSON.stringify(sqlite.prepare('SELECT * FROM security_events').all()).includes(token));assert.ok(!JSON.stringify(sqlite.prepare('SELECT * FROM account_email_outbox').all()).includes(resetToken));
 console.log('Account email passed: verified-only tenant creation, no escalation, safe origins/HTML, generic recovery, one-use reset, MFA/session revocation, encrypted retries, concurrent claims, provider errors, expiry and rate limits. No real email sent.');
}finally{globalThis.fetch=originalFetch;}
