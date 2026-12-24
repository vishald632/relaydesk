// One local-only release rehearsal for CI and developer machines. Windows
// packaging and physical acceptance remain separate, required release evidence.
import {spawn} from 'node:child_process';
import {mkdir, mkdtemp, rm, writeFile, readFile, readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';

process.chdir(resolve(import.meta.dirname,'..'));
const report='test-results/release-checks.json';
await mkdir('test-results',{recursive:true});
const workspace=await mkdtemp(join(tmpdir(),'relaydesk-qa-'));
const checks=[];
async function record(complete=false) {
  const status=!complete?'incomplete':checks.some(row=>!row.passed)?'failed':'passed';
  await writeFile(report,JSON.stringify({
    commit:process.env.GITHUB_SHA||null, automated:status, checks,
    requiredSeparately:['Windows build and policy tests','Signed installer and Windows 10/11 acceptance','Live service checks on the matching staging deployment']
  },null,2)+'\n');
}
await record();
async function check(name,args,timeout=180000) {
  const start=Date.now();
  console.log('Running',name);
  const child=spawn(process.execPath,args,{stdio:'inherit',timeout,env:{...process.env,WRANGLER_SEND_METRICS:'false'}});
  const [code,signal]=await once(child,'exit');
  checks.push({name,passed:code===0,code,signal,ms:Date.now()-start});
  console.log(code===0?'PASS':'FAIL',name);
  await record();
  return code===0;
}
try {
  if(!process.env.npm_execpath)throw Error('Use npm run test:release');
  const built=await check('Build, application, permissions and API tests',[process.env.npm_execpath,'run','check'],600000);
  await check('Staging isolation',['scripts/test-staging-config.mjs']);
  const wrangler='node_modules/wrangler/bin/wrangler.js';
  await check('Migrate empty local D1',[wrangler,'d1','migrations','apply','DB','--local','--persist-to',join(workspace,'db')]);
  for(const script of (await readdir('scripts')).filter(s=>/^test-.*-runtime\.mjs$/.test(s)).sort()){
    await check(script,['scripts/'+script]);
  }
  if(built){
    const auditPath='test-results/release-source-audit.json';
    if(await check('Release source audit',['scripts/release-audit.mjs','--output',auditPath])){
      const {checkout}=JSON.parse(await readFile(auditPath,'utf8'));
      const passed=Boolean(checkout.head && checkout.tree && checkout.clean &&
        (!process.env.GITHUB_SHA || checkout.head===process.env.GITHUB_SHA));
      checks.push({name:'Clean build matches the committed candidate',passed,commit:checkout.head,tree:checkout.tree});
      console.log(passed?'PASS clean candidate':'FAIL build or working tree differs from the committed candidate. Check git status.');
      await record();
    }
    await check('Worker dry run',[wrangler,'deploy','--dry-run','--outdir',join(workspace,'worker')]);
    const server=spawn(process.execPath,['scripts/saas-browser-server.mjs','--host','127.0.0.1'],{
      stdio:['ignore','pipe','inherit'],env:{...process.env,PORT:'4178'}
    });
    try {
      let ready=false;
      server.stdout.setEncoding('utf8');
      server.stdout.on('data',text=>{if(text.includes('Subscription browser test server on http://127.0.0.1:4178'))ready=true;});
      for(let i=0;i<300&&!ready&&server.exitCode===null;i++)await delay(100);
      if(!ready)throw Error('The local browser test server failed to start.');
      await check('Browser, shared input, SaaS and WebRTC',['scripts/saas-browser-test.mjs'],900000);
    } finally {server.kill();}
  }
  await record(true);
  if(checks.some(row=>!row.passed))process.exitCode=1;
  console.log('Automated test results saved to',report,'— review Windows and staging evidence before release.');
} finally {await rm(workspace,{recursive:true,force:true});}
