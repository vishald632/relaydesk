import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { installerAdmin, installerDownload, activeInstaller, INSTALLER_CHUNK_SIZE } from '../worker/installer-package.js';
import './fixed-length-stream-test-shim.mjs';
import {qualificationGateNames,releaseQualification} from '../worker/release-qualification.js';
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const objects = new Map();
const env = { BUCKET: {
  async put(key, body) { objects.set(key, new Uint8Array(await new Response(body).arrayBuffer())); },
  async get(key, options) { const bytes = objects.get(key); const range = options?.range; return bytes ? { body: range ? bytes.slice(range.offset, range.offset + range.length) : bytes, size: bytes.length } : null; },
  async head(key) { return this.get(key); },
  async delete(key) { objects.delete(key); },
} };
const user = { id: 'admin', role: 'administrator' }, events = [];
const deps = { HttpError, json: value => Response.json(value), audit: async (...args) => events.push(args) };
const call = async (action, method, body, who = user) => installerAdmin(new Request('https://relaydesk.test/api/admin/installer-package?' + action, { method, body: body instanceof Uint8Array ? body : body ? JSON.stringify(body) : undefined }), env, who, deps);
const bytes = new Uint8Array(INSTALLER_CHUNK_SIZE + 13); bytes[0] = 77; bytes[1] = 90; bytes[bytes.length - 1] = 99;
const sha = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
const release = { version: '2.5.7', installerFormat: 'native-msi-setup-v1', msi: { signed: true }, signed: true, serverUrl: 'https://relaydesk.test', signingProfile: 'development', publisherThumbprint: 'A'.repeat(40), sha256: sha };
assert.equal(await activeInstaller(env), null);
await assert.rejects(() => call('action=start', 'POST', { release, size: bytes.length }, { id: 'tech', role: 'technician' }), e => e.status === 403);
await assert.rejects(() => call('action=start', 'POST', { release: { ...release, serverUrl: 'https://wrong.test' }, size: bytes.length }), e => e.status === 400);
const start = await (await call('action=start', 'POST', { release, size: bytes.length })).json();
assert.equal(start.parts, 2);
await assert.rejects(() => call('action=part&id=' + start.uploadId + '&part=0', 'PUT', bytes.slice(0, 5)), e => e.status === 400);
const parts = [];
for (let i = 0; i < start.parts; i++) parts.push(await (await call('action=part&id=' + start.uploadId + '&part=' + i, 'PUT', bytes.slice(i * start.chunkSize, (i + 1) * start.chunkSize))).json());
assert.equal(await activeInstaller(env), null, 'Incomplete publication must not affect downloads');
await assert.rejects(() => call('action=complete&id=' + start.uploadId, 'POST', { parts, sha256: '0'.repeat(64) }), e => e.status === 400);
await assert.rejects(() => call('action=complete&id=' + start.uploadId, 'POST', { parts, sha256: sha }, { id: 'other', role: 'administrator' }), e => e.status === 404);
await call('action=complete&id=' + start.uploadId, 'POST', { parts, sha256: sha });
const active = await activeInstaller(env);
const download = installerDownload(env, active, 'ABCD1234');
assert.equal(download.headers.get('content-disposition'), 'attachment; filename="RelayDesk-Setup-ABCD1234.exe"');
assert.deepEqual(new Uint8Array(await download.arrayBuffer()), bytes, 'Downloaded installer must exactly match all uploaded bytes');
const ranged = (range, ifRange) => installerDownload(env, active, 'ABCD1234', new Request('https://relaydesk.test/download', { headers: { range, ...(ifRange ? { 'if-range': ifRange } : {}) } }));
for (const [range, begin, end] of [['bytes=1-9',1,10],['bytes='+ (INSTALLER_CHUNK_SIZE-3) + '-',INSTALLER_CHUNK_SIZE-3,bytes.length],['bytes=-7',bytes.length-7,bytes.length]]) {
  const response = ranged(range);
  assert.equal(response.status,206);
  assert.equal(response.headers.get('content-range'),`bytes ${begin}-${end-1}/${bytes.length}`);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()),bytes.slice(begin,end));
}
for (const range of ['bytes=999999999-', 'bytes=7-1', 'bytes=-0', 'bytes=1-2,4-5']) assert.equal(ranged(range).status,416);
const replaced = ranged('bytes=3-', '"outdated-release"');
assert.equal(replaced.status,200);
assert.deepEqual(new Uint8Array(await replaced.arrayBuffer()),bytes);
const lastKey = active.keys[1], savedPart = objects.get(lastKey);
objects.delete(lastKey);
await assert.rejects(() => installerDownload(env,active,'ABCD1234').arrayBuffer(), /missing/);
objects.set(lastKey,savedPart.slice(0,3));
await assert.rejects(() => installerDownload(env,active,'ABCD1234').arrayBuffer(), /Length mismatch/);
objects.set(lastKey,savedPart);
assert.equal(events[0][0], 'installer.published');
await assert.rejects(() => call('action=part&id=' + start.uploadId + '&part=0', 'PUT', bytes.slice(0, start.chunkSize)), e => e.status === 404, 'Published uploads cannot overwrite active parts');
assert.equal((await (await call('action=complete&id='+start.uploadId,'POST',{parts,sha256:sha})).json()).ready,true,'Lost completion acknowledgement can be retried');
assert.equal(INSTALLER_CHUNK_SIZE,2*1024*1024);
// A large manifest requires several bounded verification requests, not a monolithic finalization.
const tiny = new Uint8Array([77,90,8,9]);
const tinyHash = Buffer.from(await crypto.subtle.digest('SHA-256',tiny)).toString('hex');
const mini = await (await call('action=start','POST',{kind:'bootstrap',release:{...release,bootstrap:{sha256:tinyHash}},size:tiny.length})).json();
const miniPart = await (await call('action=part&id='+mini.uploadId+'&part=0','PUT',tiny)).json();
await call('action=complete&id='+mini.uploadId,'POST',{parts:[miniPart],sha256:tinyHash});
assert.equal((await activeInstaller(env)).id,active.id,'Publishing launcher must preserve full installer');
const launcher = await activeInstaller(env,'bootstrap');assert.equal(launcher.fullSha256,sha);
assert.deepEqual(new Uint8Array(await installerDownload(env,launcher,'ABCD1234').arrayBuffer()),tiny);
const largeSize=INSTALLER_CHUNK_SIZE*32+13;
const large=await (await call('action=start','POST',{release,size:largeSize})).json();
const largeParts=[];
const fullPart=bytes.slice(0,INSTALLER_CHUNK_SIZE);
const fullDigest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',fullPart)),b=>b.toString(16).padStart(2,'0')).join('');
for(let i=0;i<large.parts;i++){
 const digest=i===32?parts[1].digest:fullDigest;
 const data=i===32?bytes.slice(INSTALLER_CHUNK_SIZE):fullPart;
 objects.set('native-installers/'+large.uploadId+'/part-'+i+'-'+digest,data);
 largeParts.push({part:i,digest,size:data.length});
}
let heads=0;const originalHead=env.BUCKET.head;env.BUCKET.head=async function(key){heads++;return originalHead.call(this,key)};
const completeLarge=offset=>call('action=complete&id='+large.uploadId,'POST',{parts:largeParts,sha256:sha,verifyOffset:offset});
await assert.rejects(()=>completeLarge(32),e=>e.status===409,'Cannot skip earlier verification groups');
assert.equal((await activeInstaller(env)).id,start.uploadId,'Incomplete replacement retains prior installer');
heads=0;let verified=await (await completeLarge(0)).json();assert.equal(verified.ready,false);assert.equal(verified.nextOffset,16);assert.ok(heads<=16);
// Tampering with the ordered manifest must not reuse receipts for a different manifest.
const altered=largeParts.map(p=>({...p}));altered[0].digest='f'.repeat(64);
await assert.rejects(()=>call('action=complete&id='+large.uploadId,'POST',{parts:altered,sha256:sha,verifyOffset:32}),e=>e.status===409);
heads=0;verified=await (await completeLarge(16)).json();assert.equal(verified.nextOffset,32);assert.ok(heads<=16);
heads=0;verified=await (await completeLarge(32)).json();assert.equal(verified.ready,true);assert.ok(heads<=3);
assert.equal((await activeInstaller(env)).keys.length,33);
const source=await readFile(new URL('../worker/pages.js',import.meta.url),'utf8');
const parser=source.match(/  async function parseResponse\(response\).*\n/)[0];
const parse=vm.runInNewContext('('+parser.trim()+')',{});
const error=await parse(new Response('<!doctype html><h1>Worker exceeded resource limits</h1>',{status:500,headers:{'content-type':'text/html','cf-ray':'test-ray'}}));
assert.equal(error.code,1102);assert.ok(error.error.includes('test-ray'));assert.ok(!error.error.includes('<'));
const generic=await parse(new Response('<html>upstream private details</html>',{status:502}));assert.ok(generic.error.includes('502'));assert.ok(!generic.error.includes('private details'));
console.log('Installer distribution: roles, origin, chunk limits, incomplete publication, checksum, ownership, immutable parts, and exact download passed.');
console.log('Upload resource regression: 2 MiB bounds, batch verification, skipped-group rejection, manifest-bound receipts, idempotent completion and safe HTML errors passed.');

