import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {stageAdminStaticAssets,readAdminStaticAssets,fixtureAdminAssetBinding} from './admin-static-assets.mjs';
const root=await mkdtemp(resolve(tmpdir(),'relaydesk-public-assets-'));
try{
 const adminUi=resolve(root,'admin-ui'),output=resolve(root,'server'),publicDir=resolve(root,'public');
 await mkdir(resolve(adminUi,'assets'),{recursive:true});await mkdir(output);
 const js='index-AbCd1234.js',css='index-EfGh5678.css';
 await writeFile(resolve(adminUi,'index.html'),'<script src="/console-assets/assets/'+js+'"></script><link href="/console-assets/assets/'+css+'">');
 await writeFile(resolve(adminUi,'assets',js),'console.log("browser-only")');
 await writeFile(resolve(adminUi,'assets',css),'body{color:red}');
 await writeFile(resolve(adminUi,'assets',js+'.map'),'must not publish');
 await writeFile(resolve(output,'private.txt'),'server-only');
 await stageAdminStaticAssets({adminUi,output,publicDir});
 assert.deepEqual((await readdir(publicDir)).sort(),['_headers','console-assets']);
 const assets=await readAdminStaticAssets(publicDir);
 assert.deepEqual(Object.keys(assets).sort(),['/console-assets/assets/'+js,'/console-assets/assets/'+css].sort());
 const module=await readFile(resolve(output,'admin-ui-assets.js'),'utf8');
 assert.match(module,/\/admin/);assert.doesNotMatch(module,/browser-only|body\{color:red\}|must not publish/);
 const binding=fixtureAdminAssetBinding(publicDir);
 const response=await binding.fetch(new Request('https://fixture.test/console-assets/assets/'+js));
 assert.equal(await response.text(),'console.log("browser-only")');assert.match(response.headers.get('cache-control'),/immutable/);
 for(const path of ['/admin','/console-assets/index.html','/console-assets/assets/'+js+'.map','/private.txt','/console-assets/assets/missing-AbCd1234.js'])assert.equal((await binding.fetch(new Request('https://fixture.test'+path))).status,404);
 await writeFile(resolve(adminUi,'assets','private.sql'),'should fail');
 await assert.rejects(stageAdminStaticAssets({adminUi,output,publicDir}),/Unexpected public console asset/);
 console.log('Console asset separation, cache and deny-by-default fixture checks passed.');
}finally{await rm(root,{recursive:true,force:true})}
