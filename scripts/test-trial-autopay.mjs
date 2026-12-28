import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {onlineBilling} from '../dist/server/online-billing.js';
import {env,request,sqlite} from './test-saas.mjs';

Object.assign(env,{PUBLIC_APP_URL:'https://support.example.test',RESEND_API_KEY:'re_fixture',RESEND_FROM:'RelayDesk <billing@example.test>',
 PUBLIC_SIGNUP_ENABLED:'true',RAZORPAY_MODE:'test',RAZORPAY_KEY_ID:'rzp_test_fixture',RAZORPAY_KEY_SECRET:'fixture',
 RAZORPAY_WEBHOOK_SECRET:'secret',RAZORPAY_ACCOUNT_ID:'acc_fixture',RAZORPAY_CHECKOUT_ENABLED:'true',
 RAZORPAY_PLANS:JSON.stringify({starter:'plan_starter',team:'plan_team'})});
sqlite.exec("UPDATE subscription_plans SET public=1,price_minor=CASE WHEN id='starter' THEN 10000 ELSE 30000 END WHERE id IN ('starter','team')");
let invoices=[],recovered,scheduled=false,cancels=0;
let code,sub,index=0,ip=1;
const original=globalThis.fetch,clock=Date.now;
globalThis.fetch=async(url,opts)=>{
 const data=opts.body?JSON.parse(opts.body):{};
 if(url.includes('resend.com')){code=data.text.match(/\b\d{6}\b/)[0];return Response.json({id:'fixture'+ip})}
 if(url.includes('/plans/'))return Response.json({id:url.split('/').pop(),period:'monthly',interval:1,item:{currency:'INR',amount:url.endsWith('team')?30000:10000}});
 if(url.endsWith('/subscriptions')){
   sub={...data,id:'sub_'+(++index),short_url:'https://rzp.io/i/mock'};
   return Response.json(sub);
 }
 if(url.endsWith('/subscriptions/'+sub?.id))return Response.json({...sub,status:recovered?'active':'authenticated'});
 if(url.endsWith('invoices?subscription_id='+sub?.id+'&count=100'))return Response.json({items:invoices});
 if(url.endsWith('payments/pay_recovered'))return Response.json(recovered);
 if(url.endsWith('/cancel')){
   assert.equal(data.cancel_at_cycle_end,scheduled);cancels++;
   return Response.json({...sub,status:scheduled?'active':'cancelled'});
 }
 throw Error(url);
};
const post=(path,body,cookie='',headers={})=>request('/api/'+path,{method:'POST',body,cookie,headers:{'cf-connecting-ip':'198.51.100.'+ip++,...headers}});
const ok=async r=>{assert.ok(r.ok,r.status+' '+await r.clone().text());return r.json()};
async function event(id,status,payment){
 const body={account_id:env.RAZORPAY_ACCOUNT_ID,created_at:Math.floor(Date.now()/1000),event:'subscription.'+(payment?'charged':status),
 payload:{subscription:{entity:{...sub,status}},...(payment?{payment:{entity:payment}}:{})}};
 return ok(await post('billing/razorpay/webhook',body,'',{'x-razorpay-event-id':id,
 'x-razorpay-signature':createHmac('sha256','secret').update(JSON.stringify(body)).digest('hex')}));
}
try{
 assert.match(await (await request('/signup')).text(),/Send verification code/);
 assert.match(await (await request('/pricing')).text(),/Pay now · automatic renewal with consent/);
 const teamPage=await (await request('/signup?plan=team')).text();
 assert.ok(teamPage.includes("post('login'")&&teamPage.includes("/billing/checkout#")&&!teamPage.includes("location.assign(link)"));
 const isolated=await request('/billing/checkout');
 assert.equal(isolated.status,200);
 assert.match(isolated.headers.get('content-security-policy'),/checkout.razorpay.com/);
 assert.doesNotMatch((await request('/login')).headers.get('content-security-policy'),/razorpay/);
 assert.equal((await request('/api/admin/billing/razorpay/checkout')).status,401);
 assert.match(teamPage,/Team · ₹300 per month/);assert.doesNotMatch(teamPage,/free trial|start a trial|trial days|no card required/i);
 assert.doesNotMatch(await (await request('/signup?plan=internal')).text(),/First payment due today/);
 const expired=await ok(await post('auth/signup',{email:'expired-trial@example.test'}));
 sqlite.exec("UPDATE account_signup_requests SET expires_at=0 WHERE phase='otp'");
 assert.equal((await post('auth/verify-code',{challenge:expired.challenge,code})).status,400);
 for(const planId of ['starter','team']){
  const email=planId+'-trial@example.test',password=crypto.randomUUID();
  const {challenge}=await ok(await post('auth/signup',{email}));
  assert.ok(code && challenge);
  assert.equal((await post('auth/verify-code',{challenge,code:code==='111111'?'222222':'111111'})).ok,false);
  const {token,plans,trialEnd}=await ok(await post('auth/verify-code',{challenge,code}));
  assert.deepEqual(plans.map(p=>p.planId),['starter','team']);
  assert.equal((await post('auth/verify-code',{challenge,code})).ok,false);
  const chosen=plans.find(p=>p.planId===planId);
  const body={...chosen,token,payNow:true,autoPay:true,name:'Trial admin',company:'Trial '+planId,password};
  for(const change of [{amountMinor:1},{autoPay:false},{planId:'internal'},{trialEnd:123},{payNow:false}])
   assert.equal((await post('auth/verify-email',{...body,...change})).ok,false);
  const {subscription}=await ok(await post('auth/verify-email',body));
  assert.ok(subscription.checkoutUrl);
  assert.equal(trialEnd,undefined);assert.equal(sub.start_at,undefined);assert.equal(sub.customer_notify,true);
  const state=()=>sqlite.prepare('SELECT s.* FROM workspace_subscriptions s JOIN technicians t ON s.workspace_id=t.workspace_id WHERE t.email=?').get(email);
  assert.equal(state().status,'past_due');
  const pendingLogin=await post('auth/login',{email,password});
  assert.ok(pendingLogin.ok,await pendingLogin.clone().text());
  assert.ok((await request('/api/admin/billing/razorpay',{cookie:pendingLogin.headers.get('set-cookie').split(';')[0]})).ok);
  const firstCookie=pendingLogin.headers.get('set-cookie').split(';')[0];
  const checkout=await ok(await request('/api/admin/billing/razorpay/checkout',{cookie:firstCookie}));
  assert.equal(checkout.subscriptionId,sub.id);assert.equal(checkout.keyId,env.RAZORPAY_KEY_ID);
  assert.deepEqual(Object.keys(checkout).sort(),['amountMinor','cycles','id','interval','keyId','planId','subscriptionId']);
  const response={id:subscription.id,razorpay_payment_id:'pay_browser',razorpay_subscription_id:sub.id,
    razorpay_signature:createHmac('sha256',env.RAZORPAY_KEY_SECRET).update('pay_browser|'+sub.id).digest('hex')};
  const confirm=body=>post('admin/billing/razorpay/confirm',{...response,...body},firstCookie);
  for(const bad of [{id:'other'},{razorpay_payment_id:'pay_other'},{razorpay_subscription_id:'sub_other'},{razorpay_signature:'f'.repeat(64)}])
    assert.equal((await confirm(bad)).status,403);
  await ok(await confirm({}));assert.equal(state().status,'past_due','Signature alone must not grant access');
  await event('auth'+index,'authenticated');
  assert.equal(state().status,'past_due');
  assert.equal(state().expires_at,0);
  const login=await post('auth/login',{email,password});
  assert.ok(login.ok,await login.clone().text());
  let cookie=login.headers.get('set-cookie').split(';')[0];
  const enroll=()=>post('admin/agents',{name:'Payment gate'},cookie);
  assert.equal((await enroll()).status,402);
  if(planId==='starter'){
   const decline=(status,paidThrough)=>post('admin/billing/razorpay/cancel',{id:subscription.id,review:{status,paidThrough}},cookie);
   assert.equal((await decline('created',0)).status,409);
   assert.equal((await decline('authenticated',123)).status,409);
   assert.equal(cancels,0);
   const result=await ok(await decline('authenticated',0));
   assert.equal(result.subscription.status,'cancelled');
   assert.equal(result.canStart,true);
   await event('lateauth','authenticated');
   assert.equal(state().status,'past_due');
  }else{
   const now=Math.floor(Date.now()/1000);
   Object.assign(sub,{current_start:now,current_end:now+30*86400});
   const payment={id:'pay_trial',status:'captured',currency:'INR',amount:chosen.amountMinor};
   await event('underpaid','active',{...payment,id:'pay_partial',amount:1});
   assert.equal(state().status,'past_due');
   assert.equal((await enroll()).status,402);
   await event('payment','active',payment);
   await event('payment','active',payment);
   assert.equal(state().status,'active');
   assert.equal((await enroll()).status,201);
   assert.equal(state().expires_at,sub.current_end*1000);
   // Advance to a renewal. A failure never starts a second subscription.
   Date.now=()=>(now+30*86400+5)*1000;
   await event('renewalFailed','pending');
   cookie=(await post("auth/login",{email,password})).headers.get("set-cookie").split(";")[0];
   const endpoint='/api/admin/billing/razorpay',get=path=>request(endpoint+path,{cookie});
   assert.equal((await ok(await get(''))).canStart,false);
   assert.equal((await get('/invoices?supportCompany=other')).status,403);
   assert.equal((await get('/invoices?page=-1')).status,400);
   assert.equal((await request(endpoint+'/invoices')).status,401);
   const due={id:'inv_due',subscription_id:sub.id,invoice_number:'RD-01',status:'issued',amount:chosen.amountMinor,currency:'INR',
     amount_due:chosen.amountMinor,amount_paid:0,billing_start:now+30*86400,billing_end:now+60*86400,
     issued_at:now+30*86400,short_url:'https://rzp.io/i/current'};
   invoices=[due,{...due,id:'inv_foreign',subscription_id:'sub_other'},{...due,id:'inv_unsafe',short_url:'https://rzp.io.attacker.test/i/current'},
     {...due,id:'inv_over',amount:chosen.amountMinor+1,amount_due:chosen.amountMinor+1}];
   const list=await ok(await get('/invoices'));
   assert.deepEqual(list.invoices.map(i=>i.id),['inv_due','inv_unsafe','inv_over']);
   assert.deepEqual(list.invoices.map(i=>i.payUrl),[due.short_url,null,null]);
   assert.equal((await ok(await get('/invoices?page=1'))).invoices.length,0);
   assert.equal(state().expires_at,sub.current_end*1000);
   await event('renewalHalted','halted');
   const retry=await ok(await post('admin/billing/razorpay',{...chosen,autoPay:true,payNow:true},cookie));
   assert.equal(retry.subscription.id,subscription.id);assert.equal(index,2);
   invoices=[{...due,status:'paid',amount_due:0,amount_paid:chosen.amountMinor,payment_id:'pay_recovered',paid_at:Math.floor(Date.now()/1000)}];
   assert.equal((await ok(await get('/invoices'))).invoices[0].payUrl,null);
   const refresh=()=>post('admin/billing/razorpay/refresh',{},cookie);
   recovered={...payment,captured:true,id:'pay_recovered',invoice_id:'inv_wrong'};
   await ok(await refresh());assert.equal(state().expires_at,sub.current_end*1000);
   recovered.invoice_id=due.id;
   const paid=await ok(await refresh());
   assert.equal(paid.subscription.status,'active');
   assert.equal(state().expires_at,due.billing_end*1000);
   assert.equal(paid.activity.length,2);
   const revision=state().revision;
   await ok(await refresh());
   await event('renewalDuplicate','active',recovered);
   assert.equal(state().revision,revision);
   assert.equal(index,2);
   // Recovering a payment and changing plans must not open overlapping mandates.
   scheduled=true;
   const smaller=plans[0],change={...smaller,id:paid.subscription.id,revision:state().revision,paidThrough:state().expires_at,
     stopRenewal:true,confirmChange:true};
   const select=diff=>post('admin/billing/razorpay/change',{...change,...diff},cookie);
   for(const diff of [{stopRenewal:false},{revision:0},{amountMinor:2},{planId:'internal'},{confirmChange:false},{id:'foreign'}])
     assert.equal((await select(diff)).status,409);
   assert.equal(cancels,1);
   const next=await ok(await select({}));assert.equal(next.selectedPlan,smaller.planId);assert.equal(next.subscription.cancellationScheduled,true);
   assert.equal(cancels,2);assert.equal(next.canStart,false);
   assert.equal(state().plan_id,'team');assert.equal(state().expires_at,due.billing_end*1000);
   const subscribe=plan=>post('admin/billing/razorpay',{...plan,autoPay:true,payNow:true},cookie);
   await ok(await subscribe(smaller));assert.equal(index,2);
   Date.now=()=>(due.billing_end+1)*1000;
   await event('termEnded','cancelled');
   cookie=(await post('auth/login',{email,password})).headers.get('set-cookie').split(';')[0];
   assert.equal((await ok(await get(''))).canStart,true);
   const replacement=await ok(await subscribe(smaller));
   assert.ok(replacement.subscription.checkoutUrl);assert.equal(state().plan_id,'team');
   assert.equal(replacement.subscription.planId,'starter');assert.equal(index,3);
   assert.equal((await enroll()).status,402);
   Object.assign(sub,{current_start:due.billing_end,current_end:due.billing_end+30*86400});
   await event('replacementPaid','active',{...payment,id:'pay_replacement',amount:smaller.amountMinor});
   assert.equal(state().plan_id,'starter');assert.equal(state().status,'active');
   const up=await ok(await get(''));
   assert.equal(up.selectedPlan,null);
   const upgrade=await ok(await select({...chosen,id:up.subscription.id,revision:state().revision,paidThrough:state().expires_at}));
   assert.equal(upgrade.selectedPlan,'team');assert.equal(state().plan_id,'starter');
   assert.equal(index,3);assert.equal(cancels,3);

  }
 }
 console.log('Paid signup, consent, cancellation, first payment and replay passed.');
}finally{globalThis.fetch=original;Date.now=clock}