// Publication channels preserve controlled-test compatibility and require explicit qualification for production.
const qualified={...release,signingProfile:'user-supplied',qualificationGates:Object.fromEntries(qualificationGateNames.map(name=>[name,true])),productionEligible:true};
await assert.rejects(()=>call('action=start','POST',{release:{...release,productionEligible:true},size:bytes.length}),e=>e.status===400);
const stagedTest=await (await call('action=start','POST',{release,size:bytes.length})).json();
env.INSTALLER_PUBLICATION_MODE='production';
await assert.rejects(()=>call('action=complete&id='+stagedTest.uploadId,'POST',{parts,sha256:sha}),e=>e.status===409,'Recheck the current policy when an older staged upload completes');
await assert.rejects(()=>call('action=start','POST',{release,size:bytes.length}),e=>e.status===409);
await assert.rejects(()=>call('action=start','POST',{release:{...qualified,qualificationGates:{...qualified.qualificationGates,windows11Vm:false}},size:bytes.length}),e=>e.status===400);
const approved=await (await call('action=start','POST',{release:qualified,size:bytes.length})).json();
const approvedParts=[];for(let i=0;i<approved.parts;i++)approvedParts.push(await (await call('action=part&id='+approved.uploadId+'&part='+i,'PUT',bytes.slice(i*approved.chunkSize,(i+1)*approved.chunkSize))).json());
await call('action=complete&id='+approved.uploadId,'POST',{parts:approvedParts,sha256:sha});
const published=await activeInstaller(env);assert.equal(releaseQualification(published).productionEligible,true);
const status=await (await installerAdmin(new Request('https://relaydesk.test/api/admin/installer-package'),env,user,deps)).json();assert.equal(status.productionEligible,true);assert.equal(status.productionSigned,true);assert.equal(status.signatureVerification,'publisher-metadata');
env.INSTALLER_PUBLICATION_MODE='prod';
await assert.rejects(()=>call('action=start','POST',{release,size:bytes.length}),e=>e.status===503,'Invalid modes fail closed');
delete env.INSTALLER_PUBLICATION_MODE;
console.log('Installer qualification passed: development and missing gates denied by production policy; valid build evidence survives publication and status reads.');

