import {linkedQuote,linkedCheckout,expectedCharge,checkoutTerms,offerIds} from './linked-offers.js';
import {FREE_TRIAL,LIVE_PLAN_IDS,isNewPlan,isLaunch,catalogEnabled,catalogSql,launchOfferAvailable,campaignActive,launchReservationSql,allNewPlansSql} from './launch-catalog.js';
import {readBoundedBody} from "./request-body.js";
import {billingTestOrigin, razorpayIds as ids, razorpayCheckoutUrl, requestRazorpay, verifyRazorpaySignature} from "./razorpay.js";

const terminal = new Set(["cancelled","completed","expired"]);
const open = "status NOT IN ('cancelled','completed','expired')";
const lifecycleEvents = new Set([
  "subscription.authenticated","subscription.activated","subscription.charged","subscription.completed",
  "subscription.updated","subscription.pending","subscription.halted","subscription.paused",
  "subscription.resumed","subscription.cancelled","subscription.expired",
]);
const providerStates = new Set(["created","authenticated","active","pending","halted","paused",...terminal]);
const day = 86400;
const dayMs = day * 1000;
const periods = {month:{provider:"monthly",cycles:12,maximumDays:32},year:{provider:"yearly",cycles:3,maximumDays:367}};

// Razorpay displays the raw merchant ID in some dashboards. Webhooks include the account prefix.
function merchantAccount(env){
  const id=String(env.RAZORPAY_ACCOUNT_ID||'').trim();
  return /^[a-zA-Z0-9]{14}$/.test(id)?'acc_'+id:id;
}
const liveBillingOrigins = new Set(["https://support.printnexas.com", "https://app.nexasremote.com"]);
export function billingMode(env, origin) {
  if (!env.RAZORPAY_KEY_SECRET || !env.RAZORPAY_WEBHOOK_SECRET ||
      !ids.account.test(merchantAccount(env))) return null;
  if (env.RAZORPAY_MODE === "test" && origin === env.PUBLIC_APP_URL && billingTestOrigin.test(origin) && /^rzp_test_[A-Za-z0-9]+$/.test(env.RAZORPAY_KEY_ID || "")) return "test";
  if (env.RAZORPAY_MODE === "live" && liveBillingOrigins.has(origin) && liveBillingOrigins.has(env.PUBLIC_APP_URL) && /^rzp_live_[A-Za-z0-9]+$/.test(env.RAZORPAY_KEY_ID || "")) return "live";
  return null;
}

// Isolated pilot. No mapping for any customer plan, even on a misconfigured Worker.
const pilotId='pilot_inr1', pilotProvider='plan_UFvNUzwPpLjRor';
export function pilotSettings(env){
  return Object.assign(Object.create(env),{_pilot:true,RAZORPAY_CHECKOUT_ENABLED:'true',
    RAZORPAY_PLANS:JSON.stringify({[pilotId]:pilotProvider})});
}
let checkedUntil=0;
export async function pilotAvailable(env){
  if(!env._pilot||!(await trialPlans(env)).length)return false;
  if(checkedUntil>Date.now())return true;
  try{
    const plan=await requestRazorpay(env,fetch,'plans/'+pilotProvider);
    if(plan.id!==pilotProvider||plan.interval!==1||plan.period!=='monthly'||plan.item?.currency!=='INR'||plan.item.amount!==100)return false;
    checkedUntil=Date.now()+60000;
    return true;
  }catch{return false}
}
function quoteFor(env, license) {
  if (license.workspace_status !== "active" || license.plan_id === "internal" ||
      !Number.isSafeInteger(license.price_minor) || license.price_minor <= 0 || license.currency !== "INR") return null;
  const period = periods[license.billing_interval];
  if (!period) return null;
  try {
    const plans = JSON.parse(env.RAZORPAY_PLANS || "{}");
    const promotion=linkedQuote(env,license.plan_id,license.price_minor);
    const providerPlan=promotion?.regularId||license.plan_id;
    const providerId = !env._pilot && env.RAZORPAY_MODE==='live' && isNewPlan(license.plan_id) ? LIVE_PLAN_IDS[providerPlan] : Object.hasOwn(plans, providerPlan) ? plans[providerPlan] : null;
    if (typeof providerId !== "string" || !ids.plan.test(providerId)) return null;
    if(env._pilot || license.plan_id===pilotId || providerId===pilotProvider){
      if(!env._pilot || license.plan_id!==pilotId || providerId!==pilotProvider || license.price_minor!==100 || license.billing_interval!=='month')return null;
      return {planId:pilotId,name:license.plan_name,providerId,amountMinor:100,interval:'month',cycles:1};
    }
    const launch=/^(starter|team|business)_launch_(month|year)_v2$/.test(license.plan_id);
    const cycles=promotion?.cycles ?? (launch?(license.billing_interval==='month'?3:1):period.cycles);
    return {planId:license.plan_id, name:license.plan_name, providerId,
      amountMinor:license.price_minor, interval:license.billing_interval, cycles,...(promotion?{regularAmountMinor:promotion.regularAmountMinor,introCycles:promotion.introCycles,paymentMethods:["upi","card"]}:{})};
  } catch { return null; }
}

function matchesQuote(plan,quote) {
  return plan?.id === quote.providerId && plan.period === periods[quote.interval].provider &&
    plan.interval === 1 && plan.item?.amount === (quote.regularAmountMinor??quote.amountMinor) && plan.item?.currency === "INR";
}

