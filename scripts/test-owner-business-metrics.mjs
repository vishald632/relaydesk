import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {ownerBusinessMetrics} from '../worker/owner-business-metrics.js';
import {ownerConsole} from '../worker/owner-console.js';
const db=new DatabaseSync(':memory:');
const migrationDir=new URL('../drizzle/',import.meta.url);
for(const name of (await readdir(migrationDir)).filter(n=>n.endsWith('.sql')).sort())
 db.exec((await readFile(new URL(name,migrationDir),'utf8')).replaceAll('--> statement-breakpoint',''));
const now=Date.now(),day=86400000;
const readFirst=async(sql,...values)=>db.prepare(sql).get(...values);
const snapshot=()=>ownerBusinessMetrics(readFirst,now);
const baseline=await snapshot();
assert.equal(baseline.recordedGrossMinor,0);assert.equal(baseline.trialConversionPercent,null);
function workspace(id,plan,status='active',expires=now+day,wsStatus='active',revision=2){
 db.prepare('INSERT INTO workspaces(id,name,status,created_at,updated_at) VALUES(?,?,?,?,?)').run(id,id,wsStatus,now-20*day,now);
 db.prepare("INSERT INTO workspace_subscriptions(workspace_id,plan_id,status,expires_at,revision,updated_at) VALUES(?,?,?,?,?,?)").run(id,plan,status,expires,revision,now);
}
function charge(id,plan,amount,{mode='live',providerStatus='active',cycle='month',applied=1,refund=0,workspaceId=id,cancel=0,cycles=12,through=now+day,revision=2}={}){
 db.prepare("INSERT INTO razorpay_subscriptions(id,mode,workspace_id,plan_id,provider_plan_id,provider_id,amount_minor,billing_interval,billing_cycles,license_revision,paid_through,status,cancel_scheduled,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
  .run(id,mode,workspaceId,plan,'plan_fixture','sub_'+id,amount,cycle,cycles,revision,through,providerStatus,cancel,now-day);
 db.prepare("INSERT INTO razorpay_payments(mode,id,checkout_id,amount_minor,cycle_end,receipt,access_applied) VALUES(?,?,?,?,?,?,?)").run(mode,'pay_'+id,id,amount,through,'receipt_'+id,applied);
 if(refund)db.prepare("INSERT INTO razorpay_refunds(mode,id,payment_id,amount_minor) VALUES(?,?,?,?)").run(mode,'rfnd_'+id,'pay_'+id,refund);
}
const month='starter_launch_month_v2',year='team_launch_year_v2',trial='trial_7d_v2';
workspace('monthly',month);charge('monthly',month,29900);
workspace('annual',year);charge('annual',year,499900,{cycle:'year',cycles:3});
workspace('cancel',month);charge('cancel',month,29900,{cancel:1});
workspace('manual',month);workspace('unapplied',month,'past_due');charge('unapplied',month,29900,{applied:0,providerStatus:'halted'});
workspace('refund',month);charge('refund',month,29900,{refund:40000}); // cap corrupt excess at original payment
workspace('partial',month);charge('partial',month,29900,{refund:10000});
workspace('testonly',month);charge('testonly',month,29900,{mode:'test'});
workspace('suspended',month);charge('suspended',month,29900);
workspace('expired',month,'active',now-day);charge('expired',month,29900,{through:now-day});
workspace('stale',month);charge('stale',month,29900,{revision:1});
workspace('single',month);charge('single',month,29900,{cycles:1});
workspace('freetrial',trial);workspace('oldtrial',trial,'active',now-day);
workspace('legacy',month,'trialing');
db.prepare("INSERT INTO razorpay_refunds(mode,id,payment_id,amount_minor) VALUES('test','rfnd_cross','pay_monthly',29900)").run();
db.prepare("INSERT INTO razorpay_refunds(mode,id,payment_id,amount_minor) VALUES('live','rfnd_unknown','pay_unknown',999999)").run();
function trialEvent(id,age,detail=JSON.stringify({planId:trial})){
 db.prepare("INSERT INTO subscription_events(id,workspace_id,actor_user_id,action,detail_json,created_at) VALUES(?,?,?,'subscription.email_verified',?,?)").run('evt_'+id,id,'fixture',detail,now-age*day);
}
trialEvent('monthly',10);trialEvent('oldtrial',8);trialEvent('freetrial',2);trialEvent('annual',15,'broken JSON');
for(const [id,ws,seen,revoked] of [['online','monthly',now-1000,null],['offline','annual',now-31000,null],['revoked','monthly',now-1000,now],['internal','global',now-1000,null],['suspendedpc','suspended',now-1000,null]]){
 db.prepare("INSERT INTO devices(id,owner_user_id,name,secret_hash,created_at,workspace_id,last_seen_at,revoked_at) VALUES(?,?,?,?,?,?,?,?)").run(id,'fixture',id,'secret_'+id,now,ws,seen,revoked);
}
db.prepare("UPDATE workspaces SET status='suspended' WHERE id='suspended'").run();
const m=await snapshot();
assert.equal(m.activeTrials,1);assert.equal(m.verifiedPaid,5);assert.equal(m.recurringCustomers,3);
assert.equal(m.annualizedRunRateMinor,29900*12*2+499900);
assert.equal(m.monthlyRunRateMinor,Math.round(m.annualizedRunRateMinor/12));
assert.equal(m.recordedGrossMinor,29900*9+499900);
assert.equal(m.recordedRefundsMinor,39900);assert.equal(m.recordedNetMinor,m.recordedGrossMinor-39900);
assert.equal(m.paymentsNeedingReview,1);assert.equal(m.billingAttention,1);assert.equal(m.maturedTrials,2);assert.equal(m.convertedTrials,1);assert.equal(m.trialConversionPercent,50);
assert.equal(m.registeredDevices,2);assert.equal(m.onlineDevices,1);
class HttpError extends Error{constructor(status,message){super(message);this.status=status}}
let reads=0;const service=ownerConsole({}, {HttpError,json:(value,init)=>({value,init}),readFirst:async(...args)=>{reads++;return readFirst(...args)},saas:{},readAll:()=>{throw Error('unexpected read')}});
for(const principal of [{platformAdmin:false,role:'administrator'},{platformAdmin:true,role:'viewer'},{platformAdmin:true,role:'administrator',nativeLaunchId:'native'}]){
 await assert.rejects(service.overview(principal),e=>e.status===403);
}
assert.equal(reads,0,'No financial queries for unauthorized users');
const result=await service.overview({platformAdmin:true,role:'administrator'});
assert.equal(result.init.headers['cache-control'],'no-store');assert.equal(typeof result.value.business.recordedGrossMinor,'number');
assert.ok(!JSON.stringify(result.value).includes('pay_monthly'),'No raw customer payment identifiers');
db.close();
console.log('Owner business metrics: live-only ledger, refunds, current access, annual normalization, trials, device freshness, and owner-only/no-store checks passed.');
