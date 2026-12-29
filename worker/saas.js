import {featureDefinitions, planFeatures} from './plan-features.js';
// Manual beta subscriptions. Only a platform administrator grants paid-plan
// access; no payment collection or automatic renewals are represented as live.
export function saasService(env, dependencies) {
  const { HttpError, json, parseBody, cleanText, randomToken, hashToken, audit } = dependencies;
  const db = env.DB;
  const first = dependencies.readFirst || ((sql, ...values) => db.prepare(sql).bind(...values).first());
  const all = dependencies.readAll || (async (sql, ...values) => (await db.prepare(sql).bind(...values).all()).results || []);
  const statement = (sql, ...values) => db.prepare(sql).bind(...values);
  function platform(user) {
    if (!user.platformAdmin || user.role !== 'administrator' || user.nativeLaunchId) throw new HttpError(403, 'Only the RelayDesk platform administrator can manage companies and subscriptions.');
  }
  async function license(workspaceId) {
    // Shared only by service instances inside this startup HTTP request.
    const reads = env._startupLicenseReads;
    let pending = reads?.get(workspaceId);
    if (!pending) {
      pending = first('SELECT s.*, w.name AS workspace_name, w.status AS workspace_status, p.name AS plan_name, p.device_limit, p.technician_limit, p.trial_days, p.features_json, p.price_minor, p.currency, p.billing_interval FROM workspace_subscriptions s JOIN workspaces w ON w.id=s.workspace_id JOIN subscription_plans p ON p.id=s.plan_id WHERE s.workspace_id=?', workspaceId);
      reads?.set(workspaceId, pending);
    }
    const row = await pending;
    if (!row) throw new HttpError(403, 'This account has no company workspace. Contact your administrator.');
    return row;
  }
  const entitled = row => row.workspace_status === 'active' && row.status === 'active' && Number(row.expires_at) > Date.now();
  async function requireAccess(workspaceId) {
    const row = await license(workspaceId);
    if (!entitled(row)) throw new HttpError(402, 'This company subscription is inactive or expired. A company administrator can review payment in Billing.');
    return row;
  }
  async function requireFeature(workspaceId, feature) {
    const row = await requireAccess(workspaceId);
    if (!planFeatures(row.features_json)[feature]) throw new HttpError(403, 'Your plan does not include ' + featureDefinitions[feature] + '. Contact your administrator.');
    return row;
  }
  async function usage(workspaceId) {
    const [devices, technicians] = await Promise.all([
      first('SELECT COUNT(*) AS n FROM devices WHERE workspace_id=? AND revoked_at IS NULL', workspaceId),
      first("SELECT COUNT(*) AS n FROM technicians WHERE workspace_id=? AND status='active'", workspaceId),
    ]);
    return { devices: Number(devices.n), technicians: Number(technicians.n) };
  }
  function subscription(row) {
    return { planId: row.plan_id, planName: row.plan_name, status: row.status === 'trialing' ? 'past_due' : Number(row.expires_at) <= Date.now() && row.status === 'active' ? 'expired' : row.plan_id==='trial_7d_v2'&&row.status==='active'?'trialing':row.status,
      storedStatus: row.status, expiresAt: row.status === 'trialing' ? 0 : Number(row.expires_at), revision: Number(row.revision), billingMode: 'manual', active: entitled(row),
      features:planFeatures(row.features_json), priceMinor:row.price_minor ?? null, currency:row.currency, billingInterval:row.billing_interval, limits: { devices: Number(row.device_limit), technicians: Number(row.technician_limit) } };
  }
  async function summary(user) {
    const row = await license(user.workspaceId);
    const [counts, plans, events] = await Promise.all([
      usage(user.workspaceId), all('SELECT id,name,device_limit AS deviceLimit,technician_limit AS technicianLimit,trial_days AS trialDays,features_json,price_minor AS priceMinor,currency,billing_interval AS billingInterval,updated_at AS updatedAt FROM subscription_plans WHERE ' + (user.platformAdmin ? 'public=1' : 'id=?') + ' ORDER BY device_limit', ...(user.platformAdmin ? [] : [row.plan_id])),
      user.role==='administrator' ? all('SELECT action,detail_json,created_at FROM subscription_events WHERE workspace_id=? ORDER BY created_at DESC LIMIT 30',user.workspaceId) : [],
    ]);
    return json({ workspace: { id:user.workspaceId,name:row.workspace_name,status:row.workspace_status }, subscription:subscription(row), usage:counts, plans:plans.map(({features_json,...plan})=>({...plan,features:planFeatures(features_json)})), featureDefinitions,
      platformAdmin: Boolean(user.platformAdmin), events:events.map(e=>({action:e.action,detail:user.platformAdmin ? JSON.parse(e.detail_json) : {planId:JSON.parse(e.detail_json).planId,status:JSON.parse(e.detail_json).status,expiresAt:JSON.parse(e.detail_json).expiresAt},createdAt:Number(e.created_at)})) });
  }
  async function companies(user) {
    platform(user);
    const rows = await all(`SELECT w.id,w.name AS workspace_name,w.status AS workspace_status,s.*,p.name AS plan_name,p.device_limit,p.technician_limit,p.features_json,p.price_minor,p.currency,p.billing_interval,
      (SELECT COUNT(*) FROM devices d WHERE d.workspace_id=w.id AND d.revoked_at IS NULL) AS device_count,
      (SELECT COUNT(*) FROM technicians t WHERE t.workspace_id=w.id AND t.status='active') AS technician_count
      ,EXISTS(SELECT 1 FROM technicians t WHERE t.workspace_id=w.id AND t.role='administrator' AND t.status='active' AND t.password_hash IS NULL) AS needs_setup
      FROM workspaces w JOIN workspace_subscriptions s ON s.workspace_id=w.id JOIN subscription_plans p ON p.id=s.plan_id ORDER BY w.created_at DESC,w.id LIMIT 500`);
    return json({workspaces:rows.map(row=>({id:row.id,name:row.workspace_name,status:row.workspace_status,needsSetup:Boolean(row.needs_setup),subscription:subscription(row),usage:{devices:Number(row.device_count),technicians:Number(row.technician_count)}})),billingMode:'manual'});
  }

  async function createCompany(request,user,ctx) {
    platform(user);
    const body=await parseBody(request,4096),name=cleanText(body.name,120),email=cleanText(body.adminEmail,200).toLowerCase();
    if(!name||!/^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/.test(email))throw new HttpError(400,'Enter a company name and valid administrator email.');
    if(await first('SELECT id FROM technicians WHERE lower(email)=?',email))throw new HttpError(409,'This email already has an account. Use a different administrator email.');
    const plan=await first('SELECT * FROM subscription_plans WHERE id=? AND public=1',cleanText(body.planId||'starter',60));
    if(!plan)throw new HttpError(400,'Choose an available plan.');
    const id=randomToken('company',12),techId=randomToken('tech',16),token=randomToken('setup',32),now=Date.now();
    const emailSetup=body.setupDelivery==='email';
    if(body.setupDelivery&&!['email','manual'].includes(body.setupDelivery))throw new HttpError(400,'Choose email or manual setup.');
    if(emailSetup)await dependencies.mail.reserve(request,email);
    const prepared=emailSetup?await dependencies.prepareSetup({workspaceId:id,technicianId:techId,email,company:name,issuer:user.technicianId,createdAt:now}):null;
    const setupExpiresAt=prepared?.expiresAt||now+86400000;
    await db.batch([
      statement("INSERT INTO workspaces(id,name,status,created_at,updated_at) VALUES(?,?,'active',?,?)",id,name,now,now),
      statement("INSERT INTO workspace_subscriptions(workspace_id,plan_id,status,expires_at,updated_at,updated_by) VALUES(?,?,'active',?,?,'paid_checkout')",id,plan.id,now+60000,now),
      statement("INSERT INTO technicians(id,email,name,role,status,created_at,workspace_id,platform_admin) VALUES(?,?,?,'administrator','active',?,?,0)",techId,email,cleanText(body.adminName||email,100),now,id),
      // Satisfy the first-seat trigger, then lock access within the same transaction.
      statement("UPDATE workspace_subscriptions SET status='past_due',expires_at=0 WHERE workspace_id=?",id),
      statement("INSERT INTO security_settings(id,session_timeout_minutes,sensitive_reauth_minutes,ip_allowlist,updated_at) VALUES(?,30,5,'',?)",id,now),
      statement('INSERT INTO recording_policies(id,enabled,retention_days,require_reason,allow_download,max_duration_minutes,updated_at) VALUES(?,0,7,1,0,30,?)',id,now),
      ...(prepared?[prepared.insert,prepared.statement]:[statement('INSERT INTO password_tokens(token_hash,technician_id,expires_at,created_at) VALUES(?,?,?,?)',await hashToken(token),techId,setupExpiresAt,now)]),
      statement('INSERT INTO subscription_events(id,workspace_id,actor_user_id,action,detail_json,created_at) VALUES(?,?,?,?,?,?)',randomToken('subevt',12),id,user.id,'subscription.awaiting_payment',JSON.stringify({planId:plan.id,expiresAt:0}),now),
    ]);
    await audit('saas.company.created',{workspaceId:id,name,adminEmail:email,planId:plan.id});
    if(prepared){await dependencies.mail.kick(ctx);return json({workspaceId:id,administratorId:techId,setupDelivery:'email',setupExpiresAt,paymentRequired:true},{status:201});}
    return json({workspaceId:id,administratorId:techId,setupUrl:new URL('/password/reset',request.url).href+'#token='+token,setupExpiresAt,paymentRequired:true},{status:201});
  }
  async function updateSubscription(request,user,id) {
    platform(user);
    if(id==='global')throw new HttpError(409,'The owner workspace subscription cannot be changed from subscription management.');
    const body=await parseBody(request,4096),before=await license(id),reason=cleanText(body.reason,300);
    if(reason.length<5)throw new HttpError(400,'Enter a reason or manual billing reference for this change.');
    if(Number(body.revision)!==Number(before.revision))throw new HttpError(409,'This subscription changed. Refresh Billing before saving.');
    const plan=await first('SELECT * FROM subscription_plans WHERE id=? AND public=1',cleanText(body.planId,60));
    if(!plan||!['active','past_due','cancelled'].includes(body.status)||!['active','suspended'].includes(body.workspaceStatus))throw new HttpError(400,'Choose a valid plan, subscription status and company status.');
    const expiry=Number(body.expiresAt),now=Date.now();
    if(!Number.isSafeInteger(expiry)||expiry<0||expiry>now+3660*86400000||(body.workspaceStatus==='active'&&body.status==='active'&&expiry<=now))throw new HttpError(400,'Choose a future subscription end date within ten years.');
    const action=body.operation;
    if(action!==undefined){
      if(!['activate','renew','extend','suspend','resume'].includes(action))throw new HttpError(400,'Choose a valid subscription action.');
      const unchanged=body.planId===before.plan_id&&body.status===before.status;
      if(action==='extend'&&(!unchanged||body.workspaceStatus!==before.workspace_status||expiry<=Number(before.expires_at)))throw new HttpError(400,'An extension must keep the current plan and status and move expiry forward.');
      if(action==='renew'&&(body.status!=='active'||body.workspaceStatus!=='active'||expiry<=Math.max(now,Number(before.expires_at))))throw new HttpError(400,'Renewal must activate access and extend beyond the current expiry or today.');
      if(action==='activate'&&(body.status!=='active'||body.workspaceStatus!=='active'))throw new HttpError(400,'Activation must enable the company and subscription.');
      if(['suspend','resume'].includes(action)&&(!unchanged||expiry!==Number(before.expires_at)||body.workspaceStatus!==(action==='suspend'?'suspended':'active')))throw new HttpError(400,'Suspension and resume must preserve the plan and expiry.');
    }
    const counts=await usage(id);
    if(counts.devices>plan.device_limit||counts.technicians>plan.technician_limit)throw new HttpError(409,'This plan is below current usage. Disable extra devices or accounts before downgrading.');
    const operation=randomToken('subchange',12),detail={operation:body.operation||'manual',before:{planId:before.plan_id,status:before.status,workspaceStatus:before.workspace_status,expiresAt:Number(before.expires_at),revision:Number(before.revision)},planId:plan.id,status:body.status,workspaceStatus:body.workspaceStatus,expiresAt:expiry,reason};
    const result=await db.batch([
      statement('UPDATE workspace_subscriptions SET plan_id=?,status=?,expires_at=?,revision=revision+1,updated_at=?,updated_by=?,change_id=? WHERE workspace_id=? AND revision=?',plan.id,body.status,expiry,now,user.id,operation,id,Number(body.revision)),
      statement('UPDATE workspaces SET status=?,updated_at=? WHERE id=? AND EXISTS(SELECT 1 FROM workspace_subscriptions WHERE workspace_id=? AND change_id=?)',body.workspaceStatus,now,id,id,operation),
      statement("UPDATE install_invites SET status='cancelled' WHERE workspace_id=? AND status='open' AND EXISTS(SELECT 1 FROM workspace_subscriptions WHERE workspace_id=? AND change_id=? AND (status!='active' OR ?='suspended'))",id,id,operation,body.workspaceStatus),
      statement("UPDATE account_email_outbox SET status='cancelled',payload_encrypted=NULL,error_code='SUBSCRIPTION_CHANGED' WHERE status IN ('pending','sending') AND id IN(SELECT outbox_id FROM subscription_reminders WHERE workspace_id=?) AND EXISTS(SELECT 1 FROM workspace_subscriptions WHERE workspace_id=? AND change_id=?)",id,id,operation),
      statement('INSERT INTO subscription_events(id,workspace_id,actor_user_id,action,detail_json,created_at) SELECT ?,?,?,\'subscription.updated\',?,? WHERE EXISTS(SELECT 1 FROM workspace_subscriptions WHERE workspace_id=? AND change_id=?)',randomToken('subevt',12),id,user.id,JSON.stringify(detail),now,id,operation),
    ]);
    if(!result[0].meta?.changes)throw new HttpError(409,'This subscription changed. Refresh Billing before saving.');
    await dependencies.reconcile?.(id);
    await audit('saas.subscription.updated',{workspaceId:id,...detail});
    return json({ok:true,revision:Number(body.revision)+1});
  }
  async function savePlan(request,user,id) {
    platform(user);
    if(id==='internal')throw new HttpError(409,'The owner plan is reserved.');
    const body=await parseBody(request,4096),name=cleanText(body.name,80);
    const existing=await first("SELECT updated_at,trial_days FROM subscription_plans WHERE id=?",id);
    if(body.createOnly===true&&existing)throw new HttpError(409,"This plan ID already exists. Choose another ID or edit the existing plan.");
    if(body.expectedUpdatedAt!==undefined&&(!Number.isSafeInteger(body.expectedUpdatedAt)||Number(existing?.updated_at)!==body.expectedUpdatedAt))throw new HttpError(409,"This plan changed. Close the editor and refresh before editing again.");
    for(const [key,min,max] of [['deviceLimit',1,1000000],['technicianLimit',1,1000000]])if(!Number.isSafeInteger(body[key])||body[key]<min||body[key]>max)throw new HttpError(400,'Enter valid device and account limits.');
    if(!name||!/^[a-z][a-z0-9_-]{1,39}$/.test(id))throw new HttpError(400,'Enter a valid plan name and ID.');
    // The existing D1 schema requires a positive value. It is no longer an
    // editable term or used to grant access to a new company.
    const legacyDays=existing?.trial_days??1;
    const features=body.features===undefined ? planFeatures((await first('SELECT features_json FROM subscription_plans WHERE id=?',id))?.features_json) : body.features;
    if(!features || Array.isArray(features) || typeof features!=='object' || Object.entries(features).some(([key,value])=>!Object.hasOwn(featureDefinitions,key)||typeof value!=='boolean'))throw new HttpError(400,'Choose valid plan feature switches.');
    const enabled=planFeatures(features);
    const price=body.priceMinor===undefined ? null : body.priceMinor;
    const currency=String(body.currency||'INR').toUpperCase(),interval=body.billingInterval||'month';
    if((price!==null && (!Number.isSafeInteger(price)||price<0||price>1000000000)) || !/^[A-Z]{3}$/.test(currency) || !['month','year'].includes(interval))throw new HttpError(400,'Enter a valid price, currency and billing period.');
    const exceeds=await first("SELECT s.workspace_id FROM workspace_subscriptions s WHERE s.plan_id=? AND ((SELECT COUNT(*) FROM devices WHERE workspace_id=s.workspace_id AND revoked_at IS NULL)>? OR (SELECT COUNT(*) FROM technicians WHERE workspace_id=s.workspace_id AND status='active')>?) LIMIT 1",id,body.deviceLimit,body.technicianLimit);
    if(exceeds)throw new HttpError(409,'A subscribed company exceeds these limits. Move it to another plan before reducing them.');
    const saved=await statement('INSERT INTO subscription_plans(id,name,device_limit,technician_limit,trial_days,public,updated_at,features_json,price_minor,currency,billing_interval) VALUES(?,?,?,?,?,1,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,device_limit=excluded.device_limit,technician_limit=excluded.technician_limit,trial_days=excluded.trial_days,updated_at=excluded.updated_at,features_json=excluded.features_json,price_minor=excluded.price_minor,currency=excluded.currency,billing_interval=excluded.billing_interval WHERE ?=0 AND (? IS NULL OR subscription_plans.updated_at=?)',id,name,body.deviceLimit,body.technicianLimit,legacyDays,Math.max(Date.now(),Number(existing?.updated_at||0)+1),JSON.stringify(enabled),price,currency,interval,body.createOnly===true?1:0,body.expectedUpdatedAt??null,body.expectedUpdatedAt??null).run();
    if(!saved.meta?.changes)throw new HttpError(409,'This plan changed. Close the editor and refresh before editing again.');
    for(const row of await all('SELECT workspace_id FROM workspace_subscriptions WHERE plan_id=?',id))await dependencies.reconcile?.(row.workspace_id);
    await audit('saas.plan.updated',{planId:id,name,deviceLimit:body.deviceLimit,technicianLimit:body.technicianLimit,features:enabled,priceMinor:price,currency,billingInterval:interval});
    return json({ok:true});
  }
  async function setupLink(request,user,id) {
    platform(user);
    if(await first('SELECT workspace_id FROM company_setup_invitations WHERE workspace_id=?',id))throw new HttpError(409,'Manage this customer through its administrator setup invitation.');
    const target=await first("SELECT id FROM technicians WHERE workspace_id=? AND role='administrator' AND status='active' AND password_hash IS NULL ORDER BY created_at,id LIMIT 1",id);
    if(!target)throw new HttpError(409,'No administrator is waiting for password setup. Existing passwords are not reset by this action.');
    const token=randomToken('setup',32),now=Date.now(),setupExpiresAt=now+86400000;
    await db.batch([
      statement("UPDATE password_tokens SET used_by='replaced' WHERE technician_id=? AND used_by IS NULL",target.id),
      statement('INSERT INTO password_tokens(token_hash,technician_id,expires_at,created_at) VALUES(?,?,?,?)',await hashToken(token),target.id,setupExpiresAt,now),
    ]);
    await audit('saas.company.setup_link',{workspaceId:id,administratorId:target.id});
    return json({setupUrl:new URL('/password/reset',request.url).href+'#token='+token,setupExpiresAt});
  }
  return {subscription,summary,companies,createCompany,updateSubscription,savePlan,setupLink,requireAccess,requireFeature,license,entitled};
}
