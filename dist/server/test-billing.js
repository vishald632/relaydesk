import {readBoundedBody} from "./request-body.js";

const encoder = new TextEncoder();
const patterns = {
  plan: /^plan_[a-zA-Z0-9]+$/,
  subscription: /^sub_[a-zA-Z0-9]+$/,
  payment: /^pay_[a-zA-Z0-9]+$/,
  account: /^acc_[a-zA-Z0-9]+$/,
  event: /^[A-Za-z0-9_:-]{1,128}$/,
};
const openStatus = "status NOT IN ('cancelled','completed','expired','failed')";
const normalizedStates = {
  created:"created", authenticated:"authenticated", active:"active",
  pending:"pending", halted:"halted", paused:"paused", cancelled:"cancelled",
  completed:"completed", expired:"expired",
};
const subscriptionEvents = new Set(["subscription.authenticated","subscription.activated","subscription.charged",
  "subscription.updated","subscription.pending","subscription.halted","subscription.paused","subscription.resumed",
  "subscription.cancelled","subscription.completed"]);
const refundEvents = new Set(["refund.created","refund.processed","refund.failed"]);
const testOrigin = /^(?:https:\/\/review-relaydesk-preview-[a-f0-9]{8}\.[a-z0-9-]+\.workers\.dev|https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?|https:\/\/[a-z0-9.-]+\.test)$/;
const configured = env => testOrigin.test(env.PUBLIC_APP_URL || "") && env.TEST_BILLING_PROVIDER === "razorpay" && /^rzp_test_[A-Za-z0-9]+$/.test(env.RAZORPAY_KEY_ID || "") &&
  Boolean(env.RAZORPAY_KEY_SECRET && env.RAZORPAY_WEBHOOK_SECRET && patterns.account.test(env.RAZORPAY_TEST_ACCOUNT_ID || ""));

function checkoutUrl(value) {
  try {
    const url=new URL(value);
    return url.origin==="https://rzp.io"&&!url.username&&!url.password&&url.pathname.length>1?url.href:null;
  } catch {return null}
}

function providerPlan(env,id) {
  try {
    const plan=JSON.parse(env.RAZORPAY_TEST_PLANS || "{}")[id];
    return patterns.plan.test(plan || "")?plan:null;
  } catch {return null}
}

