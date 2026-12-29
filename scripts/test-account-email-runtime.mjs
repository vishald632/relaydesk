import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {Miniflare} from 'miniflare';
let providerStatus=200;
const outbound=[];
const script=`import {requestAccountEmail} from './account-email.js';
export default {async fetch(request){
 if(new URL(request.url).pathname==='/old-option'){
  try{new Request('https://api.resend.com/emails',{redirect:'error'});return Response.json({rejected:false});}
  catch{return Response.json({rejected:true});}
 }
 return requestAccountEmail({RESEND_API_KEY:'re_runtime_test_only'},{from:'RelayDesk <accounts@example.test>',to:['recipient@example.test'],subject:'Runtime fixture',text:'No real email'},'runtime-fixture-id');
}};`;
const runtime=new Miniflare({cf:false,workers:[{
 config:{name:'email-runtime',compatibilityDate:'2026-10-05',manifest:{mainModule:'email-runtime-fixture.mjs',modulesRoot:resolve('worker'),modules:{
  'email-runtime-fixture.mjs':{type:'esm',contents:script},
  ...Object.fromEntries(await Promise.all(['online-billing.js','request-body.js','razorpay.js','launch-catalog.js','linked-offers.js'].map(async name=>[name,{type:'esm',contents:await readFile('worker/'+name,'utf8')}]))),
  'subscription-reminder-state.js':{type:'esm',contents:await readFile('worker/subscription-reminder-state.js','utf8')},
  'account-email.js':{type:'esm',contents:await readFile('worker/account-email.js','utf8')}
 }}},
 dev:{outboundService:{type:'fetcher',handler:async request=>{
  assert.equal(request.url,'https://api.resend.com/emails','Unexpected outbound target');assert.equal(request.method,'POST');assert.equal(request.headers.get('authorization'),'Bearer re_runtime_test_only');assert.equal(request.headers.get('idempotency-key'),'runtime-fixture-id');outbound.push(await request.json());
  return new Response(JSON.stringify(providerStatus===200?{id:'provider-runtime-fixture'}:{error:'redirect fixture'}),{status:providerStatus,headers:{'content-type':'application/json',...(providerStatus===302?{location:'https://unexpected.example.test/steal'}:{})}});
 }}}
}]});
try{
 const old=await runtime.dispatchFetch('http://fixture/old-option');assert.deepEqual(await old.json(),{rejected:true},'Negative control must reproduce the unsupported redirect option');assert.equal(outbound.length,0);
 const sent=await runtime.dispatchFetch('http://fixture/send');assert.equal(sent.status,200);assert.deepEqual(await sent.json(),{id:'provider-runtime-fixture'});assert.equal(outbound.length,1);
 providerStatus=302;const redirected=await runtime.dispatchFetch('http://fixture/send',{redirect:'manual'});assert.equal(redirected.status,302);assert.equal(outbound.length,2,'Redirect must not forward the API key');
 console.log('Cloudflare workerd email transport passed: old option reproduced; production sender reached mocked provider; redirect was not followed. No real email or external request.');
}finally{await runtime.dispose();}
