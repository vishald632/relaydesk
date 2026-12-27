import {accountEmailConfig} from './account-email.js';
import {deliveryProjection} from './email-delivery.js';
export function companySetup(env,dep){
 const {HttpError,json,parseBody,cleanText,randomToken,hashToken,hashPassword,validPassword,passwordAttempt,requireReauth,mail,requireAccess,audit}=dep;
 const stmt=(sql,...v)=>env.DB.prepare(sql).bind(...v),first=(sql,...v)=>stmt(sql,...v).first();
 const targetValid="t.workspace_id=s.workspace_id AND t.role='administrator' AND t.status='active' AND t.platform_admin=0 AND t.password_hash IS NULL AND t.totp_enabled=0 AND lower(t.email)=s.email";
 const issuerValid="EXISTS(SELECT 1 FROM technicians issuer WHERE issuer.id=s.issued_by AND issuer.platform_admin=1 AND issuer.role='administrator' AND issuer.status='active')";
 const companyValid="EXISTS(SELECT 1 FROM workspaces w JOIN workspace_subscriptions l ON l.workspace_id=w.id WHERE w.id=s.workspace_id AND w.status='active' AND ((l.status IN ('active','trialing') AND l.expires_at>?) OR (l.status='past_due' AND l.updated_by='paid_checkout' AND l.expires_at=0)))";
 const eligibility=`SELECT s.token_hash FROM company_setup_invitations s JOIN technicians t ON t.id=s.technician_id WHERE s.token_hash=? AND s.status='pending' AND s.expires_at>? AND ${targetValid} AND ${issuerValid} AND ${companyValid}`;
 function owner(user,mutation=false){if(!user.platformAdmin||user.role!=='administrator'||user.nativeLaunchId)throw new HttpError(403,'Platform owner browser access is required.');if(mutation)requireReauth(user);}
 function config(){const value=accountEmailConfig(env);if(!value)throw new HttpError(503,'Configure account email before sending administrator setup.');return value;}
 const cancel=hash=>stmt("UPDATE account_email_outbox SET status='cancelled',payload_encrypted=NULL,error_code='SETUP_CHANGED',lease_until=0 WHERE token_hash=? AND token_kind='company-setup' AND status IN ('pending','sending')",hash);
 const pendingTokens=(id,guard='1',values=[])=>stmt("UPDATE password_tokens SET used_by='setup-email-replaced' WHERE technician_id=? AND used_by IS NULL AND "+guard,id,...values);
 async function prepare({workspaceId,technicianId,email,company,issuer,revision=1,currentEmail=email,createdAt=Date.now()}){
  const cfg=config(),token=randomToken('companysetup',32),hash=await hashToken(token),now=Date.now(),expiresAt=now+86400000;
  const guard={sql:"EXISTS(SELECT 1 FROM company_setup_invitations WHERE workspace_id=? AND token_hash=? AND revision=? AND status='pending')",values:[workspaceId,hash,revision]};
  const prepared=await mail.prepare({kind:'company-setup',to:email,link:cfg.origin+'/company/setup#token='+encodeURIComponent(token),expiresAt,tokenHash:hash,tokenKind:'company-setup',company,when:guard});
  return {hash,now,expiresAt,guard,statement:prepared.statement,insert:stmt("INSERT INTO company_setup_invitations(workspace_id,technician_id,email,token_hash,issued_by,created_at,last_sent_at,expires_at) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM technicians WHERE id=? AND workspace_id=? AND role='administrator' AND status='active' AND platform_admin=0 AND password_hash IS NULL AND totp_enabled=0 AND lower(email)=?) ON CONFLICT(workspace_id) DO NOTHING",workspaceId,technicianId,email,hash,issuer,createdAt,now,expiresAt,technicianId,workspaceId,currentEmail)};
 }
 // A new unpaid company may set its first password to reach billing. This
 // exception never authorizes a device, a new seat, or a suspended company.
 async function requireSetup(id){
  if(!await first("SELECT 1 FROM workspaces w JOIN workspace_subscriptions l ON l.workspace_id=w.id WHERE w.id=? AND w.status='active' AND l.status='past_due' AND l.updated_by='paid_checkout' AND l.expires_at=0",id))await requireAccess(id);
 }
 async function status(user,id){
  owner(user);const workspace=await first('SELECT id FROM workspaces WHERE id=?',id);if(!workspace)throw new HttpError(404,'Company not found.');
  const row=await first('SELECT * FROM company_setup_invitations WHERE workspace_id=?',id);
  const target=row?await first('SELECT * FROM technicians WHERE id=? AND workspace_id=?',row.technician_id,id):await first("SELECT * FROM technicians WHERE workspace_id=? AND role='administrator' AND status='active' AND platform_admin=0 ORDER BY (password_hash IS NULL) DESC,created_at,id LIMIT 1",id);
  let active=false;try{await requireSetup(id);active=true;}catch(e){if(![402,403].includes(e.status))throw e;}
  const ready=Boolean(target?.password_hash),canManage=Boolean(active&&target&&target.role==='administrator'&&target.status==='active'&&!target.platform_admin&&!ready&&!target.totp_enabled&&id!=='global');
  const delivery=row?await first(`SELECT COALESCE(${deliveryProjection},CASE WHEN o.status='sent' THEN 'provider_accepted' ELSE o.status END) AS status FROM account_email_outbox o WHERE o.token_hash=? AND o.token_kind='company-setup' ORDER BY o.created_at DESC,o.id DESC LIMIT 1`,row.token_hash):null;
  return json({workspaceId:id,administratorId:target?.id||null,name:target?.name||'',email:target?.email||'',status:ready?'ready':!canManage?'blocked':row?.status==='pending'&&Number(row.expires_at)<=Date.now()?'expired':row?.status||'not_sent',revision:Number(row?.revision||0),expiresAt:row?Number(row.expires_at):null,lastSentAt:Number(row?.last_sent_at||0),emailStatus:delivery?.status||'unavailable',emailVerified:Boolean(target?.email_verified_at),canManage,emailConfigured:Boolean(accountEmailConfig(env)),deliveryTrackingConfigured:Boolean(env.RESEND_WEBHOOK_SECRET),remoteAccessGranted:false});
 }
 async function change(request,user,id,action,ctx){
  owner(user,true);if(id==='global')throw new HttpError(403,'The platform owner workspace does not use customer setup invitations.');
  const body=await parseBody(request,2048);if(!Number.isSafeInteger(body.revision)||body.revision<0)throw new HttpError(400,'Refresh administrator setup before making a change.');
  const row=await first('SELECT * FROM company_setup_invitations WHERE workspace_id=?',id);
  if((row?.revision||0)!==body.revision)throw new HttpError(409,'Administrator setup changed. Refresh this customer.');
  const target=row?await first('SELECT * FROM technicians WHERE id=? AND workspace_id=?',row.technician_id,id):await first("SELECT * FROM technicians WHERE workspace_id=? AND role='administrator' AND status='active' AND platform_admin=0 AND password_hash IS NULL AND totp_enabled=0 ORDER BY created_at,id LIMIT 1",id);
  if(!target||target.password_hash||target.role!=='administrator'||target.status!=='active'||target.platform_admin||target.totp_enabled||row?.status==='accepted')throw new HttpError(409,'This administrator is not awaiting initial password setup. Existing accounts are not reset.');
  if(action==='revoke'){
   if(!row||row.status!=='pending')throw new HttpError(409,'No pending setup invitation to revoke.');
   const result=await env.DB.batch([stmt("UPDATE company_setup_invitations SET status='revoked',revision=revision+1 WHERE workspace_id=? AND revision=? AND status='pending' AND EXISTS(SELECT 1 FROM technicians WHERE id=company_setup_invitations.technician_id AND password_hash IS NULL)",id,body.revision),cancel(row.token_hash)]);
   if(!result[0].meta?.changes)throw new HttpError(409,'Administrator setup changed. Refresh this customer.');
  }else{
   config();await requireSetup(id);if(Date.now()-Number(row?.last_sent_at||0)<60000)throw new HttpError(429,'Wait one minute before sending another setup invitation.');
   const email=action==='correct'?cleanText(body.email,200).trim().toLowerCase():target.email.toLowerCase();
   if(!/^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/.test(email)||action==='correct'&&email===target.email.toLowerCase())throw new HttpError(400,'Enter a different valid administrator email address.');
   if(await first('SELECT id FROM technicians WHERE lower(email)=? AND id!=?',email,target.id))throw new HttpError(409,'This email already belongs to another account.');
   if(action!=='correct'&&row&&await first("SELECT o.id FROM account_email_outbox o JOIN account_email_delivery_events e ON e.provider_id=o.provider_id WHERE o.token_hash=? AND e.status IN ('bounced','complained') LIMIT 1",row.token_hash))throw new HttpError(409,'Correct the bounced or complained email address before sending again.');
   await mail.reserve(request,email);const company=await first('SELECT name FROM workspaces WHERE id=?',id),prepared=await prepare({workspaceId:id,technicianId:target.id,email,company:company.name,issuer:user.technicianId,revision:body.revision+1,currentEmail:target.email.toLowerCase()});
   const guard=prepared.guard.sql,values=prepared.guard.values;
   const statements=row?[stmt("UPDATE company_setup_invitations SET email=?,token_hash=?,issued_by=?,status='pending',last_sent_at=?,expires_at=?,revision=revision+1 WHERE workspace_id=? AND revision=? AND status IN ('pending','revoked') AND EXISTS(SELECT 1 FROM technicians WHERE id=company_setup_invitations.technician_id AND password_hash IS NULL AND status='active' AND role='administrator' AND platform_admin=0 AND totp_enabled=0)",email,prepared.hash,user.technicianId,prepared.now,prepared.expiresAt,id,body.revision)]:[prepared.insert];
   // Revision/hash guard makes conflicting sends harmless; unique email failure rolls back everything.
   statements.push(stmt(`UPDATE technicians SET email=?,email_verified_at=CASE WHEN lower(email)=? THEN email_verified_at ELSE NULL END WHERE id=? AND workspace_id=? AND password_hash IS NULL AND ${guard}`,email,email,target.id,id,...values),pendingTokens(target.id,guard,values));if(row)statements.push(cancel(row.token_hash));statements.push(prepared.statement);
   let result;try{result=await env.DB.batch(statements);}catch(e){if(String(e.message).includes('UNIQUE'))throw new HttpError(409,'This email already belongs to another account.');throw e;}
   if(!result[0].meta?.changes||!result[1].meta?.changes)throw new HttpError(409,'Administrator setup changed. Refresh this customer.');await mail.kick(ctx);
  }
  await audit(user,request,'company.setup.'+action,{workspaceId:id,administratorId:target.id});return json({ok:true});
 }
 const invalid=()=>new HttpError(400,'This setup invitation is invalid, expired, revoked or already completed. Ask the platform owner for a new invitation.');
 async function resolve(request){const body=await parseBody(request,4096),hash=await hashToken(String(body.token||'').slice(0,200));await passwordAttempt(request,env,'company-setup:'+hash,'company-setup');const now=Date.now();if(!await first(eligibility,hash,now,now))throw invalid();const row=await first('SELECT s.*,t.user_id,w.name AS company FROM company_setup_invitations s JOIN workspaces w ON w.id=s.workspace_id JOIN technicians t ON t.id=s.technician_id WHERE s.token_hash=?',hash);return {body,row,hash};}
 async function preview(request){const {row}=await resolve(request);return json({company:row.company,role:'administrator',expiresAt:Number(row.expires_at)});}
 async function accept(request,ctx){
  const {body,row,hash}=await resolve(request);if(cleanText(body.email,200).trim().toLowerCase()!==row.email)throw new HttpError(400,'Enter the email address that received this setup invitation.');if(!validPassword(body.password))throw new HttpError(400,'Use at least 15 characters and no more than 72 UTF-8 bytes.');
  const password=await hashPassword(body.password),now=Date.now(),userId=row.user_id||randomToken('local',16),guard="EXISTS(SELECT 1 FROM company_setup_invitations WHERE workspace_id=? AND token_hash=? AND status='accepted' AND accepted_at=?)";
  const result=await env.DB.batch([
   stmt(`UPDATE company_setup_invitations SET status='accepted',accepted_at=?,revision=revision+1 WHERE token_hash=? AND token_hash IN (${eligibility})`,now,hash,hash,now,now),
   stmt(`UPDATE technicians SET password_hash=?,password_updated_at=?,email_verified_at=?,user_id=COALESCE(user_id,?) WHERE id=? AND workspace_id=? AND password_hash IS NULL AND ${guard}`,password,now,now,userId,row.technician_id,row.workspace_id,row.workspace_id,hash,now),
   pendingTokens(row.technician_id,guard,[row.workspace_id,hash,now]),cancel(hash),
   stmt(`UPDATE security_sessions SET revoked_at=? WHERE user_id=? AND ${guard}`,now,userId,row.workspace_id,hash,now),
   stmt(`UPDATE native_launch_sessions SET revoked_at=? WHERE user_id=? AND ${guard}`,now,userId,row.workspace_id,hash,now),
  ]);
  if(!result[0].meta?.changes||!result[1].meta?.changes)throw invalid();
  await dep.cleanup?.(userId,ctx);
  await audit({id:userId,email:row.email,workspaceId:row.workspace_id},request,'company.setup.accepted',{workspaceId:row.workspace_id,administratorId:row.technician_id});
  return json({ok:true,message:'Administrator password configured. Sign in to your company.'});
 }
 return {prepare,status,change,preview,accept};
}
