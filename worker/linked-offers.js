// Live offer IDs are public provider identifiers, not secrets. Keep the
// recurring schedule distinct from the older fixed-discount plans.
export const LIVE_OFFER_IDS=Object.freeze({
 starter_launch_month_v2:{upi:'offer_UHwZFrLWUqX8hJ',card:'offer_UHwbQWSFAZUSqr'},
 team_launch_month_v2:{upi:'offer_UHwcuSsWDXe5aD',card:'offer_UHweMIcgV6RFeF'},
 business_launch_month_v2:{upi:'offer_UHwfc8g7PMxdMy',card:'offer_UHwgT8ZE81YqCS'},
 starter_launch_year_v2:{upi:'offer_UHwhLHX79UeK9N',card:'offer_UHwiARqWLs4kbW'},
 team_launch_year_v2:{upi:'offer_UHwire2rBoWWE5',card:'offer_UHwjbReGRCLMpa'},
 business_launch_year_v2:{upi:'offer_UHwkU8j5tflx44',card:'offer_UHwlEYbgmm4ukV'}
});
const schedule={
 starter_launch_month_v2:[29900,49900,3,12],
 team_launch_month_v2:[49900,99900,3,12],
 business_launch_month_v2:[149900,249900,3,12],
 starter_launch_year_v2:[299900,499900,1,3],
 team_launch_year_v2:[499900,999900,1,3],
 business_launch_year_v2:[1499900,2499900,1,3]
};
const offerPattern=/^offer_[A-Za-z0-9]+$/;
export function offerIds(env,id){
 if(!Object.hasOwn(schedule,id))return null;
 try{
  const ids=env.RAZORPAY_MODE==='live'?LIVE_OFFER_IDS[id]:env.RAZORPAY_MODE==='test'?JSON.parse(env.RAZORPAY_TEST_OFFERS||'{}')[id]:null;
  return ids&&offerPattern.test(ids.card||'')&&offerPattern.test(ids.upi||'')&&ids.card!==ids.upi?ids:null;
 }catch{return null}
}
export function linkedSchedule(id){
 const terms=Object.hasOwn(schedule,id)?schedule[id]:null;
 return terms?{introAmountMinor:terms[0],regularAmountMinor:terms[1],introCycles:terms[2],cycles:terms[3],regularId:id.replace('_launch_','_regular_')}:null;
}
export function linkedQuote(env,id,amount){
 const terms=linkedSchedule(id);
 // The ₹24,999 Business annual renewal exceeds standard ₹15,000 mandates.
 // Never promote linked renewal for this term until a separately verified
 // provider flow is implemented. The existing single-payment launch remains.
 if(env._pilot||env.RELAYDESK_FREE_TRIAL_ENABLED!=='true'||env.RELAYDESK_LINKED_OFFERS_ENABLED!=='true'||!terms||terms.regularAmountMinor>1500000||terms.introAmountMinor!==amount||!offerIds(env,id))return null;
 return terms;
}
export function linkedCheckout(row){
 const plan=linkedSchedule(row.plan_id);
 return plan&&row.amount_minor===plan.introAmountMinor&&row.billing_cycles===plan.cycles?plan:null;
}
export function expectedCharge(env,row,sub){
 const terms=linkedCheckout(row);
 if(!terms)return row.amount_minor;
 const ids=offerIds({...env,RAZORPAY_MODE:row.mode},row.plan_id);
 const count=sub.paid_count;
 const method=sub.notes?.relaydesk_payment_method;
 const selected=sub.notes?.relaydesk_offer_id;
 if(!ids||!['card','upi'].includes(method)||selected!==ids[method]||!Number.isSafeInteger(count)||count<1||count>terms.cycles||sub.total_count!==terms.cycles)return null;
 if(count<=terms.introCycles&&sub.offer_id!==selected)return null;
 if(count>terms.introCycles&&sub.offer_id!=null&&sub.offer_id!==selected)return null;
 return count<=terms.introCycles?terms.introAmountMinor:terms.regularAmountMinor;
}
export function checkoutTerms(row){
 const terms=linkedCheckout(row);
 return terms?{regularAmountMinor:terms.regularAmountMinor,introCycles:terms.introCycles}: {};
}
