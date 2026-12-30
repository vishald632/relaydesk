import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {onlineBilling,billingMode} from "../worker/online-billing.js";
import {validatePreviewSecrets} from "./preview-environment.mjs";
import {env,request,sqlite,a,b} from "./test-saas.mjs";

class HttpError extends Error {
  constructor(status,message) {super(message);this.status=status;}
}
const origin = "https://review-relaydesk-preview-12345678.preview.workers.dev";
const settings = {RAZORPAY_MODE:"test",RAZORPAY_KEY_ID:"rzp_test_fixture",RAZORPAY_KEY_SECRET:"test fixture",
  RAZORPAY_WEBHOOK_SECRET:"test webhook secret",RAZORPAY_ACCOUNT_ID:"acc_fixture",RAZORPAY_PLANS:'{"mini":"plan_fixture"}',
  RAZORPAY_CHECKOUT_ENABLED:"true"};
const billingEnv = {...env,...settings,PUBLIC_APP_URL:origin};
const liveOrigin="https://app.nexasremote.com", legacyOrigin="https://support.printnexas.com";
const liveEnv={...billingEnv,RAZORPAY_MODE:"live",RAZORPAY_KEY_ID:"rzp_live_fixture",PUBLIC_APP_URL:liveOrigin};
for(const allowed of [liveOrigin,legacyOrigin])assert.equal(billingMode(liveEnv,allowed),"live");
for(const blocked of ["https://nexasremote.com","https://app.nexasremote.com.evil.example",origin,"http://app.nexasremote.com"])assert.equal(billingMode(liveEnv,blocked),null);
assert.equal(billingMode({...liveEnv,PUBLIC_APP_URL:origin},liveOrigin),null);
assert.equal(billingMode({...liveEnv,PUBLIC_APP_URL:legacyOrigin},liveOrigin),"live");
assert.equal(billingMode({...liveEnv,RAZORPAY_WEBHOOK_SECRET:""},liveOrigin),null);
const keys = {BOOTSTRAP_TOKEN:env.BOOTSTRAP_TOKEN,RELAYDESK_SECURITY_KEY:env.RELAYDESK_SECURITY_KEY,...settings};
validatePreviewSecrets(keys);
assert.throws(()=>validatePreviewSecrets({...keys,RAZORPAY_MODE:"live"}));
assert.throws(()=>validatePreviewSecrets({...keys,RAZORPAY_KEY_ID:"rzp_live_fixture"}));
assert.throws(()=>validatePreviewSecrets({...keys,RESEND_API_KEY:"disallowed"}));
sqlite.prepare("UPDATE subscription_plans SET price_minor=49900 WHERE id='mini'").run();
const startedAt = Math.floor(Date.now()/1000), day = 86400, chargeEnd = startedAt+day;
for (const company of [a,b]) {
  sqlite.prepare("UPDATE workspaces SET status='active' WHERE id=?").run(company.workspaceId);
  sqlite.prepare("UPDATE workspace_subscriptions SET status='trialing',expires_at=? WHERE workspace_id=?").run(Date.now()+3600000,company.workspaceId);
}
const license = id => sqlite.prepare(`SELECT s.*,w.status AS workspace_status,p.name AS plan_name,p.price_minor,p.currency,p.billing_interval
  FROM workspace_subscriptions s JOIN workspaces w ON w.id=s.workspace_id JOIN subscription_plans p ON p.id=s.plan_id WHERE w.id=?`).get(id);
