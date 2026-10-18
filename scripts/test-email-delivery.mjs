import assert from 'node:assert/strict';
import {createHmac,randomBytes} from 'node:crypto';
import {sqlite,env,request,owner,b} from './test-saas.mjs';
const key=randomBytes(32),secret='whsec_'+key.toString('base64');
Object.assign(env,{RESEND_WEBHOOK_SECRET:secret,RESEND_API_KEY:'re_delivery_fixture',RESEND_FROM:'RelayDesk <accounts@example.test>',PUBLIC_APP_URL:'https://support.example.test'});
const originalFetch=globalThis.fetch,mails=[];let sequence=0;
globalThis.fetch=async(url,options)=>{assert.equal(url,'https://api.resend.com/emails');const payload=JSON.parse(options.body);mails.push(payload);return Response.json({id:'delivery-fixture-'+mails.length});};
const call=async(path,{body,cookie=owner,status=200,headers={},method=body?'POST':'GET'}={})=>{const response=await request(path,{method,body,cookie,headers:{'cf-connecting-ip':'198.51.100.'+(180+sequence++%50),...headers}});assert.equal(response.status,status,path+': '+await response.clone().text());return response.json();};
async function receipt(provider,type='email.delivered',options={}){
 const id=options.id||'msg_delivery_'+sequence++,timestamp=String(options.timestamp??Math.floor(Date.now()/1000));
 const raw=options.raw??JSON.stringify({type,created_at:new Date().toISOString(),data:{email_id:provider,to:['do-not-store@example.test'],bounce:{message:'PRIVATE PROVIDER PAYLOAD'}}});
 const signature=createHmac('sha256',key).update(id+'.'+timestamp+'.'+raw).digest('base64');
 const r=await (await import('../dist/server/index.js')).default.fetch(new Request('https://support.example.test/api/webhooks/resend',{method:'POST',headers:{'svix-id':id,'svix-timestamp':timestamp,'svix-signature':options.signature??'v1,'+signature},body:options.body??raw}),env);
 assert.equal(r.status,options.status??200,await r.clone().text());return {id,raw,signature,timestamp};
}
const tokenFor=email=>new URLSearchParams(new URL(mails.findLast(m=>m.to.includes(email)).text.match(/https:\/\/\S+/)[0]).hash.slice(1)).get('token');
try{
 // Published Svix test vector, independent of our signer implementation.
 const realNow=Date.now,configured=env.RESEND_WEBHOOK_SECRET;
 try{Date.now=()=>1731705121000;env.RESEND_WEBHOOK_SECRET='whsec_plJ3nmyCDGBKInavdOK15jsl';const r=await (await import('../dist/server/index.js')).default.fetch(new Request('https://support.example.test/api/webhooks/resend',{method:'POST',headers:{'svix-id':'msg_loFOjxBNrRLzqYUf','svix-timestamp':'1731705121','svix-signature':'v1,rAvfW3dJ/X/qxhsaXPOyyCGmRKsaKWcsNccKXlIktD0='},body:'{"event_type":"ping","data":{"success":true}}'}),env);assert.equal(r.status,200,await r.clone().text());}finally{Date.now=realNow;env.RESEND_WEBHOOK_SECRET=configured;}
 const root='/api/admin/team-invitations',email='delivery-invite@example.test';
 const invite=await call(root,{body:{email,name:'Delivery reviewer',role:'viewer'},status:201});const oldToken=tokenFor(email);
 const outbox=sqlite.prepare('SELECT * FROM account_email_outbox WHERE recipient=?').get(email);
 let list=await call(root);assert.equal(list.invitations.find(i=>i.id===invite.invitationId).emailStatus,'provider_accepted');
 const r=await receipt(outbox.provider_id);await receipt(outbox.provider_id,'email.delivered',{id:r.id,raw:r.raw,timestamp:r.timestamp,signature:'v2,IGNORE v1,AAAA v1,'+r.signature});assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM account_email_delivery_events WHERE id=?').get(r.id).n,1);
 await receipt(outbox.provider_id,'email.sent');await receipt(outbox.provider_id,'email.delivery_delayed');list=await call(root);assert.equal(list.invitations.find(i=>i.id===invite.invitationId).emailStatus,'delivered','Late sent/delayed must not downgrade delivered');
 await receipt(outbox.provider_id,'email.bounced');await receipt(outbox.provider_id,'email.delivered');list=await call(root);assert.equal(list.invitations.find(i=>i.id===invite.invitationId).emailStatus,'bounced');
 const workspace=sqlite.prepare('SELECT workspace_id FROM team_invitations WHERE id=?').get(invite.invitationId).workspace_id;
 const summary=await call('/api/owner/companies/'+workspace);assert.ok(summary.invitationSummary.deliveryIssues>=1);
 const foreign=await call(root,{cookie:b.cookie});assert.ok(!foreign.invitations.some(i=>i.id===invite.invitationId));
 sqlite.prepare('UPDATE team_invitations SET last_sent_at=1 WHERE id=?').run(invite.invitationId);
 await call(root+'/'+invite.invitationId+'/resend',{body:{revision:1},status:409});
 await call(root+'/'+invite.invitationId+'/correct',{cookie:b.cookie,body:{revision:1,email:'corrected@example.test'},status:404});
 await call(root+'/'+invite.invitationId+'/correct',{body:{revision:1,email},status:400});
 const collision=await call(root,{body:{email:'collision@example.test',name:'Collision',role:'viewer'},status:201});
 await call(root+'/'+invite.invitationId+'/correct',{body:{revision:1,email:'collision@example.test'},status:409});
 assert.equal(sqlite.prepare('SELECT revision FROM team_invitations WHERE id=?').get(invite.invitationId).revision,1);
 await call('/api/auth/invitations/preview',{cookie:'',body:{token:oldToken}});
 const corrections=await Promise.all(['corrected@example.test','concurrent@example.test'].map(email=>request(root+'/'+invite.invitationId+'/correct',{cookie:owner,method:'POST',body:{revision:1,email},headers:{'cf-connecting-ip':'198.51.100.'+(230+sequence++%10)}})));
 assert.deepEqual(corrections.map(r=>r.status).sort(),[200,409]);
 const actualEmail=sqlite.prepare('SELECT email FROM team_invitations WHERE id=?').get(invite.invitationId).email;

 await call('/api/auth/invitations/preview',{cookie:'',body:{token:oldToken},status:400});
 list=await call(root);const corrected=list.invitations.find(i=>i.id===invite.invitationId);assert.equal(corrected.email,actualEmail);assert.equal(corrected.revision,2);assert.equal(corrected.emailStatus,'provider_accepted','Old address bounce must not leak into replacement');
 await call('/api/auth/invitations/preview',{cookie:'',body:{token:tokenFor(corrected.email)}});
 await call(root+'/'+invite.invitationId+'/correct',{body:{revision:1,email:'stale@example.test'},status:409});
 // Signed callbacks can precede the provider response; keep receipt until ID is matched.
 await receipt('early-provider-id');sqlite.prepare('UPDATE account_email_outbox SET provider_id=? WHERE token_hash=(SELECT token_hash FROM team_invitations WHERE id=?)').run('early-provider-id',invite.invitationId);
 list=await call(root);assert.equal(list.invitations.find(i=>i.id===invite.invitationId).emailStatus,'delivered');
 const before=sqlite.prepare('SELECT COUNT(*) AS n FROM account_email_delivery_events').get().n;
 await receipt('unknown','email.delivered',{signature:'v1,INVALID',status:400});
 await receipt('unknown','email.delivered',{body:r.raw+' ',signature:'v1,'+r.signature,id:r.id,timestamp:r.timestamp,status:400});
 await receipt('unknown','email.delivered',{timestamp:Math.floor(Date.now()/1000)-301,status:400});
 await receipt('unknown','email.delivered',{timestamp:Math.floor(Date.now()/1000)+301,status:400});
 await receipt('unknown','email.opened');await receipt('unknown','constructor');
 await receipt('unknown','email.delivered',{raw:'{',status:400});
 await receipt('unknown','email.delivered',{raw:'x'.repeat(32769),status:413});
 assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM account_email_delivery_events').get().n,before);
 const saved=JSON.stringify(sqlite.prepare('SELECT * FROM account_email_delivery_events').all());assert.ok(!saved.includes('PRIVATE PROVIDER'));assert.ok(!saved.includes('do-not-store'));assert.ok(!saved.includes(oldToken));
 await receipt('rotated-signature','email.delivered',{signature:'v2,IGNORE v1,'+r.signature,status:400});
 delete env.RESEND_WEBHOOK_SECRET;await receipt('no-config','email.delivered',{status:503});
 console.log('Email delivery: raw signature authentication, bounded bodies, timestamp/replay guards, callback-before-send race, conservative out-of-order status, tenant isolation, correction/token invalidation and private payload minimization passed. No real email sent.');
}finally{globalThis.fetch=originalFetch;}
