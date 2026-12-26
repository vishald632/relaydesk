import {accountEmailConfig} from './account-email.js';
import {deliveryProjection} from './email-delivery.js';
import {reminderStage,reminderEligibility as eligible} from './subscription-reminder-state.js';
export {reminderStage,reminderIsCurrent} from './subscription-reminder-state.js';
const DAY=86400000;
const stageSQL=`CASE WHEN s.expires_at>?+3*86400000 THEN 7 WHEN s.expires_at>?+86400000 THEN 3 WHEN s.expires_at>? THEN 1 ELSE 0 END`;
export function subscriptionReminders(env,{HttpError,json,parseBody,cleanText,randomToken,mail,audit}){
 const db=env.DB,stmt=(sql,...args)=>db.prepare(sql).bind(...args),first=(sql,...args)=>stmt(sql,...args).first();
 function owner(user){if(!user.platformAdmin||user.role!=='administrator'||user.nativeLaunchId)throw new HttpError(403,'Platform administrator access is required.');}
 async function company(id){if(id==='global')throw new HttpError(409,'The owner workspace does not receive subscription reminders.');if(!await first('SELECT id FROM workspaces WHERE id=?',id))throw new HttpError(404,'Company not found.');}
 async function listing(user,id){
  owner(user);await company(id);
  const policy=await first('SELECT * FROM subscription_reminder_policies WHERE workspace_id=?',id);
  const recipients=(await stmt("SELECT id,name,email FROM technicians WHERE workspace_id=? AND status='active' AND role='administrator' AND platform_admin=0 AND password_hash IS NOT NULL AND email_verified_at IS NOT NULL ORDER BY created_at,id",id).all()).results||[];
  const history=(await stmt(`SELECT r.id,r.stage,r.subscription_status AS subscriptionStatus,r.subscription_expires_at AS expiresAt,r.created_at AS createdAt,o.status AS queueStatus,${deliveryProjection} AS deliveryStatus FROM subscription_reminders r LEFT JOIN account_email_outbox o ON o.id=r.outbox_id WHERE r.workspace_id=? ORDER BY r.created_at DESC,r.id DESC LIMIT 30`,id).all()).results||[];
  return json({configured:Boolean(accountEmailConfig(env)),policy:{enabled:Boolean(policy?.enabled),recipientId:policy?.recipient_id||'',stages:policy?JSON.parse(policy.stages_json):[7,3,1,0],revision:Number(policy?.revision||0)},recipients,history,automaticSchedule:'Every five minutes; only the current reminder window is sent. No backfill older than seven days.'});
 }
 async function save(request,user,id){
  owner(user);await company(id);const body=await parseBody(request,4096),reason=cleanText(body.reason,300);
  if(typeof body.enabled!=='boolean'||!Number.isSafeInteger(body.revision)||body.revision<0||reason.length<5)throw new HttpError(400,'Review reminder settings and provide a reason of at least five characters.');
  if(!Array.isArray(body.stages)||!body.stages.length||body.stages.length>4||new Set(body.stages).size!==body.stages.length||body.stages.some(n=>![7,3,1,0].includes(n)))throw new HttpError(400,'Choose valid reminder windows.');
  const recipientId=cleanText(body.recipientId,120);
  if(body.enabled){
   if(!accountEmailConfig(env))throw new HttpError(503,'Account email is not configured.');
   if(!await first("SELECT id FROM technicians WHERE id=? AND workspace_id=? AND status='active' AND role='administrator' AND platform_admin=0 AND password_hash IS NOT NULL AND email_verified_at IS NOT NULL",recipientId,id))throw new HttpError(409,'Choose a verified, active company administrator who has completed password setup.');
  }
  const change=randomToken('reminderpolicy',12),now=Date.now(),stages=JSON.stringify([...body.stages].sort((a,b)=>b-a));
  // The event uses the same operation marker as the policy write; stale approvals cannot produce audit entries.
  const result=await db.batch([
   stmt(`INSERT INTO subscription_reminder_policies(workspace_id,enabled,recipient_id,stages_json,revision,updated_at,updated_by,change_id)
    SELECT ?,?,?,?,1,?,?,? WHERE (?=0 OR EXISTS(SELECT 1 FROM subscription_reminder_policies WHERE workspace_id=? AND revision=?)) ON CONFLICT(workspace_id) DO UPDATE SET enabled=?,recipient_id=?,stages_json=?,revision=revision+1,updated_at=?,updated_by=?,change_id=? WHERE subscription_reminder_policies.revision=?`,id,body.enabled?1:0,body.enabled?recipientId:null,stages,now,user.id,change,body.revision,id,body.revision,body.enabled?1:0,body.enabled?recipientId:null,stages,now,user.id,change,body.revision),
   stmt(`INSERT INTO subscription_events(id,workspace_id,actor_user_id,action,detail_json,created_at) SELECT ?,?,?,'subscription.reminders.updated',?,? WHERE EXISTS(SELECT 1 FROM subscription_reminder_policies WHERE workspace_id=? AND change_id=?)`,randomToken('subevt',12),id,user.id,JSON.stringify({enabled:body.enabled,recipientId:body.enabled?recipientId:null,stages:body.stages,reason}),now,id,change),
   stmt(`UPDATE account_email_outbox SET status='cancelled',payload_encrypted=NULL,error_code='REMINDER_POLICY_CHANGED' WHERE status IN ('pending','sending') AND id IN(SELECT outbox_id FROM subscription_reminders WHERE workspace_id=?) AND EXISTS(SELECT 1 FROM subscription_reminder_policies WHERE workspace_id=? AND change_id=?)`,id,id,change)
  ]);
  if(!result[0].meta?.changes)throw new HttpError(409,'Reminder settings changed. Refresh before saving.');
  await audit(user,request,'saas.subscription.reminders.updated',{workspaceId:id,enabled:body.enabled,recipientId:body.enabled?recipientId:null,stages:body.stages,reason});
  return listing(user,id);
 }
 async function queueDue(limit=40){
  const cfg=accountEmailConfig(env);if(!cfg)return {queued:0};const now=Date.now();
  const rows=(await stmt(`SELECT w.id,w.name,EXISTS(SELECT 1 FROM razorpay_subscriptions rs WHERE rs.workspace_id=w.id AND rs.status IN ('authenticated','active','pending','halted') AND rs.cancel_scheduled=0) AS automatic,t.id AS recipient_id,t.email,p.revision AS policy_revision,p.stages_json,s.revision,s.status,s.expires_at,${stageSQL} AS stage
   FROM subscription_reminder_policies p JOIN workspaces w ON w.id=p.workspace_id JOIN workspace_subscriptions s ON s.workspace_id=w.id JOIN technicians t ON t.id=p.recipient_id
   WHERE ${eligible} AND s.expires_at>? AND s.expires_at<=? AND EXISTS(SELECT 1 FROM json_each(p.stages_json) WHERE value=${stageSQL})
   AND NOT EXISTS(SELECT 1 FROM subscription_reminders r WHERE r.workspace_id=w.id AND r.subscription_revision=s.revision AND r.stage=${stageSQL})
   ORDER BY s.expires_at,w.id LIMIT ?`,now,now,now,now-7*DAY,now+7*DAY,now,now,now,now,now,now,Math.min(100,Math.max(1,limit))).all()).results||[];
  let queued=0;
  for(const row of rows){
   const id=randomToken('subreminder',16),stage=Number(row.stage),guard=`EXISTS(SELECT 1 FROM subscription_reminders WHERE id=?)`;
   const prepared=await mail.prepare({kind:'subscription-reminder',automatic:Boolean(row.automatic),to:row.email,company:row.name,subscriptionStatus:row.status,subscriptionExpiresAt:Number(row.expires_at),reminderStage:stage,link:cfg.origin+'/app/billing',expiresAt:Math.min(now+DAY,Number(row.expires_at)+(stage===0?7*DAY:0)),when:{sql:guard,values:[id]}});
   const result=await db.batch([
    stmt(`INSERT INTO subscription_reminders(id,workspace_id,subscription_revision,subscription_status,subscription_expires_at,stage,recipient_id,outbox_id,created_at)
     SELECT ?,w.id,s.revision,s.status,s.expires_at,?,t.id,?,? FROM workspaces w JOIN workspace_subscriptions s ON s.workspace_id=w.id JOIN subscription_reminder_policies p ON p.workspace_id=w.id JOIN technicians t ON t.id=p.recipient_id
     WHERE w.id=? AND ${eligible} AND s.revision=? AND s.expires_at=? AND p.revision=? AND lower(t.email)=lower(?) AND NOT EXISTS(SELECT 1 FROM subscription_reminders r WHERE r.workspace_id=w.id AND r.subscription_revision=s.revision AND r.stage=?)`,id,stage,prepared.id,now,row.id,row.revision,row.expires_at,row.policy_revision,row.email,stage),
    prepared.statement
   ]);queued+=Number(result[0].meta?.changes||0);
  }
  return {queued};
 }
 return {listing,save,queueDue};
}