let created = 0, cancelCount = 0, simulateTimeout = false, mismatch = false;
let providerStatus = 200;
const reconciliationCalls = new Map();
let refundLookupFails = true;
const fetcher = async (url,options) => {
  assert.equal(options.redirect,"manual");
  assert.equal(options.headers.authorization,"Basic "+btoa("rzp_test_fixture:test fixture"));
  if (url.endsWith("/plans/plan_fixture") && providerStatus !== 200)
    return Response.json({error:{description:"private provider data"}},{status:providerStatus});
  if (url.endsWith("/plans/plan_fixture"))
    return Response.json({id:"plan_fixture",period:"monthly",interval:1,item:{currency:"INR",amount:mismatch?50000:49900}});
  if (options.method === "GET") {
    reconciliationCalls.set(url,(reconciliationCalls.get(url)||0)+1);
    if (url.endsWith("/subscriptions/sub_expired"))
      return Response.json({id:"sub_expired",plan_id:"plan_fixture",status:"expired"});
    if (url.endsWith("/subscriptions/sub_2"))
      return Response.json({id:"sub_2",plan_id:"plan_fixture",status:"active"});
    const payment = /payments\/(pay_[0-9]+)\/refunds\?count=100$/.exec(url)?.[1];
    assert.ok(payment,url);
    if (payment === "pay_4" && refundLookupFails) return Response.json({}, {status:503});
    const items = payment === "pay_1" ? [
      {id:"rfnd_missing",payment_id:payment,currency:"INR",amount:49900,status:"processed"},
      {id:"rfnd_wrong",payment_id:"pay_4",currency:"INR",amount:500,status:"processed"},
    ] : payment === "pay_2" ? [
      {id:"rfnd_2",payment_id:payment,currency:"INR",amount:500,status:"processed"},
      {id:"rfnd_pending",payment_id:payment,currency:"INR",amount:100,status:"pending"},
    ] : [];
    return Response.json({items});
  }
  const payload = JSON.parse(options.body);
  if (url.endsWith("/subscriptions/sub_1/cancel")) {
    cancelCount++;
    assert.equal(payload.cancel_at_cycle_end,true);
    return Response.json({id:"sub_1",status:"active"});
  }
  assert.equal(url,"https://api.razorpay.com/v1/subscriptions");
  assert.equal(payload.quantity,1);
  assert.equal(payload.total_count,12);
  assert.equal(payload.plan_id,"plan_fixture");
  assert.match(payload.notes.relaydesk_checkout_id,/^[0-9a-f-]{36}$/);
  created++;
  if (simulateTimeout) throw Error("Ambiguous timeout");
  return Response.json({id:"sub_"+created,plan_id:"plan_fixture",short_url:"https://rzp.io/rzp/fixture"});
};
const deps = {HttpError,json:Response.json,license,origin,fetcher};
const service = onlineBilling(billingEnv,deps), company = {workspaceId:a.workspaceId}, other = {workspaceId:b.workspaceId};
const quote = {payNow:true,autoPay:true,planId:"mini",amountMinor:49900,interval:"month",cycles:12};
const get = async user => (await service.status(user)).json();

assert.deepEqual(await (await onlineBilling({...billingEnv,RAZORPAY_KEY_ID:"rzp_live_fixture"},deps).status(company)).json(),{available:false});
assert.deepEqual(await (await onlineBilling(billingEnv,{...deps,origin:"https://support.printnexas.com"}).status(company)).json(),{available:false});
assert.equal((await request("/api/admin/billing/razorpay")).status,401);
assert.equal((await request("/api/admin/billing/razorpay",{cookie:a.cookie,method:"POST",body:quote,headers:{origin:"https://unrelated.test"}})).status,403);
await assert.rejects(service.start(company,{...quote,amountMinor:1}),e=>e.status===409);
providerStatus = 403;
await assert.rejects(service.start(company,quote),e=>e.status===502 &&
  e.message.includes("test plan lookup failed (HTTP 403)") && !e.message.includes("private provider data"));
assert.equal((await get(company)).subscription,null);
providerStatus = 200;
mismatch = true;
await assert.rejects(service.start(company,quote),e=>e.status===409);
mismatch = false;
await Promise.all([service.start(company,quote),service.start(company,quote),service.start(company,quote)]);
assert.equal(created,1);
const opened = (await get(company)).subscription;
assert.equal(opened.checkoutUrl,"https://rzp.io/rzp/fixture");
assert.equal((await get(other)).subscription,null);
await assert.rejects(service.cancel(other,opened.id),e=>e.status===409);
const webhook = (id,event,entities,{signature,account="acc_fixture",time=startedAt+1}={}) => {
  const body = JSON.stringify({account_id:account,created_at:time,event,
    payload:Object.fromEntries(Object.entries(entities).map(([key,entity])=>[key,{entity}]))});
  return service.webhook(new Request(origin+"/api/billing/razorpay/webhook",{method:"POST",body,headers:{
    "x-razorpay-event-id":id,
    "x-razorpay-signature":signature||createHmac("sha256",settings.RAZORPAY_WEBHOOK_SECRET).update(body).digest("hex"),
  }}));
};
const sub = {id:"sub_1",plan_id:"plan_fixture",status:"active",quantity:1,current_start:startedAt-29*day,current_end:chargeEnd};
const payment = {id:"pay_1",amount:49900,currency:"INR",status:"captured",amount_refunded:0};
const original = license(a.workspaceId).revision;
await assert.rejects(webhook("bad","subscription.charged",{subscription:sub,payment},{signature:"f".repeat(64)}),e=>e.status===403);
await assert.rejects(webhook("wrong-account","subscription.charged",{subscription:sub,payment},{account:"acc_wrong"}),e=>e.status===403);
await webhook("auth","subscription.authenticated",{subscription:{...sub,status:"authenticated"}});
assert.equal(license(a.workspaceId).status,"trialing");
await webhook("wrong-amount","subscription.charged",{subscription:sub,payment:{...payment,amount:1}});
assert.equal(license(a.workspaceId).revision,original);
await Promise.all([
  webhook("first","subscription.charged",{subscription:sub,payment}),
  webhook("first","subscription.charged",{subscription:sub,payment}),
  webhook("first-redelivery","subscription.charged",{subscription:sub,payment}),
]);
assert.equal(license(a.workspaceId).status,"active");
assert.equal(license(a.workspaceId).expires_at,chargeEnd*1000);
assert.equal(license(a.workspaceId).revision,original+1);
assert.equal((await get(company)).subscription.status,"active","A charge in the same second as authentication must activate provider state");
assert.equal((await get(other)).activity.length,0);
await webhook("stale","subscription.pending",{subscription:{...sub,status:"pending"}},{time:startedAt});
assert.equal((await get(company)).subscription.status,"active");
const second = {...sub,current_start:chargeEnd,current_end:startedAt+31*day};
const secondPayment = {...payment,id:"pay_2"};
await webhook("renew","subscription.charged",{subscription:second,payment:secondPayment},{time:startedAt+2});
assert.equal(license(a.workspaceId).expires_at,second.current_end*1000);
assert.equal(license(a.workspaceId).revision,original+2);
await Promise.all([service.cancel(company,opened.id),service.cancel(company,opened.id)]);
assert.equal(cancelCount,1);
assert.equal((await get(company)).subscription.cancellationScheduled,true);
await webhook("cancelled","subscription.cancelled",{subscription:{...second,status:"cancelled"}},{time:startedAt+3});
assert.equal(license(a.workspaceId).expires_at,second.current_end*1000);
await webhook("refund","refund.processed",{refund:{id:"rfnd_2",payment_id:"pay_2",amount:500}});
await webhook("refund-redelivery","refund.processed",{refund:{id:"rfnd_2",payment_id:"pay_2",amount:500}});
assert.equal((await get(company)).activity[0].refunded,500);
assert.equal((await get(company)).needsReview,true);

