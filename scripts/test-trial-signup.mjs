import assert from 'node:assert/strict';
import {sqlite,env,request,owner} from './test-saas.mjs';
import {publicTrialOffer,trialSignupReadiness} from '../dist/server/account-email.js';
const password='Trial testing passphrase 2026!';
const originalFetch=globalThis.fetch,messages=[];
globalThis.fetch=async(url,options)=>{assert.equal(url,'https://api.resend.com/emails');messages.push(JSON.parse(options.body));return Response.json({id:'trial-fixture-'+messages.length})};
Object.assign(env,{RESEND_API_KEY:'re_fake',RESEND_FROM:'RelayDesk <accounts@example.test>',PUBLIC_APP_URL:'https://support.example.test',PUBLIC_SIGNUP_PLAN_ID:'starter',PUBLIC_SIGNUP_ENABLED:'false'});
let ip=1;
const post=(path,body)=>request(path,{method:'POST',body,headers:{'cf-connecting-ip':'198.51.100.'+ip++}});
const signup=email=>post('/api/auth/signup',{name:'Trial admin',company:'Trial company',email});
const token=()=>new URLSearchParams(new URL(messages.at(-1).text.match(/https:\/\/\S+/)[0]).hash.slice(1)).get('token');
try{
 const ready=await trialSignupReadiness(env);assert.equal(ready.ready,true);assert.equal(ready.enabled,false);assert.equal(await publicTrialOffer(env),null);
 env.PUBLIC_SIGNUP_ENABLED='true';
 for(const days of [1.5]){
  sqlite.prepare("UPDATE subscription_plans SET trial_days=? WHERE id='starter'").run(days);
  assert.equal(await publicTrialOffer(env),null);assert.equal((await signup('invalid'+days+'@example.test')).status,503);
 }
 sqlite.prepare("UPDATE subscription_plans SET trial_days=14,public=1 WHERE id='starter'").run();
 env.PUBLIC_SIGNUP_PLAN_ID='internal';assert.equal(await publicTrialOffer(env),null);assert.equal((await signup('internal@example.test')).status,503);env.PUBLIC_SIGNUP_PLAN_ID='starter';
 const count=messages.length;assert.equal((await post('/api/auth/signup',{website:'spam',email:'trap@example.test'})).status,202);assert.equal(messages.length,count);
 for(const body of [null,[],42])assert.equal((await post('/api/auth/signup',body)).status,400);
 assert.equal((await signup('changed@example.test')).status,202);const changed=token();const before=sqlite.prepare('SELECT COUNT(*) n FROM workspaces').get().n;
 sqlite.prepare("UPDATE subscription_plans SET public=0 WHERE id='starter'").run();
 assert.equal((await post('/api/auth/verify-email',{token:changed,password})).status,400);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM workspaces').get().n,before);
 sqlite.prepare("UPDATE subscription_plans SET trial_days=14,public=1 WHERE id='starter'").run();
 assert.equal((await signup('paralleltrial@example.test')).status,202);const parallel=token();
 const results=await Promise.all([post('/api/auth/verify-email',{token:parallel,password,expiryReminders:true}),post('/api/auth/verify-email',{token:parallel,password,expiryReminders:true})]);assert.deepEqual(results.map(r=>r.status).sort(),[200,400]);
 const admin=sqlite.prepare("SELECT * FROM technicians WHERE email='paralleltrial@example.test'").get();assert.equal(admin.platform_admin,0);
 const preference=sqlite.prepare("SELECT * FROM subscription_reminder_policies WHERE workspace_id=?").get(admin.workspace_id);
 assert.equal(preference.enabled,1);assert.equal(preference.recipient_id,admin.id);
 const subscription=sqlite.prepare('SELECT * FROM workspace_subscriptions WHERE workspace_id=?').get(admin.workspace_id);assert.equal(subscription.status,'trialing');assert.ok(Math.abs(subscription.expires_at-subscription.updated_at-14*86400000)<1000);
 assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM workspaces').get().n,before+1);
 const status=await (await request('/api/admin/saas/email-status',{cookie:owner})).json();assert.equal(status.trialSignup.enabled,true);assert.equal(status.trialSignup.plan.trialDays,14);assert.ok(!JSON.stringify(status).includes('re_fake'));
 console.log('Trial signup passed: disabled/readiness states, invalid/internal plans, plan changes before verification, honeypot, malformed input, atomic concurrent activation, exact trial duration and owner-only readiness. No real email sent.');
}finally{globalThis.fetch=originalFetch}
