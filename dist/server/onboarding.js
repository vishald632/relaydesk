// Observational setup progress only. Never used to authorize remote access.
export const onboardingProjection = `
  EXISTS(SELECT 1 FROM technicians t WHERE t.workspace_id=w.id AND t.role='administrator' AND t.status='active' AND t.password_hash IS NOT NULL AND length(trim(t.name))>0 AND length(trim(w.name))>0) AS onboarding_profile,
  EXISTS(SELECT 1 FROM technicians t WHERE t.workspace_id=w.id AND t.role='administrator' AND t.status='active' AND t.email_verified_at IS NOT NULL) AS onboarding_email,
  EXISTS(SELECT 1 FROM devices d WHERE d.workspace_id=w.id AND d.revoked_at IS NULL) AS onboarding_device,
  EXISTS(SELECT 1 FROM devices d WHERE d.workspace_id=w.id AND d.revoked_at IS NULL AND d.last_seen_at IS NOT NULL AND d.last_seen_at>0) AS onboarding_agent,
  (SELECT first_video_at FROM workspace_onboarding o WHERE o.workspace_id=w.id) AS onboarding_video`;
export function onboardingState(row) {
  const steps=[
    {id:'profile',label:'Company and administrator setup',complete:Boolean(row.onboarding_profile)},
    {id:'device',label:'Enroll your first Windows device',complete:Boolean(row.onboarding_device)},
    {id:'agent',label:'Let the agent check in',complete:Boolean(row.onboarding_agent)},
    {id:'video',label:'Display your first remote screen',complete:Boolean(row.onboarding_video)},
  ];
  return {steps,completed:steps.filter(step=>step.complete).length,total:steps.length,
    emailVerification:row.onboarding_email?'verified':'not_recorded',firstVideoAt:row.onboarding_video?Number(row.onboarding_video):null,
    evidence:'Screen progress is based on an authorized browser reporting a displayed frame; it does not certify keyboard or mouse control.'};
}
export async function workspaceOnboarding(env,workspaceId) {
  const row=await env.DB.prepare('SELECT '+onboardingProjection+' FROM workspaces w WHERE w.id=?').bind(workspaceId).first();
  if(!row)throw Error('Company workspace unavailable.');
  return onboardingState(row);
}
