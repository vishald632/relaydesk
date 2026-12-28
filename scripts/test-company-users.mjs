import assert from 'node:assert/strict';
import {build} from 'vite';
import {hashPassword} from '../worker/password-hash.js';
import {sqlite,request,a,b} from './test-saas.mjs';
await build({configFile:false,logLevel:'error',build:{ssr:'frontend/admin/src/team/api.ts',outDir:'dist/users-tests',emptyOutDir:true,rollupOptions:{output:{entryFileNames:'api.js'}}}});
const {parseUserDirectory,loadUserDirectory,saveManualUser,changeUserStatus}=await import('../dist/users-tests/api.js');
// The imported concurrency test intentionally allows either renewal or suspension
// to win. These independent account-enable checks require a paid active fixture.
sqlite.prepare("UPDATE workspaces SET status='active' WHERE id=?").run(a.workspaceId);
const raw=await (await request('/api/admin/security',{cookie:a.cookie})).json(),directory=parseUserDirectory(raw,a.workspaceId);
assert.equal(directory.current.workspaceId,a.workspaceId);assert.ok(directory.users.every(user=>!user.email.includes('bravo')));assert.equal(directory.sessions,undefined);assert.ok(directory.users.every(user=>user.password_hash===undefined));
assert.throws(()=>parseUserDirectory(raw,b.workspaceId),/context changed/);assert.throws(()=>parseUserDirectory({...raw,current:{...raw.current,role:'viewer'}}),/Administrator/);assert.throws(()=>parseUserDirectory({...raw,technicians:[{...raw.technicians[0],totpEnabled:'false'}]}));assert.throws(()=>parseUserDirectory({...raw,devicePermissions:[{technician_id:'x',device_id:'y',can_control:'1'}]}));
const calls=[],signal=new AbortController().signal,client={request:async(path,options)=>{calls.push({path,options});return raw}};
await loadUserDirectory(client,signal,a.workspaceId);assert.equal(calls[0].options.signal,signal);assert.equal(calls[0].path,'/api/admin/security');
await assert.rejects(()=>changeUserStatus(client,{id:'self',role:'administrator',status:'active'},'self','disabled'),/own access/);assert.equal(calls.length,1);
const writes=[],writer={request:async(path,options)=>{writes.push({path,options});return {ok:true,technicianId:'created'}}};
const reviewerEmail=crypto.randomUUID()+'@example.test';
await saveManualUser(writer,{name:' Reviewer ',email:' '+reviewerEmail+' ',role:'viewer'});assert.deepEqual(JSON.parse(writes[0].options.body),{name:'Reviewer',email:reviewerEmail,role:'viewer'});
await changeUserStatus(writer,{id:'other/user',role:'technician',status:'active'},'self','disabled');assert.equal(writes[1].path,'/api/admin/security/technicians/other%2Fuser');assert.deepEqual(JSON.parse(writes[1].options.body),{status:'disabled',expectedRole:'technician',expectedStatus:'active'});
await assert.rejects(()=>saveManualUser(writer,{name:'x',email:'bad',role:'viewer'}));
const me=directory.current.technicianId;
for(const [path,body] of [['/api/admin/security/technicians',{name:'Self',email:raw.current.email,role:'viewer'}],['/api/admin/security/technicians/'+me,{role:'viewer',status:'active'}]])assert.equal((await request(path,{cookie:a.cookie,method:path.endsWith(me)?'PATCH':'POST',body})).status,409);
assert.equal(sqlite.prepare('SELECT role FROM technicians WHERE id=?').get(me).role,'administrator');
const employee=directory.users.find(user=>user.role==='technician'&&user.status==='active');assert.ok(employee);
const path='/api/admin/security/technicians/'+employee.id;
const stale=await request(path,{cookie:a.cookie,method:'PATCH',body:{status:'disabled',expectedRole:'viewer',expectedStatus:'active'}});assert.equal(stale.status,409);assert.equal(sqlite.prepare('SELECT status FROM technicians WHERE id=?').get(employee.id).status,'active');
assert.equal((await request(path,{cookie:b.cookie,method:'PATCH',body:{status:'disabled',expectedRole:'technician',expectedStatus:'active'}})).status,404);
assert.equal((await request(path,{cookie:a.cookie,method:'PATCH',body:{status:'disabled',expectedRole:'technician'}})).status,400);
sqlite.prepare("UPDATE technicians SET user_id='typed-company-user' WHERE id=?").run(employee.id);const user=sqlite.prepare('SELECT * FROM technicians WHERE id=?').get(employee.id);sqlite.prepare("INSERT INTO security_sessions(id,user_id,token_hash,created_at,last_seen_at,expires_at,ip_hash) VALUES('typed-user-session',?,'unique-typed-session',?,?,?,'fixture')").run(user.user_id||'',Date.now(),Date.now(),Date.now()+3600000);
assert.equal((await request(path,{cookie:a.cookie,method:'PATCH',body:{status:'disabled',expectedRole:'technician',expectedStatus:'active'}})).status,200);
const updated=sqlite.prepare('SELECT role,status FROM technicians WHERE id=?').get(employee.id);assert.deepEqual({...updated},{role:'technician',status:'disabled'});assert.ok(sqlite.prepare("SELECT revoked_at FROM security_sessions WHERE id='typed-user-session'").get().revoked_at);
assert.equal((await request(path,{cookie:a.cookie,method:'PATCH',body:{status:'active',expectedRole:'technician',expectedStatus:'disabled'}})).status,200);
// Two distinct administrators race through the POST and PATCH paths. The
// synthetic second login has a fresh password on each run.
assert.equal((await request('/api/admin/security/technicians',{cookie:a.cookie,method:'POST',body:{name:'Race administrator',email:employee.email,role:'administrator'}})).status,200);
const password=crypto.randomUUID();
sqlite.prepare('UPDATE technicians SET password_hash=? WHERE id=?').run(await hashPassword(password),employee.id);
const login=await request('/api/auth/login',{method:'POST',body:{email:employee.email,password}});assert.equal(login.status,200);const secondCookie=login.headers.get('set-cookie').split(';')[0];
const race=await Promise.all([request('/api/admin/security/technicians',{cookie:a.cookie,method:'POST',body:{name:'Race administrator',email:employee.email,role:'viewer'}}),request('/api/admin/security/technicians/'+me,{cookie:secondCookie,method:'PATCH',body:{role:'viewer',status:'active'}})]);
assert.equal(race.filter(response=>response.status===200).length,1);assert.ok(race.every(response=>[200,403,409].includes(response.status)));
assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM technicians WHERE workspace_id=? AND role='administrator' AND status='active'").get(a.workspaceId).n,1,'Concurrent changes removed all administrators');
console.log('Company users passed: scoped typed projections, validation, exact mutations, cancellation propagation, self-access protection on both paths, stale edit rejection, role-preserving status changes, cross-company denial, session revocation and concurrent last-administrator protection.');
