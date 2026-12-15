import assert from 'node:assert/strict';
import {sqlite,env,request,owner} from './test-saas.mjs';
async function result(path,options={},status=200){const response=await request(path,options);assert.equal(response.status,status,await response.clone().text());return response.json();}
const device=await result('/api/admin/agents',{cookie:owner,method:'POST',body:{name:'Startup batching fixture'}},201);
const root='/api/admin/devices/'+device.agentId;
await result('/api/agent/heartbeat?agentId='+device.agentId,{method:'POST',headers:{authorization:'Bearer '+device.config.secret},body:{hostname:'BATCHING',platform:'Windows',agentVersion:'2.6.15',monitors:[{id:'display-0',width:1920,height:1080,primary:true}]}});
env.REALTIME_SFU_APP_ID='fixture-only';env.REALTIME_SFU_BEARER_TOKEN='fixture-only';
await result(root+'/viewer-bootstrap',{cookie:owner});
sqlite.prepare('UPDATE realtime_streams SET agent_seen_at=? WHERE device_id=?').run(Date.now(),device.agentId);
const technician=sqlite.prepare("SELECT * FROM technicians WHERE email='owner@example.test'").get();
// A revoked/absent browser session may still have an unexpired control lease.
// Pruning must invalidate the earlier control snapshot before acquiring ours.
sqlite.prepare('INSERT INTO realtime_viewer_leases(id,device_id,owner_user_id,security_session_id,generation,expires_at,updated_at) VALUES(?,?,?,?,0,?,?)').run('orphan-startup',device.agentId,technician.user_id,'gone-startup-session',Date.now()+60000,Date.now());
sqlite.prepare('INSERT INTO device_control_leases(device_id,session_id,technician_id,technician_name,acquired_at,last_seen_at,expires_at) VALUES(?,?,?,?,?,?,?)').run(device.agentId,'gone-startup-session',technician.id,'Disconnected technician',Date.now(),Date.now(),Date.now()+60000);
const started=await result(root+'/realtime/start',{cookie:owner,method:'POST',body:{viewerId:'batching-owner'}},202);
assert.equal(started.control.isController,true,'Expired-session pruning must not retain its old control snapshot');
assert.equal(sqlite.prepare("SELECT id FROM realtime_viewer_leases WHERE id='orphan-startup'").get(),undefined);
assert.notEqual(sqlite.prepare('SELECT session_id FROM device_control_leases WHERE device_id=?').get(device.agentId).session_id,'gone-startup-session');
// A second authenticated browser cannot reuse the first browser's viewer ID.
const login=await request('/api/auth/login',{method:'POST',body:{email:'owner@example.test',password:'Beta-test-password-2026!'}});
assert.equal(login.status,200);const second=login.headers.get('set-cookie').split(';')[0];
const before=sqlite.prepare("SELECT * FROM realtime_viewer_leases WHERE id='batching-owner'").get();
await result(root+'/realtime/start',{cookie:second,method:'POST',body:{viewerId:'batching-owner',viewOnly:true}},403);
assert.deepEqual(sqlite.prepare("SELECT * FROM realtime_viewer_leases WHERE id='batching-owner'").get(),before,'Rejected ownership conflict must not mutate the viewer');
// Direct and group grants are combined without treating view as control.
sqlite.prepare("INSERT INTO technicians(id,user_id,email,name,role,status,created_at,workspace_id) VALUES('batch-backup','batch-backup-user','batch-backup@example.test','Backup','administrator','active',?,?)").run(Date.now(),technician.workspace_id);
sqlite.prepare("UPDATE technicians SET role='technician' WHERE id=?").run(technician.id);
sqlite.prepare('INSERT INTO device_permissions(technician_id,device_id,can_view,can_control) VALUES(?,?,1,0)').run(technician.id,device.agentId);
sqlite.prepare('INSERT INTO device_groups(id,name,created_at,workspace_id,created_by) VALUES(?,?,?,?,?)').run('startup-group','Startup group',Date.now(),technician.workspace_id,technician.id);
sqlite.prepare('INSERT INTO device_group_members(group_id,device_id) VALUES(?,?)').run('startup-group',device.agentId);
sqlite.prepare('INSERT INTO group_permissions(technician_id,group_id,can_view,can_control) VALUES(?,?,1,1)').run(technician.id,'startup-group');
assert.equal((await result(root+'/viewer-bootstrap',{cookie:owner})).device.permissions.canControl,true);
sqlite.prepare('UPDATE group_permissions SET can_control=0 WHERE technician_id=? AND group_id=?').run(technician.id,'startup-group');
const viewOnly=await result(root+'/viewer-bootstrap',{cookie:owner});
assert.equal(viewOnly.device.permissions.canControl,false,'Control revocation applies on the next bootstrap');
assert.equal('startup_can_view' in viewOnly.device,false,'Internal permission columns are not public device fields');
sqlite.prepare('UPDATE device_permissions SET can_view=0 WHERE technician_id=? AND device_id=?').run(technician.id,device.agentId);
sqlite.prepare('UPDATE group_permissions SET can_view=0 WHERE technician_id=? AND group_id=?').run(technician.id,'startup-group');
await result(root+'/viewer-bootstrap',{cookie:owner},403);
sqlite.prepare("UPDATE technicians SET role='administrator' WHERE id=?").run(technician.id);
sqlite.prepare("DELETE FROM technicians WHERE id='batch-backup'").run();
console.log('Startup batching passed: pruned control snapshot, atomic viewer ownership, direct/group grants and immediate permission revocation.');
