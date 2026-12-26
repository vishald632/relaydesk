import assert from 'node:assert/strict';
import {sqlite,request,owner,b,bravoDevice} from './test-saas.mjs';

const createdAt=Date.now();
const add=sqlite.prepare("INSERT INTO devices(id,owner_user_id,name,secret_hash,status,created_at,workspace_id) VALUES(?,?,?,?,'offline',?,'global')");
for(let index=0;index<54;index++){
  const id='paging-'+String(index).padStart(2,'0');
  add.run(id,'fixture-user','Paging fixture '+id,id,createdAt);
}
async function fleet(query,cookie=owner){
  const result=await request('/api/admin/overview?fleet=1&'+query,{cookie});
  assert.equal(result.status,200);
  return result.json();
}
const first=await fleet('search=Paging+fixture&page=1');
assert.equal(first.devices.length,25);
assert.equal(first.fleet.total,54);
assert.equal(first.fleet.pages,3);
const second=await fleet('search=Paging+fixture&page=2&selected='+first.devices[0].id);
assert.equal(second.devices.length,25);
assert.equal(second.selectedDevice.id,first.devices[0].id);
assert.equal(second.fleet.page,2);
assert.ok(second.devices.every(row=>!first.devices.some(other=>other.id===row.id)));
const end=await fleet('search=Paging+fixture&page=99');
assert.equal(end.fleet.page,3);
assert.equal(end.devices.length,4);
const customer=await fleet('search=Paging+fixture&selected='+first.devices[0].id,b.cookie);
assert.equal(customer.devices.length,0);
assert.equal(customer.selectedDevice,undefined);
const selected=await fleet('search=no-match&selected='+bravoDevice.agentId,b.cookie);
assert.equal(selected.selectedDevice.id,bravoDevice.agentId);
console.log('Fleet pages passed: filtered counts, centered selection, bounded pages and workspace isolation.');
