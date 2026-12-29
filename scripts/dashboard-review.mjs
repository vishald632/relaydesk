import assert from 'node:assert/strict';
import {readFile,access,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {homedir} from 'node:os';
import {resolve,dirname,isAbsolute} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {validatePreviewResources,validatePreviewSecrets,validatePreviewBuildBranch,executePreview} from './preview-environment.mjs';
import {inspectRelease} from './release-audit.mjs';
import {readAdminStaticAssets} from './admin-static-assets.mjs';
const projectRoot=resolve(dirname(fileURLToPath(import.meta.url)),'..');
export const previewWorker='relaydesk-preview-3c7bd3fb';
export const reviewBaseCommit='141db10c779e9ac913051af5b0a78488960d9225';
export const normalizedHash=value=>createHash('sha256').update(value.replace(/\r\n/g,'\n')).digest('hex');
export async function checkReviewSource(root=projectRoot){
 const manifest=JSON.parse(await readFile(resolve(root,'docs/releases/dashboard-review-pricing-assets-candidate.json'),'utf8'));
 assert.equal(manifest.schemaVersion,2,'Unsupported review manifest');assert.equal(manifest.baseCommit,reviewBaseCommit,'Unexpected review base');
 assert.equal(manifest.dashboard,'2.5.51');assert.equal(manifest.agent,'2.6.21');assert.ok(Array.isArray(manifest.files)&&manifest.files.length>100,'Incomplete review source manifest');
 const paths=new Set();for(const file of manifest.files){assert.ok(typeof file.path==='string'&&!isAbsolute(file.path)&&!file.path.split(/[\\/]/).includes('..')&&!paths.has(file.path),'Invalid source path');assert.match(file.sha256,/^[a-f0-9]{64}$/);paths.add(file.path);assert.ok(['text-lf','bytes'].includes(file.encoding),'Unknown source encoding');const data=await readFile(resolve(root,file.path));assert.equal(file.encoding==='bytes'?createHash('sha256').update(data).digest('hex'):normalizedHash(data.toString('utf8')),file.sha256,'Review source differs: '+file.path+'. Use a fresh copy of the reviewed release baseline.');}
 const pkg=JSON.parse(await readFile(resolve(root,'package.json'),'utf8'));assert.equal(pkg.version,manifest.dashboard,'Review version mismatch');return manifest;
}
async function exists(path){try{await access(path);return true}catch{return false}}
export async function loadSavedPreview(directory){
 let resources;try{resources=JSON.parse(await readFile(resolve(directory,'resources.json'),'utf8'));validatePreviewResources(resources)}catch{throw Error('Saved preview identity is missing or invalid. Production D1 and other production identities are forbidden. Restore the original preview setup folder.')}assert.equal(resources.workerName,previewWorker,'Select the original relaydesk-preview-3c7bd3fb setup. No new environment will be created.');
 assert.ok(resources.deployed&&resources.keysCreated&&resources.bucketReady&&resources.origin,'Use the completed existing preview setup.');
 let secrets;try{secrets=JSON.parse(await readFile(resolve(directory,'secrets.json'),'utf8'));validatePreviewSecrets(secrets)}catch{throw Error('Saved preview keys are missing or invalid. Restore the original private setup folder; no key was rotated.')}return {resources,secrets};
}
export async function locateSavedPreview({root=projectRoot,home=homedir(),explicit=process.env.RELAYDESK_PREVIEW_STATE_DIR}={}){
 if(explicit){const directory=resolve(explicit);await loadSavedPreview(directory);return directory}
 const candidates=[resolve(root,'.relaydesk-preview'),resolve(home,'Downloads/RelayDesk-Isolated-Preview-Setup/RelayDesk-Preview-Setup/.relaydesk-preview'),resolve(home,'Downloads/RelayDesk-Preview-Setup/.relaydesk-preview'),resolve(home,'Downloads/RelayDesk-Isolated-Preview-Setup/.relaydesk-preview')];
 for(const directory of candidates){if(await exists(resolve(directory,'resources.json'))){await loadSavedPreview(directory);return directory}}
 throw Error('Existing preview setup was not found. Choose the old preview folder containing .relaydesk-preview/resources.json and secrets.json. No environment was created or key rotated.');
}
export async function verifyPreviewAssets(origin,assets,fetcher=fetch){
 assert.match(origin,/^https:\/\/review-relaydesk-preview-3c7bd3fb\.[a-z0-9-]+\.workers\.dev$/,'Unexpected staging origin');
 const home=await fetcher(origin+'/',{redirect:'error',signal:AbortSignal.timeout(20000)});assert.equal(home.status,200,'Staging homepage did not return HTTP 200');
 const entries=Object.entries(assets).filter(([path])=>/\.(js|css)$/.test(path));assert.ok(entries.length>1,'Built console assets are missing');
 for(const [path,asset] of entries){assert.ok(path.startsWith('/console-assets/')&&!path.includes('..'),'Unexpected console asset path');const response=await fetcher(origin+path,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});assert.equal(response.status,200,'Staging asset unavailable: '+path);assert.equal(createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex'),createHash('sha256').update(asset.body).digest('hex'),'Staging served a different console asset: '+path)}
 return entries.length;
}
export async function deployReview({root=projectRoot,stateDirectory,run,fetcher=fetch,assets}={}){
 validatePreviewBuildBranch();await checkReviewSource(root);const audit=await inspectRelease(root);assert.equal(audit.versions.dashboard,'2.5.51');assert.equal(audit.versions.native,'2.6.21');
 const {resources,secrets}=await loadSavedPreview(stateDirectory||await locateSavedPreview({root}));
 const productionConfig=await readFile(resolve(root,'wrangler.toml'));
 const origin=await executePreview(resources,secrets,{root,run});
 assert.ok(productionConfig.equals(await readFile(resolve(root,'wrangler.toml'))),'The production configuration changed unexpectedly');
 assets=assets||await readAdminStaticAssets(resolve(root,'dist/public-assets'));
 let verifiedAssets;try{verifiedAssets=await verifyPreviewAssets(origin,assets,fetcher)}catch(error){throw Error('Staging upload completed at '+origin+', but served-asset verification failed: '+error.message+'. Preserve the saved setup and keys; do not regenerate them. Production was not targeted.')}
 const report={schemaVersion:1,checkedAt:new Date().toISOString(),dashboard:'2.5.51',agent:'2.6.21',applicationCommit:audit.checkout.head,applicationTree:audit.checkout.tree,baseCommit:reviewBaseCommit,origin,workerName:resources.workerName,resourceName:resources.resourceName,databaseId:resources.databaseId,migrationCount:audit.migrations.count,verifiedAssets,scope:'Staging upload and served console assets verified. Production was not targeted. No owner, device, password, migration or key was created or changed by this runner.'};
 await mkdir(resolve(root,'.relaydesk-preview'),{recursive:true,mode:0o700});await writeFile(resolve(root,'.relaydesk-preview/review-report.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600});return report;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){try{
 assert.ok(Number(process.versions.node.split('.')[0])>=24,'Install Node.js 24 or newer first');
 const [mode,directory]=process.argv.slice(2);assert.ok(['source','check','locate','deploy'].includes(mode)&&process.argv.length<=4,'Usage: node scripts/dashboard-review.mjs source|check|locate|deploy [saved-state-directory]');
 if(mode==='source'){await checkReviewSource();console.log('Combined review source verified. No build or cloud request was made.')}
 else if(mode==='check'){await checkReviewSource();await inspectRelease();console.log('Combined Dashboard 2.5.51 source and build verified. Agent 2.6.21. No cloud request was made.')}
 else if(mode==='locate')console.log(await locateSavedPreview({explicit:directory||process.env.RELAYDESK_PREVIEW_STATE_DIR}));
 else{const report=await deployReview({stateDirectory:directory});console.log('Staging ready: '+report.origin+'\nDashboard 2.5.51 console assets verified ('+report.verifiedAssets+').\nSign in with your existing PREVIEW owner. Production logins/devices are separate.\nNo preview owner yet? Open '+report.origin+'/setup and use the ORIGINAL saved BOOTSTRAP_TOKEN locally. Never paste keys into chat.\nReview guide: docs/dashboard-review.md\nPrivate result: .relaydesk-preview/review-report.json')}
}catch(error){console.error(error.message);process.exitCode=1}}
