import {isAdminHost,isOwner,ownerLoginDestination,ownerMfaRequired} from "./admin-domain.js";
const invalid='Email, password or verification code is incorrect.';
const challengeCookie='rd_mfa';
const clearChallenge='rd_mfa=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0';
export function mfaService(env,d){
 const {HttpError,json,parseBody,randomToken,hashToken,requestIp,cookieValue,cleanText,verifyPassword,passwordAttempt,securitySettings,ipAllowed,securityEvent,passwordPrincipal,encrypt,decrypt,base32Encode,totpStep,requireReauth}=d;
 const db=env.DB,stmt=(sql,...v)=>db.prepare(sql).bind(...v),first=(sql,...v)=>stmt(sql,...v).first();
 const policy=env.ADMIN_MFA_REQUIRED==='true';
 const destination=(request,tech)=>(ownerMfaRequired(request,tech)||policy&&(tech.platform_admin||tech.role==='administrator'))&&!tech.totp_enabled?'/account/mfa':isAdminHost(request)?'/owner/overview':'/admin';
 function browserOnly(user){if(user.nativeLaunchId)throw new HttpError(403,'Use your browser account settings.');}
 async function attempt(request,tech,purpose){await passwordAttempt(request,env,'mfa:'+tech.id+':'+purpose,purpose);}
 async function proof(tech,code){
  const value=String(code||'').trim();
  if(/^[0-9]{6}$/.test(value)){
   try{const step=await totpStep(await decrypt(tech.totp_secret_encrypted),value);if(step!==null&&step>Number(tech.totp_last_step??-1))return {step};}catch{}
  }else{
   const normalized=value.toUpperCase().replace(/[-\s]/g,'');
   if(/^[A-F0-9]{32}$/.test(normalized)){
    const hash=await hashToken(tech.id+':'+normalized);
    if(await first('SELECT code_hash FROM mfa_recovery_codes WHERE technician_id=? AND code_hash=? AND used_by IS NULL',tech.id,hash))return {hash};
   }
  }
  return null;
 }
 function proofStatement(tech,p,op,guard='',values=[]){
  return p.hash?stmt(`UPDATE mfa_recovery_codes SET used_by=? WHERE technician_id=? AND code_hash=? AND used_by IS NULL AND EXISTS(SELECT 1 FROM technicians WHERE id=? AND mfa_version=? AND totp_enabled=1) ${guard}`,op,tech.id,p.hash,tech.id,tech.mfa_version,...values):stmt(`UPDATE technicians SET totp_last_step=?,mfa_last_use=? WHERE id=? AND mfa_version=? AND totp_secret_encrypted=? AND totp_enabled=1 AND totp_last_step<? ${guard}`,p.step,op,tech.id,tech.mfa_version,tech.totp_secret_encrypted,p.step,...values);
 }
 function proofGuard(tech,p,op){return p.hash?{sql:'EXISTS(SELECT 1 FROM mfa_recovery_codes WHERE technician_id=? AND code_hash=? AND used_by=?)',v:[tech.id,p.hash,op]}:{sql:'EXISTS(SELECT 1 FROM technicians WHERE id=? AND mfa_last_use=?)',v:[tech.id,op]};}
 async function verifyFactor(tech,code){
  if(!tech.totp_enabled)return true;const p=await proof(tech,code);if(!p)return false;
  return Boolean((await proofStatement(tech,p,randomToken('proof',16)).run()).meta?.changes);
 }
 async function newSession(request,tech,extra=[]){
  const settings=await securitySettings(env,tech.workspace_id);if(!ipAllowed(requestIp(request),settings.ip_allowlist))throw new HttpError(403,'This network is not allowed by your administrator.');
  const now=Date.now(),token=randomToken('login',32),id=randomToken('sess',12),expiry=now+Math.max(5,Math.min(720,Number(settings.session_timeout_minutes)||30))*60000;
  const guard=extra.length?extra[0]:{sql:'1',v:[]};
  const create=stmt(`INSERT INTO security_sessions(id,user_id,token_hash,ip_hash,user_agent,created_at,last_seen_at,expires_at,reauth_until,auth_method) SELECT ?,user_id,?,?,?,?,?,?,?,'password' FROM technicians WHERE id=? AND password_hash=? AND mfa_version=? AND status='active' AND ${guard.sql}`,id,await hashToken(token),await hashToken(requestIp(request)),cleanText(request.headers.get('user-agent'),300),now,now,expiry,now+300000,tech.id,tech.password_hash,tech.mfa_version,...guard.v);
  return {create,respond:async()=>{
   await stmt('UPDATE technicians SET last_login_at=?,last_activity_at=? WHERE id=?',now,now,tech.id).run();await securityEvent(env,passwordPrincipal(tech),request,'password.login_succeeded');
   const response=json({ok:true,redirectTo:destination(request,tech)});response.headers.append('set-cookie',`rd_session=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000`);response.headers.append('set-cookie',clearChallenge);return response;
  }};
 }
 async function login(request){
  const b=await parseBody(request,4096),email=cleanText(b.email,200).trim().toLowerCase(),password=typeof b.password==='string'?b.password:'';
  await passwordAttempt(request,env,email,'login');const tech=await first('SELECT * FROM technicians WHERE lower(email)=?',email);
  const valid=password.length>0&&new TextEncoder().encode(password).length<=72;
  if(!await verifyPassword(valid?password:'invalid-input',tech?.password_hash||d.dummyHash)||!valid||!tech?.password_hash||tech.status!=='active'||!tech.user_id){await securityEvent(env,{email},request,'password.login_failed');throw new HttpError(401,invalid);}
  if(isAdminHost(request)&&!isOwner(tech))throw new HttpError(401,invalid);
  const ownerDestination=ownerLoginDestination(request,tech,env);if(ownerDestination)return json({ok:true,redirectTo:ownerDestination});
  const settings=await securitySettings(env,tech.workspace_id);if(!ipAllowed(requestIp(request),settings.ip_allowlist))throw new HttpError(403,'This network is not allowed by your administrator.');
  if(tech.totp_enabled){
   // Older clients may submit both factors together; they receive the same server checks.
   if(b.code){if(!await verifyFactor(tech,b.code))throw new HttpError(401,invalid);const session=await newSession(request,tech);if(!(await session.create.run()).meta?.changes)throw new HttpError(401,invalid);return session.respond();}
   const token=randomToken('challenge',32),binding=randomToken('binding',32),now=Date.now();
   await stmt('INSERT INTO mfa_login_challenges(token_hash,binding_hash,technician_id,password_hash,mfa_version,ip_hash,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?)',await hashToken(token),await hashToken(binding),tech.id,tech.password_hash,tech.mfa_version,await hashToken(requestIp(request)),now,now+300000).run();
   const response=json({mfaRequired:true,challenge:token,expiresAt:now+300000},{status:202});response.headers.append('set-cookie',`rd_mfa=${binding}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=300`);response.headers.append('set-cookie','rd_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0');return response;
  }
  const session=await newSession(request,tech);if(!(await session.create.run()).meta?.changes)throw new HttpError(401,invalid);return session.respond();
 }
 async function finish(request){
  const b=await parseBody(request,4096),hash=await hashToken(String(b.challenge||'').slice(0,150)),binding=await hashToken(cookieValue(request,challengeCookie)||''),ip=await hashToken(requestIp(request)),now=Date.now();
  const row=await first('SELECT * FROM mfa_login_challenges WHERE token_hash=? AND binding_hash=? AND ip_hash=? AND used_by IS NULL AND expires_at>? AND attempts<5',hash,binding,ip,now);
  if(!row)throw new HttpError(401,'Verification expired or unavailable. Start sign-in again.');
  const tech=await first("SELECT * FROM technicians WHERE id=? AND password_hash=? AND mfa_version=? AND status='active' AND totp_enabled=1",row.technician_id,row.password_hash,row.mfa_version);
  if(!tech||isAdminHost(request)&&!isOwner(tech)||ownerLoginDestination(request,tech,env))throw new HttpError(401,invalid);await attempt(request,tech,'login-factor');
  const reserved=await stmt('UPDATE mfa_login_challenges SET attempts=attempts+1 WHERE token_hash=? AND used_by IS NULL AND attempts<5 AND expires_at>?',hash,Date.now()).run();if(!reserved.meta?.changes)throw new HttpError(401,invalid);
  const p=await proof(tech,b.code);if(!p)throw new HttpError(401,'Verification code is incorrect or already used. Try the next authenticator code or a recovery code.');
  const op=randomToken('mfalogin',16),pg=proofGuard(tech,p,op),guard={sql:`${pg.sql} AND EXISTS(SELECT 1 FROM mfa_login_challenges WHERE token_hash=? AND used_by=?)`,v:[...pg.v,hash,op]};
  const session=await newSession(request,tech,[guard]);
  const results=await db.batch([
   stmt("UPDATE mfa_login_challenges SET used_by=? WHERE token_hash=? AND used_by IS NULL AND expires_at>? AND binding_hash=? AND ip_hash=? AND EXISTS(SELECT 1 FROM technicians WHERE id=? AND password_hash=? AND mfa_version=? AND totp_enabled=1 AND status='active')",op,hash,Date.now(),binding,ip,tech.id,tech.password_hash,tech.mfa_version),
   proofStatement(tech,p,op,'AND EXISTS(SELECT 1 FROM mfa_login_challenges WHERE token_hash=? AND used_by=?)',[hash,op]),session.create
  ]);
  if(results.some(r=>!r.meta?.changes))throw new HttpError(401,'Verification already used or account changed. Start sign-in again.');
  if(p.hash)await securityEvent(env,passwordPrincipal(tech),request,'mfa.recovery_used');return session.respond();
 }
 async function reauth(request,user){
  browserOnly(user);const b=await parseBody(request,4096),tech=await first("SELECT * FROM technicians WHERE id=? AND status='active'",user.technicianId);if(!tech)throw new HttpError(401,'Sign in again.');await attempt(request,tech,'reauth');
  if(!tech.password_hash)throw new HttpError(409,'Set up your account password before confirming sensitive actions.');
  const password=typeof b.password==='string'?b.password:'';
  if(new TextEncoder().encode(password).length>72||!await verifyPassword(password,tech.password_hash)||!await verifyFactor(tech,b.code)){await securityEvent(env,user,request,'reauth.failed');throw new HttpError(403,'Password or verification code is incorrect.');}
  const until=Date.now()+300000;
  const changed=await stmt("UPDATE security_sessions SET reauth_until=? WHERE id=? AND user_id=? AND revoked_at IS NULL AND expires_at>? AND EXISTS(SELECT 1 FROM technicians WHERE id=? AND password_hash=? AND mfa_version=? AND status='active')",until,user.securitySessionId,user.id,Date.now(),tech.id,tech.password_hash,tech.mfa_version).run();if(!changed.meta?.changes)throw new HttpError(401,'Account changed. Sign in again.');
  await securityEvent(env,user,request,'reauth.succeeded');return json({ok:true,reauthUntil:until});
 }
 async function status(user,request){
  browserOnly(user);const tech=await first('SELECT * FROM technicians WHERE id=?',user.technicianId);
  const remaining=await first('SELECT COUNT(*) AS n FROM mfa_recovery_codes WHERE technician_id=? AND used_by IS NULL',tech.id);
  return json({enabled:Boolean(tech.totp_enabled),passwordConfigured:Boolean(tech.password_hash),remainingCodes:Number(remaining.n),adminPolicyEnabled:policy||Boolean(request&&ownerMfaRequired(request,user)),required:Boolean(request&&ownerMfaRequired(request,user))||policy&&(Boolean(tech.platform_admin)||tech.role==='administrator')});
 }
 async function setup(request,user){
  browserOnly(user);requireReauth(user);const tech=await first('SELECT * FROM technicians WHERE id=?',user.technicianId);await attempt(request,tech,'setup');
  const secret=base32Encode(crypto.getRandomValues(new Uint8Array(20))),expiresAt=Date.now()+600000;
  await stmt('UPDATE technicians SET totp_pending_encrypted=?,totp_pending_expires_at=? WHERE id=? AND mfa_version=?',await encrypt(secret),expiresAt,tech.id,tech.mfa_version).run();
  return json({secret,expiresAt,otpauthUri:`otpauth://totp/RelayDesk:${encodeURIComponent(tech.email)}?secret=${secret}&issuer=RelayDesk&digits=6&period=30`});
 }
 async function prepareCodes(tech){
  const codes=Array.from({length:10},()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('').toUpperCase());
  return {codes:codes.map(c=>c.match(/.{4}/g).join('-')),hashes:await Promise.all(codes.map(c=>hashToken(tech.id+':'+c)))};
 }
 async function saveCodes(tech,codes,guard,values){return codes.hashes.map(hash=>stmt(`INSERT INTO mfa_recovery_codes(technician_id,code_hash,created_at) SELECT ?,?,? WHERE ${guard}`,tech.id,hash,Date.now(),...values));}
 async function confirm(request,user){
  browserOnly(user);requireReauth(user);const b=await parseBody(request,4096),tech=await first('SELECT * FROM technicians WHERE id=?',user.technicianId);await attempt(request,tech,'confirm');
  if(!tech.totp_pending_encrypted||tech.totp_pending_expires_at<=Date.now())throw new HttpError(400,'Authenticator setup expired. Start setup again.');
  const step=await totpStep(await decrypt(tech.totp_pending_encrypted),b.code);if(step===null)throw new HttpError(400,'Authenticator code is incorrect.');
  const op=randomToken('enroll',16),codes=await prepareCodes(tech),now=Date.now(),guard='EXISTS(SELECT 1 FROM technicians WHERE id=? AND mfa_last_use=?)',v=[tech.id,op];
  const results=await db.batch([
   stmt('UPDATE technicians SET totp_secret_encrypted=totp_pending_encrypted,totp_pending_encrypted=NULL,totp_pending_expires_at=NULL,totp_enabled=1,totp_last_step=?,mfa_last_use=?,mfa_version=mfa_version+1 WHERE id=? AND mfa_version=? AND totp_pending_encrypted=? AND totp_pending_expires_at>? AND EXISTS(SELECT 1 FROM security_sessions WHERE id=? AND user_id=? AND revoked_at IS NULL AND expires_at>?)',step,op,tech.id,tech.mfa_version,tech.totp_pending_encrypted,now,user.securitySessionId,user.id,now),
   stmt(`DELETE FROM mfa_recovery_codes WHERE technician_id=? AND ${guard}`,tech.id,...v),
   ...await saveCodes(tech,codes,guard,v),
   stmt(`UPDATE security_sessions SET revoked_at=? WHERE user_id=? AND id<>? AND ${guard}`,now,tech.user_id,user.securitySessionId,...v),
   stmt(`UPDATE native_launch_sessions SET revoked_at=? WHERE user_id=? AND ${guard}`,now,tech.user_id,...v),
   stmt(`UPDATE security_sessions SET reauth_until=? WHERE id=? AND ${guard}`,now+300000,user.securitySessionId,...v),
  ]);
  if(!results[0].meta?.changes)throw new HttpError(409,'Authenticator setup changed. Start again.');
  await securityEvent(env,user,request,'2fa.enabled');await d.notify?.('mfa-changed',tech.email);
  return json({ok:true,recoveryCodes:codes.codes,message:'Save these recovery codes privately. Each works once. Other sessions were revoked.'});
 }
 async function regenerate(request,user){
  browserOnly(user);requireReauth(user);const tech=await first('SELECT * FROM technicians WHERE id=?',user.technicianId);await attempt(request,tech,'codes');if(!tech.totp_enabled)throw new HttpError(409,'Enable your authenticator first.');
  const codes=await prepareCodes(tech),op=randomToken('codes',16),guard='EXISTS(SELECT 1 FROM technicians WHERE id=? AND mfa_last_use=?)',v=[tech.id,op];
  const results=await db.batch([stmt('UPDATE technicians SET mfa_last_use=? WHERE id=? AND mfa_version=? AND totp_enabled=1 AND EXISTS(SELECT 1 FROM security_sessions WHERE id=? AND user_id=? AND revoked_at IS NULL AND expires_at>?)',op,tech.id,tech.mfa_version,user.securitySessionId,user.id,Date.now()),stmt(`DELETE FROM mfa_recovery_codes WHERE technician_id=? AND ${guard}`,tech.id,...v),...await saveCodes(tech,codes,guard,v)]);
  if(!results[0].meta?.changes)throw new HttpError(409,'Account changed. Try again.');await securityEvent(env,user,request,'mfa.codes_regenerated');await d.notify?.('mfa-changed',tech.email);return json({ok:true,recoveryCodes:codes.codes});
 }
 async function cleanup(){await stmt('DELETE FROM mfa_login_challenges WHERE expires_at<?',Date.now()-86400000).run();await stmt('UPDATE technicians SET totp_pending_encrypted=NULL,totp_pending_expires_at=NULL WHERE totp_pending_expires_at<?',Date.now()).run();}
 return {login,finish,reauth,status,setup,confirm,regenerate,verifyFactor,cleanup};
}

