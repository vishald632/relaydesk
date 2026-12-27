import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {onlineBilling} from '../dist/server/online-billing.js';
import {env,request,sqlite} from './test-saas.mjs';

Object.assign(env,{PUBLIC_APP_URL:'https://support.example.test',RESEND_API_KEY:'re_fixture',RESEND_FROM:'RelayDesk <billing@example.test>',
 PUBLIC_SIGNUP_ENABLED:'true',RAZORPAY_MODE:'test',RAZORPAY_KEY_ID:'rzp_test_fixture',RAZORPAY_KEY_SECRET:'fixture',
 RAZORPAY_WEBHOOK_SECRET:'secret',RAZORPAY_ACCOUNT_ID:'acc_fixture',RAZORPAY_CHECKOUT_ENABLED:'false',
 RAZORPAY_PLANS:JSON.stringify({starter:'plan_starter',team:'plan_team'})});
sqlite.exec("UPDATE subscription_plans SET public=1,price_minor=CASE WHEN id='starter' THEN 10000 ELSE 30000 END WHERE id IN ('starter','team')");
let wrong=true,code,sub,index=0,ip=1;
const original=globalThis.fetch,clock=Date.now;
globalThis.fetch=async(url,opts)=>{
 const data=opts.body?JSON.parse(opts.body):{};
 if(url.includes('resend.com')){code=data.text.match(/\b\d{6}\b/)[0];return Response.json({id:'fixture'+ip})}
 if(url.includes('/plans/'))return Response.json({id:url.split('/').pop(),period:'monthly',interval:1,item:{currency:'INR',amount:wrong?200:100}});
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
 const email='test-pilot@example.test';
 const sql="INSERT INTO subscription_plans(id,name,device_limit,technician_limit,trial_days,public,updated_at,price_minor) VALUES('pilot_inr1','Private pilot',1,1,1,0,0,100)";
 sqlite.exec(sql);
 const pilot='/signup/pilot';
 const signup=address=>post('auth/pilot/signup',{email:address});
 assert.equal((await request(pilot)).status,503);
 wrong=false;
 assert.match(await (await request(pilot)).text(),/Checkout is paused/);
 assert.equal((await signup(email)).status,403);
 env.RAZORPAY_PILOT_ENABLED='true';
 assert.doesNotMatch(await (await request('/pricing')).text(),/Private pilot|pilot_inr1/);
 const page=await (await request(pilot)).text();
 assert.match(page,/simulated ₹1 payment/);
 assert.match(page,/pilot/);
 for(const [,script] of page.matchAll(/<script>([\s\S]*?)<\/script>/g))new Function(script);
 await signup('outside@example.test');
 assert.equal(code,undefined);
 const {challenge}=await ok(await signup(email));
 assert.ok(code);
 const {token,plans,trialEnd}=await ok(await post('auth/pilot/verify-code',{challenge,code}));
 assert.equal(plans.length,1);
 const [plan]=plans;
 assert.equal(plan.cycles,1);
 assert.equal(plan.amountMinor,100);
 const body={...plan,token,payNow:true,autoPay:true,name:'Owner test',company:'Private pilot',password:'Sample test password 2026!'};
 const verify=change=>post('auth/pilot/verify-email',{...body,...change});
 for(const change of [{amountMinor:200},{cycles:12},{autoPay:false},{planId:'starter'}])assert.equal((await verify(change)).ok,false);
 assert.equal((await post('auth/verify-email',body)).ok,false);
 const {subscription}=await ok(await verify({}));
 assert.equal(sub.plan_id,'plan_UFvNUzwPpLjRor');
 assert.equal(sub.total_count,1);
 assert.equal(sub.quantity,1);
 assert.equal(sub.start_at,undefined);assert.equal(trialEnd,undefined);
 assert.equal((await verify({})).ok,false);
 assert.equal(index,1);
 await event('pilotauth','authenticated');
 const login=await post('auth/login',{email,password:body.password});
 assert.ok(login.ok);
 const cookie=login.headers.get('set-cookie').split(';')[0];
 const endpoint='admin/billing/razorpay';
 const status=await ok(await request('/api/'+endpoint,{cookie}));
 assert.equal(status.canStart,false);
 assert.equal(status.subscription.canCancel,true);
 assert.equal((await post(endpoint,body,cookie)).ok,false);
 const cancelled=await ok(await post(endpoint+'/cancel',{id:subscription.id},cookie));
 assert.equal(cancelled.subscription.status,'cancelled');
 assert.equal(index,1);
 console.log('Private pilot isolation, single charge limit, duplicate prevention and cancellation passed.');
}finally{globalThis.fetch=original;Date.now=clock}
