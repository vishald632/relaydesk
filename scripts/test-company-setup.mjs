import assert from 'node:assert/strict';
import {createHmac,randomBytes} from 'node:crypto';
import {sqlite,env,request,owner,a,b} from './test-saas.mjs';
import worker from '../dist/server/index.js';
const originalFetch=globalThis.fetch,mails=[];let ip=10,status=200;
const key=randomBytes(32);Object.assign(env,{RESEND_API_KEY:'re_setup_fixture',RESEND_FROM:'RelayDesk <accounts@example.test>',PUBLIC_APP_URL:'https://support.example.test',RESEND_WEBHOOK_SECRET:'whsec_'+key.toString('base64')});
globalThis.fetch=async(url,options)=>{assert.equal(url,'https://api.resend.com/emails');mails.push(JSON.parse(options.body));return Response.json(status===200?{id:'company-setup-'+mails.length}:{error:'private failure'},{status});};
async function call(path,{body,cookie=owner,expected=200,headers={}}={}){const r=await request(path,{method:body?'POST':'GET',body,cookie,headers:{'cf-connecting-ip':'198.51.100.'+(ip++%240+1),...headers}});assert.equal(r.status,expected,path+': '+await r.clone().text());return r.json();}
const root=id=>'/api/admin/saas/workspaces/'+id+'/setup-invitation';
const mailToken=email=>new URLSearchParams(new URL(mails.findLast(m=>m.to.includes(email)&&m.subject==='Set up your Nexas Remote company').text.match(/https:\/\/\S+/)[0]).hash.slice(1)).get('token');
const create=(email,extra={})=>call('/api/admin/saas/workspaces',{body:{name:'Setup <script>company</script>',adminName:'First admin',adminEmail:email,planId:'starter',setupDelivery:'email',...extra},expected:201});
const preview=(token,expected=200)=>call('/api/auth/company-setup/preview',{cookie:'',body:{token},expected});
const accept=(email,token,extra={},expected=200)=>call('/api/auth/company-setup/accept',{cookie:'',body:{email,token,password:'Company setup passphrase 2026!',...extra},expected});
const age=id=>sqlite.prepare('UPDATE company_setup_invitations SET last_sent_at=1 WHERE workspace_id=?').run(id);
try{
 await call(root(a.workspaceId),{cookie:'',expected:401});await call(root(a.workspaceId),{cookie:a.cookie,expected:403});
 const created=await create('firstsetup@example.test');assert.equal(created.setupUrl,undefined);assert.equal(created.setupDelivery,'email');let token=mailToken('firstsetup@example.test');
 assert.equal(sqlite.prepare('SELECT password_hash FROM technicians WHERE id=?').get(created.administratorId).password_hash,null);
 assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM password_tokens WHERE technician_id=?').get(created.administratorId).n,0);
 let state=await call(root(created.workspaceId));assert.equal(state.status,'pending');assert.equal(state.emailStatus,'provider_accepted');assert.ok(!JSON.stringify(state).includes(token));assert.match(mails.at(-1).html,/&lt;script&gt;/);
 await preview(token);await accept('wrong@example.test',token,{},400);await accept('firstsetup@example.test',token,{password:'short'},400);
 await call('/api/auth/reset',{cookie:'',body:{token,password:'Company setup passphrase 2026!'},expected:400});
 await call(root(created.workspaceId)+'/resend',{cookie:b.cookie,body:{revision:1},expected:403});await call(root(created.workspaceId)+'/resend',{body:{revision:1},expected:429});
 age(created.workspaceId);await call(root(created.workspaceId)+'/correct',{body:{revision:1,email:'owner@example.test'},expected:409});
 await call(root(created.workspaceId)+'/correct',{body:{revision:1,email:'correctedsetup@example.test'}});await preview(token,400);token=mailToken('correctedsetup@example.test');await preview(token);
 assert.equal(sqlite.prepare('SELECT email FROM technicians WHERE id=?').get(created.administratorId).email,'correctedsetup@example.test');assert.equal(sqlite.prepare('SELECT email_verified_at FROM technicians WHERE id=?').get(created.administratorId).email_verified_at,null);
 await call('/api/admin/saas/workspaces/'+created.workspaceId+'/setup-link',{body:{},expected:409});
 const eventId='msg_company_setup',timestamp=String(Math.floor(Date.now()/1000)),provider=sqlite.prepare('SELECT o.provider_id FROM account_email_outbox o JOIN company_setup_invitations s ON s.token_hash=o.token_hash WHERE s.workspace_id=?').get(created.workspaceId).provider_id;
 const raw=JSON.stringify({type:'email.delivered',created_at:new Date().toISOString(),data:{email_id:provider}}),signature=createHmac('sha256',key).update(eventId+'.'+timestamp+'.'+raw).digest('base64');const receipt=await worker.fetch(new Request('https://support.example.test/api/webhooks/resend',{method:'POST',headers:{'svix-id':eventId,'svix-timestamp':timestamp,'svix-signature':'v1,'+signature},body:raw}),env);assert.equal(receipt.status,200);
 state=await call(root(created.workspaceId));assert.equal(state.emailStatus,'delivered');assert.equal(state.status,'pending');
 await accept('firstsetup@example.test',token,{},400);await accept('correctedsetup@example.test',token,{workspaceId:'global',platformAdmin:true,role:'viewer'});await accept('correctedsetup@example.test',token,{},400);
 const tech=sqlite.prepare('SELECT * FROM technicians WHERE id=?').get(created.administratorId);assert.equal(tech.role,'administrator');assert.equal(tech.platform_admin,0);assert.equal(tech.workspace_id,created.workspaceId);assert.ok(tech.password_hash);assert.ok(tech.email_verified_at);
 state=await call(root(created.workspaceId));assert.equal(state.status,'ready');assert.equal(state.canManage,false);const saved=tech.password_hash;
 await call(root(created.workspaceId)+'/correct',{body:{revision:state.revision,email:'takeover@example.test'},expected:409});assert.equal(sqlite.prepare('SELECT password_hash FROM technicians WHERE id=?').get(tech.id).password_hash,saved);
 const login=await request('/api/auth/login',{method:'POST',body:{email:tech.email,password:'Company setup passphrase 2026!'}});assert.equal(login.status,200);const cookie=login.headers.get('set-cookie').split(';')[0];await call('/api/owner/companies',{cookie,expected:403});
 // First email replaces old manual bearer tokens without creating duplicate accounts.
 const manual=await create('manualsetup@example.test',{setupDelivery:'manual'}),manualToken=new URLSearchParams(new URL(manual.setupUrl).hash.slice(1)).get('token');
 state=await call(root(manual.workspaceId));assert.equal(state.status,'not_sent');await call(root(manual.workspaceId)+'/correct',{body:{revision:0,email:'manualcorrected@example.test'}});await call('/api/auth/reset',{cookie:'',body:{token:manualToken,password:'Company setup passphrase 2026!'},expected:400});
 let manualNew=mailToken('manualcorrected@example.test');await call(root(manual.workspaceId)+'/revoke',{body:{revision:1}});await preview(manualNew,400);
 age(manual.workspaceId);await call(root(manual.workspaceId)+'/resend',{body:{revision:2}});manualNew=mailToken('manualcorrected@example.test');await preview(manualNew);
 // Concurrent rotations have one winner and only one usable outbox token.
 age(manual.workspaceId);const responses=await Promise.all(['resend','correct'].map(action=>request(root(manual.workspaceId)+'/'+action,{method:'POST',cookie:owner,body:{revision:3,email:'racecorrected@example.test'},headers:{'cf-connecting-ip':'198.51.100.230'}})));assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);await preview(manualNew,400);
 const current=sqlite.prepare('SELECT * FROM company_setup_invitations WHERE workspace_id=?').get(manual.workspaceId);let currentToken=mailToken(current.email);await preview(currentToken);
 const issuer=sqlite.prepare('SELECT issued_by FROM company_setup_invitations WHERE workspace_id=?').get(manual.workspaceId).issued_by;
 sqlite.prepare('UPDATE security_sessions SET reauth_until=0 WHERE user_id=(SELECT user_id FROM technicians WHERE id=?)').run(issuer);await call(root(manual.workspaceId)+'/revoke',{body:{revision:current.revision},expected:428});sqlite.prepare('UPDATE security_sessions SET reauth_until=? WHERE user_id=(SELECT user_id FROM technicians WHERE id=?)').run(Date.now()+300000,issuer);
 await call(root(manual.workspaceId)+'/revoke',{body:{revision:current.revision},headers:{origin:'https://evil.example'},expected:403});
 sqlite.prepare('UPDATE technicians SET platform_admin=0 WHERE id=?').run(issuer);await preview(currentToken,400);sqlite.prepare('UPDATE technicians SET platform_admin=1 WHERE id=?').run(issuer);

 sqlite.prepare('UPDATE technicians SET totp_enabled=1 WHERE id=?').run(current.technician_id);await preview(currentToken,400);sqlite.prepare('UPDATE technicians SET totp_enabled=0 WHERE id=?').run(current.technician_id);
 sqlite.prepare('UPDATE workspaces SET status=\'suspended\' WHERE id=?').run(manual.workspaceId);await preview(currentToken,400);sqlite.prepare('UPDATE workspaces SET status=\'active\' WHERE id=?').run(manual.workspaceId);
 sqlite.prepare('UPDATE company_setup_invitations SET expires_at=1 WHERE workspace_id=?').run(manual.workspaceId);await preview(currentToken,400);state=await call(root(manual.workspaceId));assert.equal(state.status,'expired');
 // Failed queued messages stop after revoke; owner demotion also invalidates queued setup.
 status=503;const queued=await create('queuedsetup@example.test');const queuedRow=sqlite.prepare('SELECT * FROM account_email_outbox WHERE recipient=?').get('queuedsetup@example.test');assert.equal(queuedRow.status,'pending');assert.ok(queuedRow.payload_encrypted);await call(root(queued.workspaceId)+'/revoke',{body:{revision:1}});assert.equal(sqlite.prepare('SELECT payload_encrypted FROM account_email_outbox WHERE id=?').get(queuedRow.id).payload_encrypted,null);
 const stopped=await create('issuerqueued@example.test');const issuerQueue=sqlite.prepare('SELECT * FROM account_email_outbox WHERE recipient=?').get('issuerqueued@example.test');sqlite.prepare('UPDATE account_email_outbox SET next_attempt_at=0 WHERE id=?').run(issuerQueue.id);
 const liveIssuer=sqlite.prepare('SELECT issued_by FROM company_setup_invitations WHERE workspace_id=?').get(stopped.workspaceId).issued_by;sqlite.prepare('UPDATE technicians SET platform_admin=0 WHERE id=?').run(liveIssuer);const deliveriesBefore=mails.length,jobs=[];await worker.scheduled({cron:'*/5 * * * *'},env,{waitUntil:p=>jobs.push(p)});await Promise.all(jobs);assert.equal(mails.length,deliveriesBefore);assert.equal(sqlite.prepare('SELECT status FROM account_email_outbox WHERE id=?').get(issuerQueue.id).status,'cancelled');sqlite.prepare('UPDATE technicians SET platform_admin=1 WHERE id=?').run(liveIssuer);
 const ownerId=sqlite.prepare('SELECT issued_by FROM company_setup_invitations WHERE workspace_id=?').get(manual.workspaceId).issued_by;sqlite.prepare('UPDATE technicians SET platform_admin=0 WHERE id=?').run(ownerId);await preview(currentToken,400);sqlite.prepare('UPDATE technicians SET platform_admin=1 WHERE id=?').run(ownerId);
 // Missing mail configuration must not leave a partially created company.
 delete env.RESEND_API_KEY;const before=sqlite.prepare('SELECT COUNT(*) AS n FROM workspaces').get().n;await call('/api/admin/saas/workspaces',{body:{name:'No partial company',adminEmail:'noconfig@example.test',setupDelivery:'email'},expected:503});assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM workspaces').get().n,before);
 const page=await request('/company/setup');assert.equal(page.status,200);const html=await page.text();assert.ok(html.includes('/api/auth/company-setup/accept'));for(const script of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new Function(script[1]);
 console.log('Company setup passed: atomic email creation, safe status/delivery, email-bound one-use password setup, scoped role, no resets/MFA bypass, legacy-token invalidation, correction/revoke/expiry/concurrency and queued cancellation. No real mail sent.');
}finally{globalThis.fetch=originalFetch;}
