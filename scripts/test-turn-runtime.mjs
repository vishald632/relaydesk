import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {Miniflare} from 'miniflare';
import {turnCredentialScope} from '../worker/turn-credentials.js';
let providerStatus=200,calls=0;
const script=`import {createTurnIceLoader} from './turn-credentials.js';
export {DeviceSignalHub} from './signal-hub.js';
export default {async fetch(request,env){
 // A fresh loader on every request models independent cold Worker instances.
 try{return Response.json(await createTurnIceLoader()(env));}
 catch{return Response.json({error:'unavailable'},{status:502});}
}};`;
const modules={'turn-runtime-fixture.mjs':{type:'esm',contents:script}};
for(const name of ['turn-credentials.js','signal-hub.js','input-hub.js','live-input.js'])modules[name]={type:'esm',contents:await readFile('worker/'+name,'utf8')};
function options(token='runtime-fixture-token'){
 return {cf:false,workers:[{config:{name:'turn-runtime',compatibilityDate:'2026-10-05',manifest:{mainModule:'turn-runtime-fixture.mjs',modulesRoot:resolve('worker'),modules},
 env:{REALTIME_TURN_KEY_ID:{type:'json',value:'runtime-fixture-key'},REALTIME_TURN_API_TOKEN:{type:'json',value:token},SIGNAL_HUB:{type:'durable-object',worker:'turn-runtime',exportName:'DeviceSignalHub'}},
 exports:{DeviceSignalHub:{type:'durable-object',storage:'sqlite'}}},dev:{outboundService:{type:'fetcher',handler:async request=>{
  calls++;assert.equal(new URL(request.url).host,'rtc.live.cloudflare.com');assert.equal(request.method,'POST');
  assert.equal(request.headers.get('authorization'),'Bearer '+token);assert.deepEqual(await request.json(),{ttl:3600});
  return Response.json(providerStatus===200?{iceServers:[{urls:['turn:runtime.example.test:3478'],username:'runtime-user',credential:'runtime-temporary'}]}:{error:'fixture'}, {status:providerStatus,headers:providerStatus===302?{location:'https://unexpected.example.test'}:{}});
 }}}}]};
}
const runtime=new Miniflare(options());
try{
 const responses=await Promise.all([runtime.dispatchFetch('http://fixture/ice'),runtime.dispatchFetch('http://fixture/ice')]);
 for(const response of responses)assert.equal(response.status,200,await response.clone().text());
 assert.equal(calls,1,'Real Durable Object must coalesce independent cold Worker requests');
 const first=await responses[0].json();
 const scope=await turnCredentialScope({keyId:'runtime-fixture-key',token:'runtime-fixture-token'});
 await runtime.unsafeEvictDurableObject('turn-runtime','DeviceSignalHub',{name:'turn-ice:'+scope});
 // Explicit eviction may close the simulator's existing keep-alive socket.
 // Retry only that local transport closure; provider calls must still remain one.
 let afterEviction;try{afterEviction=await runtime.dispatchFetch('http://fixture/ice');}
 catch(error){if(error.cause?.code!=='UND_ERR_SOCKET')throw error;afterEviction=await runtime.dispatchFetch('http://fixture/ice');}
 assert.equal(afterEviction.status,200);assert.deepEqual(await afterEviction.json(),first);assert.equal(calls,1,'Persisted SQLite cache must survive actual object eviction');
 providerStatus=302;await runtime.setOptions(options('runtime-rotated-token'));
 const redirect=await runtime.dispatchFetch('http://fixture/ice');assert.equal(redirect.status,502);assert.equal(calls,2,'API token rotation must invalidate cache; redirect must not be followed or retried');
 console.log('Cloudflare workerd TURN cache passed: real SQLite Durable Object, concurrent cold loaders, actual eviction/reload, configuration rotation and redirect denial. No external provider request.');
}finally{await runtime.dispose();}