// Keep the public catalog fast and hide misconfigured offers. Always recheck
// against Razorpay at checkout, even if the display check was successful.
const publishedPlans = new Map();
async function verifiedOffer(env,quote){
  const key = JSON.stringify([env.RAZORPAY_KEY_ID,quote.providerId,quote.interval,quote.amountMinor,quote.regularAmountMinor]);
  const item=publishedPlans.get(key);
  if(item && item.until>Date.now())return item.valid;
  let valid=false;
  try {
    valid=matchesQuote(await requestRazorpay(env,fetch,"plans/"+quote.providerId),quote);
  } catch { /* Leave the affected plan unavailable until the next check. */ }
  if(publishedPlans.size>=64)publishedPlans.clear();
  publishedPlans.set(key,{valid,until:Date.now()+(valid?300000:15000)});
  return valid;
}

export async function trialPlans(env) {
  const mode=billingMode(env,env.PUBLIC_APP_URL);
  if(env.RAZORPAY_CHECKOUT_ENABLED!=="true" || !mode) return [];
  const rows=await env.DB.prepare("SELECT * FROM subscription_plans WHERE "+(env._pilot?"public=0 AND id='pilot_inr1'":catalogSql(env,await launchOfferAvailable(env)))+" AND id<>'internal' AND device_limit>0 AND technician_limit>0 ORDER BY price_minor,id").all();
  const options=await Promise.all(rows.results.map(async p=>{
    const quote=quoteFor(env,{...p,plan_id:p.id,plan_name:p.name,workspace_status:"active"});
    if(!quote || (mode==="live" && !await verifiedOffer(env,quote)))return null;
    const {providerId,...terms}=quote;
    return {...terms,devices:p.device_limit,accounts:p.technician_limit};
  }));
  return options.filter(Boolean);
}

function chargePeriod(env, sub, payment, checkout) {
  if (!ids.payment.test(payment?.id || "") || payment.status !== "captured" || payment.captured===false || payment.currency !== "INR" ||
      payment.amount !== expectedCharge(env,checkout,sub) || sub.quantity !== 1 || sub.plan_id !== checkout.provider_plan_id) return null;
  const {current_start:start,current_end:end} = sub;
  if(checkout.trial_end && (start<checkout.trial_end || Date.now()<checkout.trial_end*1000))return null;
  const maximum = periods[checkout.billing_interval].maximumDays * day;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start <= 0 || end <= start ||
      end - start > maximum || end > Math.floor(Date.now()/1000) + maximum) return null;
  return end * 1000;
}

