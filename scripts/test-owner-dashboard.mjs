import assert from 'node:assert/strict';
import {sqlite,request,owner,a,b,alphaDevice} from './test-saas.mjs';
import {consoleLanding,consoleView} from '../worker/console-routing.js';
async function get(path,cookie=owner,status=200){const r=await request(path,{cookie});assert.equal(r.status,status,`${path}: ${await r.clone().text()}`);return r.headers.get('content-type')?.includes('json')?r.json():r.text();}
const principal=await get('/api/auth/me');assert.equal(principal.workspace.id,'global');assert.equal(principal.nextRoute,'/owner/overview');assert.equal(principal.platformAdmin,true);
assert.equal((await get('/api/auth/me',a.cookie)).nextRoute,'/app/overview');await get('/api/auth/me','',401);
assert.match(await get('/owner/overview','',401),/id="authForm"/,'A logged-out console bookmark must show sign-in');
assert.match(await get('/app/devices','',401),/id="authForm"/);
for(const path of ['/owner/settings','/owner/overview','/owner/customers','/owner/plans','/owner/subscriptions','/owner/email','/owner/operations','/owner/customers/'+a.workspaceId]){
 assert.match(await get(path),/console-assets/);await get(path,a.cookie,403);await get(path,'',401);
}
for(const path of ['/app/settings','/app/overview','/app/devices','/app/billing','/app/security','/app/activity'])assert.match(await get(path,b.cookie),/console-assets/);
await get('/owner/not-a-page',owner,404);await get('/app/not-a-page',owner,404);
for(const path of ['/api/owner/overview','/api/owner/companies','/api/owner/companies/'+b.workspaceId]){await get(path,a.cookie,403);await get(path,'',401);}
const detail=await get('/api/owner/companies/'+a.workspaceId);assert.equal(detail.company.id,a.workspaceId);assert.equal(detail.remoteAccessGranted,false);
const users=await get('/api/owner/companies/'+a.workspaceId+'?tab=users');assert.ok(users.items.some(u=>u.email==='alpha@example.test'));assert.ok(!users.items.some(u=>u.email==='bravo@example.test'));
const devices=await get('/api/owner/companies/'+a.workspaceId+'?tab=devices');assert.ok(devices.items.some(d=>d.id===alphaDevice.agentId));
for(const data of [principal,users,devices,detail])for(const key of ['password_hash','totp_secret_encrypted','secret_hash','session_hash','payload_encrypted','setupUrl'])assert.ok(!JSON.stringify(data).includes('"'+key+'"'),key+' leaked');
await get('/api/owner/companies/missing',owner,404);await get('/api/owner/companies/'+a.workspaceId+'?tab=invalid',owner,400);
await get('/api/owner/companies?cursor=bad',owner,400);await get('/api/owner/companies?status=invalid',owner,400);
const search=await get('/api/owner/companies?query='+encodeURIComponent('bravo@example.test'));assert.deepEqual(search.companies.map(c=>c.id),[b.workspaceId]);
assert.equal((await get('/api/owner/companies?query=%25')).companies.length,0,'SQL wildcard should be treated literally');
// Populate an isolated local DB directly to test pagination, ties and full aggregates.
const now=Date.now(),insert=sqlite.prepare("INSERT INTO workspaces(id,name,status,created_at,updated_at) VALUES(?,?,'active',?,?)"),sub=sqlite.prepare("INSERT INTO workspace_subscriptions(workspace_id,plan_id,status,expires_at,updated_at,updated_by) VALUES(?,'mini','trialing',?,?,'fixture')");
for(let i=0;i<32;i++){const id='page-'+String(i).padStart(3,'0');insert.run(id,'Paged '+i,now,now);sub.run(id,now+86400000,now);}
let cursor='',seen=[];do{const list=await get('/api/owner/companies?query=Paged'+(cursor?'&cursor='+encodeURIComponent(cursor):''));assert.ok(list.companies.length<=25);seen.push(...list.companies.map(c=>c.id));cursor=list.nextCursor||'';}while(cursor);
assert.equal(seen.length,32);assert.equal(new Set(seen).size,32);assert.ok(!seen.includes('global'));
assert.equal((await get('/api/owner/overview')).counts.companies,sqlite.prepare("SELECT COUNT(*) AS n FROM workspaces WHERE id!='global'").get().n);
// Owner metadata access does not bypass existing device authorization.
await get('/api/admin/devices/'+alphaDevice.agentId+'/viewer-bootstrap',owner,404);
// Existing authenticated technician/viewer sees role changes immediately.
const employee=sqlite.prepare("SELECT * FROM technicians WHERE email='alpha-employee@example.test'").get(),token='owner-review-role-token';
const hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('hex');
sqlite.prepare('UPDATE technicians SET user_id=?,password_hash=(SELECT password_hash FROM technicians WHERE id=?) WHERE id=?').run('owner-review-user',b.administratorId,employee.id);
const ip=sqlite.prepare('SELECT ip_hash FROM security_sessions LIMIT 1').get().ip_hash;
sqlite.prepare("INSERT INTO security_sessions(id,user_id,token_hash,created_at,last_seen_at,expires_at,ip_hash,auth_method) VALUES('owner-review-session','owner-review-user',?,?,?,?,?,'password')").run(hash,now,now,now+3600000,ip);
for(const role of ['technician','viewer']){sqlite.prepare('UPDATE technicians SET role=? WHERE id=?').run(role,employee.id);const cookie='rd_session='+token;assert.equal((await get('/api/auth/me',cookie)).nextRoute,'/app/devices');for(const path of ['/api/owner/companies','/owner/overview','/app/security','/app/billing','/app/overview'])await get(path,cookie,403);await get('/app/devices',cookie);}
assert.equal(consoleLanding({role:'viewer',platformAdmin:true}),'/app/devices');assert.equal(consoleView('/owner/customers/test'),'customers');assert.equal(consoleView('/app/unknown'),null);
console.log('Owner/company console: roles, page guards, safe metadata, tenant isolation, search, pagination, aggregates, legacy compatibility and immediate role changes passed. No remote access granted.');
