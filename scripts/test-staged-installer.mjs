import assert from 'node:assert/strict';
import {stagedInstallerStatus} from '../worker/installer-package.js';
const version='2.6.26',id='123-1',sha='a'.repeat(64);
const candidate={schemaVersion:1,candidateId:id,version,runId:'123',runAttempt:'1',commitSha:'b'.repeat(40),createdAt:'2026-12-30T00:00:00Z',serverUrl:'https://app.nexasremote.com',signingProfile:'development',productionEligible:false,files:{
  full:{name:'RelayDesk-Setup.exe',size:17,sha256:sha},
  msi:{name:'RelayDesk-2.6.26-win-x64.msi',size:18,sha256:sha},
  bootstrap:{name:'RelayDesk-Bootstrap.exe',size:19,sha256:sha}
}};
const jsonObject = value => {const body=JSON.stringify(value);return {body,size:new TextEncoder().encode(body).length}};
const prefix='candidates/'+id+'/';
function fake(manifest=candidate,pointer={candidateId:id},missing=false){
 return {NATIVE_RELEASE_STAGING:{
   async get(key){return key==='latest.json'?pointer&&jsonObject(pointer):key===prefix+'candidate.json'?jsonObject(manifest):null},
   async head(key){if(missing)return null;const f=Object.values(candidate.files).find(f=>prefix+f.name===key);return f?{size:f.size}:null},
   async put(){throw Error('Read-only stage status must not write')},
   async delete(){throw Error('Read-only stage status must not delete')}
 },BUCKET:{async put(){throw Error('Never write production bucket')}}};
}
assert.deepEqual(await stagedInstallerStatus({}),{status:'not-configured'});
assert.deepEqual(await stagedInstallerStatus(fake(candidate,null)),{status:'empty'});
const result=await stagedInstallerStatus(fake());
assert.equal(result.status,'staged');assert.equal(result.version,version);assert.equal(result.productionEligible,false);
assert.deepEqual(await stagedInstallerStatus(fake({...candidate,productionEligible:true})),{status:'unavailable'});
assert.deepEqual(await stagedInstallerStatus(fake(candidate,{candidateId:'../active.json'})),{status:'unavailable'});
assert.deepEqual(await stagedInstallerStatus(fake(candidate,{candidateId:id},true)),{status:'unavailable'});
assert.deepEqual(await stagedInstallerStatus(fake({...candidate,files:{...candidate.files,full:{...candidate.files.full,sha256:'invalid'}}})),{status:'unavailable'});
console.log('Staged release status: 7 assertions passed');
