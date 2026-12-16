import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {testBilling} from "../worker/test-billing.js";
import {env,sqlite,a,b} from "./test-saas.mjs";

class HttpError extends Error {
  constructor(status,message){super(message);this.status=status}
}
const json=(value,opts)=>Response.json(value,opts);
const plan={plan_id:"mini",price_minor:9900,currency:"INR",billing_interval:"month"};
const billingEnv={...env,PUBLIC_APP_URL:"https://support.example.test",TEST_BILLING_PROVIDER:"razorpay",
  RAZORPAY_KEY_ID:"rzp_test_fixture",RAZORPAY_KEY_SECRET:"test only",RAZORPAY_WEBHOOK_SECRET:"fixture secret",
  RAZORPAY_TEST_ACCOUNT_ID:"acc_fixture",RAZORPAY_TEST_PLANS:'{"mini":"plan_fixture"}'};
const company={workspaceId:a.workspaceId},other={workspaceId:b.workspaceId};
let createCount=0;
const fetcher=async (url,opts)=>{
  assert.equal(opts.redirect,"error");
  if(url.endsWith("/plans/plan_fixture"))
    return Response.json({id:"plan_fixture",period:"monthly",interval:1,item:{amount:9900,currency:"INR"}});
  assert.equal(url,"https://api.razorpay.com/v1/subscriptions");
  assert.equal(opts.method,"POST");
  const request=JSON.parse(opts.body);
  assert.equal(request.plan_id,"plan_fixture");
  assert.equal(request.customer_notify,false);
  assert.match(request.notes.relaydesk_test_id,/^[a-f0-9-]{36}$/);
  createCount++;
  return Response.json({id:"sub_fixture",plan_id:"plan_fixture",short_url:"https://rzp.io/rzp/fixture"});
};
const dependencies={HttpError,json,license:async()=>plan,fetcher};
const billing=testBilling(billingEnv,dependencies);
const disabled=testBilling({...billingEnv,PUBLIC_APP_URL:"https://support.printnexas.com"},dependencies);
assert.deepEqual(await (await disabled.status(company)).json(),{available:false});
assert.equal(await (await testBilling({...billingEnv,RAZORPAY_KEY_ID:"rzp_live_fixture"},dependencies).status(company)).json().then(data=>data.available),false);

const before=sqlite.prepare("SELECT status,plan_id,expires_at FROM workspace_subscriptions WHERE workspace_id=?").get(company.workspaceId);
await Promise.all([billing.start(company),billing.start(company),billing.start(company)]);
assert.equal(createCount,1);
assert.equal((await (await billing.status(company)).json()).testSubscription.checkoutUrl,"https://rzp.io/rzp/fixture");
assert.equal((await (await billing.status(other)).json()).testSubscription,null);
const push=(eventId,kind,subscriptionState,time,extra={},signature)=>{
  const body=JSON.stringify({account_id:"acc_fixture",event:kind,created_at:time,payload:{
    subscription:{entity:{id:"sub_fixture",plan_id:"plan_fixture",status:subscriptionState}},
    payment:{entity:{id:"pay_fixture",amount:9900}},...extra,
  }});
  return billing.webhook(new Request("https://support.example.test/api/billing/test/webhook",{
    method:"POST",body,headers:{
      "x-razorpay-event-id":eventId,
      "x-razorpay-signature":signature||createHmac("sha256",billingEnv.RAZORPAY_WEBHOOK_SECRET).update(body).digest("hex"),
    },
  }));
};
await assert.rejects(push("bad","subscription.charged","active",10,{},"f".repeat(64)),error=>error.status===403);
await push("charge","subscription.charged","active",11);
await push("charge","subscription.charged","active",11);
await push("older","subscription.pending","pending",10);
await push("refund","refund.processed","active",12,{refund:{entity:{payment_id:"pay_fixture",amount:1000}}});
const verified=await (await billing.status(company)).json();
assert.equal(verified.testSubscription.status,"active");
assert.deepEqual(verified.activity.map(event=>[event.event_type,event.amount_minor]),[["refund.processed",1000],["subscription.charged",9900]]);
assert.deepEqual((await (await billing.status(other)).json()).activity,[]);
await push("cancel","subscription.cancelled","cancelled",13);
assert.equal((await (await billing.status(company)).json()).testSubscription.status,"cancelled");
assert.deepEqual(sqlite.prepare("SELECT status,plan_id,expires_at FROM workspace_subscriptions WHERE workspace_id=?").get(company.workspaceId),before);
console.log("Test billing passed: claims, price validation, test-only routing, signed events, replay, event order, refunds and unchanged access.");
