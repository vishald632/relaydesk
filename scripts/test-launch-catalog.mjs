import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import {createHash,createHmac} from 'node:crypto';
import {accountEmailService,publicTrialOffer} from '../worker/account-email.js';
import {onlineBilling,trialPlans} from '../worker/online-billing.js';
import {publicProductPlans,productPage} from '../worker/product-site.js';
import {LIVE_OFFER_IDS} from '../worker/linked-offers.js';
import {FREE_TRIAL,LIVE_PLAN_IDS,campaignActive,launchOfferAvailable,concurrentAdmissionSql} from '../worker/launch-catalog.js';
const linked=process.env.TEST_LINKED_OFFERS==='true';
if(linked)Date.now=()=>Date.parse('2026-12-29T12:00:00Z');
const root=resolve(import.meta.dirname,'..'),db=new DatabaseSync(':memory:');
try{
 const files=(await readdir(resolve(root,'drizzle'))).filter(n=>n.endsWith('.sql')).sort();
 for(const file of files.filter(n=>n<'0035_'))db.exec(await readFile(resolve(root,'drizzle',file),'utf8'));
 const before=db.prepare('SELECT * FROM subscription_plans ORDER BY id').all();
 db.exec(await readFile(resolve(root,'drizzle/0035_launch_catalog_candidate.sql'),'utf8'));
 const expected={
  "starter_regular_month_v2": [
    49900,
    "month",
    10,
    1,
    12
  ],
  "starter_regular_year_v2": [
    499900,
    "year",
    10,
    1,
    3
  ],
  "starter_launch_month_v2": [
    29900,
    "month",
    10,
    1,
    3
  ],
  "starter_launch_year_v2": [
    299900,
    "year",
    10,
    1,
    1
  ],
  "team_regular_month_v2": [
    99900,
    "month",
    25,
    3,
    12
  ],
  "team_regular_year_v2": [
    999900,
    "year",
    25,
    3,
    3
  ],
  "team_launch_month_v2": [
    49900,
    "month",
    25,
    3,
    3
  ],
  "team_launch_year_v2": [
    499900,
    "year",
    25,
    3,
    1
  ],
  "business_regular_month_v2": [
    249900,
    "month",
    75,
    10,
    12
  ],
  "business_regular_year_v2": [
    2499900,
    "year",
    75,
    10,
    3
  ],
  "business_launch_month_v2": [
    149900,
    "month",
    75,
    10,
    3
  ],
  "business_launch_year_v2": [
    1499900,
    "year",
    75,
    10,
    1
  ]
};
 for(const [id,[price,interval,devices,tech]] of Object.entries(expected)){
  const p=db.prepare('SELECT * FROM subscription_plans WHERE id=?').get(id);
  assert.ok(p);assert.equal(p.public,0);assert.equal(p.price_minor,price);assert.equal(p.billing_interval,interval);
  assert.equal(p.device_limit,devices);assert.equal(p.technician_limit,tech);assert.equal(p.trial_days,7);
 }
 const trial=db.prepare("SELECT * FROM subscription_plans WHERE id='trial_7d_v2'").get();
 assert.equal(trial.public,0);assert.equal(trial.device_limit,5);assert.equal(trial.technician_limit,1);assert.equal(trial.trial_days,7);assert.equal(trial.price_minor,0);
 for(const p of before)assert.deepEqual(db.prepare('SELECT * FROM subscription_plans WHERE id=?').get(p.id),p);
 // Exercise actual Worker modules against a real SQLite copy of the full migration history.
 class Statement {
  constructor(sql){this.sql=sql;this.values=[];}
  bind(...values){this.values=values;return this;}
  async first(){return db.prepare(this.sql).get(...this.values)||null;}
  async all(){return {results:db.prepare(this.sql).all(...this.values)};}
  async run(){return this.runSync();}
  runSync(){const prepared=db.prepare(this.sql);return {meta:{changes:Number(prepared.run(...this.values).changes)}};}
 }
 const DB={prepare:sql=>new Statement(sql),async batch(statements){db.exec('BEGIN');try{const result=statements.map(s=>s.runSync());db.exec('COMMIT');return result}catch(err){db.exec('ROLLBACK');throw err}}};
 const origin='https://relaydesk.example.test';
 const env={DB,PUBLIC_APP_URL:origin,RESEND_FROM:'test@example.test',RESEND_API_KEY:'fake',RELAYDESK_SECURITY_KEY:Buffer.alloc(32,1).toString('base64'),PUBLIC_SIGNUP_ENABLED:'true',
  RAZORPAY_MODE:'test',RAZORPAY_KEY_ID:'rzp_test_fixture',RAZORPAY_KEY_SECRET:'fake',RAZORPAY_WEBHOOK_SECRET:'fake',RAZORPAY_ACCOUNT_ID:'acc_fixture',RAZORPAY_CHECKOUT_ENABLED:'true',
  RAZORPAY_PLANS:JSON.stringify(Object.fromEntries(Object.keys(LIVE_PLAN_IDS).map((id,i)=>[id,'plan_fixture'+i]))),RELAYDESK_FREE_TRIAL_ENABLED:'true',RELAYDESK_NEW_CATALOG_ENABLED:'true',RELAYDESK_LAUNCH_START:new Date(Date.now()-1000).toISOString()};
 if(linked){env.RELAYDESK_LINKED_OFFERS_ENABLED='true';env.RAZORPAY_TEST_OFFERS=JSON.stringify(Object.fromEntries(Object.keys(LIVE_OFFER_IDS).map((id,i)=>[id,{upi:'offer_testUpi'+i,card:'offer_testCard'+i}])));}
 const offer=await publicTrialOffer(env);assert.equal(offer.freeTrial,true);assert.equal(offer.paymentRequired,false);assert.equal(offer.devices,5);
 assert.equal((await publicProductPlans(env)).length,12);
 const page=productPage('/pricing',await publicProductPlans(env),origin,offer);
 for(const amount of ['4,999','9,999','24,999','2,999','14,999'])assert.ok(page.includes(amount),amount);
 assert.match(page,/No card or automatic payment required/);
 assert.match(page,/id="compare-10" checked/);assert.match(page,/id="compare-25"/);
 assert.match(page,/Zoho Assist/);assert.match(page,/ScreenConnect/);
 assert.match(page,/https:\/\/www.zoho.com\/assist\/pricing.html/);
 for(const path of ['/compare','/compare/zoho-assist','/compare/screenconnect','/solutions/it-service-providers','/solutions/printer-support','/solutions/small-business']){
  const html=productPage(path,await publicProductPlans(env),origin,offer);
  assert.match(html,/aria-label="Remote access comparison"/);
  const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(ids.length,new Set(ids).size,path);
 }

 // Billing periods use native radio controls and CSS, so the three-card layout
 // remains functional without JavaScript and never changes the published prices.
 assert.match(page,/id="billing-month" checked/);
 assert.match(page,/id="billing-year">/);
 assert.match(page,/label for="billing-month">Monthly/);
 assert.match(page,/label for="billing-year">Annually/);
 assert.match(page,/#billing-month:checked~#billing-panel-month,#billing-year:checked~#billing-panel-year\{display:block\}/);
 for(const [interval,prices] of [['month',['₹299','₹499','₹1,499']],['year',['₹2,999','₹4,999','₹14,999']]]){
  const panel=page.split('id="billing-panel-'+interval+'"')[1].split('</section>')[0];
  assert.equal((panel.match(/class="plan billing-card/g)||[]).length,3);
  assert.equal((panel.match(/href="\/signup"/g)||[]).length,3);
  for(const value of prices)assert.ok(panel.includes(value),value);
  assert.match(panel,/Compare all .* plan features/);
 }
 const regularPage=productPage('/pricing',(await publicProductPlans(env)).filter(p=>p.id.includes('_regular_')),origin,offer);
 assert.doesNotMatch(regularPage,/class="billing-discount"/);
 assert.doesNotMatch(regularPage,/Limited-time launch offer/);
 assert.match(regularPage,/₹499/);

 assert.equal(campaignActive({...env,RELAYDESK_LAUNCH_START:new Date(Date.now()-61*86400000).toISOString()}),linked);
 assert.equal(await launchOfferAvailable(env),true);
 let sent=[],seq=0;
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async(url,opts)=>{assert.equal(url,'https://api.resend.com/emails');sent.push(JSON.parse(opts.body));return Response.json({id:'mail'+sent.length})};
 const hashToken=async value=>createHash('sha256').update(value).digest('hex');
 class HttpError extends Error{constructor(status,message){super(message);this.status=status}}
 const json=(body,options)=>Response.json(body,options);
 const services=accountEmailService(env,{HttpError,json,parseBody:r=>r.json(),cleanText:(v,n)=>String(v||'').slice(0,n),randomToken:(prefix,n)=>prefix+'_'+(++seq).toString(16).padStart(n*2,'0'),
  hashToken,encrypt:async x=>x,decrypt:async x=>x,validPassword:()=>true,hashPassword:async()=> 'fixture_hash',requestIp:()=> '198.51.100.1',passwordAttempt:async()=>{},startCheckout:()=>{throw Error('free trial must never call checkout')}});
 const req=body=>new Request(origin,{method:'POST',body:JSON.stringify(body)});
 try{
  const response=await services.signup(req({email:'trial@example.test',name:'Test Trial',company:'Trial Co'}));assert.equal(response.status,202);
  const token=new URLSearchParams(new URL(sent[0].text.split('\n\n')[1]).hash.slice(1)).get('token');
  const result=await services.verify(req({token,password:'Fixture passphrase'}));assert.equal(result.status,200);
  const workspace=db.prepare("SELECT workspace_id FROM technicians WHERE email='trial@example.test'").get().workspace_id;
  const license=()=>db.prepare("SELECT s.*,p.name AS plan_name,p.price_minor,p.currency,p.billing_interval,'active' AS workspace_status FROM workspace_subscriptions s JOIN subscription_plans p ON p.id=s.plan_id WHERE s.workspace_id=?").get(workspace);
  const l=license();assert.equal(l.plan_id,FREE_TRIAL);assert.equal(l.status,'active');assert.equal(l.updated_by,'free_trial');assert.ok(Math.abs(l.expires_at-Date.now()-7*86400000)<5000);
  await assert.rejects(services.verify(req({token,password:'Fixture passphrase'})),e=>e.status===400);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM razorpay_subscriptions').get().n,0);
  const device=(id)=>db.prepare("INSERT INTO devices(id,owner_user_id,name,secret_hash,status,created_at,workspace_id) VALUES(?,? ,?,?, 'online',?,?)").run(id,'fixture_user',id,id,Date.now(),workspace);
  for(let i=1;i<=5;i++)device('trial-device-'+i);
  assert.throws(()=>device('trial-device-6'));
  const now=Date.now();
  const admission=(device,viewer)=>db.prepare('SELECT 1 WHERE 1=1'+concurrentAdmissionSql).get(device,workspace,now,viewer);
  assert.ok(admission('trial-device-1','viewer-a'));
  db.prepare('INSERT INTO realtime_viewer_leases(id,device_id,owner_user_id,security_session_id,generation,expires_at,updated_at) VALUES(?,?,?,?,?,?,?)').run('viewer-a','trial-device-1','fixture_user','fixture_session',1,now+60000,now);
  assert.equal(admission('trial-device-2','viewer-b'),undefined);
  assert.ok(admission('trial-device-1','viewer-a'));
  db.prepare("UPDATE realtime_viewer_leases SET expires_at=0 WHERE id='viewer-a'").run();
  assert.ok(admission('trial-device-2','viewer-b'));
  const billing=onlineBilling(env,{HttpError,json,license:async()=>license(),origin,fetcher:async()=>{throw Error('No provider calls expected from status')}});
  const status=await (await billing.status({workspaceId:workspace,id:'fixture_user'})).json();
  assert.equal(status.available,true);assert.equal(status.canStart,true);assert.equal(status.plans.length,12);
  assert.equal(status.plans.find(p=>p.planId==='starter_launch_month_v2').cycles,linked?12:3);
  assert.equal(status.plans.find(p=>p.planId==='business_launch_year_v2').cycles,1);
  assert.equal(status.plans.find(p=>p.planId==='starter_regular_year_v2').amountMinor,499900);
  const target=status.plans.find(p=>p.planId==='starter_launch_month_v2');
  const pid=JSON.parse(env.RAZORPAY_PLANS)[linked?'starter_regular_month_v2':target.planId];let providerCreates=0,notes;
  const selected=linked?JSON.parse(env.RAZORPAY_TEST_OFFERS)[target.planId].upi:null;
  const paid=onlineBilling(env,{HttpError,json,license:async()=>license(),origin,fetcher:async(url,options)=>{
   if(url.endsWith('/plans/'+pid))return Response.json({id:pid,period:'monthly',interval:1,item:{currency:'INR',amount:linked?49900:29900}});
   assert.match(url,/\/subscriptions$/);const payload=JSON.parse(options.body);assert.equal(payload.plan_id,pid);assert.equal(payload.total_count,linked?12:3);assert.equal(payload.offer_id,selected||undefined);notes=payload.notes;assert.equal(payload.start_at,undefined);providerCreates++;
   return Response.json({id:'sub_fixturetrial',plan_id:pid,quantity:1,total_count:linked?12:3,...(linked?{offer_id:selected}:{}),short_url:'https://rzp.io/rzp/fixturetrial'});
  }});
  const customer={workspaceId:workspace,id:'fixture_user'};
  await assert.rejects(paid.start(customer,{...target,paymentMethod:'upi',autoPay:false,payNow:true}),e=>e.status===409);
  await paid.start(customer,{...target,paymentMethod:'upi',autoPay:true,payNow:true});assert.equal(providerCreates,1);assert.equal(license().plan_id,FREE_TRIAL);
  const started=Math.floor(Date.now()/1000),end=started+30*86400;
  const sub={id:'sub_fixturetrial',plan_id:pid,status:'active',quantity:1,current_start:started,current_end:end,...(linked?{total_count:12,paid_count:1,offer_id:selected,notes}: {})};
  const payment={id:'pay_fixturetrial',amount:29900,currency:'INR',status:'captured',amount_refunded:0};
  const event=(id,payment)=>{const body=JSON.stringify({account_id:'acc_fixture',created_at:sub.current_start,event:'subscription.charged',payload:{subscription:{entity:sub},payment:{entity:payment}}});return paid.webhook(new Request(origin,{method:'POST',body,headers:{'x-razorpay-event-id':id,'x-razorpay-signature':createHmac('sha256',env.RAZORPAY_WEBHOOK_SECRET).update(body).digest('hex')}}))};
  await event('wrongprice',{...payment,amount:1});assert.equal(license().plan_id,FREE_TRIAL);
  await event('correctprice',payment);assert.equal(license().plan_id,target.planId);assert.equal(license().expires_at,end*1000);
  const revision=license().revision;await event('duplicate',payment);assert.equal(license().revision,revision);
  await assert.rejects(paid.start(customer,{...target,paymentMethod:'upi',autoPay:true,payNow:true}),e=>e.status===409);
  if(linked){
   // Charge-cycle validation independent of frontend terms. A switch to regular
   // pricing must not grant access on a discounted fourth-cycle payment.
   const {expectedCharge}=await import('../worker/linked-offers.js');
   const row=db.prepare('SELECT * FROM razorpay_subscriptions WHERE workspace_id=?').get(workspace);
   assert.equal(expectedCharge(env,row,{...sub,paid_count:3}),29900);
   assert.equal(expectedCharge(env,row,{...sub,paid_count:4,offer_id:null}),49900);
   assert.equal(expectedCharge(env,row,{...sub,paid_count:4,offer_id:'offer_other'}),null);
   assert.equal(expectedCharge(env,row,{...sub,paid_count:0}),null);
   assert.equal(expectedCharge(env,row,{...sub,paid_count:1,notes:{}}),null);
   assert.equal(expectedCharge({...env,RELAYDESK_LINKED_OFFERS_ENABLED:'false'},row,{...sub,paid_count:4,offer_id:null}),49900);
   assert.equal(db.prepare('SELECT COUNT(*) n FROM razorpay_subscriptions WHERE workspace_id=?').get(workspace).n,1);
   const realNow=Date.now;
   try{
    for(let cycle=2;cycle<=4;cycle++){
     sub.current_start=started+(cycle-1)*30*86400;
     sub.current_end=sub.current_start+30*86400;
     sub.paid_count=cycle;
     if(cycle===4)sub.offer_id=null;
     Date.now=()=>sub.current_start*1000+1000;
     const previous=license().expires_at;
     if(cycle===4){
      await event('badcycle4',{...payment,id:'pay_badcycle4',amount:29900});
      assert.equal(license().expires_at,previous);
     }
     await event('validcycle'+cycle,{...payment,id:'pay_validcycle'+cycle,amount:cycle===4?49900:29900});
     assert.equal(license().expires_at,sub.current_end*1000);
     const revision=license().revision;
     await event('duplicatecycle'+cycle,{...payment,id:'pay_validcycle'+cycle,amount:cycle===4?49900:29900});
     assert.equal(license().revision,revision);
    }
   }finally{Date.now=realNow}

  }
  env.RELAYDESK_LINKED_OFFERS_ENABLED='false';env.RELAYDESK_LAUNCH_START=new Date(Date.now()-61*86400000).toISOString();
  assert.equal((await trialPlans(env)).length,6);
  assert.equal((await publicProductPlans(env)).length,6);
 }finally{globalThis.fetch=originalFetch}
 console.log('Unpublished launch catalog: all 12 prices, free trial capacity and unchanged legacy plans verified.');
}finally{db.close()}
