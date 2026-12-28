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
assert.ok(sharedPageHtml.includes(`id="installCode" value="${code}"`));
const manualPage = await request('/install');
assert.match(await manualPage.text(), /Eight-character code<input/);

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

import vm from 'node:vm';
async function testPage(html, format, profile, automatic) {
  const elements = new Map(), timers = [], requests = [];
  let transfers = 0;
  function getElementById(id) {
    if (!elements.has(id)) elements.set(id, {
      value: id === 'installCode' ? code : '',
      addEventListener(type, fn) { this[type+'Handler'] = fn; },
      setAttribute(){}, removeAttribute(){}, appendChild(){},
      click() {
        const e={preventDefault(){this.prevented=true}};
        this.clickHandler(e);
        if (!e.prevented) transfers++;
      }
    });
    return elements.get(id);
  }
  const script=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(m=>m[1].includes('downloadInstaller'))[1];
  vm.runInNewContext(script,{
    document:{getElementById,createElement:()=>({remove(){}})},
    setTimeout(fn,ms){if(ms===15000)timers.push(fn)},
    fetch:async(url,options)=>{
      requests.push([url,JSON.parse(options.body).code]);
      return Response.json({...data,format,signingProfile:profile,size:48300000});
    }
  });
  const submit=()=>getElementById('installForm').submitHandler({preventDefault(){}});
  await submit();
  assert.equal(requests.length,0,'Must require consent');
  getElementById('persistentConsent').checked=true;
  await Promise.all([submit(),submit()]);
  assert.deepEqual(requests,[['/api/install/native/download',code]]);
  const retry=getElementById('downloadAgain');
  assert.equal(transfers,automatic?1:0);
  assert.match(getElementById('installerReleaseInfo').textContent,/46.1 MiB/);
  if(format==='exe')assert.match(getElementById('installerReleaseInfo').textContent,/No matching MSI/);
  if(profile==='development')assert.match(getElementById('installerReleaseInfo').textContent,/controlled testing only/);
  retry.click(); retry.click();
  assert.equal(transfers,1);
  timers.shift()(); retry.click();
  assert.equal(transfers,2);
}
for(const page of [sharedPageHtml,await (await request('/install')).text()]){
  await testPage(page,'msi','user-supplied',true);
  await testPage(page,'exe','user-supplied',false);
  await testPage(page,'msi','development',false);
}
console.log('Shared and manual enrollment: consent, format, fallback, size and duplicate clicks passed.');
