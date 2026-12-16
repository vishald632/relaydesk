const DAY=86400000;
// Disjoint windows avoid sending a stack of catch-up emails after enabling a policy.
export function reminderStage(expiresAt,now=Date.now()){
 const left=expiresAt-now;
 return left>7*DAY||left<=-7*DAY?null:left>3*DAY?7:left>DAY?3:left>0?1:0;
}
export const reminderEligibility=`w.id!='global' AND w.status='active' AND s.status IN ('trialing','active') AND p.enabled=1
 AND t.workspace_id=w.id AND t.status='active' AND t.role='administrator' AND t.platform_admin=0 AND t.password_hash IS NOT NULL AND t.email_verified_at IS NOT NULL`;
// Rechecked at dispatch: renewal, policy disable, changed email/role and expired windows cancel queued mail.
export async function reminderIsCurrent(db,outbox,now=Date.now()){
 const row=await db.prepare(`SELECT r.stage,s.expires_at,p.stages_json FROM subscription_reminders r
 JOIN workspaces w ON w.id=r.workspace_id JOIN workspace_subscriptions s ON s.workspace_id=w.id
 JOIN subscription_reminder_policies p ON p.workspace_id=w.id JOIN technicians t ON t.id=r.recipient_id
 WHERE r.outbox_id=? AND ${reminderEligibility} AND p.recipient_id=r.recipient_id AND lower(t.email)=lower(?)
 AND s.revision=r.subscription_revision AND s.status=r.subscription_status AND s.expires_at=r.subscription_expires_at`).bind(outbox.id,outbox.recipient).first();
 return Boolean(row&&JSON.parse(row.stages_json).includes(Number(row.stage))&&reminderStage(Number(row.expires_at),now)===Number(row.stage));
}
