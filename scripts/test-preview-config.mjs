import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile,mkdir,access,cp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';
import {validatePreviewResources,validatePreviewSecrets,previewConfigs,executePreview,setupPreview,loadPreviewInputs,previewAccount,validatePreviewBuildBranch} from './preview-environment.mjs';
import {inspectRelease} from './release-audit.mjs';
const root=resolve(import.meta.dirname,'..');
const state={schemaVersion:1,accountId:previewAccount,workerName:'relaydesk-preview-a1b2c3d4',previewName:'review',resourceName:'relaydesk-preview-a1b2c3d4',databaseId:'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',origin:'https://review-relaydesk-preview-a1b2c3d4.fixture.workers.dev',bucketReady:true,keysCreated:true,deployed:true};
const secrets={RELAYDESK_SECURITY_KEY:Buffer.alloc(32,47).toString('base64url'),BOOTSTRAP_TOKEN:'b'.repeat(64)};
validatePreviewResources(state);validatePreviewSecrets(secrets);
const mediaFixture={REALTIME_SFU_APP_ID:'preview-sfu-fixture',REALTIME_SFU_BEARER_TOKEN:'fixture-sfu-token',REALTIME_TURN_KEY_ID:'preview-turn-fixture',REALTIME_TURN_API_TOKEN:'fixture-turn-token'};
validatePreviewSecrets({...secrets,...mediaFixture});
assert.throws(()=>validatePreviewSecrets({...secrets,REALTIME_SFU_APP_ID:mediaFixture.REALTIME_SFU_APP_ID}));
assert.throws(()=>validatePreviewSecrets({...secrets,...mediaFixture,REALTIME_TURN_API_TOKEN:' '}));
assert.throws(()=>validatePreviewSecrets({...secrets,...mediaFixture,UNREVIEWED_SECRET:'fixture'}));

