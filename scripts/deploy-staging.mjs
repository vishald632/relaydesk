import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {createHash,randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const account='978d2a48cd9ed3c273dcec6ec04fc908';
const productionDatabase='218502ec-d2cd-4fc5-90f0-1de61e8397bd';
const stateDirectory=resolve(root,'.relaydesk-staging');
const configPath=resolve(root,'wrangler.staging.json');
const placeholderDatabase='00000000-0000-4000-8000-000000000035';

export function stagingConfig(state){
  const config={name:state.name,main:'dist/server/index.js',compatibility_date:'2026-10-05',account_id:account,workers_dev:true,preview_urls:false,routes:[],
    assets:{directory:'dist/public-assets',binding:'ASSETS',run_worker_first:false,html_handling:'none',not_found_handling:'none'},
    vars:{AUTH_MODE:'password',REALTIME_WARM_IDLE_SECONDS:'60',PUBLIC_SIGNUP_ENABLED:'false',ADMIN_MFA_REQUIRED:'false',PUBLIC_SIGNUP_PLAN_ID:'starter',...(state.url?{PUBLIC_APP_URL:state.url}:{})},
    d1_databases:[{binding:'DB',database_name:state.name,database_id:state.databaseId||placeholderDatabase,migrations_dir:'drizzle'}],
    r2_buckets:[{binding:'BUCKET',bucket_name:state.name}],
    durable_objects:{bindings:[{name:'SIGNAL_HUB',class_name:'DeviceSignalHub'}]},
    migrations:[{tag:'v1-device-signal-hub',new_sqlite_classes:['DeviceSignalHub']}],
    triggers:{crons:['0 * * * *','*/5 * * * *']}};
  assertStagingConfig(config);return config;
}

export function assertStagingConfig(c){
  const fail=()=>{throw Error('Staging isolation check failed. No deployment is allowed.');};
  if(!/^relaydesk-staging-2535-[a-f0-9]{8}$/.test(c.name)||c.account_id!==account||c.routes?.length!==0||!c.workers_dev||c.preview_urls!==false||c.env)fail();
  if(c.assets?.directory!=='dist/public-assets'||c.assets?.binding!=='ASSETS'||c.assets?.run_worker_first!==false||c.assets?.html_handling!=='none'||c.assets?.not_found_handling!=='none')fail();
  const db=c.d1_databases?.[0],bucket=c.r2_buckets?.[0];
  if(c.d1_databases?.length!==1||db.binding!=='DB'||db.database_name!==c.name||db.database_id===productionDatabase||!/^[a-f0-9-]{36}$/.test(db.database_id)||db.migrations_dir!=='drizzle')fail();
  if(c.r2_buckets?.length!==1||bucket.binding!=='BUCKET'||bucket.bucket_name!==c.name)fail();
  if(c.vars?.PUBLIC_SIGNUP_ENABLED!=='false'||c.vars?.AUTH_MODE!=='password'||Object.keys(c.vars).some(k=>/SECRET|TOKEN|KEY|RESEND/.test(k)))fail();
  if(c.vars.PUBLIC_APP_URL){const u=new URL(c.vars.PUBLIC_APP_URL);if(u.protocol!=='https:'||u.hostname.split('.')[0]!==c.name||!u.hostname.endsWith('.workers.dev')||u.origin!==c.vars.PUBLIC_APP_URL)fail();}
}

async function readJson(path,fallback){try{return JSON.parse(await readFile(path,'utf8'));}catch(e){if(e.code==='ENOENT')return fallback;throw e;}}
async function save(path,value){await writeFile(path+'.tmp',JSON.stringify(value,null,2)+'\n',{mode:0o600});await rename(path+'.tmp',path);}
async function verifyRelease(){
  const manifest=await readJson(resolve(root,'release-sha256.json'),null);
  if(!manifest||manifest.files)throw Error('Use the complete staging ZIP with its release manifest.');
  const required=['scripts/deploy-staging.mjs','scripts/deploy-staging.ps1','package.json','wrangler.toml','dist/server/index.js','dist/server/admin-ui-assets.js','drizzle/0027_product_enquiries.sql'];
  for(const path of required)if(!manifest[path])throw Error('Staging release manifest is incomplete.');
  for(const [path,hash] of Object.entries(manifest)){
    if(path.startsWith('/')||path.split(/[\\/]/).includes('..'))throw Error('Invalid manifest path.');
    const bytes=await readFile(resolve(root,path));if(createHash('sha256').update(bytes).digest('hex')!==hash)throw Error('Release file changed: '+path+'. Extract a fresh staging ZIP.');
  }
  if((await readJson(resolve(root,'package.json'))).version!=='2.5.36')throw Error('Unexpected release version.');
}

export async function deployStaging(){
  if(Number(process.versions.node.split('.')[0])<24)throw Error('Node.js 24 or later is required.');
  await verifyRelease();
  const require=createRequire(import.meta.url),wranglerPackage=require.resolve('wrangler/package.json');
  if((await readJson(wranglerPackage)).version!=='4.150.0')throw Error('Install wrangler@4.150.0 using the staging PowerShell script.');
  const wrangler=resolve(dirname(wranglerPackage),'bin/wrangler.js');
  const childEnv={...process.env,CLOUDFLARE_ACCOUNT_ID:account,CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV:'false',WRANGLER_SEND_METRICS:'false',NO_COLOR:'1'};
  delete childEnv.CLOUDFLARE_ENV;
  function run(args,{capture=false}={}){
    const result=spawnSync(process.execPath,[wrangler,...args,'--config',configPath],{cwd:root,env:childEnv,encoding:'utf8',maxBuffer:8*1024*1024,stdio:capture?['ignore','pipe','pipe']:'inherit'});
    if(result.error)throw result.error;
    if(result.status!==0){if(capture){process.stderr.write(result.stderr||'');process.stderr.write(result.stdout||'');}throw Error('Cloudflare command failed: '+args.slice(0,3).join(' ')+'. Stopped; production was not targeted.');}
    if(capture&&result.stderr)process.stderr.write(result.stderr);return result.stdout||'';
  }
  await mkdir(stateDirectory,{recursive:true,mode:0o700});
  const statePath=resolve(stateDirectory,'state.json');
  const state=await readJson(statePath,{name:'relaydesk-staging-2535-'+randomBytes(4).toString('hex')});
  const config=()=>stagingConfig(state);
  async function writeConfig(){await save(configPath,config());await save(statePath,state);}
  await writeConfig();
  console.log('STAGING ONLY: '+state.name+'; separate D1/R2/Durable Objects; no production route.');
  run(['deploy','--dry-run']);
  run(['login']);run(['whoami']);
  function databases(){const rows=JSON.parse(run(['d1','list','--json'],{capture:true}));if(!Array.isArray(rows))throw Error('Unexpected database listing.');return rows;}
  let db=databases().find(row=>row.name===state.name);
  if(!db){if(state.databaseId)throw Error('Saved staging database is missing. Stopped without replacing it.');run(['d1','create',state.name,'--no-update-config']);db=databases().find(row=>row.name===state.name);}
  if(!db?.uuid||state.databaseId&&state.databaseId!==db.uuid)throw Error('Staging database identity mismatch.');
  state.databaseId=db.uuid;await writeConfig();
  if(!state.bucketReady){run(['r2','bucket','create',state.name]);state.bucketReady=true;await writeConfig();}
  run(['r2','bucket','info',state.name,'--json'],{capture:true});
  run(['d1','migrations','apply','DB','--remote']);
  const applied=JSON.parse(run(['d1','execute','DB','--remote','--command','SELECT name FROM d1_migrations ORDER BY name','--json'],{capture:true}));
  if(!applied.some(row=>row.results?.some(m=>m.name==='0027_product_enquiries.sql')))throw Error('Staging migration 0027 was not confirmed.');
  const secretPath=resolve(stateDirectory,'deploy-secrets.json');
  let secrets=await readJson(secretPath,null);
  if(!secrets){if(state.deployed||state.keysCreated)throw Error('Local staging keys are missing. Refusing to rotate existing keys.');secrets={RELAYDESK_SECURITY_KEY:randomBytes(32).toString('base64url'),BOOTSTRAP_TOKEN:randomBytes(32).toString('hex')};await save(secretPath,secrets);await writeFile(resolve(stateDirectory,'bootstrap-token.txt'),secrets.BOOTSTRAP_TOKEN+'\n',{mode:0o600});state.keysCreated=true;await save(statePath,state);}
  if(!/^[a-f0-9]{64}$/.test(secrets.BOOTSTRAP_TOKEN)||Buffer.from(secrets.RELAYDESK_SECURITY_KEY,'base64url').length!==32||Object.keys(secrets).some(k=>!['RELAYDESK_SECURITY_KEY','BOOTSTRAP_TOKEN'].includes(k)))throw Error('Unexpected staging keys; deployment stopped.');
  const output=run(['deploy','--secrets-file',secretPath],{capture:true});process.stdout.write(output);
  state.deployed=true;await save(statePath,state);
  const match=output.match(new RegExp('https://'+state.name+'\\.[a-z0-9-]+\\.workers\\.dev','i'));
  if(!match)throw Error('Worker uploaded but staging URL was not found. Keep the local state and share the CLI error.');
  if(state.url&&state.url!==match[0])throw Error('Staging URL changed unexpectedly.');
  state.url=match[0];await writeConfig();
  // The workers.dev account subdomain is only known after the first upload.
  run(['deploy','--secrets-file',secretPath]);
  const login=await fetch(state.url+'/login',{redirect:'manual',signal:AbortSignal.timeout(20000)});
  if(login.status!==200)throw Error('Staging uploaded; login smoke check returned '+login.status+'.');
  const fixture=await fetch(state.url+'/__test/subscriptions/start',{redirect:'manual',signal:AbortSignal.timeout(20000)});
  if(fixture.status!==404)throw Error('Unexpected test-fixture route response.');
  console.log('\nStaging deployment complete: '+state.url+'\nCreate your separate staging owner at '+state.url+'/setup');
  console.log('The setup token is in .relaydesk-staging/bootstrap-token.txt on this PC. Keep that file private.');
  console.log('Use a new staging password. Production users/devices were not copied. Email and live video still need staging credentials.');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){deployStaging().catch(error=>{console.error(error.message);process.exitCode=1;});}