simulateTimeout = true;
await assert.rejects(service.start(other,quote),e=>e.status===502);
const reservation = (await get(other)).subscription;
assert.equal(reservation.status,"review");
await service.start(other,quote);
assert.equal(created,2,"A retry after an ambiguous response must not create a second subscription");
const late = {...sub,id:"sub_2",notes:{relaydesk_checkout_id:reservation.id}};
await webhook("refunded-first","refund.processed",{refund:{id:"rfnd_3",payment_id:"pay_3",amount:49900}});
await webhook("late","subscription.charged",{subscription:late,payment:{...payment,id:"pay_3"}});
assert.equal(license(b.workspaceId).status,"trialing","A previously refunded charge must not activate access");
sqlite.prepare("UPDATE workspace_subscriptions SET revision=revision+1 WHERE workspace_id=?").run(b.workspaceId);
await webhook("late-second","subscription.charged",{subscription:late,payment:{...payment,id:"pay_4"}});
assert.equal(license(b.workspaceId).status,"trialing","Payment must not override a manual subscription change");
assert.equal((await get(other)).needsReview,true);
assert.equal((await get(other)).activity.length,2);
sqlite.prepare(`INSERT INTO razorpay_subscriptions (id,mode,workspace_id,plan_id,provider_plan_id,provider_id,
  amount_minor,billing_interval,billing_cycles,license_revision,status,created_at)
  VALUES ('expired-checkout','test',?,'mini','plan_fixture','sub_expired',49900,'month',12,1,'created',?)`)
  .run(a.workspaceId,Date.now()-3*86400000);
const accessBeforeReconcile = license(a.workspaceId);
const runs = await Promise.all([service.reconcile(),service.reconcile()]);
assert.equal(runs.reduce((n,r)=>n+r.failed,0),1);
assert.equal(runs.reduce((n,r)=>n+r.checked,0),4);
assert.ok([...reconciliationCalls.values()].every(count=>count===1));
assert.equal(sqlite.prepare("SELECT status FROM razorpay_subscriptions WHERE id='expired-checkout'").get().status,"expired");
assert.ok(sqlite.prepare("SELECT 1 FROM razorpay_refunds WHERE id='rfnd_missing'").get());
assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM razorpay_refunds WHERE id='rfnd_2'").get().count,1);
assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM razorpay_refunds WHERE id IN ('rfnd_wrong','rfnd_pending')").get().count,0);
assert.deepEqual(license(a.workspaceId),accessBeforeReconcile);
assert.deepEqual(await service.reconcile(),{checked:0,failed:0});
refundLookupFails = false;
sqlite.prepare("UPDATE razorpay_payments SET reconcile_after=0 WHERE id='pay_4'").run();
assert.deepEqual(await service.reconcile(),{checked:1,failed:0});
assert.deepEqual(await onlineBilling({...billingEnv,RAZORPAY_MODE:"live"},deps).reconcile(),{checked:0,failed:0});
console.log("Razorpay launch billing passed: sandbox isolation, price validation, concurrent checkout, signed charges, renewals, replay, cancellation, refund ordering and manual override.");
console.log("Razorpay reconciliation passed: expired checkouts, missed refunds, no double credit, provider errors and bounded retries.");