validatePreviewBuildBranch({WORKERS_CI:'1',WORKERS_CI_BRANCH:'release/isolated-previews'});
validatePreviewBuildBranch({WORKERS_CI:'1',WORKERS_CI_BRANCH:'release/dashboard-review'});
validatePreviewBuildBranch({WORKERS_CI:'1',WORKERS_CI_BRANCH:'release/startup-relay-recovery'});
validatePreviewBuildBranch({WORKERS_CI:'1',WORKERS_CI_BRANCH:'release/consolidated-baseline-20261225'});
assert.throws(()=>validatePreviewBuildBranch({WORKERS_CI:'1',WORKERS_CI_BRANCH:'main'}),/not approved/);
assert.throws(()=>validatePreviewBuildBranch({WORKERS_CI:'1',WORKERS_CI_BRANCH:'feature/unreviewed'}),/not approved/);
for(const mutate of [s=>s.workerName='relaydesk-production',s=>s.accountId='another-account',s=>s.databaseId='218502ec-d2cd-4fc5-90f0-1de61e8397bd',s=>s.databaseId='00000000-0000-0000-0000-000000000000',s=>s.resourceName='relaydesk-production',s=>s.previewName='production',s=>s.origin='https://support.printnexas.com',s=>s.origin+='/?token=private',s=>s.routes=['support.printnexas.com'],s=>s.keysCreated='yes']){
 const changed=structuredClone(state);mutate(changed);assert.throws(()=>validatePreviewResources(changed));
}
assert.throws(()=>validatePreviewSecrets({...secrets,RESEND_API_KEY:'not-allowed'}));
assert.throws(()=>validatePreviewSecrets({...secrets,BOOTSTRAP_TOKEN:'short'}));
const config=previewConfigs(state,{root}).worker;
assert.equal(config.name,state.resourceName);assert.deepEqual(config.routes,[]);assert.equal(config.triggers,undefined);
assert.equal(config.previews.vars.PUBLIC_SIGNUP_ENABLED,'false');assert.equal(config.previews.vars.AUTH_MODE,'password');assert.equal(config.previews.vars.PUBLIC_APP_URL,state.origin);assert.equal(config.previews.vars.RESEND_API_KEY,undefined);
assert.deepEqual(config.previews.durable_objects.bindings,[{name:'SIGNAL_HUB',class_name:'DeviceSignalHub'}]);
assert.equal(config.previews.d1_databases[0].database_id,state.databaseId);assert.equal(config.previews.r2_buckets[0].bucket_name,state.resourceName);
assert.equal(config.vars,undefined);assert.equal(config.d1_databases,undefined);assert.ok(!JSON.stringify(config).includes('support.printnexas.com'));
const workspace=await mkdtemp(resolve(tmpdir(),'relaydesk-preview-test-'));
try{
 // A disposable copy exercises real build/migration inspection and key-file cleanup.
 for(const directory of ['worker','dist/server','drizzle','docs/releases'])await cp(resolve(root,directory),resolve(workspace,directory),{recursive:true});
 for(const file of ['package.json','package-lock.json','wrangler.toml','agent/windows-native/Directory.Build.props','agent/windows-native/release-gates.json']){await mkdir(resolve(workspace,file,'..'),{recursive:true});await cp(resolve(root,file),resolve(workspace,file));}
 const names=(await inspectRelease(workspace)).migrations.migrations.map(row=>row.file);
 let commands=[],secretPaths=[],fail=false,migrations=names,dbId=state.databaseId;
 const run=async args=>{
  commands.push(args);assert.ok(!args.includes('relaydesk-production'),'A command targeted production');
  if(args[0]==='d1'&&args[1]==='list')return JSON.stringify([{name:state.resourceName,uuid:dbId}]);
  if(args[0]==='r2')return '{}';
  if(args[0]==='d1'&&args[1]==='execute')return JSON.stringify([{results:migrations.map(name=>({name}))}]);
  assert.equal(args[0],'preview');assert.ok(args.includes('--ignore-base-config'));assert.equal(args[args.indexOf('--worker-name')+1],state.workerName);
  const path=args[args.indexOf('--secrets-file')+1];secretPaths.push(path);assert.deepEqual(JSON.parse(await readFile(path,'utf8')),secrets);
  const worker=JSON.parse(await readFile(args[args.indexOf('--config')+1],'utf8'));assert.equal(worker.previews.d1_databases[0].database_id,state.databaseId);
  if(fail)throw Error('Synthetic upload interruption');
  return JSON.stringify({preview:{urls:[state.origin]},deployment:{urls:[]}});
 };
 assert.equal(await executePreview(state,secrets,{root:workspace,run}),state.origin);
 for(const path of secretPaths)await assert.rejects(access(path));
 const readConfig=createRequire(import.meta.url)('wrangler').unstable_readConfig;
 const parsed=readConfig({config:resolve(workspace,'.relaydesk-preview/wrangler.preview.json')},{hideWarnings:true});
 assert.equal(parsed.previews.durable_objects.bindings[0].name,'SIGNAL_HUB','Pinned Wrangler must recognize the generated preview binding');
 fail=true;await assert.rejects(executePreview(state,secrets,{root:workspace,run}),/Synthetic upload/);
 for(const path of secretPaths)await assert.rejects(access(path));
 fail=false;commands=[];dbId='ffffffff-bbbb-4ccc-8ddd-eeeeeeeeeeee';await assert.rejects(executePreview(state,secrets,{root:workspace,run}),/D1 ID/);assert.equal(commands.some(args=>args[1]==='execute'),false,'A mismatched resource ID must be rejected before reading its schema');
 dbId=state.databaseId;migrations=names.slice(0,-1);commands=[];await assert.rejects(executePreview(state,secrets,{root:workspace,run}),/migrations are incomplete/);assert.equal(commands.some(args=>args[0]==='preview'),false);
 await assert.rejects(loadPreviewInputs(workspace,{RELAYDESK_PREVIEW_RESOURCES:JSON.stringify(state)}),/setup is missing or invalid/);
 assert.deepEqual(await loadPreviewInputs(workspace,{RELAYDESK_PREVIEW_RESOURCES:JSON.stringify(state),RELAYDESK_PREVIEW_SECRETS:JSON.stringify(secrets)}),{resources:state,secrets});
 // Fresh setup provisions only its named staging resources; retry preserves identities and keys.
 await rm(resolve(workspace,'.relaydesk-preview'),{recursive:true,force:true});
 let exists=false,createdD1=0,createdR2=0,uploads=0;const uploadedKeys=[];
 const setupRun=async args=>{
  const current=JSON.parse(await readFile(resolve(workspace,'.relaydesk-preview/resources.json'),'utf8'));
  assert.ok(!args.includes('relaydesk-production'));
  if(args[0]==='d1'&&args[1]==='list')return JSON.stringify(exists?[{name:current.resourceName,uuid:state.databaseId}]:[]);
  if(args[0]==='d1'&&args[1]==='create'){exists=true;createdD1++;assert.equal(args[2],current.resourceName);assert.ok(args.includes('--no-update-config'));return '{}'}
  if(args[0]==='r2'){assert.equal(args[3],current.resourceName);if(args[2]==='create')createdR2++;return '{}'}
  if(args[0]==='d1'){
   const configuration=JSON.parse(await readFile(args[args.indexOf('--config')+1],'utf8'));assert.equal(configuration.d1_databases[0].binding,'PREVIEW_DB');assert.equal(configuration.d1_databases[0].database_id,state.databaseId);
   if(args[1]==='execute')return JSON.stringify([{results:names.map(name=>({name}))}]);
   assert.deepEqual(args.slice(0,4),['d1','migrations','apply','PREVIEW_DB']);return '{}';
  }
  assert.equal(args[0],'preview');uploads++;
  const keys=JSON.parse(await readFile(args[args.indexOf('--secrets-file')+1],'utf8'));validatePreviewSecrets(keys);uploadedKeys.push(keys);
  const configuration=JSON.parse(await readFile(args[args.indexOf('--config')+1],'utf8'));assert.equal(configuration.previews.vars.PUBLIC_APP_URL,uploads===1?'':current.origin);
  return JSON.stringify({preview:{urls:['https://review-'+current.workerName+'.fixture.workers.dev']},deployment:{urls:[]}});
 };
 const created=await setupPreview({root:workspace,run:setupRun});assert.ok(created.origin.endsWith('.workers.dev'));assert.equal(uploads,2);
 const resumed=await setupPreview({root:workspace,run:setupRun});assert.equal(resumed.origin,created.origin);assert.equal(createdD1,1);assert.equal(createdR2,1);assert.equal(uploads,3);assert.deepEqual(uploadedKeys[0],uploadedKeys[2],'Retry must preserve preview keys');
 await rm(resolve(workspace,'.relaydesk-preview/secrets.json'));
 await writeFile(resolve(workspace,'.relaydesk-preview/resources.json'),JSON.stringify(state));
 let remoteCalled=false;await assert.rejects(setupPreview({root:workspace,run:async()=>{remoteCalled=true;return '{}'}}),/keys are missing/);assert.equal(remoteCalled,false,'Missing existing keys must never be rotated or trigger remote calls');
 console.log('Preview isolation passed: production identities/origins and extra secrets rejected; pinned Wrangler parses config; remote ID/migration checks, missing-key protection and upload-key cleanup passed. No cloud request was made.');
}finally{await rm(workspace,{recursive:true,force:true})}
