import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {env,sqlite,request,owner,b} from './test-saas.mjs';
const nativeFetch=globalThis.fetch,sent=[];
const post=(body,headers={})=>request('/api/public/enquiries',{method:'POST',headers:{origin:'https://support.example.test','cf-connecting-ip':'203.0.113.7',...headers},body});
const payload=()=>({name:'Visitor <img src=x onerror=alert(1)>',email:'visitor@example.test',company:'Example team',topic:'demo',plan:'Team',devices:'10',technicians:'3',message:'Please arrange a demo. <script>alert(1)</script>',website:'',startedAt:Date.now()-4000,submissionId:crypto.randomUUID()});
const data=payload();
assert.equal((await post(data,{origin:'https://evil.example'})).status,403);
assert.equal((await post({...data,website:'spam.example'})).status,400);
assert.equal((await post({...data,startedAt:Date.now()})).status,400);
assert.equal((await post({...data,devices:true})).status,400);
assert.equal((await post({...data,email:'a@example.test\r\nBcc: b@example.test'})).status,400);
assert.equal((await post({...data,message:'x'.repeat(2001)})).status,400);
assert.equal((await post(data)).status,503,'Missing email configuration must not pretend to accept');
env.PUBLIC_APP_URL='https://support.example.test';env.RESEND_FROM='RelayDesk <accounts@printnexas.com>';env.RESEND_API_KEY='re_enquiry_test_only';
assert.equal((await post(data)).status,503,'An actual notification inbox must be configured');
env.ENQUIRY_NOTIFICATION_TO='invalid-address';assert.equal((await post(data)).status,503);
env.ENQUIRY_NOTIFICATION_TO='private-inbox@example.test\r\nBcc: x@example.test';assert.equal((await post(data)).status,503);
env.ENQUIRY_NOTIFICATION_TO='private-owner@gmail.com';
env.RESEND_FROM='RelayDesk <accounts@evilprintnexas.com>';assert.equal((await post(data)).status,503);
env.RESEND_FROM='RelayDesk <accounts@send.printnexas.com>';
for(const path of ['/','/contact','/pricing','/help']){const html=await (await request(path)).text();assert.ok(!html.includes('private-owner@gmail.com'),'Private notification inbox leaked on '+path);}
const {enquiryPublicAddress}=await import('../worker/product-enquiries.js');assert.equal(enquiryPublicAddress(env),null);assert.equal(enquiryPublicAddress({...env,ENQUIRY_NOTIFICATION_TO:'support@printnexas.com'}),null);assert.equal(enquiryPublicAddress({...env,ENQUIRY_NOTIFICATION_TO:'support@nexasremote.com'}),'support@nexasremote.com');
// Public display is explicitly configured and never changes the private delivery inbox.
env.PUBLIC_SUPPORT_EMAIL='public-support@gmail.com';
assert.equal(enquiryPublicAddress(env),'public-support@gmail.com');
const {enquiryInbox}=await import('../worker/product-enquiries.js');assert.equal(enquiryInbox(env),'private-owner@gmail.com');
for(const path of ['/','/contact','/pricing','/help']){const html=await (await request(path)).text();assert.ok(html.includes('mailto:public-support@gmail.com'),'Missing public contact on '+path);assert.ok(!html.includes('private-owner@gmail.com'),'Private inbox leaked on '+path);}
assert.equal(enquiryPublicAddress({...env,PUBLIC_SUPPORT_EMAIL:'invalid-address'}),null);
assert.equal(enquiryPublicAddress({...env,PUBLIC_SUPPORT_EMAIL:'x@gmail.com\r\nBcc: private@example.test'}),null);
globalThis.fetch=async(url,options)=>{assert.equal(String(url),'https://api.resend.com/emails');assert.equal(options.headers.authorization,'Bearer re_enquiry_test_only');const mail=JSON.parse(options.body);sent.push(mail);return Response.json({id:'enquiry-provider-'+sent.length});};
try{
 const [a,c]=await Promise.all([post(data),post(data)]);assert.equal(a.status,202,await a.clone().text());assert.equal(c.status,202,await c.clone().text());const accepted=await a.json();assert.equal((await c.json()).id,accepted.id);
 assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM product_enquiries').get().n,1);
 assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM account_email_outbox WHERE kind='product-enquiry'").get().n,1);
 assert.equal(sent.length,1);assert.equal(sent[0].from,'RelayDesk <accounts@send.printnexas.com>');assert.deepEqual(sent[0].to,['private-owner@gmail.com']);assert.equal(sent[0].reply_to,'visitor@example.test');assert.match(sent[0].subject,/New Nexas Remote enquiry/);assert.ok(!sent[0].html.includes('<script>alert(1)</script>'));assert.match(sent[0].html,/&lt;script&gt;/);
 const row=sqlite.prepare('SELECT * FROM product_enquiries').get();assert.ok(!row.payload_encrypted.includes('visitor@example.test'));assert.ok(!row.payload_encrypted.includes('arrange a demo'));assert.notEqual(row.email_hash,data.email);
 assert.equal((await post(data)).status,202);assert.equal(sent.length,1);
 assert.equal((await post({...data,message:'Changed request'})).status,409);
 assert.equal((await request('/api/owner/enquiries')).status,401);assert.equal((await request('/api/owner/enquiries',{cookie:b.cookie})).status,403);assert.equal((await request('/owner/enquiries',{cookie:b.cookie})).status,403);
 let listing=await (await request('/api/owner/enquiries',{cookie:owner})).json();assert.equal(listing.items[0].message,data.message);assert.equal(listing.items[0].queueStatus,'sent');assert.equal(listing.notificationInbox,'private-owner@gmail.com');
 const update={method:'PATCH',cookie:owner,body:{status:'reviewed',revision:1}};
 assert.equal((await request('/api/owner/enquiries/'+accepted.id,{...update,headers:{origin:'https://evil.example'}})).status,403);
 assert.equal((await request('/api/owner/enquiries/'+accepted.id,update)).status,200);assert.equal((await request('/api/owner/enquiries/'+accepted.id,update)).status,409);
 listing=await (await request('/api/owner/enquiries?status=reviewed',{cookie:owner})).json();assert.equal(listing.items.length,1);assert.equal(listing.items[0].revision,2);
 const secret=Buffer.alloc(32,31);env.RESEND_WEBHOOK_SECRET='whsec_'+secret.toString('base64');
 const raw=JSON.stringify({type:'email.delivered',created_at:new Date().toISOString(),data:{email_id:'enquiry-provider-1'}}),id='evt_enquiry_delivery',timestamp=String(Math.floor(Date.now()/1000));
 const signature=createHmac('sha256',secret).update(id+'.'+timestamp+'.'+raw).digest('base64');
 const webhook=await (await import('../dist/server/index.js')).default.fetch(new Request('https://support.example.test/api/webhooks/resend',{method:'POST',headers:{'svix-id':id,'svix-timestamp':timestamp,'svix-signature':'v1,'+signature},body:raw}),env);assert.equal(webhook.status,200,await webhook.text());
 listing=await (await request('/api/owner/enquiries',{cookie:owner})).json();assert.equal(listing.items[0].deliveryStatus,'delivered');
 for(let i=0;i<2;i++)assert.equal((await post(payload())).status,202);assert.equal((await post(payload())).status,429,'Concurrent-safe IP/email rate budget');
 // Failed provider delivery still leaves a received enquiry for the owner.
 globalThis.fetch=async()=>new Response('{}',{status:503});
 assert.equal((await post({...payload(),email:'second@example.test'},{'cf-connecting-ip':'203.0.113.8'})).status,202);
 assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM account_email_outbox WHERE kind='product-enquiry' AND status='pending'").get().n,1);
 assert.equal((await request('/api/owner/enquiries?cursor=broken',{cookie:owner})).status,400);
 const old=Date.now()-91*86400000;sqlite.prepare('UPDATE product_enquiries SET created_at=? WHERE id=?').run(old,accepted.id);
 listing=await (await request('/api/owner/enquiries',{cookie:owner})).json();assert.ok(!listing.items.some(row=>row.id===accepted.id));
 const {productEnquiries}=await import('../worker/product-enquiries.js');await productEnquiries(env,{}).cleanup();assert.equal(sqlite.prepare('SELECT id FROM product_enquiries WHERE id=?').get(accepted.id),undefined);
}finally{globalThis.fetch=nativeFetch;}
console.log('Website enquiries passed: domain configuration, origin/validation/spam/rate guards, transactional idempotency/outbox, encryption, retries, signed delivery, owner isolation, stale edits and retention. No real mail sent.');
