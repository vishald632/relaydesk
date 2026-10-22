import {onboardingProjection,onboardingState} from './onboarding.js';
// Read-only platform metadata. These endpoints never issue viewer/control leases.
export function ownerConsole(env,{HttpError,json,saas,readFirst,readAll,invitationSummary,invitationListing}) {
  function owner(user){if(!user.platformAdmin||user.role!=='administrator'||user.nativeLaunchId)throw new HttpError(403,'Platform administrator access is required.');}
  const describe=row=>({id:row.id,name:row.workspace_name,status:row.workspace_status,createdAt:Number(row.created_at),needsSetup:Boolean(row.needs_setup),onboarding:onboardingState(row),subscription:saas.subscription(row),usage:{devices:Number(row.device_count),technicians:Number(row.technician_count)}});
  const companySelect=`SELECT ${onboardingProjection},w.id,w.name AS workspace_name,w.status AS workspace_status,w.created_at,s.plan_id,s.status,s.expires_at,s.revision,
    p.name AS plan_name,p.device_limit,p.technician_limit,p.features_json,p.price_minor,p.currency,p.billing_interval,
    (SELECT COUNT(*) FROM devices d WHERE d.workspace_id=w.id AND d.revoked_at IS NULL) AS device_count,
    (SELECT COUNT(*) FROM technicians t WHERE t.workspace_id=w.id AND t.status='active') AS technician_count,
    EXISTS(SELECT 1 FROM technicians t WHERE t.workspace_id=w.id AND t.role='administrator' AND t.status='active' AND t.password_hash IS NULL) AS needs_setup
    FROM workspaces w JOIN workspace_subscriptions s ON s.workspace_id=w.id JOIN subscription_plans p ON p.id=s.plan_id`;
  function paging(url){
    const raw=url.searchParams.get('cursor');if(!raw)return null;
    try{const c=JSON.parse(atob(raw));if(!Number.isSafeInteger(c.time)||c.time<0||typeof c.id!=='string'||!c.id||c.id.length>120)throw Error();return c;}catch{throw new HttpError(400,'Invalid page cursor.');}
  }
  function page(rows){const more=rows.length>25;rows=rows.slice(0,25);const last=rows.at(-1);return {items:rows,nextCursor:more?btoa(JSON.stringify({time:Number(last.created_at),id:last.id})):null};}
  async function overview(user){
    owner(user);const now=Date.now();
    const counts=await readFirst(`SELECT COUNT(*) AS companies,
      SUM(CASE WHEN w.status='active' AND s.status='trialing' AND s.expires_at>? THEN 1 ELSE 0 END) AS trials,
      SUM(CASE WHEN w.status='active' AND s.status='active' AND s.expires_at>? THEN 1 ELSE 0 END) AS active,
      SUM(CASE WHEN w.status='suspended' THEN 1 ELSE 0 END) AS suspended,
      SUM(CASE WHEN s.expires_at<=? AND s.status IN ('active','trialing') THEN 1 ELSE 0 END) AS expired,
      SUM(CASE WHEN w.status='active' AND s.status IN ('active','trialing') AND s.expires_at>? AND s.expires_at<=? THEN 1 ELSE 0 END) AS expiring,
      SUM(CASE WHEN w.status='active' AND s.status='trialing' AND s.expires_at>? AND s.expires_at<=? THEN 1 ELSE 0 END) AS trialExpiring,
      SUM(CASE WHEN w.status='active' AND s.status='active' AND s.expires_at>? AND s.expires_at<=? THEN 1 ELSE 0 END) AS renewalDue
      FROM workspaces w JOIN workspace_subscriptions s ON s.workspace_id=w.id WHERE w.id!='global'`,now,now,now,now,now+7*86400000,now,now+7*86400000,now,now+7*86400000);
    return json({billingMode:'manual',counts:Object.fromEntries(Object.entries(counts).map(([key,value])=>[key,Number(value||0)])),asOf:now});
  }
  async function companies(user,url){
    owner(user);const query=(url.searchParams.get('query')||'').trim();if(query.length>120)throw new HttpError(400,'Search is too long.');
    const status=url.searchParams.get('status')||'all';if(!['all','trialing','active','expired','suspended','past_due','cancelled','trial_expiring','renewal_due','needs_setup'].includes(status))throw new HttpError(400,'Invalid company filter.');
    const values=[],where=["w.id!='global'"];
    if(query){where.push("(instr(lower(w.name),lower(?))>0 OR instr(lower(w.id),lower(?))>0 OR EXISTS(SELECT 1 FROM technicians t WHERE t.workspace_id=w.id AND instr(lower(t.email),lower(?))>0))");values.push(query,query,query);}
    if(status==='trial_expiring'||status==='renewal_due'){where.push("w.status='active' AND s.status=? AND s.expires_at>? AND s.expires_at<=?");values.push(status==='trial_expiring'?'trialing':'active',Date.now(),Date.now()+7*86400000);}
    else if(status==='needs_setup')where.push("(NOT EXISTS(SELECT 1 FROM technicians t WHERE t.workspace_id=w.id AND t.role='administrator' AND t.status='active' AND t.password_hash IS NOT NULL AND length(trim(t.name))>0 AND length(trim(w.name))>0) OR NOT EXISTS(SELECT 1 FROM devices d WHERE d.workspace_id=w.id AND d.revoked_at IS NULL) OR NOT EXISTS(SELECT 1 FROM devices d WHERE d.workspace_id=w.id AND d.revoked_at IS NULL AND d.last_seen_at>0) OR NOT EXISTS(SELECT 1 FROM workspace_onboarding o WHERE o.workspace_id=w.id AND o.first_video_at IS NOT NULL))");
    else if(status==='suspended')where.push("w.status='suspended'");
    else if(status==='expired'){where.push("s.status IN ('active','trialing') AND s.expires_at<=?");values.push(Date.now());}
    else if(status!=='all'){where.push('s.status=?');values.push(status);if(['active','trialing'].includes(status)){where.push("w.status='active' AND s.expires_at>?");values.push(Date.now());}}
    const cursor=paging(url);if(cursor){where.push('(w.created_at<? OR (w.created_at=? AND w.id<?))');values.push(cursor.time,cursor.time,cursor.id);}
    const result=page(await readAll(companySelect+' WHERE '+where.join(' AND ')+' ORDER BY w.created_at DESC,w.id DESC LIMIT 26',...values));
    return json({companies:result.items.map(describe),nextCursor:result.nextCursor,billingMode:'manual'});
  }
  async function details(user,id,url){
    owner(user);const row=await readFirst(companySelect+' WHERE w.id=?',id);if(!row)throw new HttpError(404,'Company not found.');
    const tab=url.searchParams.get('tab')||'overview',cursor=paging(url),where=['workspace_id=?'],values=[id];
    if(cursor){where.push('(created_at<? OR (created_at=? AND id<?))');values.push(cursor.time,cursor.time,cursor.id);}
    const condition=where.join(' AND ');let rows=[];
    if(tab==='invitations'){const list=await invitationListing(id,url);return json({company:describe(row),tab,items:list.invitations,nextCursor:list.nextCursor,remoteAccessGranted:false});}
    if(tab==='users')rows=await readAll(`SELECT id,name,email,role,status,totp_enabled AS mfaEnabled,(password_hash IS NOT NULL) AS setupComplete,created_at FROM technicians WHERE ${condition} ORDER BY created_at DESC,id DESC LIMIT 26`,...values);
    else if(tab==='devices')rows=await readAll(`SELECT id,name,hostname,agent_version AS agentVersion,last_seen_at AS lastSeenAt,revoked_at AS revokedAt,created_at FROM devices WHERE ${condition} ORDER BY created_at DESC,id DESC LIMIT 26`,...values);
    else if(tab==='activity'||tab==='subscription')rows=await readAll(`SELECT id,action,detail_json,created_at FROM subscription_events WHERE ${condition} ORDER BY created_at DESC,id DESC LIMIT 26`,...values);
    else if(tab!=='overview')throw new HttpError(400,'Invalid company tab.');
    const result=page(rows);
    return json({invitationSummary:tab==='overview'?await invitationSummary(id):undefined,company:describe(row),tab,items:result.items.map(({detail_json,created_at,...item})=>({...item,createdAt:Number(created_at),...(detail_json?{detail:JSON.parse(detail_json)}:{})})),nextCursor:result.nextCursor,remoteAccessGranted:false});
  }
  return {overview,companies,details};
}