export function onlineBilling(env,{HttpError,json,license,origin,fetcher=(url,options)=>globalThis.fetch(url,options)}) {
  const mode = billingMode(env,origin);
  const enabled = () => { if (!mode) throw new HttpError(404,"Online checkout is disabled."); };
  const statement = (sql,...values) => env.DB.prepare(sql).bind(...values);
  const current = workspace => statement(`SELECT * FROM razorpay_subscriptions WHERE mode=? AND workspace_id=?
    ORDER BY (${open}) DESC,created_at DESC,id DESC LIMIT 1`,mode,workspace).first();
  const canPay = license => ["trialing","active","past_due"].includes(license.status) &&
    (license.plan_id===FREE_TRIAL || !(license.status === "active" && Number(license.expires_at) > Date.now()));
  const checkoutEnabled = env.RAZORPAY_CHECKOUT_ENABLED === "true";
  async function provider(path,body) {
    try { return await requestRazorpay(env,fetcher,path,body); }
    catch (error) {
      const message = "Razorpay could not confirm this request. Check the billing status before trying again.";
      if (mode !== "test") throw new HttpError(502,message);
      const operation = path.startsWith("plans/") ? "plan lookup" : body?.cancel_at_cycle_end ? "cancellation" : "subscription creation";
      const status = error?.providerStatus;
      let reason = Number.isInteger(status) && status >= 300 && status <= 599 ? "HTTP " + status :
        error?.name === "TimeoutError" ? "request timed out" :
        error?.name === "SyntaxError" ? "invalid response" : "connection failed";
      if (reason === "connection failed") {
        let detail = String(error?.message || "");
        const credentials = env.RAZORPAY_KEY_ID + ":" + env.RAZORPAY_KEY_SECRET;
        for (const secret of [env.RAZORPAY_KEY_ID,env.RAZORPAY_KEY_SECRET,env.RAZORPAY_WEBHOOK_SECRET,credentials]) {
          if (secret) detail = detail.replaceAll(secret,"[redacted]");
        }
        // Report transport failures without retaining headers, provider payloads or URLs.
        if (/^[a-z0-9 .:'()_-]{1,160}$/i.test(detail)) reason += " / " + detail;
      }
      throw new HttpError(502,"Razorpay test " + operation + " failed (" + reason + "). " + message);
    }
  }
  const sameTerms=(p,b)=>p && p.planId===b.planId && p.amountMinor===b.amountMinor &&
    p.interval===b.interval && p.cycles===b.cycles && (p.regularAmountMinor===undefined || (p.regularAmountMinor===b.regularAmountMinor && p.introCycles===b.introCycles && p.paymentMethods.includes(b.paymentMethod)));
  const changeable=access=>checkoutEnabled && !env._pilot && !['internal',pilotId].includes(access.plan_id)
    && access.workspace_status==='active' && (!!quoteFor(env,access)||(catalogEnabled(env)&&access.plan_id===FREE_TRIAL));
  const maySelect=(access,row)=>changeable(access) && access.plan_id!==FREE_TRIAL && access.status==='active' && access.expires_at>Date.now() &&
    (!row || terminal.has(row.status) || (row.status==='active' && row.cancel_scheduled!==2 &&
      row.license_revision===access.revision && row.plan_id===access.plan_id && row.paid_through===access.expires_at));
  const capacity=`p.device_limit >= (SELECT COUNT(*) FROM devices WHERE workspace_id=? AND revoked_at IS NULL)
    AND p.technician_limit >= (SELECT COUNT(*) FROM technicians WHERE workspace_id=? AND status='active')`;
  const promotionEligible=async(access,workspace)=>access.plan_id===FREE_TRIAL && await launchOfferAvailable(env) &&
    !await statement("SELECT 1 FROM razorpay_subscriptions WHERE mode=? AND workspace_id=? AND paid_through>0 LIMIT 1",mode,workspace).first();
  async function target(access,body,workspace){
    if(isLaunch(body.planId)&&!await promotionEligible(access,workspace))throw new HttpError(409,"Launch pricing is no longer available. Choose a regular plan.");
    if(body.planId===access.plan_id)return quoteFor(env,access);
    if(!changeable(access)||typeof body.planId!=='string'||body.planId.length>40)return null;
    const plan=await statement(`SELECT p.* FROM subscription_plans p WHERE p.id=? AND (${catalogSql(env,isLaunch(body.planId),'p')})
      AND p.device_limit>0 AND p.technician_limit>0 AND ${capacity}`,body.planId,workspace,workspace).first();
    if(!plan)throw new HttpError(409,"Choose an available plan with room for all current devices and accounts.");
    return quoteFor(env,{...plan,workspace_status:access.workspace_status,plan_id:plan.id,plan_name:plan.name});
  }
  async function status(user) {
    if (!mode || user.workspaceId === "global") return json({available:false});
    const [access,row] = await Promise.all([license(user.workspaceId),current(user.workspaceId)]);
    const quote = quoteFor(env,access);
    const [allPlans,preference]=changeable(access)?await Promise.all([trialPlans(env),
      statement(`SELECT detail_json FROM subscription_events WHERE workspace_id=? AND action='subscription.plan_selected'
        ORDER BY created_at DESC,rowid DESC LIMIT 1`,user.workspaceId).first()]):[[],null];
    const plans=allPlans.filter(p=>!isLaunch(p.planId)||access.plan_id===FREE_TRIAL);
    const saved=preference&&JSON.parse(preference.detail_json);
    const nextPlan=saved?.revision===access.revision && saved.mode===mode && plans.find(p=>sameTerms(p,saved));
    const canResume=row && !row.cancel_scheduled && canPay(access) && Date.now()<row.created_at+2*dayMs &&
      (row.plan_id===access.plan_id || plans.some(p=>p.planId===row.plan_id && p.amountMinor===row.amount_minor && p.interval===row.billing_interval) || (access.plan_id===FREE_TRIAL&&isLaunch(row.plan_id)&&catalogEnabled(env)));
    const activity = row ? (await statement(`SELECT p.id,p.amount_minor,p.cycle_end,p.access_applied,
      COALESCE((SELECT SUM(r.amount_minor) FROM razorpay_refunds r WHERE r.mode=p.mode AND r.payment_id=p.id),0) AS refunded
      FROM razorpay_payments p JOIN razorpay_subscriptions r ON r.id=p.checkout_id
      WHERE p.mode=? AND r.mode=p.mode AND r.workspace_id=? ORDER BY p.cycle_end DESC,p.id DESC LIMIT 100`,mode,user.workspaceId).all()).results : [];
    const invalidCharge = row ? await statement("SELECT id FROM razorpay_events WHERE checkout_id=? AND event_type='subscription.charge_review' LIMIT 1",row.id).first() : null;
    return json({available:Boolean(row || quote || plans.length), mode, plans,selectedPlan:nextPlan?.planId||null,
      canSelect:maySelect(access,row),quote:quote ? {planId:quote.planId,name:quote.name,amountMinor:quote.amountMinor,interval:quote.interval,cycles:quote.cycles} : null,
      canStart:Boolean(checkoutEnabled && (quote&&!isLaunch(quote.planId)||plans.length) && canPay(access) && (!row || terminal.has(row.status))),
      subscription:row ? {id:row.id,reference:row.provider_id,planId:row.plan_id,status:row.status,paidThrough:row.paid_through,
        amountMinor:row.amount_minor,interval:row.billing_interval,cycles:row.billing_cycles,...checkoutTerms(row),
        trialEnd:row.trial_end||null,
        canCancel:["active","authenticated","created","pending","halted"].includes(row.status) && !row.cancel_scheduled,
        cancellationScheduled:row.cancel_scheduled === 1,
        checkoutUrl:(checkoutEnabled || (row.plan_id===pilotId && env.RAZORPAY_PILOT_ENABLED==="true")) && row.status === "created" && !row.trial_end && access.workspace_status === "active" &&
          canResume && Number(access.revision) === row.license_revision ? razorpayCheckoutUrl(row.checkout_url) : null} : null,
      needsReview:Boolean(invalidCharge || row?.cancel_scheduled === 2 || row?.status === "review" ||
        (row?.status === "creating" && Date.now()-row.created_at>30000) || activity?.some(p=>!p.access_applied || p.refunded>0)),
      activity:activity || []});
  }
  async function checkout(user){
    enabled();
    const {subscription:sub}=await (await status(user)).json();
    if(!sub?.checkoutUrl || !ids.subscription.test(sub.reference||''))
      throw new HttpError(409,"Check your payment status in Billing before continuing.");
    return json({keyId:env.RAZORPAY_KEY_ID,id:sub.id,subscriptionId:sub.reference,
      planId:sub.planId,amountMinor:sub.amountMinor,interval:sub.interval,cycles:sub.cycles,...(sub.introCycles?{introCycles:sub.introCycles,regularAmountMinor:sub.regularAmountMinor}:{})});
  }
  async function confirm(user,body){
    enabled();
    const row=await current(user.workspaceId);
    const {razorpay_payment_id:payment,razorpay_signature:signature}=body;
    if(!row || row.id!==body.id || !ids.subscription.test(row.provider_id||'') ||
       row.provider_id!==body.razorpay_subscription_id || typeof payment!=='string' || !ids.payment.test(payment) ||
       typeof signature!=='string'||!/^[a-f0-9]{64}$/i.test(signature) ||
       !await verifyRazorpaySignature(env.RAZORPAY_KEY_SECRET,signature,new TextEncoder().encode(payment+'|'+row.provider_id)))
      throw new HttpError(403,"Could not verify the checkout response.");
    if(row.paid_through>Date.now())return status(user);
    // A valid checkout signature only proves the return. The invoice or signed
    // charge event must still establish capture, amount, subscription and term.
    return refreshPayment(user);
  }
  async function selectPlan(user,body){
    enabled();
    const workspace=user.workspaceId;
    const [access,row]=await Promise.all([license(workspace),current(workspace)]);
    if(!maySelect(access,row) || body.revision!==access.revision || body.id!==(row?.id||null) ||
       body.paidThrough!==access.expires_at || body.planId===access.plan_id || body.confirmChange!==true)
      throw new HttpError(409,"Refresh Billing and review the current plan and renewal date first.");
    const stop=row?.status==="active" && !row.cancel_scheduled;
    if(body.stopRenewal!==Boolean(stop))throw new HttpError(409,"Review renewal settings before changing plans.");
    const offer=await target(access,body,workspace);
    if(!sameTerms(offer,body)||!matchesQuote(await provider("plans/"+offer.providerId),offer))
      throw new HttpError(409,"The selected plan or price has changed. Review it again.");
    // Never mutate a domestic mandate or start a second one. Stop the existing
    // renewal only with explicit consent. Collect fresh consent at the next term.
    if(stop)await cancel(user,row.id,access.revision);
    const detail={planId:offer.planId,amountMinor:offer.amountMinor,interval:offer.interval,cycles:offer.cycles,
      revision:access.revision,expiresAt:access.expires_at,mode};
    const saved=await statement(`INSERT INTO subscription_events(id,workspace_id,actor_user_id,action,detail_json,created_at)
      SELECT ?,?,?,'subscription.plan_selected',?,? FROM workspace_subscriptions s WHERE s.workspace_id=? AND s.revision=?
      AND s.status='active' AND s.expires_at>? AND NOT EXISTS (SELECT 1 FROM razorpay_subscriptions
        WHERE workspace_id=? AND mode=? AND ${open} AND cancel_scheduled<>1)`,
      crypto.randomUUID(),workspace,user.id,JSON.stringify(detail),Date.now(),workspace,access.revision,Date.now(),workspace,mode).run();
    if(!saved.meta?.changes)throw new HttpError(409,"Check your renewal status. The new plan selection could not be saved.");
    return status(user);
  }
  async function start(user,accepted) {
    enabled();
    if (!checkoutEnabled) throw new HttpError(409,"New online subscriptions are paused.");
    const access = await license(user.workspaceId), quote = await target(access,accepted,user.workspaceId);
    if (!quote || user.workspaceId === "global") throw new HttpError(409,"This company has no matching INR plan.");
    if (!sameTerms(quote,accepted))
      throw new HttpError(409,"The price or billing terms changed. Refresh Billing to review the current terms.");
    if(accepted.autoPay!==true||accepted.payNow!==true||accepted.trialEnd!==undefined)
      throw new HttpError(409,'Confirm payment now and the renewal terms before continuing.');
    const previous = await current(user.workspaceId);
    if(env._pilot && previous)throw new HttpError(409,'A pilot checkout already exists.');
    if (previous && !terminal.has(previous.status)) return status(user);
    if (!canPay(access)) throw new HttpError(409,"This company cannot start another paid term yet.");
    const plan = await provider("plans/"+quote.providerId);
    if (!matchesQuote(plan,quote))
      throw new HttpError(409,"The Razorpay plan price or billing interval differs from the RelayDesk plan.");
    const id = crypto.randomUUID(), now = Date.now();
    if(isLaunch(quote.planId)&&!campaignActive(env,now))throw new HttpError(409,'The launch offer ended. Choose a regular plan.');
    const claimed = await statement(`INSERT OR IGNORE INTO razorpay_subscriptions
      (id,mode,workspace_id,plan_id,provider_plan_id,amount_minor,billing_interval,billing_cycles,license_revision,status,created_at,trial_end)
      SELECT ?,?,w.id,p.id,?,?,?,?,s.revision,'creating',?,?
      FROM workspaces w JOIN workspace_subscriptions s ON s.workspace_id=w.id
      JOIN subscription_plans p ON p.id=?
      WHERE w.id=? AND w.status='active' AND s.plan_id=? AND s.revision=? AND p.price_minor=? AND p.currency='INR' AND p.billing_interval=?
      AND (s.plan_id=p.id OR ((${catalogSql(env,isLaunch(quote.planId),'p')}) AND ${capacity}))
      ${isLaunch(quote.planId)?`AND s.plan_id='${FREE_TRIAL}' AND NOT EXISTS (SELECT 1 FROM razorpay_subscriptions WHERE mode=? AND workspace_id=w.id AND paid_through>0) AND (SELECT COUNT(DISTINCT workspace_id) FROM razorpay_subscriptions WHERE mode=? AND ${launchReservationSql})<100`:''}`,
      id,mode,quote.providerId,quote.amountMinor,quote.interval,quote.cycles,now,null,quote.planId,user.workspaceId,
      access.plan_id,Number(access.revision),quote.amountMinor,quote.interval,user.workspaceId,user.workspaceId,...(isLaunch(quote.planId)?[mode,mode]:[])).run();
    if (!claimed.meta?.changes) return status(user);

    // Keep an ambiguous creation reserved. A signed event can reconcile the checkout via its note.
    try {
      // No start_at or trial period. The first billing cycle is due at checkout.
      const offerId=quote.introCycles?offerIds(env,quote.planId)?.[accepted.paymentMethod]:null;
      if(quote.introCycles&&!offerId)throw new HttpError(409,"Choose an eligible payment method.");
      const created = await provider("subscriptions",{plan_id:quote.providerId,total_count:quote.cycles,quantity:1,...(offerId?{offer_id:offerId}:{}),
        expire_by:Math.floor(now/1000)+2*day,customer_notify:true,notes:{relaydesk_checkout_id:id,...(offerId?{relaydesk_offer_id:offerId,relaydesk_payment_method:accepted.paymentMethod}:{})}});
      const link = razorpayCheckoutUrl(created.short_url);
      if (!ids.subscription.test(created.id || "") || created.plan_id !== quote.providerId || (offerId&&created.offer_id!==offerId) ||
          (created.quantity!=null && created.quantity!==1) || (created.total_count!=null && created.total_count!==quote.cycles) || (env._pilot && (created.total_count!==1 || created.quantity!==1)) || !link)
        throw new HttpError(502,"Razorpay returned an invalid checkout.");
      await statement(`UPDATE razorpay_subscriptions SET provider_id=?,checkout_url=?,
        status=CASE WHEN status='creating' THEN 'created' ELSE status END
        WHERE id=? AND (provider_id IS NULL OR provider_id=?)`,created.id,link,id,created.id).run();
    } catch (error) {
      await statement("UPDATE razorpay_subscriptions SET status='review' WHERE id=? AND status='creating'",id).run();
      throw error;
    }
    return status(user);
  }
  async function cancel(user,id,expectedRevision,review) {
    enabled();
    const row = await current(user.workspaceId);
    if (!row || id !== row.id || !ids.subscription.test(row.provider_id || ""))
      throw new HttpError(409,"Refresh Billing before cancelling this subscription.");
    if(review && (review.status!==row.status || review.paidThrough!==row.paid_through))
      throw new HttpError(409,"This subscription changed while you were reviewing it. Refresh Billing before cancelling.");
    if(expectedRevision!==undefined && (row.status!=='active' || row.license_revision!==expectedRevision))
      throw new HttpError(409,"The billing period changed. Review the new date first.");
    if (row.cancel_scheduled || terminal.has(row.status)) return status(user);
    const immediate=["created","authenticated","pending","halted"].includes(row.status) || Boolean(row.trial_end && !row.paid_through && row.status==="active");
    if (!immediate && row.status !== "active") throw new HttpError(409,"Contact support to cancel a subscription that is not active.");
    const reserved = await statement("UPDATE razorpay_subscriptions SET cancel_scheduled=2 WHERE id=? AND status=? AND cancel_scheduled=0 AND license_revision=?",row.id,row.status,row.license_revision).run();
    if (!reserved.meta?.changes) return status(user);
    try {
      const cancelled = await provider("subscriptions/"+row.provider_id+"/cancel",{cancel_at_cycle_end:!immediate});
      if (cancelled.id !== row.provider_id || (immediate ? cancelled.status!=="cancelled" : !["active","cancelled"].includes(cancelled.status)))
        throw new HttpError(502,"Razorpay could not confirm cancellation. Refresh status before retrying.");
      await statement("UPDATE razorpay_subscriptions SET cancel_scheduled=1,status=CASE WHEN ?=1 THEN 'cancelled' ELSE status END WHERE id=?",cancelled.status==='cancelled'?1:0,row.id).run();
    }catch(error){
      if(immediate)await statement("UPDATE razorpay_subscriptions SET cancel_scheduled=0 WHERE id=? AND cancel_scheduled=2",row.id).run();
      throw error;
    }
    return status(user);
  }

  function refundRecord(refund) {
    if (!ids.refund.test(refund?.id || "") || !ids.payment.test(refund.payment_id || "") ||
        !Number.isSafeInteger(refund.amount) || refund.amount <= 0 || (refund.currency && refund.currency !== "INR")) return null;
    return {id:refund.id,payment:refund.payment_id,amount:refund.amount};
  }

  async function reconcile() {
    if (!mode) return {checked:0,failed:0};
    const now = Date.now(), next = now + dayMs, retryAt = now + 3600000;
    const [checkouts,payments] = await Promise.all([
      statement(`SELECT *
        FROM razorpay_subscriptions WHERE mode=? AND provider_id IS NOT NULL AND reconcile_after<=?
        AND ${open} AND (trial_end IS NOT NULL OR status NOT IN ('created','authenticated') OR created_at<=?)
        ORDER BY reconcile_after,created_at,id LIMIT 4`,mode,now,now-2*dayMs).all(),
      statement(`SELECT p.id,p.amount_minor,p.reconcile_after FROM razorpay_payments p WHERE p.mode=?
        AND p.reconcile_after<=? AND p.cycle_end>=?
        AND COALESCE((SELECT SUM(amount_minor) FROM razorpay_refunds r WHERE r.mode=p.mode AND r.payment_id=p.id),0)<p.amount_minor
        ORDER BY p.reconcile_after,p.cycle_end,p.id LIMIT 4`,mode,now,now-180*dayMs).all(),
    ]);
    const results = await Promise.allSettled([
      ...checkouts.results.map(async row => {
        if (!ids.subscription.test(row.provider_id)) return false;
        const claim = await statement("UPDATE razorpay_subscriptions SET reconcile_after=? WHERE mode=? AND id=? AND reconcile_after=?",
          retryAt,mode,row.id,row.reconcile_after).run();
        if (!claim.meta?.changes) return false;
        const sub = await provider("subscriptions/"+row.provider_id);
        if (sub.id !== row.provider_id || sub.plan_id !== row.provider_plan_id || !providerStates.has(sub.status))
          throw new Error("Razorpay subscription reconciliation returned unexpected data.");
        if (terminal.has(sub.status)) {
          await statement(`UPDATE razorpay_subscriptions SET status=?,reconcile_after=?,
            cancel_scheduled=CASE WHEN ?='cancelled' AND cancel_scheduled=2 THEN 1 ELSE cancel_scheduled END
            WHERE mode=? AND id=? AND reconcile_after=? AND provider_updated_at=? AND status=? AND cancel_scheduled=?`,
            sub.status,next,sub.status,mode,row.id,retryAt,row.provider_updated_at,row.status,row.cancel_scheduled).run();
        } else {
          await statement("UPDATE razorpay_subscriptions SET reconcile_after=? WHERE mode=? AND id=? AND reconcile_after=?",
            next,mode,row.id,retryAt).run();
        }
        return true;
      }),
      ...payments.results.map(async row => {
        if (!ids.payment.test(row.id)) return false;
        const claim = await statement("UPDATE razorpay_payments SET reconcile_after=? WHERE mode=? AND id=? AND reconcile_after=?",
          retryAt,mode,row.id,row.reconcile_after).run();
        if (!claim.meta?.changes) return false;
        const refunds = await provider("payments/"+row.id+"/refunds?count=100");
        if (!Array.isArray(refunds.items)) throw new Error("Razorpay refund reconciliation returned unexpected data.");
        const receipts = refunds.items.slice(0,100).filter(refund=>refund?.status==="processed" && refund.payment_id===row.id &&
          refund.amount<=row.amount_minor).map(refundRecord).filter(Boolean);
        await env.DB.batch([statement(`INSERT OR IGNORE INTO razorpay_refunds (mode,id,payment_id,amount_minor)
          SELECT ?,json_extract(value,'$.id'),json_extract(value,'$.payment'),json_extract(value,'$.amount') FROM json_each(?)`,
          mode,JSON.stringify(receipts)),statement("UPDATE razorpay_payments SET reconcile_after=? WHERE mode=? AND id=? AND reconcile_after=?",
          next,mode,row.id,retryAt)]);
        return true;
      }),
    ]);
    return {checked:results.filter(result=>result.status==="fulfilled" && result.value).length,
      failed:results.filter(result=>result.status==="rejected").length};
  }

  // Resolve subscription IDs exclusively from this administrator's workspace.
  // An invoice URL is a payment capability. Never forward raw provider records.
  async function invoicePage(user, page) {
    enabled();
    if(user.workspaceId==="global" || user.supportAccess) throw new HttpError(403,"Use your own company account.");
    if(!Number.isSafeInteger(page)||page<0||page>10000) throw new HttpError(400,"Invalid invoice page.");
    const rows=(await statement(`SELECT * FROM razorpay_subscriptions
      WHERE mode=? AND workspace_id=? AND provider_id IS NOT NULL
      ORDER BY (${open}) DESC,created_at DESC,id DESC LIMIT 2 OFFSET ?`,mode,user.workspaceId,page).all()).results;
    const row=rows[0];
    if(!row)return {invoices:[],hasOlder:false};
    if(!ids.subscription.test(row.provider_id))throw new HttpError(409,"Contact billing support to review the subscription.");
    const [access,collection]=await Promise.all([license(user.workspaceId),provider("invoices?subscription_id="+row.provider_id+"&count=100")]);
    if(!Array.isArray(collection.items))throw new HttpError(502,"Could not verify invoices. Refresh or contact billing support.");
    const time=value=>Number.isSafeInteger(value)&&value>0&&value<1e11?value*1000:null;
    const canRecover=page===0 && !row.cancel_scheduled && ["pending","halted"].includes(row.status)
      && access.workspace_status==="active" && ["active","trialing","past_due"].includes(access.status)
      && row.plan_id===access.plan_id && Number(access.revision)===row.license_revision;
    const linked=linkedCheckout(row);
    const providerSub=linked?await provider("subscriptions/"+row.provider_id):null;
    const invoices=[];
    for(const inv of collection.items.slice(0,100)){
      if(inv?.subscription_id!==row.provider_id || !/^inv_[a-zA-Z0-9]+$/.test(inv.id) ||
        !["issued","paid","partially_paid","cancelled","expired"].includes(inv.status) ||
        inv.currency!=="INR" || !Number.isSafeInteger(inv.amount) || inv.amount<=0)continue;
      const due=Number.isSafeInteger(inv.amount_due)&&inv.amount_due>=0&&inv.amount_due<=inv.amount?inv.amount_due:null;
      const recoverable=canRecover && inv.status==="issued" && (linked?providerSub?.id===row.provider_id&&providerSub.plan_id===row.provider_plan_id&&providerSub.current_start===inv.billing_start&&providerSub.current_end===inv.billing_end&&inv.amount===expectedCharge(env,row,providerSub):inv.amount===row.amount_minor) && due===inv.amount &&
        !inv.payment_id && !inv.amount_paid && (inv.expire_by==null || time(inv.expire_by)>Date.now());
      invoices.push({id:inv.id,number:typeof inv.invoice_number==="string"&&inv.invoice_number.trim()?inv.invoice_number.slice(0,80):inv.id,
        subscription:row.provider_id,plan:row.plan_id,company:access.workspace_name,status:inv.status,amount:inv.amount,due,
        issued:time(inv.issued_at)||time(inv.date)||time(inv.created_at),paid:time(inv.paid_at),
        start:time(inv.billing_start),end:time(inv.billing_end),payment:ids.payment.test(inv.payment_id||"")?inv.payment_id:null,
        payUrl:recoverable?razorpayCheckoutUrl(inv.short_url):null});
    }
    invoices.sort((a,b)=>Number(!!b.payUrl)-Number(!!a.payUrl)||b.issued-a.issued);
    return {invoices,reference:row.provider_id,hasOlder:rows.length>1};
  }
  async function invoices(user,page){return json(await invoicePage(user,page));}

  // A signed invoice.paid can arrive before subscription.charged. Resolve the
  // cycle from the invoice itself so settling old dues never buys a newer term.
  async function settledInvoice(inv,eventId,eventAt,workspace){
    if(!inv||inv.status!=="paid"||inv.currency!=="INR"||inv.amount_due!==0||inv.amount_paid!==inv.amount||
        !ids.subscription.test(inv.subscription_id||"")||!ids.payment.test(inv.payment_id||"")||
        !/^inv_[A-Za-z0-9]+$/.test(inv.id)||!Number.isSafeInteger(inv.billing_start)||!Number.isSafeInteger(inv.billing_end))return false;
    const row=await statement("SELECT * FROM razorpay_subscriptions WHERE mode=? AND provider_id=?",mode,inv.subscription_id).first();
    if(!row || (workspace && row.workspace_id!==workspace) || row.plan_id===pilotId || (!linkedCheckout(row)&&row.amount_minor!==inv.amount) ||
       ["cancelled","expired","review"].includes(row.status) || inv.billing_start>Math.floor(Date.now()/1000) ||
       inv.billing_end*1000<=Math.max(Date.now(),row.paid_through))return false;
    const [sub,payment]=await Promise.all([provider("subscriptions/"+row.provider_id),provider("payments/"+inv.payment_id)]);
    if(sub.id!==row.provider_id||!["active","completed","pending","halted"].includes(sub.status)||
       sub.plan_id!==row.provider_plan_id||payment.id!==inv.payment_id||payment.invoice_id!==inv.id||
       payment.captured!==true||payment.amount_refunded||payment.status!=="captured")return false;
    if(linkedCheckout(row)&&(sub.current_start!==inv.billing_start||sub.current_end!==inv.billing_end))return false;
    const cycleEnd=chargePeriod(env,{...sub,current_start:inv.billing_start,current_end:inv.billing_end},payment,row);
    if(!cycleEnd)return false;
    const statements=[
      statement("INSERT OR IGNORE INTO razorpay_events (mode,id,event_type,checkout_id,payment_id,event_at) VALUES (?,?,'invoice.paid',?,?,?)",
        mode,eventId,row.id,payment.id,eventAt),
      statement(`UPDATE razorpay_subscriptions SET status=?,provider_updated_at=?
        WHERE mode=? AND id=? AND provider_updated_at<=? AND ${open}`,sub.status,eventAt,mode,row.id,eventAt)
    ];
    appendPayment(statements,row,sub,payment,cycleEnd);
    await env.DB.batch(statements);
    return true;
  }

  async function refreshPayment(user){
    enabled();
    const row=await current(user.workspaceId);
    if(!row || row.plan_id===pilotId || user.workspaceId==="global" || user.supportAccess || !ids.subscription.test(row.provider_id||"") ||
       !["active","authenticated","created","pending","halted","completed"].includes(row.status))return status(user);
    if((row.cancel_scheduled===1 && row.paid_through<=Date.now()) || row.status==="created" && Date.now()-row.created_at>2*dayMs){
      const live=await provider("subscriptions/"+row.provider_id);
      if(live.id===row.provider_id && live.plan_id===row.provider_plan_id && ["expired","cancelled"].includes(live.status)){
        await statement("UPDATE razorpay_subscriptions SET status=? WHERE id=? AND status=? AND license_revision=?",
          live.status,row.id,row.status,row.license_revision).run();
        return status(user);
      }
    }
    const list=await provider("invoices?subscription_id="+row.provider_id+"&count=100");
    if(!Array.isArray(list.items))throw new HttpError(502,"Could not verify payments.");
    const latest=list.items.filter(i=>i?.subscription_id===row.provider_id && i.status==="paid" && (linkedCheckout(row)||i.amount===row.amount_minor) &&
      Number.isSafeInteger(i.billing_end) && i.billing_end*1000>Math.max(Date.now(),row.paid_through)).sort((a,b)=>b.billing_end-a.billing_end)[0];
    if(latest)await settledInvoice(latest,"check:"+latest.id,Math.floor(Date.now()/1000),user.workspaceId);
    return status(user);
  }

  function appendPayment(statements,checkout,sub,payment,cycleEnd) {
    const paymentId=payment.id;
    const receipt = "razorpay_" + crypto.randomUUID(), now = Date.now();
    statements.push(
      statement(`INSERT OR IGNORE INTO razorpay_payments (mode,id,checkout_id,amount_minor,cycle_end,receipt)
        SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM razorpay_subscriptions WHERE id=? AND provider_id=?)`,
        mode,paymentId,checkout.id,payment.amount,cycleEnd,receipt,checkout.id,sub.id),
      // Link a paid period and the access change in one D1 transaction. Owner edits advance
      // the workspace revision and cause the payment to be reported for manual review.
      statement(`UPDATE workspace_subscriptions SET plan_id=?,status='active',expires_at=MAX(CASE WHEN status='active' AND plan_id<>'${FREE_TRIAL}' THEN expires_at ELSE 0 END,?),revision=revision+1,
        updated_at=?,updated_by='razorpay',change_id=?
        WHERE workspace_id=? AND status IN ('trialing','active','past_due') AND ?>?
        AND (plan_id=? OR ((status<>'active' OR plan_id='${FREE_TRIAL}' OR expires_at<=?) AND EXISTS (
          SELECT 1 FROM subscription_plans p WHERE p.id=? AND (p.public=1 OR p.id IN (${allNewPlansSql})) AND p.price_minor=? AND p.currency='INR'
            AND p.billing_interval=? AND ${capacity})))
        AND EXISTS (SELECT 1 FROM workspaces WHERE id=? AND status='active')
        AND EXISTS (SELECT 1 FROM razorpay_subscriptions r WHERE r.id=? AND (r.plan_id=workspace_subscriptions.plan_id AND r.trial_end IS NULL OR r.status<>'cancelled') AND r.license_revision=workspace_subscriptions.revision AND r.paid_through<?)
        AND EXISTS (SELECT 1 FROM razorpay_payments WHERE mode=? AND id=? AND receipt=?)
        AND MAX(?,COALESCE((SELECT SUM(amount_minor) FROM razorpay_refunds WHERE mode=? AND payment_id=?),0))<?`,
        checkout.plan_id,cycleEnd,now,receipt,checkout.workspace_id,cycleEnd,now,checkout.plan_id,now,checkout.plan_id,
        checkout.amount_minor,checkout.billing_interval,checkout.workspace_id,checkout.workspace_id,checkout.workspace_id,
        checkout.id,cycleEnd,mode,paymentId,receipt,Number(payment.amount_refunded || 0),mode,paymentId,payment.amount),
      statement(`UPDATE razorpay_subscriptions SET license_revision=license_revision+1,paid_through=?
        WHERE id=? AND EXISTS (SELECT 1 FROM workspace_subscriptions WHERE workspace_id=? AND change_id=?)`,
        cycleEnd,checkout.id,checkout.workspace_id,receipt),
      statement(`UPDATE razorpay_payments SET access_applied=1
        WHERE mode=? AND id=? AND receipt=? AND EXISTS (SELECT 1 FROM workspace_subscriptions WHERE workspace_id=? AND change_id=?)`,
        mode,paymentId,receipt,checkout.workspace_id,receipt),
      statement(`INSERT INTO subscription_events (id,workspace_id,actor_user_id,action,detail_json,created_at)
        SELECT ?,?,'razorpay','subscription.payment_confirmed',json_object('planId',plan_id,'status',status,'expiresAt',expires_at),?
        FROM workspace_subscriptions WHERE workspace_id=? AND change_id=?`,receipt,checkout.workspace_id,now,checkout.workspace_id,receipt),
    );
  }

  async function webhook(request) {
    enabled();
    const signature = request.headers.get("x-razorpay-signature") || "";
    const eventId = request.headers.get("x-razorpay-event-id") || "";
    if (!/^[a-f0-9]{64}$/i.test(signature) || !ids.event.test(eventId)) throw new HttpError(400,"Invalid billing notification.");
    const body = await readBoundedBody(request,65536,()=>new HttpError(413,"Billing notification too large."));
    if (!await verifyRazorpaySignature(env.RAZORPAY_WEBHOOK_SECRET,signature,body)) throw new HttpError(403,"Invalid billing signature.");
    let event;
    try { event = JSON.parse(new TextDecoder().decode(body)); }
    catch { throw new HttpError(400,"Invalid billing payload."); }
    if (event?.account_id !== merchantAccount(env) || !Number.isSafeInteger(event.created_at) || event.created_at <= 0)
      throw new HttpError(403,"Billing account does not match.");
    if (await statement("SELECT id FROM razorpay_events WHERE mode=? AND id=?",mode,eventId).first())
      return json({received:true});

    const sub = event.payload?.subscription?.entity, payment = event.payload?.payment?.entity, refund = event.payload?.refund?.entity;
    if (event.event === "refund.processed") {
      const receipt = refundRecord(refund);
      if (receipt) await statement("INSERT OR IGNORE INTO razorpay_refunds (mode,id,payment_id,amount_minor) VALUES (?,?,?,?)",
        mode,receipt.id,receipt.payment,receipt.amount).run();
      return json({received:true});
    }
    if(event.event==="invoice.paid"){
      await settledInvoice(event.payload?.invoice?.entity,eventId,event.created_at);
      return json({received:true});
    }
    if (!lifecycleEvents.has(event.event) || !ids.subscription.test(sub?.id || "") ||
        !ids.plan.test(sub.plan_id || "") || !providerStates.has(sub.status)) return json({received:true});
    const checkout = await statement(`SELECT * FROM razorpay_subscriptions WHERE mode=? AND provider_plan_id=?
      AND (provider_id=? OR (provider_id IS NULL AND id=?))`,mode,sub.plan_id,sub.id,String(sub.notes?.relaydesk_checkout_id || "")).first();
    if (!checkout) return json({received:true});
    if(checkout.plan_id===pilotId && (checkout.amount_minor!==100 || checkout.billing_cycles!==1 || sub.total_count!==1))return json({received:true});
    if(checkout.trial_end && !terminal.has(sub.status) &&
       (sub.start_at!==checkout.trial_end || sub.quantity!==1))return json({received:true});
    const isCharge = event.event === "subscription.charged";
    const cycleEnd = isCharge ? chargePeriod(env,sub,payment,checkout) : null;
    const paymentId = ids.payment.test(payment?.id || "") ? payment.id : null;
    const eventType = isCharge && !cycleEnd ? "subscription.charge_review" : event.event;
    const statements = [
      statement("INSERT OR IGNORE INTO razorpay_events (mode,id,event_type,checkout_id,payment_id,event_at) VALUES (?,?,?,?,?,?)",
        mode,eventId,eventType,checkout.id,paymentId,event.created_at),
      statement(`UPDATE razorpay_subscriptions SET provider_id=COALESCE(provider_id,?),status=?,provider_updated_at=?,
        cancel_scheduled=CASE WHEN ?='cancelled' AND cancel_scheduled=2 THEN 1 ELSE cancel_scheduled END
        WHERE id=? AND ${open} AND (provider_id IS NULL OR provider_id=?)
        AND (provider_updated_at<? OR (provider_updated_at=? AND
          (?=1 OR (?='active' AND status IN ('creating','review','created','authenticated','pending','halted')))))
        AND EXISTS (SELECT 1 FROM razorpay_events WHERE mode=? AND id=? AND event_type=? AND checkout_id=? AND event_at=?)`,
        sub.id,sub.status,event.created_at,sub.status,checkout.id,sub.id,event.created_at,event.created_at,terminal.has(sub.status)?1:0,sub.status,
        mode,eventId,eventType,checkout.id,event.created_at),
    ];
    if(cycleEnd)appendPayment(statements,checkout,sub,payment,cycleEnd);
    await env.DB.batch(statements);
    return json({received:true});
  }
  return {status,start,cancel,webhook,reconcile,invoices,refreshPayment,checkout,confirm,selectPlan};
}
