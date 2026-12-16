import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {Miniflare} from 'miniflare';
const modules={};for(const name of (await readdir('dist/server')).filter(n=>n.endsWith('.js')))modules[name]={type:'esm',contents:await readFile('dist/server/'+name,'utf8')};
modules['reminder-fixture.js']={type:'esm',contents:`import worker from './index.js';export default {async fetch(request,env){const pending=[];const response=await worker.fetch(request,env,{waitUntil:p=>pending.push(p)});await Promise.all(pending);return response;}};`};
const mails=[],bindings={DB:{type:'d1',id:'reminder-runtime'},AUTH_MODE:{type:'text',value:'password'},BOOTSTRAP_TOKEN:{type:'text',value:'c'.repeat(64)},RELAYDESK_SECURITY_KEY:{type:'text',value:Buffer.alloc(32,14).toString('base64url')},PUBLIC_APP_URL:{type:'text',value:'https://support.example.test'},RESEND_API_KEY:{type:'text',value:'re_reminder_runtime'},RESEND_FROM:{type:'text',value:'RelayDesk <accounts@printnexas.com>'}};
bindings.ENQUIRY_NOTIFICATION_TO={type:'text',value:'private-owner@gmail.com'};
let providerStatus=200;
const runtime=new Miniflare({cf:false,workers:[{config:{name:'reminder-runtime',compatibilityDate:'2026-10-05',manifest:{mainModule:'reminder-fixture.js',modulesRoot:resolve('dist/server'),modules},env:bindings},dev:{outboundService:{type:'fetcher',handler:async req=>{assert.equal(req.url,'https://api.resend.com/emails');assert.equal(req.headers.get('authorization'),'Bearer re_reminder_runtime');mails.push(await req.json());return Response.json(providerStatus===200?{id:'reminder-runtime-'+mails.length}:{error:'Local retry fixture'},{status:providerStatus});}}}}]});

const call=(path,body,cookie='',method=body===undefined?'GET':'POST')=>runtime.dispatchFetch('https://support.example.test'+path,{method,headers:{origin:'https://support.example.test','cf-connecting-ip':'192.0.2.7',...(cookie?{cookie}:{}),...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
try{
 const db=await runtime.getD1Database('DB'),parser=new DatabaseSync(':memory:');try{for(const name of (await readdir('drizzle')).filter(n=>n.endsWith('.sql')).sort()){let rest=(await readFile('drizzle/'+name,'utf8')).replace(/^\s*--.*$/gm,'').trim();while(rest){const statement=parser.prepare(rest),sql=statement.sourceSQL;statement.run();await db.prepare(sql).run();rest=rest.slice(sql.length).trim();}}}finally{parser.close();}

 const payload={name:'Runtime visitor',email:'visitor@example.test',company:'Runtime team',topic:'demo',devices:'3',technicians:'1',message:'Please arrange a demonstration.',startedAt:Date.now()-4000,website:'',submissionId:crypto.randomUUID()};
 const results=await Promise.all([call('/api/public/enquiries',payload),call('/api/public/enquiries',payload)]);
 for(const r of results)assert.equal(r.status,202,await r.clone().text());
 const accepted=await results[0].json();assert.equal((await results[1].json()).id,accepted.id);
 assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM product_enquiries').first()).n,1);assert.equal(mails.length,1);assert.deepEqual(mails[0].to,['private-owner@gmail.com']);assert.equal(mails[0].reply_to,'visitor@example.test');
 const row=await db.prepare('SELECT * FROM product_enquiries').first();assert.ok(!row.payload_encrypted.includes('visitor@example.test'));
 const password='Runtime enquiry passphrase 2026!';let r=await call('/api/auth/bootstrap',{token:'c'.repeat(64),email:'runtime-owner@example.test',password});assert.equal(r.status,200,await r.text());
 r=await call('/api/auth/login',{email:'runtime-owner@example.test',password});assert.equal(r.status,200);const cookie=r.headers.getSetCookie().find(c=>c.startsWith('rd_session=')).split(';')[0];
 r=await call('/api/owner/enquiries',undefined,cookie);assert.equal(r.status,200);assert.equal((await r.json()).items[0].message,payload.message);
 const changes=await Promise.all(['reviewed','closed'].map(status=>call('/api/owner/enquiries/'+accepted.id,{revision:1,status},cookie,'PATCH')));assert.deepEqual(changes.map(r=>r.status).sort(),[200,409]);
 providerStatus=503;r=await call('/api/public/enquiries',{...payload,submissionId:crypto.randomUUID()});assert.equal(r.status,202,await r.text());assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM account_email_outbox WHERE kind='product-enquiry' AND status='pending'").first()).n,1);
 console.log('Actual workerd/D1 enquiries passed: concurrent submission deduplication, encrypted queue/provider send, owner read, stale status protection and provider retry. All outbound requests intercepted.');
}finally{await runtime.dispose();}
