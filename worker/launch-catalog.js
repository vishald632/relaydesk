// Candidate catalog is disabled unless explicitly enabled after preview validation.
// Razorpay plan IDs are identifiers, not credentials. Test mappings must be separate.
export const FREE_TRIAL = 'trial_7d_v2';
export const FREE_TRIAL_FILTER = "id='trial_7d_v2' AND public=0 AND device_limit=5 AND technician_limit=1 AND trial_days=7 AND price_minor=0 AND currency='INR'";
export const LIVE_PLAN_IDS = Object.freeze({
 starter_regular_month_v2:'plan_UHufgFhzeHBmf7',
 team_regular_month_v2:'plan_UHug4oTlF8hQ06',
 business_regular_month_v2:'plan_UHugXXsudhQTSu',
 starter_regular_year_v2:'plan_UHuhOutYw0iD5D',
 team_regular_year_v2:'plan_UHuhx0dUkTBSXW',
 business_regular_year_v2:'plan_UHuiOIfwp6CyGp',
 starter_launch_month_v2:'plan_UHuj5bMyitmkLZ',
 team_launch_month_v2:'plan_UHujRiXjDkPBXE',
 business_launch_month_v2:'plan_UHujnSroXJ8mLE',
 starter_launch_year_v2:'plan_UHukSDUXF13k48',
 team_launch_year_v2:'plan_UHuksVLoNIzbj6',
 business_launch_year_v2:'plan_UHulN5aJQFhL0x'
});
export const isLaunch = id => typeof id==='string' && Object.hasOwn(LIVE_PLAN_IDS,id) && id.includes('_launch_');
export const isNewPlan = id => typeof id==='string' && Object.hasOwn(LIVE_PLAN_IDS,id);
export const freeTrialEnabled = env => !env._pilot && env.RELAYDESK_FREE_TRIAL_ENABLED==='true';
export const catalogEnabled = env => !env._pilot && env.RELAYDESK_NEW_CATALOG_ENABLED==='true';
const list = ids => ids.map(id=>"'"+id+"'").join(',');
export const allNewPlansSql = list(Object.keys(LIVE_PLAN_IDS));
export const launchPlansSql = list(Object.keys(LIVE_PLAN_IDS).filter(isLaunch));
const regularPlansSql = list(Object.keys(LIVE_PLAN_IDS).filter(id=>!isLaunch(id)));
export const catalogSql = (env,launch=false,alias='') => {
 const field=alias?alias+'.':'';
 return catalogEnabled(env)?field+"id IN ("+(launch?allNewPlansSql:regularPlansSql)+")":field+"public=1";
};
// Unpaid open checkout reservations also occupy a slot. Ambiguous provider outcomes
// intentionally retain the slot until reconciled; a cancelled unpaid checkout frees it.
export const launchReservationSql = "plan_id IN ("+launchPlansSql+") AND (paid_through>0 OR status NOT IN ('cancelled','completed','expired'))";
export function campaignActive(env,now=Date.now()) {
 const start=Date.parse(env.RELAYDESK_LAUNCH_START||'');
 return catalogEnabled(env)&&Number.isFinite(start)&&now>=start&&now<(env.RELAYDESK_LINKED_OFFERS_ENABLED==='true'?Date.parse('2027-03-31T23:59:00+05:30'):start+60*86400000);
}
export async function launchOfferAvailable(env) {
 if(!campaignActive(env))return false;
 try{
  const row=await env.DB.prepare("SELECT COUNT(DISTINCT workspace_id) AS n FROM razorpay_subscriptions WHERE mode=? AND "+launchReservationSql).bind(env.RAZORPAY_MODE).first();
  return Number(row?.n)<100;
 }catch{return false}
}
export function concurrentLimit(id){
 return id===FREE_TRIAL||isNewPlan(id)&&id.startsWith('starter_')?1:isNewPlan(id)&&id.startsWith('team_')?2:isNewPlan(id)&&id.startsWith('business_')?4:null;
}

// Atomic workspace-wide viewer admission; existing per-device/ownership guards still apply.
export const concurrentAdmissionSql = " AND (COALESCE((SELECT CASE WHEN s.plan_id='trial_7d_v2' OR s.plan_id IN ('starter_regular_month_v2','starter_regular_year_v2','starter_launch_month_v2','starter_launch_year_v2') THEN 1 WHEN s.plan_id IN ('team_regular_month_v2','team_regular_year_v2','team_launch_month_v2','team_launch_year_v2') THEN 2 WHEN s.plan_id IN ('business_regular_month_v2','business_regular_year_v2','business_launch_month_v2','business_launch_year_v2') THEN 4 ELSE 1000000 END FROM workspace_subscriptions s JOIN devices d ON d.workspace_id=s.workspace_id WHERE d.id=?),1000000) > (SELECT COUNT(*) FROM realtime_viewer_leases v JOIN devices d ON d.id=v.device_id WHERE d.workspace_id=? AND v.expires_at>? AND v.id<>?))";
