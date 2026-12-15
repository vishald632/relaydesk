import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

// Public, read-only requests against the existing isolated preview only.
// /join is the no-database control; /pricing reads published plan information.
// This measures HTTP latency, not a remote-screen connection or SQL CPU time.
const [phase,output,sampleArgument='12',gapArgument='0']=process.argv.slice(2);
assert.ok(['default','smart','region','restored'].includes(phase),'Choose a placement comparison phase');
assert.ok(output,'Provide a local JSON output path');
const samples=Number(sampleArgument);
assert.ok(Number.isInteger(samples)&&samples>=3&&samples<=20,'Use 3–20 paired samples');
const gapMs=Number(gapArgument);
assert.ok(Number.isInteger(gapMs)&&gapMs>=0&&gapMs<=10000,'Use a 0–10000 ms gap between pairs');
const origin='https://review-relaydesk-preview-3c7bd3fb.vishald632.workers.dev';
const startedAt=new Date().toISOString();
const requests=[];
for(let sample=0;sample<samples;sample++){
  // Alternate order to reduce systematic bias from connection reuse.
  for(const path of sample%2?['/pricing','/join']:['/join','/pricing']){
    const started=performance.now();
    try {
      const response=await fetch(origin+path,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
      const body=Buffer.from(await response.arrayBuffer());
      requests.push({sample,path,status:response.status,elapsedMs:Math.round(performance.now()-started),cfRay:response.headers.get('cf-ray'),cfPlacement:response.headers.get('cf-placement'),cfCacheStatus:response.headers.get('cf-cache-status'),cacheControl:response.headers.get('cache-control'),bodySha256:createHash('sha256').update(body).digest('hex'),serverTiming:response.headers.get('server-timing')});
    }catch(error){requests.push({sample,path,status:0,elapsedMs:Math.round(performance.now()-started),error:error.name});}
  }
  if(gapMs&&sample<samples-1)await new Promise(resolve=>setTimeout(resolve,gapMs));
}
const percentile=(values,p)=>values.length?values.sort((a,b)=>a-b)[Math.ceil(values.length*p)-1]:null;
const summary={};
for(const path of ['/join','/pricing']){
  const rows=requests.filter(r=>r.path===path),ok=rows.filter(r=>r.status===200);
  summary[path]={samples:rows.length,successful:ok.length,firstRequestMs:rows[0]?.elapsedMs,repeatP50Ms:percentile(ok.filter(r=>r.sample>0).map(r=>r.elapsedMs),0.5),repeatP95Ms:percentile(ok.filter(r=>r.sample>0).map(r=>r.elapsedMs),0.95)};
}
const report={startedAt,recordedAt:new Date().toISOString(),phase,origin,gapMs,method:'Paired public GET requests; first requests reported separately; repeat percentiles exclude sample 0; no authentication, private data, writes, media, or production requests',summary,requests};
await writeFile(output,JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({phase,summary,placements:[...new Set(requests.map(r=>r.cfPlacement).filter(Boolean))],errors:requests.filter(r=>r.status!==200).length},null,2));
if(requests.some(r=>r.status!==200))process.exitCode=1;
