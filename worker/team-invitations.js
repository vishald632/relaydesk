import {deliveryProjection} from './email-delivery.js';
import {accountEmailConfig} from './account-email.js';
// Invitations carry no account authority until the atomic accept transaction commits.
export function teamInvitations(env,dep){
 const {HttpError,json,parseBody,cleanText,randomToken,hashToken,hashPassword,validPassword,passwordAttempt,requireReauth,mail,saas,audit}=dep;
 const stmt=(sql,...v)=>env.DB.prepare(sql).bind(...v),first=(sql,...v)=>stmt(sql,...v).first();
 const validIssuer=`EXISTS(SELECT 1 FROM technicians t WHERE t.id=team_invitations.created_by AND t.workspace_id=team_invitations.workspace_id AND t.status='active' AND t.role='administrator')`;
 const liveCompany=`EXISTS(SELECT 1 FROM workspace_subscriptions s JOIN workspaces w ON w.id=s.workspace_id WHERE s.workspace_id=team_invitations.workspace_id AND w.status='active' AND s.status IN ('active','trialing') AND s.expires_at>?)`;
 function admin(user,mutation=false){if(user.role!=='administrator'||user.nativeLaunchId)throw new HttpError(403,'Company administrator browser access is required.');if(mutation)requireReauth(user);}
 function config(){const c=accountEmailConfig(env);if(!c)throw new HttpError(503,'Account email is not configured. Ask the platform administrator.');return c;}
 function revision(body){if(!Number.isSafeInteger(body.revision)||body.revision<1)throw new HttpError(400,'Refresh invitations before changing this invitation.');return body.revision;}
 const inactive=()=>new HttpError(400,'This invitation is invalid, expired, revoked or already accepted. Ask your administrator for a new invitation.');
 const cancel=(hash)=>stmt("UPDATE account_email_outbox SET status='cancelled',payload_encrypted=NULL,error_code='INVITATION_CHANGED',lease_until=0 WHERE token_hash=? AND token_kind='invite' AND status IN ('pending','sending')",hash);
 async function seat(workspaceId){const row=await saas.requireAccess(workspaceId),usage=await first("SELECT COUNT(*) AS n FROM technicians WHERE workspace_id=? AND status='active'",workspaceId);if(Number(usage.n)>=Number(row.technician_limit))throw new HttpError(409,'The company account limit has been reached. Upgrade the plan or disable an unused account.');}
 async function list(user,url){admin(user);return json(await listing(user.workspaceId,url));}
 async function listing(workspaceId,url){
  let cursor=null;const raw=url.searchParams.get('cursor');if(raw){try{cursor=JSON.parse(atob(raw));if(!Number.isSafeInteger(cursor.time)||cursor.time<0||typeof cursor.id!=='string'||!cursor.id||cursor.id.length>120)throw Error();}catch{throw new HttpError(400,'Invalid invitation cursor.');}}
  const values=[workspaceId];let where='i.workspace_id=?';if(cursor){where+=' AND (i.created_at<? OR (i.created_at=? AND i.id<?))';values.push(cursor.time,cursor.time,cursor.id);}
  const rows=(await stmt(`SELECT i.id,i.email,i.name,i.role,i.status,i.created_at,i.expires_at,i.last_sent_at,i.revision,i.accepted_at,
   (SELECT COALESCE(${deliveryProjection},CASE WHEN o.status='sent' THEN 'provider_accepted' ELSE o.status END) FROM account_email_outbox o WHERE o.token_hash=i.token_hash AND o.token_kind='invite' ORDER BY o.created_at DESC,o.id DESC LIMIT 1) AS email_status
   FROM team_invitations i WHERE ${where} ORDER BY i.created_at DESC,i.id DESC LIMIT 26`,...values).all()).results||[];
  const more=rows.length>25,items=rows.slice(0,25),last=items.at(-1);
  return {invitations:items.map(r=>({id:r.id,email:r.email,name:r.name,role:r.role,status:r.status==='pending'&&Number(r.expires_at)<=Date.now()?'expired':r.status,createdAt:Number(r.created_at),expiresAt:Number(r.expires_at),lastSentAt:Number(r.last_sent_at),revision:Number(r.revision),acceptedAt:r.accepted_at?Number(r.accepted_at):null,emailStatus:r.email_status==='sent'?'provider_accepted':r.email_status||'unavailable'})),nextCursor:more?btoa(JSON.stringify({time:Number(last.created_at),id:last.id})):null,emailConfigured:Boolean(accountEmailConfig(env)),seatsReserved:false,deliveryTrackingConfigured:Boolean(env.RESEND_WEBHOOK_SECRET)};
 }
 async function summary(workspaceId){
  const row=await first(`SELECT
   SUM(CASE WHEN status='pending' AND expires_at>? THEN 1 ELSE 0 END) AS pending,
   SUM(CASE WHEN status='accepted' THEN 1 ELSE 0 END) AS accepted,
   SUM(CASE WHEN status='revoked' THEN 1 ELSE 0 END) AS revoked,
   SUM(CASE WHEN status='expired' OR (status='pending' AND expires_at<=?) THEN 1 ELSE 0 END) AS expired,
   SUM(CASE WHEN status='pending' AND expires_at>? AND email_status IN ('failed','bounced','complained','delayed') THEN 1 ELSE 0 END) AS deliveryIssues
   FROM (SELECT i.status,i.expires_at,
   (SELECT COALESCE(${deliveryProjection},CASE WHEN o.status='sent' THEN 'provider_accepted' ELSE o.status END) FROM account_email_outbox o WHERE o.token_hash=i.token_hash AND o.token_kind='invite' ORDER BY o.created_at DESC,o.id DESC LIMIT 1) AS email_status
   FROM team_invitations i WHERE i.workspace_id=?)`,Date.now(),Date.now(),Date.now(),workspaceId);
  return Object.fromEntries(Object.entries(row).map(([key,value])=>[key,Number(value||0)]));
 }
 async function create(request,user,ctx){
  admin(user,true);const cfg=config(),body=await parseBody(request,4096),email=cleanText(body.email,200).trim().toLowerCase(),name=cleanText(body.name,100).trim(),role=body.role;
  if(!name||!/^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/.test(email)||!['administrator','technician','viewer'].includes(role))throw new HttpError(400,'Enter a name, valid email and permitted company role.');
  await seat(user.workspaceId);await mail.reserve(request,email);
  if(await first('SELECT id FROM technicians WHERE lower(email)=?',email))throw new HttpError(409,'This email is unavailable for a new invitation. Existing accounts must be managed in their current company.');
  const pending=await first("SELECT COUNT(*) AS n FROM team_invitations WHERE workspace_id=? AND status='pending' AND expires_at>?",user.workspaceId,Date.now());if(Number(pending.n)>=100)throw new HttpError(409,'Revoke unused invitations before inviting more people.');
  const workspace=await first('SELECT name FROM workspaces WHERE id=?',user.workspaceId),id=randomToken('invite',16),token=randomToken('join',32),hash=await hashToken(token),now=Date.now(),expiresAt=now+86400000;
  const prepared=await mail.prepare({kind:'invite',to:email,link:cfg.origin+'/invite#token='+encodeURIComponent(token),expiresAt,tokenHash:hash,tokenKind:'invite',company:workspace.name,role,when:{sql:"EXISTS(SELECT 1 FROM team_invitations WHERE id=? AND token_hash=? AND status='pending')",values:[id,hash]}});
  let result;try{result=await env.DB.batch([
   stmt("UPDATE team_invitations SET status='expired',revision=revision+1 WHERE workspace_id=? AND email=? AND status='pending' AND expires_at<=?",user.workspaceId,email,now),
   stmt("INSERT INTO team_invitations(id,workspace_id,email,name,role,token_hash,created_by,created_at,expires_at,last_sent_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM technicians WHERE id=? AND workspace_id=? AND status='active' AND role='administrator') AND (SELECT COUNT(*) FROM team_invitations WHERE workspace_id=? AND status='pending' AND expires_at>?)<100",id,user.workspaceId,email,name,role,hash,user.technicianId,now,expiresAt,now,user.technicianId,user.workspaceId,user.workspaceId,now),prepared.statement,
  ]);}catch(e){if(String(e.message).includes('UNIQUE'))throw new HttpError(409,'An invitation already exists. Refresh the list to resend or revoke it.');throw e;}
  if(!result[1].meta?.changes)throw new HttpError(409,'Invitation could not be created. Refresh the team and account limits.');
  await audit(user,request,'team.invitation.created',{invitationId:id,role});await mail.kick(ctx);return json({ok:true,invitationId:id,expiresAt},{status:201});
 }
 async function change(request,user,id,action,ctx){
  admin(user,true);const body=await parseBody(request,2048),expected=revision(body),row=await first('SELECT * FROM team_invitations WHERE id=? AND workspace_id=?',id,user.workspaceId);
  if(!row)throw new HttpError(404,'Invitation not found.');if(row.status!=='pending'||row.revision!==expected)throw new HttpError(409,'Invitation changed. Refresh the list.');
  const now=Date.now();let result;
  if(action==='revoke')result=await env.DB.batch([stmt("UPDATE team_invitations SET status='revoked',revision=revision+1 WHERE id=? AND workspace_id=? AND status='pending' AND revision=?",id,user.workspaceId,expected),cancel(row.token_hash)]);
  else{
   const cfg=config();await seat(user.workspaceId);
   const email=action==='correct'?cleanText(body.email,200).trim().toLowerCase():row.email;
   if(!/^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/.test(email)||action==='correct'&&email===row.email)throw new HttpError(400,'Enter a different valid email address.');if(now-Number(row.last_sent_at)<60000)throw new HttpError(429,'Wait one minute before resending this invitation.');await mail.reserve(request,email);
   if(await first('SELECT id FROM technicians WHERE lower(email)=?',email))throw new HttpError(409,'This email is unavailable for a new invitation.');
   if(action==='resend'&&await first("SELECT o.id FROM account_email_outbox o JOIN account_email_delivery_events e ON e.provider_id=o.provider_id WHERE o.token_hash=? AND e.status IN ('bounced','complained') LIMIT 1",row.token_hash))throw new HttpError(409,'Delivery was bounced or reported as spam. Correct the email address or revoke this invitation.');
   // Keep the raw token only in the encrypted outbox payload, never in admin JSON.
   const token=randomToken('join',32),tokenHash=await hashToken(token),workspace=await first('SELECT name FROM workspaces WHERE id=?',user.workspaceId),expiresAt=now+86400000;
   const prepared=await mail.prepare({kind:'invite',to:email,link:cfg.origin+'/invite#token='+encodeURIComponent(token),expiresAt,tokenHash,tokenKind:'invite',company:workspace.name,role:row.role,when:{sql:"EXISTS(SELECT 1 FROM team_invitations WHERE id=? AND token_hash=? AND status='pending' AND revision=?)",values:[id,tokenHash,expected+1]}});
   try{result=await env.DB.batch([stmt("UPDATE team_invitations SET email=?,token_hash=?,created_by=?,last_sent_at=?,expires_at=?,revision=revision+1 WHERE id=? AND workspace_id=? AND status='pending' AND revision=? AND last_sent_at<=?",email,tokenHash,user.technicianId,now,expiresAt,id,user.workspaceId,expected,now-60000),cancel(row.token_hash),
    prepared.statement,
   ]);}catch(e){if(String(e.message).includes('UNIQUE'))throw new HttpError(409,'An invitation already exists for that email. Refresh invitations.');throw e;}
  }
  if(!result[0].meta?.changes)throw new HttpError(409,'Invitation changed. Refresh the list.');
  await audit(user,request,'team.invitation.'+(action==='revoke'?'revoked':action==='correct'?'corrected':'resent'),{invitationId:id});if(action!=='revoke')await mail.kick(ctx);return json({ok:true});
 }
 async function resolve(request){
  const body=await parseBody(request,4096),token=String(body.token||'').slice(0,200),hash=await hashToken(token);
  await passwordAttempt(request,env,'invite:'+hash,'invite');
  const row=await first(`SELECT i.*,w.name AS company FROM team_invitations i JOIN workspaces w ON w.id=i.workspace_id WHERE i.token_hash=? AND i.status='pending' AND i.expires_at>?`,hash,Date.now());
  if(!row)throw inactive();
  const available=await first(`SELECT id FROM team_invitations WHERE id=? AND ${validIssuer} AND ${liveCompany}`,row.id,Date.now());if(!available)throw inactive();
  return {body,row,hash};
 }
 async function preview(request){const {row}=await resolve(request);return json({company:row.company,name:row.name,role:row.role,expiresAt:Number(row.expires_at)});}
 async function accept(request){
  const {body,row,hash}=await resolve(request),email=cleanText(body.email,200).trim().toLowerCase();
  if(email!==row.email)throw new HttpError(400,'Enter the email address that received this invitation.');
  if(!validPassword(body.password))throw new HttpError(400,'Use at least 15 characters and no more than 72 UTF-8 bytes.');
  const password=await hashPassword(body.password),techId=randomToken('tech',16),userId=randomToken('local',16),now=Date.now();
  const guard="EXISTS(SELECT 1 FROM team_invitations WHERE id=? AND status='accepted' AND accepted_technician_id=?)";
  let result;try{result=await env.DB.batch([
   stmt(`UPDATE team_invitations SET status='accepted',accepted_at=?,accepted_technician_id=?,revision=revision+1 WHERE id=? AND token_hash=? AND status='pending' AND expires_at>? AND ${validIssuer} AND ${liveCompany} AND NOT EXISTS(SELECT 1 FROM technicians WHERE lower(email)=team_invitations.email)`,now,techId,row.id,hash,now,now),
   stmt(`INSERT INTO technicians(id,user_id,email,name,role,status,created_at,workspace_id,platform_admin,password_hash,password_updated_at,email_verified_at) SELECT ?,?,?,?,?,'active',?,?,0,?,?,? WHERE ${guard}`,techId,userId,row.email,row.name,row.role,now,row.workspace_id,password,now,now,row.id,techId),
   cancel(hash),
  ]);}catch(e){if(String(e.message).includes('UNIQUE'))throw new HttpError(409,'This email already has an account. Sign in or contact your administrator.');throw e;}
  if(!result[0].meta?.changes)throw inactive();
  await audit({id:userId,email:row.email,workspaceId:row.workspace_id},request,'team.invitation.accepted',{invitationId:row.id,role:row.role});
  return json({ok:true,message:'Invitation accepted. Sign in with your email and password.'});
 }
 return {list,listing,summary,create,change,preview,accept};
}
