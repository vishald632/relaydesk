import assert from 'node:assert/strict';
import {createHmac,createHash} from 'node:crypto';
import {sqlite,env,request,owner,a,alphaDevice} from './test-saas.mjs';
const password='Beta-test-password-2026!',realNow=Date.now;let now=realNow();Date.now=()=>now;
const hash=v=>createHash('sha256').update(v).digest('hex');
const clearLimits=()=>sqlite.prepare("DELETE FROM security_events WHERE event_type='password.attempt'").run();
const call=(path,body,cookie=owner,headers={})=>request(path,{method:body===undefined?'GET':'POST',cookie,body,headers:{'cf-connecting-ip':'203.0.113.40',...headers}});
async function ok(path,body,cookie=owner,status=200){const r=await call(path,body,cookie);assert.equal(r.status,status,`${path}: ${await r.clone().text()}`);return r.json();}
function cookies(r,name){return r.headers.getSetCookie().find(c=>c.startsWith(name+'='))?.split(';')[0]||'';}
function code(secret,advance=true){if(advance)now+=31000;let bits=0,value=0,bytes=[];for(const c of secret){value=(value<<5)|'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c);bits+=5;if(bits>=8){bytes.push((value>>>(bits-8))&255);bits-=8;}}const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(now/30000)));const digest=createHmac('sha1',Buffer.from(bytes)).update(counter).digest(),offset=digest[19]&15,n=((digest[offset]&127)<<24)|(digest[offset+1]<<16)|(digest[offset+2]<<8)|digest[offset+3];return String(n%1000000).padStart(6,'0');}
async function challenge(){const r=await call('/api/auth/login',{email:'owner@example.test',password},'');assert.equal(r.status,202,await r.clone().text());const b=await r.json();assert.equal(b.mfaRequired,true);assert.ok(!cookies(r,'rd_session')||cookies(r,'rd_session')==='rd_session=');return {...b,cookie:cookies(r,'rd_mfa')};}
async function finish(c,value,status=200){const r=await call('/api/auth/mfa/verify',{challenge:c.challenge,code:value},c.cookie);assert.equal(r.status,status,await r.clone().text());return r;}
try{
 clearLimits();assert.equal((await call('/api/admin/security/mfa',undefined,'')).status,401);
 const original=sqlite.prepare("SELECT * FROM technicians WHERE email='owner@example.test'").get();
 assert.equal((await ok('/api/admin/security/mfa')).enabled,false);
 const otherLogin=await call('/api/auth/login',{email:'owner@example.test',password},'');const otherCookie=cookies(otherLogin,'rd_session');assert.ok(otherCookie);
 sqlite.prepare('UPDATE security_sessions SET reauth_until=0 WHERE user_id=?').run(original.user_id);
 assert.equal((await call('/api/admin/security/totp/setup',{})).status,428);
 assert.equal((await call('/api/admin/security/reauth',{})).status,403,'A blank request cannot renew privileged access');
 assert.equal((await call('/api/admin/overview')).status,200,'Stale step-up cannot interrupt normal viewing');
 const changedPlan=await request('/api/admin/saas/plans/mini',{method:'PUT',cookie:owner,body:{name:'unconfirmed change'}});assert.equal(changedPlan.status,428);assert.notEqual(sqlite.prepare("SELECT name FROM subscription_plans WHERE id='mini'").get().name,'unconfirmed change');
 await ok('/api/admin/security/reauth',{password});
 const setup=await ok('/api/admin/security/totp/setup',{});assert.ok(setup.secret);assert.equal((await ok('/api/admin/security/mfa')).enabled,false);
 assert.equal((await call('/api/admin/security/totp/confirm',{code:'bad'})).status,400);
 const enrolled=await ok('/api/admin/security/totp/confirm',{code:code(setup.secret)});assert.equal(enrolled.recoveryCodes.length,10);assert.equal(new Set(enrolled.recoveryCodes).size,10);
 const stored=sqlite.prepare('SELECT * FROM technicians WHERE id=?').get(original.id);assert.equal(stored.totp_enabled,1);assert.equal(stored.totp_pending_encrypted,null);assert.ok(!stored.totp_secret_encrypted.includes(setup.secret));
 assert.equal((await call('/api/admin/overview',undefined,otherCookie)).status,401,'Enrollment must revoke other sessions');
 assert.equal((await call('/api/admin/security/totp/confirm',{code:code(setup.secret)})).status,400,'Confirmed setup cannot be replayed');
 assert.equal((await ok('/api/admin/security/mfa')).remainingCodes,10);
 assert.ok(!JSON.stringify(sqlite.prepare('SELECT * FROM mfa_recovery_codes').all()).includes(enrolled.recoveryCodes[0]));
 clearLimits();
 const c=await challenge();assert.equal((await call('/api/admin/overview',undefined,c.cookie)).status,401,'A challenge is not an authenticated session');
 assert.equal((await call('/api/auth/mfa/verify',{challenge:c.challenge,code:code(setup.secret)},'')).status,401,'Challenge requires the browser cookie');
 assert.equal((await call('/api/auth/mfa/verify',{challenge:c.challenge,code:code(setup.secret)},c.cookie,{'cf-connecting-ip':'203.0.113.99'})).status,401,'Challenge requires its original IP');
 await finish(c,'wrong',401);const otp=code(setup.secret);const verified=await finish(c,otp);const verifiedCookie=cookies(verified,'rd_session');assert.equal((await call('/api/admin/overview',undefined,verifiedCookie)).status,200);
 await finish(c,code(setup.secret),401);
 const replay=await challenge();await finish(replay,otp,401);await finish(replay,code(setup.secret));
 const recover=await challenge(),backup=enrolled.recoveryCodes[0];const parallel=await Promise.all([call('/api/auth/mfa/verify',{challenge:recover.challenge,code:backup},recover.cookie),call('/api/auth/mfa/verify',{challenge:recover.challenge,code:backup},recover.cookie)]);assert.deepEqual(parallel.map(r=>r.status).sort(),[200,401],'One challenge/recovery code cannot issue two sessions');
 const recoverySession=cookies(parallel.find(r=>r.status===200),'rd_session');
 const alreadyUsed=await challenge();await finish(alreadyUsed,backup,401);
 clearLimits();
 const expired=await challenge();sqlite.prepare('UPDATE mfa_login_challenges SET expires_at=0 WHERE token_hash=?').run(hash(expired.challenge));await finish(expired,code(setup.secret),401);
 const changed=await challenge();sqlite.prepare('UPDATE technicians SET mfa_version=mfa_version+1 WHERE id=?').run(original.id);await finish(changed,code(setup.secret),401);sqlite.prepare('UPDATE technicians SET mfa_version=mfa_version-1 WHERE id=?').run(original.id);
 const changedPassword=await challenge();sqlite.prepare("UPDATE technicians SET password_hash='changed' WHERE id=?").run(original.id);await finish(changedPassword,code(setup.secret),401);sqlite.prepare('UPDATE technicians SET password_hash=? WHERE id=?').run(original.password_hash,original.id);
 // Replacing an authenticator stages a secret without disabling the existing factor.
 const staged=await ok('/api/admin/security/totp/setup',{},recoverySession);assert.notEqual(staged.secret,setup.secret);assert.equal(sqlite.prepare('SELECT totp_secret_encrypted FROM technicians WHERE id=?').get(original.id).totp_secret_encrypted,stored.totp_secret_encrypted);
 sqlite.prepare('UPDATE technicians SET totp_pending_expires_at=0 WHERE id=?').run(original.id);assert.equal((await call('/api/admin/security/totp/confirm',{code:code(staged.secret)},recoverySession)).status,400);
 clearLimits();sqlite.prepare('UPDATE security_sessions SET reauth_until=0 WHERE user_id=?').run(original.user_id);
 assert.equal((await call('/api/admin/security/mfa/codes',{},recoverySession)).status,428);assert.equal((await call('/api/admin/security/reauth',{password},recoverySession)).status,403);
 await ok('/api/admin/security/reauth',{password,code:code(setup.secret)},recoverySession);
 const regenerated=await ok('/api/admin/security/mfa/codes',{},recoverySession);assert.equal(regenerated.recoveryCodes.length,10);assert.equal((await ok('/api/admin/security/mfa',undefined,recoverySession)).remainingCodes,10);
 const oldBackup=await challenge();await finish(oldBackup,enrolled.recoveryCodes[1],401);
 // Email reset plus a recovery code preserves MFA and revokes old sessions.
 const generatedLink=await ok('/api/admin/security/password-link',{technicianId:original.id,currentPassword:password,code:regenerated.recoveryCodes[1]},recoverySession);const token=new URL(generatedLink.url).hash.slice(7);
 assert.equal((await call('/api/auth/reset',{token,password:'MFA reset password 2026!'},'')).status,403);
 await ok('/api/auth/reset',{token,password:'MFA reset password 2026!',code:regenerated.recoveryCodes[0]},'');assert.equal(sqlite.prepare('SELECT totp_enabled FROM technicians WHERE id=?').get(original.id).totp_enabled,1);assert.equal((await call('/api/admin/overview',undefined,recoverySession)).status,401);
 clearLimits();
 // Optional admin policy allows enrollment but denies normal admin APIs until enabled.
 env.ADMIN_MFA_REQUIRED='true';const adminLogin=await call('/api/auth/login',{email:'alpha@example.test',password},'');assert.equal(adminLogin.status,200);assert.equal((await adminLogin.clone().json()).redirectTo,'/account/mfa');const adminCookie=cookies(adminLogin,'rd_session');
 assert.equal((await call('/api/admin/overview',undefined,adminCookie)).status,403);assert.equal((await call('/account/mfa',undefined,adminCookie)).status,200);assert.equal((await ok('/api/admin/security/mfa',undefined,adminCookie)).required,true);await ok('/api/admin/security/totp/setup',{},adminCookie);
 assert.equal((await call('/api/admin/devices/'+alphaDevice.agentId+'/commands',{type:'privacy-screen',payload:{enabled:false}},adminCookie)).status,202,'MFA enrollment policy must preserve safety release');
 env.ADMIN_MFA_REQUIRED='false';
 // Five guesses exhaust a challenge; a new request cannot reset its attempt counter.
 const newLogin=await call('/api/auth/login',{email:'owner@example.test',password:'MFA reset password 2026!'},'');const exhausted={...(await newLogin.json()),cookie:cookies(newLogin,'rd_mfa')};for(let i=0;i<5;i++)await finish(exhausted,'bad',401);await finish(exhausted,code(setup.secret),401);
 const audit=JSON.stringify(sqlite.prepare('SELECT * FROM security_events').all());for(const secret of [setup.secret,backup,regenerated.recoveryCodes[0],c.challenge])assert.ok(!audit.includes(secret),'MFA secrets must never enter audit logs');
 console.log('MFA integration passed: fresh-auth guards, staged enrollment, hashed one-use recovery, replay protection, challenge/browser/IP binding, concurrency, expiry, changed credentials, reset/session revocation, optional admin policy, attempt caps and secret-free audit.');
}finally{Date.now=realNow;env.ADMIN_MFA_REQUIRED='false';}
