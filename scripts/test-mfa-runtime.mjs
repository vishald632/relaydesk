import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {Miniflare} from 'miniflare';
import {DatabaseSync} from 'node:sqlite';
const modules={};for(const name of (await readdir('dist/server')).filter(n=>n.endsWith('.js')))modules[name]={type:'esm',contents:await readFile('dist/server/'+name,'utf8')};
const runtime=new Miniflare({cf:false,workers:[{config:{name:'mfa-runtime',compatibilityDate:'2026-10-05',manifest:{mainModule:'index.js',modulesRoot:resolve('dist/server'),modules},env:{DB:{type:'d1',id:'mfa-runtime'},AUTH_MODE:{type:'text',value:'password'},BOOTSTRAP_TOKEN:{type:'text',value:'a'.repeat(64)},RELAYDESK_SECURITY_KEY:{type:'text',value:Buffer.alloc(32,9).toString('base64url')}}},dev:{outboundService:{type:'fetcher',handler:()=>{throw new Error('External network forbidden in MFA runtime test');}}}}]});
const call=(path,body,cookie='')=>runtime.dispatchFetch('https://support.example.test'+path,{method:body===undefined?'GET':'POST',headers:{...(cookie?{cookie}:{}),...(body!==undefined?{'content-type':'application/json'}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
const cookie=(r,name)=>r.headers.getSetCookie().find(c=>c.startsWith(name+'='))?.split(';')[0]||'';
try{
 const db=await runtime.getD1Database('DB');
 const parser=new DatabaseSync(':memory:');
 try{for(const name of (await readdir('drizzle')).filter(n=>n.endsWith('.sql')).sort()){
  let remaining=(await readFile('drizzle/'+name,'utf8')).replace(/^\s*--.*$/gm,'').trim();
  while(remaining){const statement=parser.prepare(remaining),sql=statement.sourceSQL;statement.run();await db.prepare(sql).run();remaining=remaining.slice(sql.length).trim();}
 }}finally{parser.close();}
 const password='Actual runtime password 2026!';let r=await call('/api/auth/bootstrap',{token:'a'.repeat(64),email:'runtime@example.test',password});assert.equal(r.status,200,await r.clone().text());
 r=await call('/api/auth/login',{email:'runtime@example.test',password});assert.equal(r.status,200,await r.clone().text());const owner=cookie(r,'rd_session');assert.ok(owner);assert.match(r.headers.getSetCookie().find(c=>c.startsWith('rd_session=')),/HttpOnly; Secure; SameSite=Strict/);assert.ok(r.headers.getSetCookie().some(c=>c.startsWith('rd_mfa=;')),'Cleared challenge cookie must be separate');
 r=await call('/api/admin/security/totp/setup',{},owner);assert.equal(r.status,200,await r.clone().text());const setup=await r.json();assert.ok(setup.secret);
 // Deterministic recovery-factor fixture: the complete new login/challenge path runs in workerd/D1.
 const backup='A1B2C3D4'.repeat(4),tech=await db.prepare("SELECT id FROM technicians WHERE email='runtime@example.test'").first();
 const digest=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(tech.id+':'+backup))).toString('hex');
 await db.prepare('UPDATE technicians SET totp_enabled=1,mfa_version=1 WHERE id=?').bind(tech.id).run();await db.prepare('INSERT INTO mfa_recovery_codes(technician_id,code_hash,created_at) VALUES(?,?,?)').bind(tech.id,digest,Date.now()).run();
 r=await call('/api/auth/login',{email:'runtime@example.test',password});assert.equal(r.status,202,await r.clone().text());const binding=cookie(r,'rd_mfa'),challenge=(await r.json()).challenge;assert.ok(binding);assert.equal(cookie(r,'rd_session'),'rd_session=');
 assert.equal((await call('/api/admin/overview',undefined,binding)).status,401);
 r=await call('/api/auth/mfa/verify',{challenge,code:backup},binding);assert.equal(r.status,200,await r.clone().text());assert.ok(cookie(r,'rd_session'));assert.equal((await call('/api/auth/mfa/verify',{challenge,code:backup},binding)).status,401);
 assert.ok((await db.prepare('SELECT used_by FROM mfa_recovery_codes WHERE technician_id=?').bind(tech.id).first()).used_by);
 console.log('Actual workerd/D1 MFA passed: migrations, password sign-in, separate secure cookies, staged enrollment, restricted challenge, one-use recovery redemption and replay denial. No external network/email.');
}finally{await runtime.dispose();}
