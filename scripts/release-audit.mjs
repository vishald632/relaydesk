import {readFile, readdir, mkdir, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {resolve, dirname} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const defaultRoot=resolve(dirname(fileURLToPath(import.meta.url)), '..');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');

// Filesystem-only validation. Never invokes Wrangler or a remote database.
export async function inspectMigrations(root=defaultRoot) {
  const files=(await readdir(resolve(root,'drizzle'))).filter(name=>name.endsWith('.sql')).sort();
  const journal=JSON.parse(await readFile(resolve(root,'drizzle/meta/_journal.json'),'utf8'));
  const baseline=JSON.parse(await readFile(resolve(root,'docs/releases/migration-baseline.json'),'utf8'));
  assert.equal(journal.dialect,'sqlite','Migration journal must describe SQLite');
  assert.equal(journal.version,'7','Unexpected journal format; review tooling compatibility');
  assert.ok(files.length>0,'No SQL migrations found');
  assert.equal(journal.entries.length,files.length,'SQL files and journal entries must match one-to-one');
  let previousWhen=-1;
  const migrations=[];
  for (const [index,file] of files.entries()) {
    assert.match(file,/^\d{4}_[a-z0-9_]+\.sql$/,'Invalid SQL migration name');
    assert.equal(Number(file.slice(0,4)),index,'Duplicate or missing migration number');
    const entry=journal.entries[index];
    assert.equal(entry.idx,index,'Journal indices must follow SQL migration order');
    assert.equal(entry.tag,file.slice(0,-4),'Journal tag must match its SQL filename');
    assert.equal(entry.version,'6','Unexpected SQLite migration entry version');
    assert.equal(entry.breakpoints,true,'SQL migration breakpoints must be enabled');
    assert.ok(Number.isSafeInteger(entry.when)&&entry.when>previousWhen,'Journal timestamps must increase');
    previousWhen=entry.when;
    migrations.push({file,sha256:digest(await readFile(resolve(root,'drizzle',file)))});
  }
  for (const frozen of baseline.migrations) {
    const actual=migrations.find(row=>row.file===frozen.file);
    assert.ok(actual,'An existing SQL migration was removed: '+frozen.file);
    assert.equal(actual.sha256,frozen.sha256,'An existing SQL migration changed: '+frozen.file+'. Use a new additive migration.');
  }
  assert.deepEqual(journal.entries.slice(0,baseline.originalJournalEntries.length),baseline.originalJournalEntries,'Existing journal entries must remain unchanged');
  const snapshots=(await readdir(resolve(root,'drizzle/meta'))).filter(name=>/^\d+_snapshot\.json$/.test(name)).sort();
  assert.deepEqual(journal.entries.slice(0,baseline.journalEntries.length),baseline.journalEntries,'Frozen journal entries must remain unchanged');
  return {baseline:{commit:baseline.sourceCommit,tree:baseline.sourceTree},snapshot:snapshots.at(-1)||null,snapshotCaution:'Journal repair does not regenerate schema snapshots. Review schema and migration history before using migration-generation tools.',count:files.length,last:files.at(-1),journalSha256:digest(await readFile(resolve(root,'drizzle/meta/_journal.json'))),migrations};
}

function git(root,args) {try{return execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()}catch{return null}}
export async function inspectRelease(root=defaultRoot) {
  const migrations=await inspectMigrations(root);
  const pkg=JSON.parse(await readFile(resolve(root,'package.json'),'utf8'));
  const lock=JSON.parse(await readFile(resolve(root,'package-lock.json'),'utf8'));
  assert.equal(lock.version,pkg.version,'Lockfile release version differs');
  assert.equal(lock.packages[''].version,pkg.version,'Lockfile root version differs');
  const nativeProps=await readFile(resolve(root,'agent/windows-native/Directory.Build.props'),'utf8');
  const nativeVersion=nativeProps.match(/<Version>(\d+\.\d+\.\d+)<\/Version>/)?.[1];
  assert.ok(nativeVersion,'Native version is missing');
  const metadata=await readFile(resolve(root,'worker/release-metadata.js'),'utf8');
  assert.ok(metadata.includes('DASHBOARD_VERSION = '+JSON.stringify(pkg.version)),'Dashboard metadata is stale; rebuild');
  assert.ok(metadata.includes('CURRENT_NATIVE_AGENT_VERSION = '+JSON.stringify(nativeVersion)),'Native metadata is stale; rebuild');
  const workerFiles=(await readdir(resolve(root,'worker'))).filter(name=>name.endsWith('.js')&&name!=='password-hash.js').sort();
  const builtModules=[];
  for (const file of workerFiles) {
    const source=await readFile(resolve(root,'worker',file));
    const built=await readFile(resolve(root,'dist/server',file));
    assert.equal(digest(built),digest(source),'Worker build is stale: '+file+'. Run npm run build.');
    builtModules.push({file,sha256:digest(built)});
  }
  const gates=JSON.parse(await readFile(resolve(root,'agent/windows-native/release-gates.json'),'utf8'));
  const gateNames=['windowsGraphicsCapture','hardwareH264Encoding','signedMsi','windows10Vm','windows11Vm','durableObjectBinding','nativeRealtimeTransport','electronRemovalApproved'];
  for (const name of gateNames)assert.equal(typeof gates[name],'boolean','Invalid native source gate: '+name);
  const config=await readFile(resolve(root,'wrangler.toml'),'utf8');
  const vars=config.match(/^\[vars\]\s*\n([\s\S]*?)(?=^\[|$(?![\s\S]))/m)?.[1]||'';
  function defaultFlag(name){return vars.match(new RegExp('^'+name+'\\s*=\\s*"(true|false)"','m'))?.[1]??'unknown'}
  return {
    schemaVersion:1,generatedAt:new Date().toISOString(),
    checkout:{head:git(root,['rev-parse','HEAD']),tree:git(root,['rev-parse','HEAD^{tree}']),clean:git(root,['status','--porcelain'])===''},
    runtime:{node:process.version,platform:process.platform,arch:process.arch},
    versions:{dashboard:pkg.version,native:nativeVersion},migrations,builtModules,
    bundledArtifacts:await Promise.all(['admin-ui-assets.js','password-hash.js','agent-assets.js'].map(async file=>({file,sha256:digest(await readFile(resolve(root,'dist/server',file)))}))),
    native:{sourceGates:gates,electronRemovalApproved:gates.electronRemovalApproved,productionInstallerQualification:'not_verified'},
    checkedInDefaults:{publicSignup:defaultFlag('PUBLIC_SIGNUP_ENABLED'),adminMfaRequired:defaultFlag('ADMIN_MFA_REQUIRED'),note:'These are source defaults, not observed deployed values.'},
    ci:{runId:process.env.GITHUB_RUN_ID||null,commit:process.env.GITHUB_SHA||null},
    unverified:['production_version_and_bindings','live_D1_migration_history','live_signup_and_MFA_flags','physical_Windows_reliability','production_installer_signature','payment_provider_activation'],
    scope:'Local source/build consistency only. This report is not authorization to deploy or native production qualification.'
  };
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try {
    const args=process.argv.slice(2);
    assert.ok(args.length===0||(args.length===2&&args[0]==='--output'),'Usage: node scripts/release-audit.mjs [--output FILE]');
    const report=await inspectRelease();
    if(args.length){const path=resolve(args[1]);await mkdir(dirname(path),{recursive:true});await writeFile(path,JSON.stringify(report,null,2)+'\n');console.log('Source/build audit report written: '+path)}
    else console.log(JSON.stringify(report,null,2));
  } catch(error){console.error('Release audit failed: '+error.message);process.exitCode=1}
}
