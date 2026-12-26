import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,rename,rm,mkdtemp} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {resolve,dirname,relative,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {inspectRelease} from './release-audit.mjs';

export const previewAccount='978d2a48cd9ed3c273dcec6ec04fc908';
export const productionWorker='relaydesk-production';
export const wranglerVersion='4.155.0';
export const previewSourceBranch='release/dashboard-review';
export const previewSourceBranches=Object.freeze([previewSourceBranch,'release/isolated-previews','release/startup-relay-recovery','release/consolidated-baseline-20261225']);
export function validatePreviewBuildBranch(env=process.env){
  if(env.WORKERS_CI)assert.ok(previewSourceBranches.includes(env.WORKERS_CI_BRANCH),'This Cloudflare build branch is not approved for the preview resource pair');
}
const productionDatabase='218502ec-d2cd-4fc5-90f0-1de61e8397bd';
const projectRoot=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const allowedFields=['schemaVersion','accountId','workerName','previewName','resourceName','databaseId','origin','bucketReady','keysCreated','deployed'];
const previewBillingKeys=['RAZORPAY_MODE','RAZORPAY_CHECKOUT_ENABLED','RAZORPAY_KEY_ID','RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET','RAZORPAY_ACCOUNT_ID','RAZORPAY_PLANS'];
// Optional isolated media credentials; never copy any production Realtime key.
const previewMediaKeys=['REALTIME_SFU_APP_ID','REALTIME_SFU_BEARER_TOKEN','REALTIME_TURN_KEY_ID','REALTIME_TURN_API_TOKEN'];

export function validatePreviewResources(value,{pending=false}={}) {
  assert.ok(value&&typeof value==='object'&&!Array.isArray(value),'Preview resources must be an object');
  assert.ok(Object.keys(value).every(key=>allowedFields.includes(key)),'Unexpected preview resource setting');
  assert.equal(value.schemaVersion,1,'Unsupported preview resource format');
  assert.equal(value.accountId,previewAccount,'Preview account mismatch');
  assert.match(value.resourceName||'',/^relaydesk-preview-[a-f0-9]{8}$/,'Invalid preview resource name');
  assert.equal(value.workerName,value.resourceName,'Preview host must be the separate preview resource name');
  assert.notEqual(value.workerName,productionWorker,'Production Worker is forbidden');
  assert.equal(value.previewName,'review','Unexpected preview name');
  for(const flag of ['bucketReady','keysCreated','deployed'])assert.equal(typeof value[flag],'boolean','Invalid setup flag: '+flag);
  if(!pending||value.databaseId){
    assert.match(value.databaseId||'',/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i,'A real preview D1 ID is required');
    assert.notEqual(value.databaseId.toLowerCase(),productionDatabase,'Production D1 is forbidden');
    assert.notEqual(value.databaseId,'00000000-0000-0000-0000-000000000000','Placeholder D1 is forbidden');
  }
  if(value.origin){
    const origin=new URL(value.origin);
    assert.equal(origin.protocol,'https:','Preview requires HTTPS');
    assert.equal(origin.origin,value.origin,'Preview origin cannot contain a path, query, credentials or trailing slash');
    assert.equal(origin.hostname.split('.').length,4,'Unexpected preview host');
    assert.ok(origin.hostname.startsWith(value.previewName+'-'+value.workerName+'.')&&origin.hostname.endsWith('.workers.dev'),'Use this Preview’s workers.dev origin, never production');
  }
  return value;
}

export function validatePreviewSecrets(value) {
  const keys=Object.keys(value||{});
  const base=['BOOTSTRAP_TOKEN','RELAYDESK_SECURITY_KEY'];
  const billing=keys.some(key=>previewBillingKeys.includes(key));
  const media=keys.some(key=>previewMediaKeys.includes(key));
  assert.deepEqual(keys.sort(),[...base,...(billing?previewBillingKeys:[]),...(media?previewMediaKeys:[])].sort(),'Use preview credentials and optional complete test billing/isolated media configurations');
  if (media) {
    for (const id of ['REALTIME_SFU_APP_ID','REALTIME_TURN_KEY_ID'])
      assert.ok(typeof value[id]==='string'&&/^[A-Za-z0-9_-]{8,200}$/.test(value[id]),'Invalid or missing isolated Realtime identifier');
    for (const token of ['REALTIME_SFU_BEARER_TOKEN','REALTIME_TURN_API_TOKEN'])
      assert.ok(typeof value[token]==='string'&&value[token].length>=8&&value[token].length<=1024&&!/\s/.test(value[token]),'Invalid or missing isolated Realtime token');
  }
  assert.match(value.BOOTSTRAP_TOKEN||'',/^[a-f0-9]{64}$/,'Invalid preview bootstrap token');
  assert.match(value.RELAYDESK_SECURITY_KEY||'',/^[A-Za-z0-9_-]{43}$/,'Invalid preview security key');
  assert.equal(Buffer.from(value.RELAYDESK_SECURITY_KEY,'base64url').length,32,'Invalid preview security key length');
  if (billing) {
    assert.ok(value.RAZORPAY_MODE==='test'&&['true','false'].includes(value.RAZORPAY_CHECKOUT_ENABLED),'Preview billing requires test mode and an explicit checkout switch');
    assert.ok(typeof value.RAZORPAY_KEY_ID==='string'&&/^rzp_test_[A-Za-z0-9]+$/.test(value.RAZORPAY_KEY_ID),'Preview requires a Razorpay test key');
    assert.ok(['RAZORPAY_KEY_SECRET','RAZORPAY_WEBHOOK_SECRET'].every(key=>typeof value[key]==='string'&&value[key].length>0&&value[key].length<=256),'Missing or invalid Razorpay secrets');
    assert.ok(typeof value.RAZORPAY_ACCOUNT_ID==='string'&&/^acc_[A-Za-z0-9]+$/.test(value.RAZORPAY_ACCOUNT_ID),'Invalid Razorpay test account');
    let plans;
    try {plans=JSON.parse(value.RAZORPAY_PLANS)} catch {throw Error('Invalid Razorpay test plan mapping');}
    assert.ok(plans&&typeof plans==='object'&&!Array.isArray(plans)&&Object.entries(plans).length>0&&Object.entries(plans).length<=30&&
      Object.entries(plans).every(([id,plan])=>/^[A-Za-z0-9_-]{1,60}$/.test(id)&&typeof plan==='string'&&/^plan_[A-Za-z0-9]+$/.test(plan)),
      'Invalid Razorpay test plan mapping');
  }
  return value;
}

export function previewConfigs(resources,{root=projectRoot,directory=resolve(root,'.relaydesk-preview')}={}) {
  validatePreviewResources(resources);
  const pathTo=path=>relative(directory,resolve(root,path)).split(sep).join('/');
  return {
    worker:{name:resources.workerName,account_id:previewAccount,main:pathTo('dist/server/index.js'),compatibility_date:'2026-10-05',routes:[],workers_dev:true,preview_urls:true,
      migrations:[{tag:'v1-device-signal-hub',new_sqlite_classes:['DeviceSignalHub']}],
      previews:{vars:{AUTH_MODE:'password',REALTIME_WARM_IDLE_SECONDS:'60',PUBLIC_APP_URL:resources.origin||'',PUBLIC_SIGNUP_ENABLED:'false',ADMIN_MFA_REQUIRED:'false',PUBLIC_SIGNUP_PLAN_ID:'starter',INSTALLER_PUBLICATION_MODE:'controlled-test'},
        d1_databases:[{binding:'DB',database_name:resources.resourceName,database_id:resources.databaseId}],
        r2_buckets:[{binding:'BUCKET',bucket_name:resources.resourceName}],
        durable_objects:{bindings:[{name:'SIGNAL_HUB',class_name:'DeviceSignalHub'}]}}},
    migrations:{name:resources.resourceName,account_id:previewAccount,compatibility_date:'2026-10-05',d1_databases:[{binding:'PREVIEW_DB',database_name:resources.resourceName,database_id:resources.databaseId,migrations_dir:pathTo('drizzle')}]}
  };
}

async function readJson(path,fallback){try{return JSON.parse(await readFile(path,'utf8'))}catch(error){if(error.code==='ENOENT'&&fallback!==undefined)return fallback;if(error instanceof SyntaxError)throw Error('Invalid local preview JSON. Restore the original setup files; no key was rotated.');throw error}}
async function save(path,value){await writeFile(path+'.tmp',JSON.stringify(value,null,2)+'\n',{mode:0o600});await rename(path+'.tmp',path)}
function createRunner(root,secrets={}){
  const require=createRequire(import.meta.url),pkg=require.resolve('wrangler/package.json');
  const childEnv={...process.env,CLOUDFLARE_ACCOUNT_ID:previewAccount,CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV:'false',WRANGLER_SEND_METRICS:'false',NO_COLOR:'1'};
  delete childEnv.CLOUDFLARE_ENV;
  return async args=>{
    assert.equal((await readJson(pkg)).version,wranglerVersion,'Run npm ci to install the pinned Wrangler');
    const result=spawnSync(process.execPath,[resolve(dirname(pkg),'bin/wrangler.js'),...args],{cwd:root,env:childEnv,encoding:'utf8',maxBuffer:8*1024*1024,timeout:180000});
    if(result.error||result.status!==0){
      let detail=(result.stderr||result.stdout||result.error?.message||'Cloudflare command failed').slice(-6000);
      for(const secret of Object.values(secrets))if(secret)detail=detail.replaceAll(secret,'[redacted]');
      throw Error(args.slice(0,2).join(' ')+': '+detail);
    }
    return result.stdout||'';
  };
}
async function writeConfigs(root,resources){
  const directory=resolve(root,'.relaydesk-preview');await mkdir(directory,{recursive:true,mode:0o700});
  const configs=previewConfigs(resources,{root,directory});
  const workerPath=resolve(directory,'wrangler.preview.json'),migrationPath=resolve(directory,'wrangler.migrations.json');
  await save(workerPath,configs.worker);await save(migrationPath,configs.migrations);
  return {workerPath,migrationPath,directory};
}
export async function checkPreviewMigrations(root,resources,run,paths){
  validatePreviewResources(resources);
  const databases=JSON.parse(await run(['d1','list','--json']));
  assert.ok(Array.isArray(databases)&&databases.some(row=>row.name===resources.resourceName&&row.uuid===resources.databaseId),'The D1 ID does not belong to the named preview database');
  await run(['r2','bucket','info',resources.resourceName,'--json']);
  const {migrations}=await inspectRelease(root);
  const response=JSON.parse(await run(['d1','execute','PREVIEW_DB','--remote','--config',paths.migrationPath,'--command','SELECT name FROM d1_migrations ORDER BY name','--json']));
  assert.ok(Array.isArray(response),'Unexpected preview migration response');
  const applied=new Set(response.flatMap(row=>row.results||[]).map(row=>row.name));
  assert.ok(migrations.migrations.every(row=>applied.has(row.file)),'Preview migrations are incomplete. Run npm run preview:setup locally; production was not targeted.');
  assert.equal(applied.size,migrations.migrations.length,'Preview database history is ahead of or different from this source. Use matching preview resources.');
}
function resultOrigin(value,resources){
  if(typeof value==='string'){
    try{const candidate={...resources,origin:new URL(value).origin};validatePreviewResources(candidate);return candidate.origin}catch{return null}
  }
  if(value&&typeof value==='object')for(const child of Object.values(value)){const found=resultOrigin(child,resources);if(found)return found}
  return null;
}
export async function executePreview(resources,secrets,{root=projectRoot,run,discoverOrigin=false}={}){
  validatePreviewResources(resources);validatePreviewSecrets(secrets);
  assert.ok(discoverOrigin||resources.origin,'Complete preview:setup first so the Preview origin is known');
  run=run||createRunner(root,secrets);
  const paths=await writeConfigs(root,resources);await checkPreviewMigrations(root,resources,run,paths);
  const privateDir=await mkdtemp(resolve(paths.directory,'upload-'));
  const secretPath=resolve(privateDir,'secrets.json');
  try{
    await writeFile(secretPath,JSON.stringify(secrets),{mode:0o600});
    const output=await run(['preview','--config',paths.workerPath,'--worker-name',resources.workerName,'--name',resources.previewName,'--ignore-base-config','--secrets-file',secretPath,'--json']);
    const response=JSON.parse(output),origin=resultOrigin(response,resources);
    assert.ok(origin,'Preview uploaded but its expected workers.dev URL was not returned. Preserve local state and inspect the Preview; do not rotate its keys.');
    if(resources.origin)assert.equal(origin,resources.origin,'Preview origin changed unexpectedly');
    return origin;
  }finally{await rm(privateDir,{recursive:true,force:true})}
}
export async function setupPreview({root=projectRoot,run}={}){
  const directory=resolve(root,'.relaydesk-preview');await mkdir(directory,{recursive:true,mode:0o700});
  const statePath=resolve(directory,'resources.json'),secretPath=resolve(directory,'secrets.json');
  let resources=await readJson(statePath,null);
  if(!resources){const suffix=randomBytes(4).toString('hex');resources={schemaVersion:1,accountId:previewAccount,workerName:'relaydesk-preview-'+suffix,previewName:'review',resourceName:'relaydesk-preview-'+suffix,databaseId:null,origin:null,bucketReady:false,keysCreated:false,deployed:false};await save(statePath,resources)}
  validatePreviewResources(resources,{pending:true});
  let secrets=await readJson(secretPath,null);
  assert.ok(secrets||!resources.keysCreated&&!resources.deployed,'Preview keys are missing. Refusing to rotate them. Restore the original local setup files.');
  if(!secrets){secrets={RELAYDESK_SECURITY_KEY:randomBytes(32).toString('base64url'),BOOTSTRAP_TOKEN:randomBytes(32).toString('hex')};await save(secretPath,secrets)}
  validatePreviewSecrets(secrets);resources.keysCreated=true;await save(statePath,resources);
  run=run||createRunner(root,secrets);
  await inspectRelease(root);
  const databases=()=>run(['d1','list','--json']).then(JSON.parse);
  let database=(await databases()).find(row=>row.name===resources.resourceName);
  if(!database){assert.ok(!resources.databaseId,'Saved preview database is missing; refusing to replace it');await run(['d1','create',resources.resourceName,'--no-update-config']);database=(await databases()).find(row=>row.name===resources.resourceName)}
  assert.ok(database?.uuid,'Preview database was not confirmed');
  if(resources.databaseId)assert.equal(resources.databaseId,database.uuid,'Saved preview database identity differs');
  resources.databaseId=database.uuid;validatePreviewResources(resources);await save(statePath,resources);
  const paths=await writeConfigs(root,resources);
  if(!resources.bucketReady){await run(['r2','bucket','create',resources.resourceName]);resources.bucketReady=true;await save(statePath,resources)}
  await run(['r2','bucket','info',resources.resourceName,'--json']);
  await run(['d1','migrations','apply','PREVIEW_DB','--remote','--config',paths.migrationPath]);
  const origin=await executePreview(resources,secrets,{root,run,discoverOrigin:!resources.origin});
  const first=!resources.origin;resources.origin=origin;resources.deployed=true;await save(statePath,resources);
  if(first)await executePreview(resources,secrets,{root,run});
  return {origin,statePath,secretPath};
}
export async function loadPreviewInputs(root=projectRoot,env=process.env){
  const hasEnvironment=env.RELAYDESK_PREVIEW_RESOURCES!==undefined||env.RELAYDESK_PREVIEW_SECRETS!==undefined;
  try{
    const resources=hasEnvironment?JSON.parse(env.RELAYDESK_PREVIEW_RESOURCES):await readJson(resolve(root,'.relaydesk-preview/resources.json'));
    const secrets=hasEnvironment?JSON.parse(env.RELAYDESK_PREVIEW_SECRETS):await readJson(resolve(root,'.relaydesk-preview/secrets.json'));
    validatePreviewResources(resources);validatePreviewSecrets(secrets);return {resources,secrets};
  }catch{throw Error('Preview setup is missing or invalid. Run preview:setup after Cloudflare login, then configure the two preview-only build variables. Do not supply production resources or keys.')}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{
    assert.ok(Number(process.versions.node.split('.')[0])>=24,'Install Node.js 24 or newer first');
    assert.equal(process.argv.length,3,'Usage: node scripts/preview-environment.mjs setup|deploy|validate');
    const mode=process.argv[2];assert.ok(['setup','deploy','validate'].includes(mode),'Unknown preview operation');
    if(mode==='setup'){
      assert.ok(process.env.RELAYDESK_PREVIEW_RESOURCES===undefined&&process.env.RELAYDESK_PREVIEW_SECRETS===undefined,'Run setup locally without build environment inputs');
      const result=await setupPreview();console.log('Preview ready: '+result.origin+'\nCreate a separate test owner at '+result.origin+'/setup\nResource settings: '+result.statePath+'\nPrivate preview keys: '+result.secretPath+'\nKeep these keys private. Configure the preview-only build variables from these local files.');
    }else{
      if(mode==='deploy')validatePreviewBuildBranch();
      const {resources,secrets}=await loadPreviewInputs();
      if(mode==='validate'){await inspectRelease();await writeConfigs(projectRoot,resources);console.log('Preview configuration validated locally. No cloud resource was changed.')}
      else console.log('Preview ready: '+await executePreview(resources,secrets));
    }
  }catch(error){console.error(error.message);process.exitCode=1}
}
