import assert from 'node:assert/strict';
import {mkdtemp,cp,readFile,writeFile,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {inspectMigrations,inspectRelease} from './release-audit.mjs';
const source=resolve(import.meta.dirname,'..');
const temporary=await mkdtemp(resolve(tmpdir(),'relaydesk-migration-audit-'));
try {
  await cp(resolve(source,'drizzle'),resolve(temporary,'drizzle'),{recursive:true});
  await cp(resolve(source,'docs/releases'),resolve(temporary,'docs/releases'),{recursive:true});
  const journalPath=resolve(temporary,'drizzle/meta/_journal.json');
  const original=await readFile(journalPath,'utf8');
  const baseline=await inspectMigrations(temporary);assert.ok(baseline.count>=28);assert.ok(baseline.migrations.some(row=>row.file==='0027_product_enquiries.sql'));
  const nextTag=String(baseline.count).padStart(4,'0')+'_fixture';
  const missing=JSON.parse(original);missing.entries.pop();await writeFile(journalPath,JSON.stringify(missing));
  await assert.rejects(inspectMigrations(temporary),/one-to-one/);
  const reordered=JSON.parse(original);[reordered.entries[24],reordered.entries[25]]=[reordered.entries[25],reordered.entries[24]];await writeFile(journalPath,JSON.stringify(reordered));
  await assert.rejects(inspectMigrations(temporary),/indices/);
  const duplicate=JSON.parse(original);duplicate.entries[24].when=duplicate.entries[23].when;await writeFile(journalPath,JSON.stringify(duplicate));
  await assert.rejects(inspectMigrations(temporary),/timestamps/);
  const changedHistory=JSON.parse(original);changedHistory.entries[20].when++;await writeFile(journalPath,JSON.stringify(changedHistory));
  await assert.rejects(inspectMigrations(temporary),/Frozen journal entries/);
  await writeFile(journalPath,original);
  const oldPath=resolve(temporary,'drizzle/0024_email_delivery.sql'),oldSql=await readFile(oldPath,'utf8');await writeFile(oldPath,oldSql+'\n-- rewritten historical migration\n');
  await assert.rejects(inspectMigrations(temporary),/existing SQL migration changed/);await writeFile(oldPath,oldSql);
  const next=JSON.parse(original);next.entries.push({idx:baseline.count,version:'6',when:next.entries.at(-1).when+1,tag:nextTag,breakpoints:true});
  await writeFile(journalPath,JSON.stringify(next));await writeFile(resolve(temporary,'drizzle/'+nextTag+'.sql'),'SELECT 1;\n');
  assert.equal((await inspectMigrations(temporary)).count,baseline.count+1,'A new additive migration with journal entry must be allowed');
  const report=await inspectRelease(source);assert.equal(report.native.productionInstallerQualification,'not_verified');
  // Production enables Starter trials. Preview and staging have separate deny-by-default checks.
  assert.equal(report.checkedInDefaults.publicSignup,'true');
  const config = await readFile(resolve(source,'wrangler.toml'),'utf8');
  assert.match(config,/^PUBLIC_SIGNUP_PLAN_ID = "starter"$/m);
  assert.match(config,/^PUBLIC_APP_URL = "https:\/\/support\.printnexas\.com"$/m);
  assert.equal(report.checkedInDefaults.adminMfaRequired,'false');
  await writeFile(journalPath,original);await rm(resolve(temporary,'drizzle/'+nextTag+'.sql'));
  for(const directory of ['worker','dist/server'])await cp(resolve(source,directory),resolve(temporary,directory),{recursive:true});
  for(const file of ['package.json','package-lock.json','agent/windows-native/Directory.Build.props','agent/windows-native/release-gates.json','wrangler.toml']){const path=resolve(temporary,file);await mkdir(resolve(path,'..'),{recursive:true});await cp(resolve(source,file),path);}
  const builtPath=resolve(temporary,'dist/server/index.js');await writeFile(builtPath,(await readFile(builtPath,'utf8'))+'\n// stale compiled output\n');
  await assert.rejects(inspectRelease(temporary),/Worker build is stale/);
  console.log('Release audit passed: missing/reordered journal entries, duplicate timestamps and rewritten SQL rejected; additive migration accepted; source/build consistency and unverified production evidence preserved.');
}finally{await rm(temporary,{recursive:true,force:true})}
