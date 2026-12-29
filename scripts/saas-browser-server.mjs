import {createHmac} from 'node:crypto';
import {createServer} from 'node:http';
import {env,owner,b,sqlite,request as fixtureRequest} from './test-saas.mjs';
import worker from '../dist/server/index.js';
import {fixtureAdminAssetBinding} from './admin-static-assets.mjs';
import {resolve} from 'node:path';
env.ASSETS=fixtureAdminAssetBinding(resolve(import.meta.dirname,'../dist/public-assets'));
// Explicit local-only trial exercise. No real provider requests leave this fixture.
const fixtureWebhookKey=Buffer.alloc(32,71);let fixtureEvent=0,fixtureMail=0;
const trialEmails=[];const nativeFetch=globalThis.fetch;
globalThis.fetch=async(url,options)=>{
 if(String(url)==='https://api.resend.com/emails'&&options?.headers?.authorization==='Bearer re_local_onboarding_fixture'){
  const mail=JSON.parse(options.body),providerId='local-fixture-'+(++fixtureMail);trialEmails.push({...mail,fixtureProviderId:providerId});return Response.json({id:providerId});
 }
 return nativeFetch(url,options);
};
const server=createServer(async(req,res)=>{
 try{
  // Synthetic display records live only in this in-memory test server.
  if((req.url==='/__test/fleet/start'||req.url==='/__test/fleet/stop')&&req.method==='POST'){
   // This in-memory adapter serves only Bravo's test data. Use the existing Team
   // fixture plan while testing a 26-device fleet, then restore the Mini plan.
   if(!/(?:^|;\s*)rd_test_workspace=bravo(?:;|$)/.test(req.headers.cookie||'')){res.writeHead(403);res.end();return;}
   const workspace=b.workspaceId;
   sqlite.exec('BEGIN');
   try{
    sqlite.prepare("DELETE FROM devices WHERE workspace_id=? AND id LIKE 'browser-pagination-%'").run(workspace);
    if(req.url.endsWith('/start')){
     const ownerRow=sqlite.prepare("SELECT owner_user_id FROM devices WHERE workspace_id=? AND name='Bravo device'").get(workspace);
     if(!ownerRow)throw Error('Bravo browser fixture device is missing');
     sqlite.prepare("UPDATE workspace_subscriptions SET plan_id='team' WHERE workspace_id=? AND plan_id IN ('mini','team')").run(workspace);
     const insert=sqlite.prepare("INSERT INTO devices(id,owner_user_id,name,secret_hash,status,created_at,workspace_id) VALUES(?,?,?,?,'offline',?,?)");
     for(let index=0;index<26;index++){
      const number=String(index).padStart(2,'0'),id='browser-pagination-'+number;
      insert.run(id,ownerRow.owner_user_id,'Pagination device '+number,id,Date.now(),workspace);
     }
    }else{
     sqlite.prepare("UPDATE workspace_subscriptions SET plan_id='mini' WHERE workspace_id=? AND plan_id='team'").run(workspace);
    }
    sqlite.exec('COMMIT');
   }catch(error){sqlite.exec('ROLLBACK');throw error;}
   res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});res.end('{}');return;
  }
  if(req.url?.startsWith('/__test/history/start?')){
   const marker=new URL(req.url,'http://fixture.test').searchParams.get('marker')||'preview';if(!/^[a-z0-9-]{1,30}$/.test(marker)){res.writeHead(400);res.end();return;}
   const now=Date.now(),audit=sqlite.prepare('INSERT OR IGNORE INTO audit_events(id,actor_type,actor_id,action,target_type,target_id,detail_json,created_at,workspace_id) VALUES(?,?,?,?,?,?,?,?,?)'),security=sqlite.prepare('INSERT OR IGNORE INTO security_events(id,user_id,email,event_type,ip_hash,detail_json,created_at,workspace_id) VALUES(?,?,?,?,?,?,?,?)');
   for(let n=0;n<55;n++){audit.run('browser-history-'+marker+'-'+n,'system',null,'review.'+marker,'workspace',marker,JSON.stringify({message:'=Review export '+marker}),now,'global');security.run('browser-security-'+marker+'-'+n,null,marker+'@example.test',n%2?'password.login_failed':'settings.updated','private-fixture-hash',JSON.stringify({reason:'Synthetic review record',password:'PRIVATE_HISTORY_MARKER'}),now,'global');}
   res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({marker}));return;
  }
  if(req.url==='/__test/enquiries/start'){Object.assign(env,{PUBLIC_APP_URL:'https://support.example.test',RESEND_WEBHOOK_SECRET:'whsec_'+fixtureWebhookKey.toString('base64'),RESEND_API_KEY:'re_local_onboarding_fixture',RESEND_FROM:'RelayDesk <accounts@printnexas.com>',ENQUIRY_NOTIFICATION_TO:'private-owner@gmail.com'});res.writeHead(302,{location:'/contact'});res.end();return;}
  if(req.url==='/__test/subscriptions/start'){
   Object.assign(env,{PUBLIC_APP_URL:'https://support.example.test',RESEND_WEBHOOK_SECRET:'whsec_'+fixtureWebhookKey.toString('base64'),RESEND_API_KEY:'re_local_onboarding_fixture',RESEND_FROM:'RelayDesk <accounts@example.test>'});
   await fixtureRequest('/api/admin/security/reauth',{cookie:owner,method:'POST',body:{password:'Beta-test-password-2026!'}});
   const createdResponse=await fixtureRequest('/api/admin/saas/workspaces',{cookie:owner,method:'POST',body:{name:'Subscription lifecycle fixture',adminEmail:'lifecycle-'+Date.now()+'@example.test',planId:'starter'}});if(createdResponse.status!==201)throw Error('Subscription fixture creation failed: '+await createdResponse.text());const created=await createdResponse.json();
   const reset=await fixtureRequest('/api/auth/reset',{method:'POST',body:{token:new URL(created.setupUrl).hash.slice(7),password:'Lifecycle fixture passphrase 2026!'}});if(!reset.ok)throw Error('Subscription fixture password failed');
   sqlite.prepare('UPDATE technicians SET email_verified_at=? WHERE id=?').run(Date.now(),created.administratorId);sqlite.prepare("UPDATE workspace_subscriptions SET status='active',expires_at=? WHERE workspace_id=?").run(Date.now()+5*86400000,created.workspaceId);
   res.writeHead(302,{'set-cookie':['rd_test_auth=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict','rd_test_workspace=owner; Path=/; HttpOnly; SameSite=Strict'],location:'/owner/subscriptions?company='+created.workspaceId});res.end();return;
  }
  if(req.url==='/__test/subscriptions/due'&&req.method==='POST'){
   const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=JSON.parse(Buffer.concat(chunks).toString());
   // Only the synthetic company created by this fixture can be aged.
   sqlite.prepare("UPDATE workspace_subscriptions SET expires_at=?,revision=revision+1 WHERE workspace_id=? AND EXISTS(SELECT 1 FROM workspaces w WHERE w.id=workspace_id AND w.name='Subscription lifecycle fixture')").run(Date.now()+2*86400000,String(body.id||''));res.writeHead(200,{'content-type':'application/json'});res.end('{}');return;
  }
  if(req.url==='/__test/subscriptions/tick'&&req.method==='POST'){const pending=[];await worker.scheduled({cron:'*/5 * * * *'},env,{waitUntil:p=>pending.push(p)});await Promise.all(pending);res.writeHead(200,{'content-type':'application/json'});res.end('{}');return;}
  if((req.url==='/__test/invitations/start'||req.url==='/__test/company-setup/start')){
   Object.assign(env,{PUBLIC_APP_URL:'https://support.example.test',RESEND_WEBHOOK_SECRET:'whsec_'+fixtureWebhookKey.toString('base64'),RESEND_API_KEY:'re_local_onboarding_fixture',RESEND_FROM:'RelayDesk <accounts@example.test>'});
   res.writeHead(302,{'set-cookie':['rd_test_auth=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict','rd_test_workspace=owner; Path=/; HttpOnly; SameSite=Strict'],location:req.url==='/__test/company-setup/start'?'/owner/customers':'/app/security'});res.end();return;
  }
  if((req.url==='/__test/invitations/age'||req.url==='/__test/company-setup/age')&&req.method==='POST'){
   const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=JSON.parse(Buffer.concat(chunks).toString());
   if(req.url==='/__test/company-setup/age')sqlite.prepare('UPDATE company_setup_invitations SET last_sent_at=1 WHERE workspace_id=?').run(String(body.id||''));else sqlite.prepare('UPDATE team_invitations SET last_sent_at=1 WHERE id=?').run(String(body.id||''));res.writeHead(200,{'content-type':'application/json'});res.end('{}');return;
  }
  if(req.url==='/__test/subscriptions/activate-fixture' && req.method==='POST' && env.RESEND_API_KEY==='re_local_onboarding_fixture'){
   // This loopback server owns a throwaway SQLite database. No production routes use this fixture.
   const result=sqlite.prepare("UPDATE workspace_subscriptions SET status='active',updated_by='local-fixture',expires_at=? WHERE status='past_due' AND updated_by='paid_checkout' AND workspace_id IN (SELECT workspace_id FROM technicians WHERE email LIKE 'trial-%@example.test' OR email LIKE 'team-admin-%@example.test')").run(Date.now()+30*86400000);
   res.writeHead(result.changes===1?200:409);res.end();return;
  }
  if(req.url==='/__test/trial/start'){
   Object.assign(env,{PUBLIC_SIGNUP_ENABLED:'true',PUBLIC_SIGNUP_PLAN_ID:'starter',PUBLIC_APP_URL:'https://support.example.test',RESEND_WEBHOOK_SECRET:'whsec_'+fixtureWebhookKey.toString('base64'),RESEND_API_KEY:'re_local_onboarding_fixture',RESEND_FROM:'RelayDesk <accounts@example.test>'});
   res.writeHead(302,{'set-cookie':'rd_test_auth=real; Path=/; HttpOnly; SameSite=Strict',location:'/signup'});res.end();return;
  }
  if(req.url==='/__test/invitations/delivery'&&req.method==='POST'){
   const chunks=[];let length=0;for await(const chunk of req){length+=chunk.length;if(length>2048)throw Error('Fixture request too large');chunks.push(chunk);}const body=new URLSearchParams(Buffer.concat(chunks).toString());
   const provider=body.get('provider'),type=body.get('type');if(!/^local-fixture-\d+$/.test(provider||'')||!['delivered','bounced','delivery_delayed','failed','complained'].includes(type))throw Error('Invalid synthetic delivery event');
   const id='msg_local_delivery_'+(++fixtureEvent),timestamp=String(Math.floor(Date.now()/1000)),raw=JSON.stringify({type:'email.'+type,created_at:new Date().toISOString(),data:{email_id:provider}}),signature=createHmac('sha256',fixtureWebhookKey).update(id+'.'+timestamp+'.'+raw).digest('base64');
   const result=await worker.fetch(new Request('http://127.0.0.1:4178/api/webhooks/resend',{method:'POST',headers:{'svix-id':id,'svix-timestamp':timestamp,'svix-signature':'v1,'+signature},body:raw}),env);if(!result.ok)throw Error('Synthetic delivery event failed: '+await result.text());
   res.writeHead(303,{location:'/__test/trial/inbox'});res.end();return;
  }
  if(req.url==='/__test/trial/inbox'){
   const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
   const messages=trialEmails.map(mail=>{
    const match=mail.text.match(/https:\/\/\S+/),link=match?new URL(match[0]):null;
    return '<article><h2>'+escape(mail.subject)+'</h2><p>To: '+escape(mail.to.join(', '))+'</p>'+(link?'<a href="'+escape(link.pathname+link.hash)+'">Open local '+(mail.subject.includes('Verify')?'verification':mail.subject==='You are invited to Nexas Remote'?'invitation':mail.subject==='Set up your Nexas Remote company'?'administrator setup':'sign-in')+' page</a>':'')+'<form method="post" action="/__test/invitations/delivery"><input type="hidden" name="provider" value="'+escape(mail.fixtureProviderId)+'"><label>Simulate delivery <select name="type"><option value="delivered">Delivered</option><option value="bounced">Bounced</option><option value="delivery_delayed">Delayed</option><option value="failed">Failed</option><option value="complained">Spam complaint</option></select></label> <button>Apply local event</button></form></article>';
   }).reverse().join('');
   res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});res.end('<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>RelayDesk local test inbox</title><style>body{font:16px/1.6 system-ui;max-width:700px;margin:32px auto;padding:16px;color:#172033;background:#f5f7fb}article{padding:20px;margin:16px 0;background:white;border:1px solid #d8dfea;border-radius:12px}a{color:#087e8b}h2{font-size:20px}</style><h1>Local test inbox</h1><p>Synthetic messages only. No email was sent.</p><p><a href="/__test/trial/inbox">Refresh inbox</a> · <a href="/__test/trial/stop">Return to platform owner</a></p>'+(messages||'<p>No messages yet. Submit the local trial signup form, then refresh.</p>')+'</html>');return;
  }
  if(req.url==='/__test/trial/mail'){
   // Available only from this disposable 127.0.0.1 fixture, never the Worker.
   res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify({emails:trialEmails}));return;
  }
  if(req.url==='/__test/trial/stop'){
   env.PUBLIC_SIGNUP_ENABLED='false';delete env.RESEND_WEBHOOK_SECRET;delete env.RESEND_API_KEY;delete env.RESEND_FROM;delete env.PUBLIC_APP_URL;delete env.ENQUIRY_NOTIFICATION_TO;trialEmails.length=0;
   res.writeHead(302,{'set-cookie':['rd_test_auth=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict','rd_test_workspace=owner; Path=/; HttpOnly; SameSite=Strict'],location:'/owner/overview'});res.end();return;
  }
  if(req.url.startsWith('/__test/login')){const workspace=new URL(req.url,'http://127.0.0.1:4178').searchParams.get('workspace');res.writeHead(302,{'set-cookie':'rd_test_workspace='+ (workspace==='bravo'?'bravo':'owner')+'; Path=/; HttpOnly; SameSite=Strict',location:'/admin?view=billing'});res.end();return;}
  if(req.url==='/__test/mfa-login'){
   if(!sqlite.prepare("SELECT id FROM technicians WHERE email='mfa-browser@example.test'").get()){
    const response=await fixtureRequest('/api/admin/saas/workspaces',{cookie:owner,method:'POST',body:{name:'MFA browser fixture',adminEmail:'mfa-browser@example.test',planId:'starter'}});if(response.status!==201)throw Error('MFA fixture company failed');const data=await response.json();const token=new URL(data.setupUrl).hash.slice(7);
    const reset=await fixtureRequest('/api/auth/reset',{method:'POST',body:{token,password:'Browser MFA password 2026!'}});if(!reset.ok)throw Error('MFA fixture password failed');
   }
   res.writeHead(302,{'set-cookie':'rd_test_auth=real; Path=/; HttpOnly; SameSite=Strict',location:'/login'});res.end();return;
  }
  if(req.url==='/__test/mfa-stale'){
   sqlite.prepare("UPDATE security_sessions SET reauth_until=0 WHERE user_id IN (SELECT user_id FROM technicians WHERE email='mfa-browser@example.test')").run();res.writeHead(200,{'content-type':'application/json'});res.end('{}');return;
  }
  const buffers=[];for await(const chunk of req)buffers.push(chunk);
  const headers=new Headers();for(const [key,value] of Object.entries(req.headers))if(value)headers.set(key,Array.isArray(value)?value.join(','):value);
  if(!/rd_test_auth=real/.test(req.headers.cookie||''))headers.set('cookie', /rd_test_workspace=bravo/.test(req.headers.cookie||'') ? b.cookie : owner);
  const response=await worker.fetch(new Request('http://'+req.headers.host+req.url,{method:req.method,headers,...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(buffers)})}),env);
  // HTTP-only local fixture adapter; production Secure cookie flags are checked in workerd tests.
  const responseHeaders=Object.fromEntries(response.headers),setCookies=response.headers.getSetCookie().map(cookie=>cookie.replace(/; Secure(?=;|$)/g,''));if(['/invite','/company/setup'].includes(req.url)&&req.method==='GET')setCookies.push('rd_test_auth=real; Path=/; HttpOnly; SameSite=Strict');if(setCookies.length)responseHeaders['set-cookie']=setCookies;res.writeHead(response.status,responseHeaders);res.end(Buffer.from(await response.arrayBuffer()));
 }catch(error){res.writeHead(500);res.end(error.message);}
});const portIndex=process.argv.indexOf('--port'),hostIndex=process.argv.indexOf('--host');
const fixturePort=Number(process.env.PORT||(portIndex>=0?process.argv[portIndex+1]:4178));
const fixtureHost=hostIndex>=0?process.argv[hostIndex+1]:process.env.PORT?'0.0.0.0':'127.0.0.1';
server.listen(fixturePort,fixtureHost,()=>console.log(`Subscription browser test server on http://${fixtureHost}:${fixturePort} — synthetic data only; email delivery is stubbed.`));
