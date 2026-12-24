import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {onlineBilling} from '../dist/server/online-billing.js';
import {env,request,sqlite} from './test-saas.mjs';

Object.assign(env,{PUBLIC_APP_URL:'https://support.example.test',RESEND_API_KEY:'re_fixture',RESEND_FROM:'RelayDesk <billing@example.test>',
 PUBLIC_SIGNUP_ENABLED:'true',RAZORPAY_MODE:'test',RAZORPAY_KEY_ID:'rzp_test_fixture',RAZORPAY_KEY_SECRET:'fixture',
 RAZORPAY_WEBHOOK_SECRET:'secret',RAZORPAY_ACCOUNT_ID:'acc_fixture',RAZORPAY_CHECKOUT_ENABLED:'true',
 RAZORPAY_PLANS:JSON.stringify({starter:'plan_starter',team:'plan_team'})});
sqlite.exec("UPDATE subscription_plans SET public=1,price_minor=CASE WHEN id='starter' THEN 10000 ELSE 30000 END WHERE id IN ('starter','team')");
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
 if(url.endsWith('/subscriptions/'+sub?.id))return Response.json({...sub,status:'authenticated'});
 if(url.endsWith('/cancel')){
   assert.equal(data.cancel_at_cycle_end,false);
   return Response.json({...sub,status:'cancelled'});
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
 assert.match(await (await request('/pricing')).text(),/1-day trial · AutoPay required/);
 const expired=await ok(await post('auth/signup',{email:'expired-trial@example.test'}));
 sqlite.exec("UPDATE account_signup_requests SET expires_at=0 WHERE phase='otp'");
 assert.equal((await post('auth/verify-code',{challenge:expired.challenge,code})).status,400);
 for(const planId of ['starter','team']){
  const email=planId+'-trial@example.test',password='Example customer password 2026!';
  const {challenge}=await ok(await post('auth/signup',{email}));
  assert.ok(code && challenge);
  assert.equal((await post('auth/verify-code',{challenge,code:code==='111111'?'222222':'111111'})).ok,false);
  const {token,plans,trialEnd}=await ok(await post('auth/verify-code',{challenge,code}));
  assert.deepEqual(plans.map(p=>p.planId),['starter','team']);
  assert.equal((await post('auth/verify-code',{challenge,code})).ok,false);
  const chosen=plans.find(p=>p.planId===planId);
  const body={...chosen,token,trialEnd,autoPay:true,name:'Trial admin',company:'Trial '+planId,password};
  for(const change of [{amountMinor:1},{autoPay:false},{planId:'internal'},{trialEnd:trialEnd-3600}])
   assert.equal((await post('auth/verify-email',{...body,...change})).ok,false);
  const {subscription}=await ok(await post('auth/verify-email',body));
  assert.ok(subscription.checkoutUrl);
  assert.equal(sub.start_at,trialEnd);
  assert.equal(sub.start_at-sub.expire_by,86400);
  const state=()=>sqlite.prepare('SELECT s.* FROM workspace_subscriptions s JOIN technicians t ON s.workspace_id=t.workspace_id WHERE t.email=?').get(email);
  assert.equal(state().status,'past_due');
  const pendingLogin=await post('auth/login',{email,password});
  assert.ok(pendingLogin.ok,await pendingLogin.clone().text());
  assert.ok((await request('/api/admin/billing/razorpay',{cookie:pendingLogin.headers.get('set-cookie').split(';')[0]})).ok);
  const scheduled=sub.start_at;
  sub.start_at-=3600;
  await event('invalid'+index,'authenticated');
  assert.equal(state().status,'past_due');
  sub.start_at=scheduled;
  if(planId==='team'){
    const report=await onlineBilling(env,{origin:env.PUBLIC_APP_URL}).reconcile();
    assert.equal(report.failed,0);
  }else await event('auth'+index,'authenticated');
  assert.equal(state().status,'trialing');
  assert.equal(state().expires_at,trialEnd*1000);
  const login=await post('auth/login',{email,password});
  assert.ok(login.ok,await login.clone().text());
  const cookie=login.headers.get('set-cookie').split(';')[0];
  if(planId==='starter'){
   const result=await ok(await post('admin/billing/razorpay/cancel',{id:subscription.id},cookie));
   assert.equal(result.subscription.status,'cancelled');
   assert.equal(result.canStart,false);
   await event('lateauth','authenticated');
   assert.equal(state().status,'trialing');
  }else{
   Date.now=()=>trialEnd*1000+1000;
   Object.assign(sub,{current_start:trialEnd,current_end:trialEnd+30*86400});
   const payment={id:'pay_trial',status:'captured',currency:'INR',amount:chosen.amountMinor};
   await event('payment','active',payment);
   await event('payment','active',payment);
   assert.equal(state().status,'active');
   assert.equal(state().expires_at,sub.current_end*1000);
  }
 }
 console.log('Trial signup, mandate, cancellation, first payment and replay passed.');
}finally{globalThis.fetch=original;Date.now=clock}
