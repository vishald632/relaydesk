import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {Miniflare} from 'miniflare';
const modules={};for(const name of (await readdir('dist/server')).filter(n=>n.endsWith('.js')))modules[name]={type:'esm',contents:await readFile('dist/server/'+name,'utf8')};
modules['reminder-fixture.js']={type:'esm',contents:`import worker from './index.js';export default {async fetch(request,env,ctx){if(new URL(request.url).pathname==='/__fixture/tick'){const work=[];await worker.scheduled({cron:'*/5 * * * *'},env,{waitUntil:p=>work.push(p)});await Promise.all(work);return Response.json({ok:true});}return worker.fetch(request,env,ctx);}};`};
const mails=[],bindings={DB:{type:'d1',id:'reminder-runtime'},AUTH_MODE:{type:'text',value:'password'},BOOTSTRAP_TOKEN:{type:'text',value:'c'.repeat(64)},RELAYDESK_SECURITY_KEY:{type:'text',value:Buffer.alloc(32,14).toString('base64url')},PUBLIC_APP_URL:{type:'text',value:'https://support.example.test'},RESEND_API_KEY:{type:'text',value:'re_reminder_runtime'},RESEND_FROM:{type:'text',value:'RelayDesk <accounts@example.test>'}};
let providerStatus=200;
const runtime=new Miniflare({cf:false,workers:[{config:{name:'reminder-runtime',compatibilityDate:'2026-10-05',manifest:{mainModule:'reminder-fixture.js',modulesRoot:resolve('dist/server'),modules},env:bindings},dev:{outboundService:{type:'fetcher',handler:async req=>{assert.equal(req.url,'https://api.resend.com/emails');assert.equal(req.headers.get('authorization'),'Bearer re_reminder_runtime');mails.push(await req.json());return Response.json(providerStatus===200?{id:'reminder-runtime-'+mails.length}:{error:'Local retry fixture'},{status:providerStatus});}}}}]});
let ip=1;
const call=(path,body,cookie='',method=body===undefined?'GET':'POST')=>runtime.dispatchFetch('https://support.example.test'+path,{method,headers:{'cf-connecting-ip':'192.0.2.'+ip++,...(cookie?{cookie}:{}),...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
async function ok(path,body,cookie='',method,status=200){const r=await call(path,body,cookie,method);assert.equal(r.status,status,await r.clone().text());return r.json()}
const session=r=>r.headers.getSetCookie().find(c=>c.startsWith('rd_session='))?.split(';')[0]||'';
try{
 const db=await runtime.getD1Database('DB'),parser=new DatabaseSync(':memory:');try{for(const name of (await readdir('drizzle')).filter(n=>n.endsWith('.sql')).sort()){let rest=(await readFile('drizzle/'+name,'utf8')).replace(/^\s*--.*$/gm,'').trim();while(rest){const statement=parser.prepare(rest),sql=statement.sourceSQL;statement.run();await db.prepare(sql).run();rest=rest.slice(sql.length).trim();}}}finally{parser.close();}
 const password='Runtime reminder passphrase 2026!';await ok('/api/auth/bootstrap',{token:'c'.repeat(64),email:'runtime-owner@example.test',password});const login=await call('/api/auth/login',{email:'runtime-owner@example.test',password});assert.equal(login.status,200);const owner=session(login);
 const created=await ok('/api/admin/saas/workspaces',{name:'Runtime reminder customer',adminEmail:'runtime-customer@example.test',planId:'starter'},owner,undefined,201);await ok('/api/auth/reset',{token:new URL(created.setupUrl).hash.slice(7),password});
 await db.prepare('UPDATE technicians SET email_verified_at=? WHERE id=?').bind(Date.now(),created.administratorId).run();
 await db.prepare("UPDATE workspace_subscriptions SET status='active',expires_at=? WHERE workspace_id=?").bind(Date.now()+2*86400000,created.workspaceId).run();
 const endpoint='/api/admin/saas/workspaces/'+created.workspaceId+'/subscription-reminders',policy={enabled:true,recipientId:created.administratorId,stages:[7,3,1,0],revision:0,reason:'Reviewed reminder fixture'};
 const saves=await Promise.all([call(endpoint,policy,owner,'PUT'),call(endpoint,policy,owner,'PUT')]);assert.deepEqual(saves.map(r=>r.status).sort(),[200,409]);
 await Promise.all([ok('/__fixture/tick'),ok('/__fixture/tick')]);
 const reminders=mails.filter(m=>m.subject==='Your Nexas Remote subscription expires soon');assert.equal(reminders.length,1);assert.equal(reminders[0].to[0],'runtime-customer@example.test');
 assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM subscription_reminders').first()).n,1);
 const outbox=await db.prepare("SELECT * FROM account_email_outbox WHERE kind='subscription-reminder'").first();assert.equal(outbox.status,'sent');assert.equal(outbox.payload_encrypted,null);
 let state=await ok(endpoint,undefined,owner);assert.equal(state.history[0].stage,3);assert.equal(state.history[0].queueStatus,'sent');assert.equal(state.history[0].deliveryStatus,null);
 await db.prepare('UPDATE workspace_subscriptions SET revision=revision+1 WHERE workspace_id=?').bind(created.workspaceId).run();providerStatus=503;await ok('/__fixture/tick');
 const pending=await db.prepare("SELECT * FROM account_email_outbox WHERE kind='subscription-reminder' AND status='pending'").first();assert.ok(pending.payload_encrypted);assert.ok(!pending.payload_encrypted.includes('runtime-customer'));
 const beforeRenewal=(await ok('/api/owner/companies/'+created.workspaceId,undefined,owner)).company;
 await ok('/api/admin/saas/subscriptions/'+created.workspaceId,{operation:'renew',planId:'starter',status:'active',workspaceStatus:'active',expiresAt:beforeRenewal.subscription.expiresAt+86400000,revision:beforeRenewal.subscription.revision,reason:'Runtime manual renewal reference'},owner,'PATCH');
 assert.equal((await db.prepare('SELECT status FROM account_email_outbox WHERE id=?').bind(pending.id).first()).status,'cancelled');
 assert.equal((await db.prepare('SELECT payload_encrypted FROM account_email_outbox WHERE id=?').bind(pending.id).first()).payload_encrypted,null);
 await ok('/__fixture/tick');assert.ok(await db.prepare("SELECT id FROM account_email_outbox WHERE kind='subscription-reminder' AND status='pending'").first());
 state=await ok(endpoint,{...policy,enabled:false,revision:1},owner,'PUT');assert.equal(state.policy.enabled,false);assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM account_email_outbox WHERE kind='subscription-reminder' AND status='pending'").first()).n,0);
 const sentCount=mails.length;await ok('/__fixture/tick');assert.equal(mails.length,sentCount);
 const customerLogin=await call('/api/auth/login',{email:'runtime-customer@example.test',password});const customer=session(customerLogin);await ok(endpoint,undefined,customer,undefined,403);
 console.log('Actual workerd/D1 subscription management passed: additive migrations, concurrent policy compare-and-swap, concurrent scheduler deduplication, real encrypted outbox/provider send, retry payload protection, disable cancellation and customer isolation. Provider traffic intercepted.');
}finally{await runtime.dispose();}
