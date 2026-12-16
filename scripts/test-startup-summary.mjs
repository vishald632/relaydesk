import assert from 'node:assert/strict';
import {env,request,owner} from './test-saas.mjs';

const statements=[];
const prepare=env.DB.prepare;
env.DB.prepare=function(sql){statements.push(sql);return prepare.call(this,sql)};
const directoryReads=()=>statements.filter(sql=>/ORDER BY name|ORDER BY last_seen_at DESC|FROM device_group_members WHERE|FROM device_permissions WHERE technician_id IN|FROM group_permissions WHERE technician_id IN|FROM security_events WHERE/.test(sql));
try{
  const response=await request('/api/admin/security?summary=1',{cookie:owner});
  assert.equal(response.status,200);
  const summary=await response.json();
  assert.equal(summary.current.role,'administrator');
  assert.equal(typeof summary.current.features.remoteView,'boolean');
  assert.equal(typeof summary.settings.sessionTimeoutMinutes,'number');
  for(const key of ['technicians','sessions','groups','devicePermissions','groupPermissions','events'])assert.deepEqual(summary[key],[]);
  assert.equal(directoryReads().length,0,'Dashboard startup must not load full company directories');
  statements.length=0;
  const fullResponse=await request('/api/admin/security',{cookie:owner});
  assert.equal(fullResponse.status,200);
  const full=await fullResponse.json();
  assert.ok(full.technicians.length>0);
  assert.ok(directoryReads().length>=6,'Team administration still loads its complete scoped lists');
  assert.deepEqual(summary.current.features,full.current.features);
  assert.equal(summary.current.workspaceId,full.current.workspaceId);
  assert.equal((await request('/api/admin/security?summary=1')).status,401,'Summary must require the normal authenticated session');
}finally{env.DB.prepare=prepare}
console.log('Dashboard startup summary passed: directories deferred, features and policy preserved, full administration unchanged, unauthenticated access denied.');