// MSI is a separate, signed-metadata channel; never rename EXE bytes as an MSI.
const msiBytes=new Uint8Array([208,207,17,224,161,177,26,225,7,8,9]);
const msiHash=Buffer.from(await crypto.subtle.digest('SHA-256',msiBytes)).toString('hex');
const msiMeta={...release,msi:{signed:true,standaloneEnrollment:true,sha256:msiHash,size:msiBytes.length}};
await assert.rejects(()=>call('action=start','POST',{kind:'msi',release,size:msiBytes.length}),e=>e.status===400);
const msiStart=await (await call('action=start','POST',{kind:'msi',release:msiMeta,size:msiBytes.length})).json();
await assert.rejects(()=>call('action=part&id='+msiStart.uploadId+'&part=0','PUT',new Uint8Array(msiBytes.length).fill(77)),e=>e.status===400);
const msiPart=await (await call('action=part&id='+msiStart.uploadId+'&part=0','PUT',msiBytes)).json();
const oldFull=await activeInstaller(env);
await call('action=complete&id='+msiStart.uploadId,'POST',{parts:[msiPart],sha256:msiHash});
await call('action=complete&id='+msiStart.uploadId,'POST',{parts:[msiPart],sha256:msiHash});
const msi=await activeInstaller(env,'msi');assert.equal(msi.kind,'msi');assert.equal(msi.fullSha256,release.sha256);assert.equal((await activeInstaller(env)).id,oldFull.id);
const msiDownload=installerDownload(env,msi,'ABCD1234');assert.match(msiDownload.headers.get('content-disposition'),/\.msi"$/);assert.equal(msiDownload.headers.get('content-type'),'application/x-msi');assert.deepEqual(new Uint8Array(await msiDownload.arrayBuffer()),msiBytes);
assert.equal((await (await installerAdmin(new Request('https://relaydesk.test/api/admin/installer-package'),env,user,deps)).json()).msiReady,true);
console.log('MSI publication passed: standalone metadata, OLE signature, matching full release, distinct active pointer, idempotent completion and exact MSI download bytes.');
