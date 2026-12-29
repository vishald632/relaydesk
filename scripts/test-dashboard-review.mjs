import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,mkdir,cp,rm,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {checkReviewSource,loadSavedPreview,locateSavedPreview,verifyPreviewAssets,deployReview,previewWorker,normalizedHash} from './dashboard-review.mjs';
import {inspectRelease} from './release-audit.mjs';
const root=resolve(import.meta.dirname,'..'),manifest=await checkReviewSource(root),workspace=await mkdtemp(resolve(tmpdir(),'relaydesk-dashboard-review-'));
const resources={schemaVersion:1,accountId:'978d2a48cd9ed3c273dcec6ec04fc908',workerName:previewWorker,previewName:'review',resourceName:previewWorker,databaseId:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',origin:'https://review-'+previewWorker+'.fixture.workers.dev',bucketReady:true,keysCreated:true,deployed:true},secrets={BOOTSTRAP_TOKEN:'a'.repeat(64),RELAYDESK_SECURITY_KEY:Buffer.alloc(32,43).toString('base64url')};
const assets={'/console-assets/a.js':{body:'console.log("review")'},'/console-assets/a.css':{body:':root{color:black}'}};
const fetcher=async url=>new Response(url===resources.origin+'/'?'home':assets[new URL(url).pathname]?.body||'missing',{status:url===resources.origin+'/'||assets[new URL(url).pathname]?200:404});
try{
 for(const file of manifest.files){await mkdir(resolve(workspace,file.path,'..'),{recursive:true});await cp(resolve(root,file.path),resolve(workspace,file.path))}
 await cp(resolve(root,'docs/releases'),resolve(workspace,'docs/releases'),{recursive:true});await cp(resolve(root,'dist/server'),resolve(workspace,'dist/server'),{recursive:true});await cp(resolve(root,'dist/public-assets'),resolve(workspace,'dist/public-assets'),{recursive:true});
 await cp(resolve(root,'agent/windows-native/release-gates.json'),resolve(workspace,'agent/windows-native/release-gates.json'));
 assert.equal((await checkReviewSource(workspace)).dashboard,'2.5.51');const pkg=await readFile(resolve(workspace,'package.json'),'utf8');await writeFile(resolve(workspace,'package.json'),pkg.replace(/\n/g,'\r\n'));await checkReviewSource(workspace);assert.equal(normalizedHash('a\r\nb'),normalizedHash('a\nb'));await writeFile(resolve(workspace,'package.json'),pkg);
 const directory=resolve(workspace,'saved/.relaydesk-preview');await mkdir(directory,{recursive:true});await writeFile(resolve(directory,'resources.json'),JSON.stringify(resources));await writeFile(resolve(directory,'secrets.json'),JSON.stringify(secrets));const before=await readFile(resolve(directory,'secrets.json'));
 assert.equal(await locateSavedPreview({root:workspace,home:workspace,explicit:directory}),directory);assert.deepEqual((await loadSavedPreview(directory)).resources,resources);
 await assert.rejects(locateSavedPreview({root:resolve(workspace,'empty'),home:resolve(workspace,'empty'),explicit:undefined}),/not found/);
 const calls=[],names=(await inspectRelease(workspace)).migrations.migrations.map(m=>m.file);
 const run=async args=>{calls.push(args);assert.ok(!args.includes('relaydesk-production'));if(args[0]==='d1'&&args[1]==='list')return JSON.stringify([{name:resources.resourceName,uuid:resources.databaseId}]);if(args[0]==='r2')return '{}';if(args[0]==='d1'&&args[1]==='execute')return JSON.stringify([{results:names.map(name=>({name}))}]);assert.equal(args[0],'preview');assert.ok(args.includes('--ignore-base-config'));assert.deepEqual(JSON.parse(await readFile(args[args.indexOf('--secrets-file')+1],'utf8')),secrets);return JSON.stringify({urls:[resources.origin]})};
 const result=await deployReview({root:workspace,stateDirectory:directory,run,fetcher,assets});assert.equal(result.verifiedAssets,2);assert.ok(calls.every(args=>!['create','delete','apply'].some(word=>args.includes(word))),'Review attempted a resource/migration mutation');assert.ok(before.equals(await readFile(resolve(directory,'secrets.json'))));
 const report=await readFile(resolve(workspace,'.relaydesk-preview/review-report.json'),'utf8');assert.ok(!report.includes(secrets.BOOTSTRAP_TOKEN)&&!report.includes(secrets.RELAYDESK_SECURITY_KEY));for(const args of calls.filter(args=>args[0]==='preview'))await assert.rejects(access(args[args.indexOf('--secrets-file')+1]));
 await assert.rejects(verifyPreviewAssets('https://support.printnexas.com',assets,fetcher),/Unexpected staging/);
 await assert.rejects(verifyPreviewAssets(resources.origin,assets,async()=>new Response('wrong')),/different console asset/);
 await assert.rejects(verifyPreviewAssets(resources.origin,assets,async()=>new Response('',{status:503})),/HTTP 200/);
 await writeFile(resolve(directory,'resources.json'),JSON.stringify({...resources,databaseId:'218502ec-d2cd-4fc5-90f0-1de61e8397bd'}));await assert.rejects(loadSavedPreview(directory),/Production D1/);await writeFile(resolve(directory,'resources.json'),JSON.stringify(resources));
 await writeFile(resolve(directory,'secrets.json'),'PRIVATE_MALFORMED_KEY{');await assert.rejects(loadSavedPreview(directory),error=>!error.message.includes('PRIVATE_MALFORMED_KEY')&&/keys are missing or invalid/.test(error.message));
 await rm(resolve(directory,'secrets.json'));await assert.rejects(loadSavedPreview(directory));await writeFile(resolve(directory,'secrets.json'),JSON.stringify(secrets));
 const original=await readFile(resolve(workspace,'worker/index.js'),'utf8');await writeFile(resolve(workspace,'worker/index.js'),original+'\n// altered');const count=calls.length;await assert.rejects(deployReview({root:workspace,stateDirectory:directory,run,fetcher,assets}),/source differs/);assert.equal(calls.length,count,'Source drift reached cloud commands');
 console.log('Dashboard review passed: combined source pin, Windows line endings, saved staging identity/key reuse, no production/resource/migration writes, exact served-asset verification, mismatch and missing-key rejection, temporary-key cleanup and secret-free reports. No cloud request was made.');
}finally{await rm(workspace,{recursive:true,force:true})}
