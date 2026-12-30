import {trialPlans} from './online-billing.js';
import {FREE_TRIAL,FREE_TRIAL_FILTER,freeTrialEnabled} from './launch-catalog.js';
import {reminderIsCurrent} from './subscription-reminder-state.js';
const EMAIL=/^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/;
const GENERIC='If this address is eligible, an email will arrive shortly. Check your inbox and spam folder.';
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function accountEmailConfig(env){
  try{
    const origin=new URL(env.PUBLIC_APP_URL),from=String(env.RESEND_FROM||'').trim(),address=from.match(/<([^<>]+)>$/)?.[1]||from;
    if(origin.protocol!=='https:'||origin.username||origin.password||origin.pathname!=='/'||origin.search||origin.hash||!EMAIL.test(address)||/[\r\n]/.test(from)||from.length>200||!env.RESEND_API_KEY||!env.RELAYDESK_SECURITY_KEY)return null;
    const key=String(env.RELAYDESK_SECURITY_KEY).replace(/-/g,'+').replace(/_/g,'/');if(atob(key).length!==32)return null;
    const replyTo=env.RESEND_REPLY_TO;if(replyTo&&!EMAIL.test(replyTo))return null;
    return {origin:origin.origin,from,...(replyTo?{reply_to:replyTo}:{})};
  }catch{return null}
}
// One predicate is shared by offers, requests and atomic account creation.
const SIGNUP_PLAN = "public=1 AND id<>'internal' AND typeof(device_limit)='integer' AND device_limit BETWEEN 1 AND 1000000 AND typeof(technician_limit)='integer' AND technician_limit BETWEEN 1 AND 1000000";
export async function trialSignupReadiness(env) {
  const requested=env.PUBLIC_SIGNUP_ENABLED==='true',emailConfigured=Boolean(accountEmailConfig(env));
  if(freeTrialEnabled(env)){
    let plan=null;try{plan=await env.DB.prepare('SELECT id,name FROM subscription_plans WHERE '+FREE_TRIAL_FILTER).first()}catch{}
    const offer=plan?{planId:FREE_TRIAL,planName:plan.name,freeTrial:true,paymentRequired:false,devices:5,technicians:1,trialDays:7}:null;
    const ready=emailConfigured&&Boolean(offer);
    return {requested,emailConfigured,plan:offer,ready,enabled:requested&&ready};
  }
  if(env.RAZORPAY_CHECKOUT_ENABLED==='true'){
    const plans=await trialPlans(env);
    const offer=plans.length?{autoPay:true,plans,planIds:plans.map(p=>p.planId),planName:'Paid subscriptions',paymentRequired:true}:null;
    const ready=emailConfigured&&Boolean(offer);
    return {requested,emailConfigured,plan:offer,ready,enabled:requested&&ready};
  }
  let plan=null;
  try{plan=await env.DB.prepare('SELECT id,name,device_limit,technician_limit FROM subscription_plans WHERE id=? AND '+SIGNUP_PLAN).bind(env.PUBLIC_SIGNUP_PLAN_ID||'starter').first();}catch{}
  const offer=plan?{planId:plan.id,planName:plan.name,paymentRequired:true,devices:plan.device_limit,technicians:plan.technician_limit}:null;
  return {requested,emailConfigured,plan:offer,ready:emailConfigured&&Boolean(offer),enabled:requested&&emailConfigured&&Boolean(offer)};
}
// The browser may suggest a catalog plan. Only this server offer authorizes a price.
export async function publicTrialOffer(env) {
  const readiness=await trialSignupReadiness(env);
  if(!readiness.enabled)return null;
  // Marketing consumes only actual verified checkout options, not a flag alone.
  if(readiness.plan?.freeTrial&&env.RELAYDESK_LINKED_OFFERS_ENABLED==='true'){
    const plans=await trialPlans(env).catch(()=>[]);
    return {...readiness.plan,linkedPlanIds:plans.filter(p=>p.introCycles).map(p=>p.planId)};
  }
  return readiness.plan;
}
// Workers supports manual redirects. Never forward the API key to a redirect target.
export function requestAccountEmail(env,payload,id){
  return fetch('https://api.resend.com/emails',{method:'POST',headers:{authorization:'Bearer '+env.RESEND_API_KEY,'content-type':'application/json','Idempotency-Key':id},body:JSON.stringify(payload),signal:AbortSignal.timeout(8000),redirect:'manual'});
}
export function accountEmailService(env,dep){
  const {HttpError,json,parseBody,cleanText,randomToken,hashToken,encrypt,decrypt,validPassword,hashPassword,requestIp}=dep;
  const db=env.DB,stmt=(sql,...values)=>db.prepare(sql).bind(...values),first=(sql,...values)=>stmt(sql,...values).first();
  const cfg=accountEmailConfig(env),signupEnabled=env.PUBLIC_SIGNUP_ENABLED==='true'&&Boolean(cfg);
  const response=()=>json({ok:true,message:GENERIC},{status:202});
  function requireMail(){if(!cfg)throw new HttpError(503,'Account email is not configured. Contact your Nexas Remote administrator.');}
  async function reserve(request,email){
    const now=Date.now(),emailHash=await hashToken(email),ipHash=await hashToken(requestIp(request));
    const result=await stmt(`INSERT INTO account_email_attempts(id,email_hash,ip_hash,created_at) SELECT ?,?,?,?
      WHERE (SELECT COUNT(*) FROM account_email_attempts WHERE email_hash=? AND created_at>?)<3
      AND (SELECT COUNT(*) FROM account_email_attempts WHERE ip_hash=? AND created_at>?)<10
      AND (SELECT COUNT(*) FROM account_email_attempts WHERE created_at>?)<200`,randomToken('mailrate',12),emailHash,ipHash,now,emailHash,now-900000,ipHash,now-900000,now-3600000).run();
    if(!result.meta?.changes)throw new HttpError(429,'Too many account email requests. Try again later.');
  }
  function address(body){const email=cleanText(body.email,200).trim().toLowerCase();if(!EMAIL.test(email))throw new HttpError(400,'Enter a valid email address.');return email}
  async function prepare({kind,to,link,code,expiresAt,tokenHash=null,tokenKind=null,company='',role='',subscriptionStatus='',subscriptionExpiresAt=null,reminderStage=null,automatic=false,enquiry=null,when=null,freeTrial=false}){
    requireMail();const id=randomToken('mail',16),subject=kind==='product-enquiry'?'New Nexas Remote enquiry · '+enquiry.topic:kind==='subscription-reminder'?'Your Nexas Remote subscription'+(reminderStage===0?' has expired':' expires soon'):kind==='company-setup'?'Set up your Nexas Remote company':kind==='invite'?'You are invited to Nexas Remote':kind==='verify'?'Verify your Nexas Remote email':kind==='reset'?'Reset your Nexas Remote password':kind==='welcome'?'Welcome to Nexas Remote':kind==='mfa-changed'?'Your Nexas Remote MFA settings changed':'Your Nexas Remote password changed';
    const lead=kind==='product-enquiry'?enquiry.brief:kind==='subscription-reminder'&&automatic?`${company}: your current access period ends at ${new Date(subscriptionExpiresAt).toISOString()}. Review your scheduled payments and cancellation options in Company & billing. Continued access depends on successful payment.`:kind==='subscription-reminder'?`${company}: your subscription ${reminderStage===0?'expired':'expires'} on ${new Date(subscriptionExpiresAt).toISOString()} (UTC). ${reminderStage===0?'Remote access is paused.':'Remote access pauses at expiry.'} Sign in to review your plan and contact your provider to arrange renewal. No automatic payment is collected.`:kind==='company-setup'?`Your company ${company} is ready for administrator password setup. Use this one-use link with the receiving email address. If you did not expect it, ignore this email.`:kind==='invite'?`You are invited to join ${company} as a ${role}. Use this one-use link to choose your password. If you did not expect this invitation, ignore it.`:kind==='verify'?`A request was made to create a Nexas Remote account for ${company}. Verify your email and choose a password to continue.`:kind==='reset'?'Use this one-use link to reset your password. Your authenticator code is still required if two-factor authentication is enabled.':kind==='welcome'?(freeTrial?'Your seven-day free trial is active. Sign in to enroll up to five devices. No automatic payment has been authorized.':'Your email is verified. Sign in and open Company & billing to arrange payment. Device access starts after payment is confirmed.'):kind==='mfa-changed'?'Your Nexas Remote authenticator or recovery codes were changed. If you did not do this, contact your administrator immediately.':'Your Nexas Remote password was changed. If you did not make this change, contact your administrator immediately.';
    const text=lead+(link?'\n\n'+link:'')+(tokenHash?'\n\nThis link expires shortly and can be used once. If you did not request it, ignore this email.':'');
    const payload={from:cfg.from,to:[to],subject,text,html:'<div style="font:16px/1.6 system-ui;color:#172033;max-width:560px;margin:auto;padding:28px"><h1 style="font-size:24px">'+subject+'</h1><p>'+escape(lead)+'</p>'+(link?'<p><a href="'+escape(link)+'">'+(kind==='company-setup'?'Set up company administrator':kind==='invite'?'Accept company invitation':kind==='verify'?'Verify email and create account':kind==='reset'?'Reset password':'Sign in to Nexas Remote')+'</a></p>':'')+(tokenHash?'<p>This link expires shortly and can be used once. If you did not request it, ignore this email.</p>':'')+'</div>',...(cfg.reply_to?{reply_to:cfg.reply_to}:{})};
    if(code){
      payload.text='Your Nexas Remote verification code is '+code+'. It expires in 10 minutes. Do not share it. If you did not request this, ignore this email.';
      payload.html='<h2>Verify your Nexas Remote email</h2><p>'+payload.text+'</p>';
    }
    if(kind==='product-enquiry'){if(!enquiry||!EMAIL.test(enquiry.email)||/[\r\n]/.test(enquiry.email))throw new HttpError(400,'Invalid enquiry reply address.');payload.reply_to=enquiry.email;payload.html=payload.html.replace('<p>','<p style="white-space:pre-wrap">');}
    return {id,statement:stmt('INSERT INTO account_email_outbox(id,kind,recipient,payload_encrypted,token_hash,token_kind,created_at,expires_at,next_attempt_at) SELECT ?,?,?,?,?,?,?,?,?'+(when?' WHERE '+when.sql:''),id,kind,to,await encrypt(JSON.stringify(payload)),tokenHash,tokenKind,Date.now(),expiresAt,Date.now(),...(when?.values||[]))};
  }
  async function drain(limit=3){
    if(!cfg)return;
    const now=Date.now();
    await stmt("UPDATE account_email_outbox SET status='cancelled',payload_encrypted=NULL,error_code='EXPIRED' WHERE status IN ('pending','sending') AND expires_at<=?",now).run();
    const rows=(await stmt("SELECT * FROM account_email_outbox WHERE attempts<5 AND expires_at>? AND next_attempt_at<=? AND (status='pending' OR (status='sending' AND lease_until<?)) ORDER BY created_at,id LIMIT ?",now,now,now,Math.min(3,Math.max(1,limit))).all()).results||[];
    for(const row of rows){
      const lease=Date.now()+60000;
      const claim=await stmt("UPDATE account_email_outbox SET status='sending',attempts=attempts+1,lease_until=? WHERE id=? AND attempts=? AND (status='pending' OR (status='sending' AND lease_until<?))",lease,row.id,row.attempts,Date.now()).run();if(!claim.meta?.changes)continue;
      if(row.kind==='subscription-reminder'&&!await reminderIsCurrent(db,row)){await stmt("UPDATE account_email_outbox SET status='cancelled',payload_encrypted=NULL,error_code='REMINDER_OBSOLETE' WHERE id=? AND lease_until=?",row.id,lease).run();continue;}
      if(row.token_hash){
        const table=row.token_kind==='signup'?'account_signup_requests':'password_tokens';
        const active=row.token_kind==='company-setup'?await first(`SELECT s.token_hash FROM company_setup_invitations s JOIN technicians t ON t.id=s.technician_id JOIN workspaces w ON w.id=s.workspace_id JOIN workspace_subscriptions l ON l.workspace_id=w.id JOIN technicians issuer ON issuer.id=s.issued_by WHERE s.token_hash=? AND s.status='pending' AND s.expires_at>? AND t.workspace_id=s.workspace_id AND t.status='active' AND t.role='administrator' AND t.platform_admin=0 AND t.password_hash IS NULL AND t.totp_enabled=0 AND lower(t.email)=s.email AND issuer.status='active' AND issuer.role='administrator' AND issuer.platform_admin=1 AND w.status='active' AND ((l.status IN ('active','trialing') AND l.expires_at>?) OR (l.status='past_due' AND l.updated_by='paid_checkout' AND l.expires_at=0))`,row.token_hash,Date.now(),Date.now()):row.token_kind==='invite'?await first(`SELECT i.token_hash FROM team_invitations i JOIN technicians t ON t.id=i.created_by AND t.workspace_id=i.workspace_id JOIN workspaces w ON w.id=i.workspace_id JOIN workspace_subscriptions s ON s.workspace_id=w.id WHERE i.token_hash=? AND i.status='pending' AND i.expires_at>? AND t.status='active' AND t.role='administrator' AND w.status='active' AND s.status='active' AND s.expires_at>?`,row.token_hash,Date.now(),Date.now()):await first(`SELECT token_hash FROM ${table} WHERE token_hash=? AND used_by IS NULL AND expires_at>?`,row.token_hash,Date.now());
        if(!active){await stmt("UPDATE account_email_outbox SET status='cancelled',payload_encrypted=NULL,error_code='TOKEN_INACTIVE' WHERE id=? AND lease_until=?",row.id,lease).run();continue;}
      }
      let retry=true,code='NETWORK',providerId;
      let phase='PAYLOAD_DECRYPTION';
      try{
        const payload=JSON.parse(await decrypt(row.payload_encrypted));
        phase='NETWORK_FAILURE';
        const result=await requestAccountEmail(env,payload,row.id);
        const body=await result.json().catch(()=>({}));
        if(result.ok&&typeof body.id==='string'&&body.id.length<=100)providerId=body.id;
        else{code='HTTP_'+result.status;retry=result.status===429||result.status>=500;}
      }catch{code=phase;retry=phase!=='PAYLOAD_DECRYPTION';}
      if(providerId)await stmt("UPDATE account_email_outbox SET status='sent',provider_id=?,payload_encrypted=NULL,error_code=NULL,lease_until=0 WHERE id=? AND lease_until=?",providerId,row.id,lease).run();
      else{
        const failed=!retry||row.attempts+1>=5,next=Date.now()+Math.min(300000,30000*2**row.attempts);
        await stmt('UPDATE account_email_outbox SET status=?,next_attempt_at=?,lease_until=0,error_code=?,payload_encrypted=CASE WHEN ? THEN NULL ELSE payload_encrypted END WHERE id=? AND lease_until=?',failed?'failed':'pending',next,code,failed?1:0,row.id,lease).run();
      }
    }
  }
  async function kick(ctx){const work=drain().catch(()=>console.warn('Account email queue processing failed'));if(ctx?.waitUntil)ctx.waitUntil(work);else await work;}
  const eligiblePilot=async email=>!env._pilot || (env.RAZORPAY_MODE==='test' ? email==='test-pilot@example.test' : await hashToken(email)==='6b27ac470f24ce035c8a8eccbe2af320e0561e5f4c805a63578d35a6c7ea21b6');
  async function signup(request,ctx){
    if(!signupEnabled)throw new HttpError(503,'Self-service signup is not enabled. Contact Nexas Remote to request a workspace.');
    const body=await parseBody(request,4096);
    if(!body||typeof body!=='object'||Array.isArray(body))throw new HttpError(400,'Enter your company details.');
    if(body.website)return response();
    if(env.RAZORPAY_CHECKOUT_ENABLED==='true'&&!freeTrialEnabled(env)){
      const email=address(body);
      if(!(await trialPlans(env)).length)throw new HttpError(503,'Online plans are unavailable. Contact support.');
      await reserve(request,email);
      const challenge=randomToken('otp',24),now=Date.now(),expiry=now+600000;
      const sent=()=>json({ok:true,challenge,message:GENERIC},{status:202});
      if(!await eligiblePilot(email))return sent();
      if(await first("SELECT id FROM technicians WHERE lower(email)=?",email))return sent();
      const code=String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,'0');
      const digest=await hashToken('signup:'+challenge+':'+code);
      const mail=await prepare({kind:'verify',to:email,code,expiresAt:expiry,tokenHash:digest,tokenKind:'signup'});
      await db.batch([
        stmt("UPDATE account_signup_requests SET used_by='superseded' WHERE email=? AND used_by IS NULL",email),
        stmt("INSERT INTO account_signup_requests(token_hash,email,name,company_name,plan_id,created_at,expires_at,phase) VALUES(?,?,'','','',?,?,'otp')",digest,email,now,expiry),mail.statement]);
      await kick(ctx);return sent();
    }
    const email=address(body),name=cleanText(body.name,100).trim(),company=cleanText(body.company,120).trim();
    if(!name||!company)throw new HttpError(400,'Enter your name and company name.');await reserve(request,email);
    if(await first('SELECT id FROM technicians WHERE lower(email)=?',email))return response();
    const plan=freeTrialEnabled(env)?await first('SELECT * FROM subscription_plans WHERE '+FREE_TRIAL_FILTER):await first('SELECT * FROM subscription_plans WHERE id=? AND '+SIGNUP_PLAN,env.PUBLIC_SIGNUP_PLAN_ID||'starter');if(!plan)throw new HttpError(503,'Signup is temporarily unavailable.');
    if(await first('SELECT token_hash FROM account_signup_requests WHERE email=? AND created_at>? AND used_by IS NULL',email,Date.now()-60000))return response();
    const token=randomToken('verify',32),tokenHash=await hashToken(token),now=Date.now(),expiry=now+1800000;
    const mail=await prepare({kind:'verify',to:email,link:cfg.origin+'/signup/verify#token='+encodeURIComponent(token),expiresAt:expiry,tokenHash,tokenKind:'signup',company});
    await db.batch([stmt('INSERT INTO account_signup_requests(token_hash,email,name,company_name,plan_id,created_at,expires_at) VALUES(?,?,?,?,?,?,?)',tokenHash,email,name,company,plan.id,now,expiry),mail.statement]);
    await kick(ctx);return response();
  }
  async function verifyCode(request){
    if(!signupEnabled||freeTrialEnabled(env)||env.RAZORPAY_CHECKOUT_ENABLED!=='true')throw new HttpError(403,'Subscription signup is closed.');
    const {challenge,code}=(await parseBody(request,4096))||{};
    const invalid=()=>new HttpError(400,'Incorrect or expired code. Request a new code if needed.');
    if(typeof code!=="string"||typeof challenge!=="string"||!/^otp_[a-f0-9]{48}$/.test(challenge)||!/^\d{6}$/.test(code))throw invalid();
    await dep.passwordAttempt(request,env,'otp:'+await hashToken(challenge),'verify');
    const token=randomToken('plans',32),digest=await hashToken('signup:'+challenge+':'+code);
    const plans=await trialPlans(env);
    if(!plans.length)throw new HttpError(503,'No plans are available.');
    if(env._pilot){
      const pending=await first("SELECT email FROM account_signup_requests WHERE token_hash=? AND phase='otp' AND used_by IS NULL",digest);
      if(!pending||!await eligiblePilot(pending.email))throw invalid();
    }
    const result=await stmt("UPDATE account_signup_requests SET phase='verified',token_hash=?,expires_at=? WHERE token_hash=? AND phase='otp' AND used_by IS NULL AND expires_at>?",await hashToken(token),Date.now()+600000,digest,Date.now()).run();
    if(!result.meta?.changes)throw invalid();
    return json({token,plans});
  }
  async function verify(request,ctx){
    const body=await parseBody(request,4096);await dep.passwordAttempt(request,env,'verify:'+await hashToken(String(body.token||'').slice(0,100)),'verify');
    if(env.PUBLIC_SIGNUP_ENABLED!=='true')throw new HttpError(503,'Self-service signup is not enabled.');
    if(!validPassword(body.password))throw new HttpError(400,'Use at least 15 characters and no more than 72 UTF-8 bytes.');
    const tokenHash=await hashToken(String(body.token||'').slice(0,200)),row=await first('SELECT * FROM account_signup_requests WHERE token_hash=? AND used_by IS NULL AND expires_at>?',tokenHash,Date.now());
    const invalid=()=>new HttpError(400,'This verification link is invalid, expired or already used. Request a new signup email.');
    const freeTrial=freeTrialEnabled(env)&&row?.plan_id===FREE_TRIAL&&row?.phase==='link';
    const recurring=!freeTrial&&env.RAZORPAY_CHECKOUT_ENABLED==='true';
    if(!row||row.phase!==(recurring?'verified':'link'))throw invalid();
    if(!await eligiblePilot(row.email))throw invalid();
    if(recurring){
      const plan=(await trialPlans(env)).find(p=>p.planId===body.planId);
      if(!plan||body.autoPay!==true||plan.amountMinor!==body.amountMinor||plan.interval!==body.interval||plan.cycles!==body.cycles||
        body.trialEnd!==undefined||body.payNow!==true)
        throw new HttpError(409,'Review the price and confirm the first payment is due now.');
      row.company_name=cleanText(body.company,120).trim();row.name=cleanText(body.name,100).trim();row.plan_id=plan.planId;
      if(!row.name||!row.company_name)throw new HttpError(400,'Enter your name and company.');
    }else if(!freeTrial&&row.plan_id!==(env.PUBLIC_SIGNUP_PLAN_ID||'starter'))throw invalid();
    const id=randomToken('company',12),techId=randomToken('tech',16),userId=randomToken('local',16),operation=randomToken('verified',12),hash=await hashPassword(body.password),now=Date.now();
    const guard='EXISTS(SELECT 1 FROM account_signup_requests WHERE token_hash=? AND used_by=?)';
    const statements=[
      recurring?stmt(`UPDATE account_signup_requests SET used_by=?,plan_id=? WHERE token_hash=? AND phase='verified' AND used_by IS NULL AND expires_at>?
        AND NOT EXISTS(SELECT 1 FROM technicians WHERE lower(email)=account_signup_requests.email)
        AND EXISTS(SELECT 1 FROM subscription_plans WHERE id=? AND public=${env._pilot?0:1} AND currency='INR' AND price_minor=? AND billing_interval=?)`,
        operation,row.plan_id,tokenHash,now,row.plan_id,body.amountMinor,body.interval):
      stmt(`UPDATE account_signup_requests SET used_by=? WHERE token_hash=? AND used_by IS NULL AND expires_at>? AND NOT EXISTS(SELECT 1 FROM technicians WHERE lower(email)=account_signup_requests.email) AND EXISTS(SELECT 1 FROM subscription_plans WHERE id=account_signup_requests.plan_id AND ${freeTrial?FREE_TRIAL_FILTER:SIGNUP_PLAN})`,operation,tokenHash,now),
      stmt(`INSERT INTO workspaces(id,name,status,created_at,updated_at) SELECT ?,?,'active',?,? WHERE ${guard}`,id,row.company_name,now,now,tokenHash,operation),
      stmt(`INSERT INTO workspace_subscriptions(workspace_id,plan_id,status,expires_at,updated_at,updated_by)
        SELECT ?,?,'active',?,?,? WHERE ${guard}`,id,row.plan_id,now+(freeTrial?7*86400000:60000),now,freeTrial?'free_trial':'paid_checkout',tokenHash,operation),
      stmt(`INSERT INTO technicians(id,user_id,email,name,role,status,created_at,workspace_id,platform_admin,password_hash,password_updated_at,email_verified_at) SELECT ?,?,?,?,'administrator','active',?,?,0,?,?,? WHERE ${guard}`,techId,userId,row.email,row.name,now,id,hash,now,now,tokenHash,operation),
      // The seat trigger requires an active term to insert the first administrator.
      // Lock the pending workspace before the atomic D1 batch commits.
      stmt(`UPDATE workspace_subscriptions SET status='past_due',expires_at=0 WHERE workspace_id=? AND updated_by='paid_checkout' AND ${guard}`,id,tokenHash,operation),
      stmt(`INSERT INTO security_settings(id,session_timeout_minutes,sensitive_reauth_minutes,ip_allowlist,updated_at) SELECT ?,30,5,'',? WHERE ${guard}`,id,now,tokenHash,operation),
      stmt(`INSERT INTO recording_policies(id,enabled,retention_days,require_reason,allow_download,max_duration_minutes,updated_at) SELECT ?,0,7,1,0,30,? WHERE ${guard}`,id,now,tokenHash,operation),
      ...(body.expiryReminders===true ? [stmt(`INSERT INTO subscription_reminder_policies(workspace_id,enabled,recipient_id,updated_at,updated_by,change_id)
        SELECT ?,1,?,?,?,? WHERE ${guard}`,id,techId,now,userId,operation,tokenHash,operation)] : []),
      stmt(`INSERT INTO subscription_events(id,workspace_id,actor_user_id,action,detail_json,created_at) SELECT ?,?,?,'subscription.email_verified',?,? WHERE ${guard}`,randomToken('subevt',12),id,userId,JSON.stringify({planId:row.plan_id,...(recurring?{autoPay:true,amountMinor:body.amountMinor,interval:body.interval,cycles:body.cycles,payNow:true}:{}),expiryReminders:body.expiryReminders===true}),now,tokenHash,operation),
    ];
    let result;try{result=await db.batch(statements)}catch(error){if(String(error.message).includes('UNIQUE'))throw invalid();throw error}
    if(!result[0].meta?.changes)throw invalid();
    await stmt("UPDATE account_signup_requests SET used_by='account-created' WHERE email=? AND used_by IS NULL",row.email).run();
    if(recurring){
      try{return await dep.startCheckout(id,body,request)}
      catch(error){throw new HttpError(error.status||502,'Account created. Sign in and open Company & billing to continue. '+(error instanceof HttpError?error.message:''))}
    }
    await notify('welcome',row.email,ctx,freeTrial);return json({ok:true,message:freeTrial?'Email verified. Your seven-day free trial is active. Sign in to enroll up to five devices.':'Email verified. Sign in and open Company & billing to arrange payment.'});
  }
  async function forgot(request,ctx){
    requireMail();const body=await parseBody(request,4096),email=address(body);await reserve(request,email);
    const target=await first("SELECT * FROM technicians WHERE lower(email)=? AND status='active' AND password_hash IS NOT NULL",email);
    if(!target)return response();
    if(await first('SELECT token_hash FROM password_tokens WHERE technician_id=? AND created_at>? AND used_by IS NULL',target.id,Date.now()-60000))return response();
    const token=randomToken('recover',32),tokenHash=await hashToken(token),now=Date.now(),expiry=now+900000;
    const mail=await prepare({kind:'reset',to:email,link:cfg.origin+'/password/reset#token='+encodeURIComponent(token),expiresAt:expiry,tokenHash,tokenKind:'password'});
    await db.batch([stmt('INSERT INTO password_tokens(token_hash,technician_id,expires_at,created_at) VALUES(?,?,?,?)',tokenHash,target.id,expiry,now),mail.statement]);await kick(ctx);return response();
  }
  async function notify(kind,email,ctx,freeTrial=false){
    if(!cfg)return;try{const mail=await prepare({kind,to:email,freeTrial,link:kind==='welcome'?cfg.origin+'/login':null,expiresAt:Date.now()+3600000});await mail.statement.run();await kick(ctx)}catch{console.warn('Account notification could not be queued');}
  }
  async function status(){const trialSignup=await trialSignupReadiness(env);const rows=(await stmt('SELECT status,COUNT(*) AS count FROM account_email_outbox GROUP BY status').all()).results||[];return {provider:'resend',configured:Boolean(cfg),signupEnabled:trialSignup.enabled,trialSignup,signupPlanId:env.PUBLIC_SIGNUP_PLAN_ID||'starter',queue:Object.fromEntries(rows.map(row=>[row.status,Number(row.count)])),sentMeaning:'Accepted by email provider; inbox delivery is not confirmed.'};}
  async function cleanup(){
    if(!db)return;const now=Date.now();await stmt("UPDATE account_email_outbox SET status='cancelled',payload_encrypted=NULL,error_code='EXPIRED' WHERE status IN ('pending','sending') AND expires_at<=?",now).run();await stmt('DELETE FROM account_email_attempts WHERE created_at<?',now-86400000).run();await stmt('DELETE FROM account_signup_requests WHERE expires_at<?',now-86400000).run();await stmt('DELETE FROM account_email_outbox WHERE expires_at<?',now-30*86400000).run();await stmt('DELETE FROM account_email_delivery_events WHERE received_at<?',now-37*86400000).run();
  }
  return {prepare,reserve,options:()=>({emailRecoveryAvailable:Boolean(cfg),signupAvailable:signupEnabled}),signup,verifyCode,verify,forgot,notify,kick,drain,status,cleanup};
}