export function testBilling(env,{HttpError,json,license,fetcher=fetch}) {
  const statement=(sql,...values)=>env.DB.prepare(sql).bind(...values);
  const enabled=()=>{if(!configured(env))throw new HttpError(404,"Online billing tests are disabled.")};
  const current=workspace=>statement("SELECT * FROM test_billing_subscriptions WHERE workspace_id=? ORDER BY created_at DESC,id DESC LIMIT 1",workspace).first();
  const snapshot=row=>row?{status:row.status,amount:row.amount_minor,currency:row.currency,interval:row.billing_interval,
    checkoutUrl:row.status==="created"?checkoutUrl(row.checkout_url):null}:null;
  async function provider(path,body) {
    let result;
    try {
      result=await fetcher("https://api.razorpay.com/v1/"+path,{
        method:body?"POST":"GET",
        headers:{"authorization":"Basic "+btoa(env.RAZORPAY_KEY_ID+":"+env.RAZORPAY_KEY_SECRET),"content-type":"application/json"},
        body:body?JSON.stringify(body):undefined,
        redirect:"error",signal:AbortSignal.timeout(10000),
      });
    }catch{throw new HttpError(502,"The test provider could not be reached.")}
    if(!result.ok)throw new HttpError(502,"The test provider rejected the request.");
    try{return await result.json()}catch{throw new HttpError(502,"The test provider returned an invalid response.")}
  }
  async function status(user) {
    if(!configured(env))return json({available:false});
    const plan=await license(user.workspaceId),row=await current(user.workspaceId);
    const mapped=providerPlan(env,plan.plan_id);
    const {results}=await statement(`SELECT e.event_type,e.provider_payment_id,e.amount_minor,e.event_at FROM test_billing_events e
      WHERE (e.event_type='subscription.charged' AND e.provider_subscription_id IN (SELECT provider_id FROM test_billing_subscriptions WHERE workspace_id=?))
      OR (e.event_type IN ('refund.created','refund.processed','refund.failed') AND e.provider_payment_id IN (
        SELECT charge.provider_payment_id FROM test_billing_events charge JOIN test_billing_subscriptions s ON s.provider_id=charge.provider_subscription_id
        WHERE charge.event_type='subscription.charged' AND s.workspace_id=?
      )) ORDER BY e.event_at DESC,e.id DESC LIMIT 30`,user.workspaceId,user.workspaceId).all();
    return json({available:Boolean(mapped)||Boolean(row),canStart:Boolean(mapped)&&Number(plan.price_minor)>0&&plan.currency==="INR",
      testSubscription:snapshot(row),activity:results||[]});
  }
  async function start(user) {
    enabled();
    const plan=await license(user.workspaceId),mapped=providerPlan(env,plan.plan_id);
    if(!mapped || plan.currency!=="INR" || !Number.isSafeInteger(plan.price_minor) || plan.price_minor<=0)
      throw new HttpError(409,"The current plan has no matching INR test plan.");
    const existing=await statement("SELECT * FROM test_billing_subscriptions WHERE workspace_id=? AND "+openStatus,user.workspaceId).first();
    if(existing)return json({testSubscription:snapshot(existing)});
    const details=await provider("plans/"+mapped);
    const period={month:"monthly",year:"yearly"}[plan.billing_interval];
    if(!period||details.id!==mapped||details.item?.amount!==plan.price_minor||details.item?.currency!=="INR"||details.period!==period||details.interval!==1)
      throw new HttpError(409,"The test provider price or billing interval differs from the company plan.");
    const id=crypto.randomUUID(),now=Date.now();
    const claimed=await statement(`INSERT OR IGNORE INTO test_billing_subscriptions
      (id,workspace_id,provider_plan_id,plan_id,amount_minor,currency,billing_interval,status,created_at)
      VALUES (?,?,?,?,?,?,?,'creating',?)`,id,user.workspaceId,mapped,plan.plan_id,plan.price_minor,plan.currency,plan.billing_interval,now).run();
    if(!claimed.meta?.changes)return json({testSubscription:snapshot(await current(user.workspaceId))});

    // If the provider outcome is uncertain, retain the draft ID for webhook
    // reconciliation. Automatically creating another subscription could duplicate it.
    try{
      const created=await provider("subscriptions",{plan_id:mapped,total_count:12,quantity:1,customer_notify:false,notes:{relaydesk_test_id:id}});
      const link=checkoutUrl(created.short_url);
      if(!patterns.subscription.test(created.id||"")||created.plan_id!==mapped||!link)
        throw new HttpError(502,"The test provider did not return a usable checkout link.");
      await statement(`UPDATE test_billing_subscriptions SET provider_id=?,checkout_url=?,status=CASE WHEN status='creating' THEN 'created' ELSE status END
        WHERE id=? AND (provider_id IS NULL OR provider_id=?)`,created.id,link,id,created.id).run();
    }catch(error){
      await statement("UPDATE test_billing_subscriptions SET status='review' WHERE id=? AND status='creating'",id).run();
      throw error;
    }
    return json({testSubscription:snapshot(await current(user.workspaceId))},{status:201});
  }
  async function webhook(request) {
    enabled();
    const signature=request.headers.get("x-razorpay-signature")||"";
    const eventId=request.headers.get("x-razorpay-event-id")||"";
    if(!/^[0-9a-f]{64}$/i.test(signature)||!patterns.event.test(eventId))
      throw new HttpError(400,"Invalid test payment notification.");
    const body=await readBoundedBody(request,65536,()=>new HttpError(413,"Test notification too large."));
    const key=await crypto.subtle.importKey("raw",encoder.encode(env.RAZORPAY_WEBHOOK_SECRET),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
    const bytes=Uint8Array.from(signature.match(/../g),hex=>Number.parseInt(hex,16));
    if(!await crypto.subtle.verify("HMAC",key,bytes,body))throw new HttpError(403,"Invalid test payment signature.");
    let hook;
    try{hook=JSON.parse(new TextDecoder().decode(body))}catch{throw new HttpError(400,"Invalid test payment payload.")}
    if(hook?.account_id!==env.RAZORPAY_TEST_ACCOUNT_ID||!Number.isSafeInteger(hook.created_at)||hook.created_at<=0)
      throw new HttpError(403,"Test payment account does not match.");
    const sub=hook.payload?.subscription?.entity,payment=hook.payload?.payment?.entity,refund=hook.payload?.refund?.entity;
    const eventTime=hook.created_at;
    const subscription=subscriptionEvents.has(hook.event)&&patterns.subscription.test(sub?.id||"");
    const isRefund=refundEvents.has(hook.event)&&patterns.payment.test(refund?.payment_id||"");
    if(!subscription&&!isRefund)return json({received:true});
    const paymentId=isRefund?refund.payment_id:patterns.payment.test(payment?.id||"")?payment.id:null;
    const rawAmount=isRefund?refund.amount:payment?.amount;
    const amount=Number.isSafeInteger(rawAmount)&&rawAmount>=0?rawAmount:null;
    const save=statement(`INSERT OR IGNORE INTO test_billing_events(id,account_id,event_type,provider_subscription_id,provider_payment_id,amount_minor,event_at)
      VALUES (?,?,?,?,?,?,?)`,eventId,hook.account_id,hook.event,subscription?sub.id:null,paymentId,amount,eventTime);
    const state=subscription&&Object.hasOwn(normalizedStates,sub.status)?normalizedStates[sub.status]:null;
    if(state){
      // Apply the same event atomically with the receipt. Newer provider times
      // supersede older ones. At equal times, keep the current state.
      const update=statement(`UPDATE test_billing_subscriptions SET provider_id=COALESCE(provider_id,?),status=?,provider_updated_at=?
        WHERE provider_plan_id=? AND (provider_id=? OR (provider_id IS NULL AND id=?))
        AND provider_updated_at<? AND EXISTS (SELECT 1 FROM test_billing_events WHERE id=? AND event_type=? AND provider_subscription_id=? AND event_at=?)`,
        sub.id,state,eventTime,sub.plan_id,sub.id,String(sub.notes?.relaydesk_test_id||""),eventTime,eventId,hook.event,sub.id,eventTime);
      await env.DB.batch([save,update]);
    }else await save.run();
    return json({received:true});
  }
  return {status,start,webhook};
}
