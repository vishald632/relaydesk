import assert from 'node:assert/strict';
import {env,request,owner} from './test-saas.mjs';
const created=await request('/api/admin/install-invites',{cookie:owner,method:'POST',body:{deviceName:'Offline installer test'}});assert.equal(created.status,201,await created.clone().text());const {code}=await created.json();
const full={kind:'full',sha256:'a'.repeat(64),version:'2.6.15',size:100,signingProfile:'user-supplied',keys:['test-full-installer']};
await env.BUCKET.put(full.keys[0], 'x'.repeat(full.size));
await env.BUCKET.put('native-installers/active.json',JSON.stringify(full));await env.BUCKET.put('native-installers/bootstrap.json',JSON.stringify({kind:'bootstrap',sha256:'b'.repeat(64),fullSha256:full.sha256,size:1}));
const info=async(query='')=>{const r=await request('/api/install/native/download'+query,{method:'POST',body:{code}});assert.equal(r.status,200,await r.clone().text());return r.json()};
let data=await info();assert.equal(data.bootstrap,false);assert.equal(data.format,'exe');assert.equal(data.size,100,'Default must not select the tiny downloader');
await env.BUCKET.put('native-installers/msi.json',JSON.stringify({kind:'msi',sha256:'c'.repeat(64),fullSha256:full.sha256,size:80}));
data=await info();assert.equal(data.format,'msi');assert.equal(data.size,80);
assert.equal(data.downloadUrl, `/api/install/native/download?code=${code}`);

const sharedPage = await request(`/install?code=${code}`);
assert.equal(sharedPage.status, 200);
const sharedPageHtml = await sharedPage.text();
assert.match(sharedPageHtml, /Code included in your link/);
assert.ok(sharedPageHtml.includes(`type="hidden" id="installCode" value="${code}"`), "Personalized links must not ask for the code again");
assert.ok(sharedPageHtml.includes('id="persistentConsent"'), "Link enrollment still requires explicit access approval");
assert.ok(sharedPageHtml.includes('fetch("/api/install/native/download?full=1",'), "Normal enrollment must request the personalized EXE even when an MSI is published");
assert.ok(sharedPageHtml.includes(`id="installCode" value="${code}"`));
const manualPage = await request('/install');
const manualPageHtml = await manualPage.text();
assert.match(manualPageHtml, /Eight-character code<input/);
assert.ok(manualPageHtml.includes('fetch("/api/install/native/download?full=1",'), 'Manual code entry also downloads the personalized EXE');

const shared = await info('?full=1');
assert.equal(shared.format, 'exe');
assert.equal(shared.downloadUrl, `/api/install/native/download?code=${code}&full=1`);
// The Node test harness uses a regular stream in place of the Workers runtime primitive.
globalThis.FixedLengthStream = class extends TransformStream {
  constructor() { super(); }
};
try {
  const download = await request(shared.downloadUrl);
  assert.equal(download.status, 200);
  assert.equal(download.headers.get('content-disposition'), `attachment; filename="RelayDesk-Setup-${code}.exe"`);
  assert.equal((await download.arrayBuffer()).byteLength, full.size);
} finally {
  delete globalThis.FixedLengthStream;
}
await env.BUCKET.put('native-installers/msi.json',JSON.stringify({kind:'msi',fullSha256:'d'.repeat(64),size:80}));
assert.equal((await info()).format,'exe','Stale MSI must not replace matching full setup');
console.log('Offline distribution passed: valid install codes, no downloader by default, matching MSI selection, personalized setup downloads, and stale-MSI fallback.');
