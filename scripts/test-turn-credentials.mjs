import assert from 'node:assert/strict';
import {TurnCredentialCoordinator,createTurnIceLoader,turnCredentialScope,turnCredentialsValid} from '../worker/turn-credentials.js';
import {DeviceSignalHub} from '../worker/signal-hub.js';
const env={REALTIME_TURN_KEY_ID:'fixture-key',REALTIME_TURN_API_TOKEN:'fixture-secret'};
let clock=1_800_000_000_000,calls=0,release,status=200,hold=false;
const now=()=>clock;
const memory=new Map();
const storage={get:async key=>structuredClone(memory.get(key)),put:async(key,value)=>memory.set(key,structuredClone(value))};
const fetcher=async(url,options)=>{
 calls++;assert.match(url,/^https:\/\/rtc\.live\.cloudflare\.com\/v1\/turn\/keys\/fixture-key\/credentials\/generate-ice-servers$/);
 assert.equal(options.redirect,'manual');assert.equal(options.headers.authorization,'Bearer fixture-secret');
 assert.equal(JSON.parse(options.body).ttl,3600);
 if(hold)await new Promise(resolve=>{release=resolve;});
 return Response.json(status===200?{iceServers:[{urls:['turn:relay.example.test:3478'],username:'temporary-user',credential:'temporary-password'}]}:{error:'never-forward-provider-body-or-secret'},{status});
};
const coordinator=new TurnCredentialCoordinator(storage,env,{fetcher,now});
// Model the actual internal route, while replacing only provider I/O and time.
const state={storage,blockConcurrencyWhile:fn=>fn()};
const hub=new DeviceSignalHub(state,env);hub.turnCredentials=coordinator;
const names=[];
const shared={...env,SIGNAL_HUB:{idFromName:name=>{names.push(name);return name;},get:()=>({fetch:(url,options)=>hub.fetch(new Request(url,options))})}};
const loadA=createTurnIceLoader({fetcher,now}),loadB=createTurnIceLoader({fetcher,now});
hold=true;
const first=loadA(shared),second=loadB(shared);
while(!release)await new Promise(resolve=>setImmediate(resolve));
assert.equal(calls,1,'Cold isolates must coalesce at the shared coordinator');
release();const [a,b]=await Promise.all([first,second]);hold=false;
assert.deepEqual(a,b);assert.equal(calls,1);
assert.ok(names.every(name=>/^turn-ice:[a-f0-9]{64}$/.test(name)));
assert.ok(!JSON.stringify([...memory]).includes('fixture-secret'),'Provider secret must never be persisted');
assert.equal((await hub.fetch(new Request('https://signal.internal/turn/credentials',{method:'POST'}))).status,405);
const cachedResponse=await hub.fetch(new Request('https://signal.internal/turn/credentials'));
assert.equal(cachedResponse.headers.get('cache-control'),'no-store');
// DO eviction and a new Worker both reuse persisted temporary credentials.
const restored=new TurnCredentialCoordinator(storage,env,{fetcher,now});
assert.deepEqual(await restored.get(),a);assert.equal(calls,1);
// Near expiry returns still-valid credentials immediately, even if refresh stalls.
clock=a.expiresAt-4*60_000;hold=true;release=null;
const stale=await restored.get();assert.deepEqual(stale,a);assert.ok(release);
release();hold=false;await restored.pending;assert.equal(calls,2);
const refreshed=await restored.get();assert.ok(refreshed.expiresAt>a.expiresAt);
// Failure keeps the valid response, backs off, and never returns expired data.
clock=refreshed.expiresAt-4*60_000;status=503;
assert.deepEqual(await restored.get(),refreshed);await restored.pending.catch(()=>{});
const failedCalls=calls;assert.deepEqual(await restored.get(),refreshed);assert.equal(calls,failedCalls);
clock=refreshed.expiresAt-89_000;
await assert.rejects(()=>restored.get(),/temporarily unavailable/);
const coldFailureCalls=calls;await assert.rejects(()=>restored.get());assert.equal(calls,coldFailureCalls);
assert.equal(turnCredentialsValid(refreshed,clock),false);
// Rotation changes both the object name and the durable record scope.
const oldScope=await turnCredentialScope({keyId:'fixture-key',token:'fixture-secret'});
const newScope=await turnCredentialScope({keyId:'fixture-key',token:'rotated-secret'});assert.notEqual(oldScope,newScope);
const rotated=new TurnCredentialCoordinator(storage,{...env,REALTIME_TURN_API_TOKEN:'rotated-secret'},{fetcher:async(_url,options)=>{assert.equal(options.headers.authorization,'Bearer rotated-secret');return Response.json({iceServers:[{urls:'turns:rotated.example.test:443',username:'rotated',credential:'temporary'}]});},now});
const rotatedValue=await rotated.get();assert.equal(rotatedValue.iceServers[0].username,'rotated');
// Old/missing bindings fall back, but an explicit provider failure is not minted twice.
status=200;const loadLegacy=createTurnIceLoader({fetcher,now});const beforeLegacy=calls;
await loadLegacy({...env,SIGNAL_HUB:{idFromName:x=>x,get:()=>({fetch:async()=>Response.json({legacy:true})})}});assert.equal(calls,beforeLegacy+1);
const failLoader=createTurnIceLoader({fetcher,now});const beforeFailure=calls;
await assert.rejects(()=>failLoader({...env,SIGNAL_HUB:{idFromName:x=>x,get:()=>({fetch:async()=>new Response('{}',{status:502})})}}));assert.equal(calls,beforeFailure);
await assert.rejects(()=>createTurnIceLoader({fetcher,now})({...env,SIGNAL_HUB:{idFromName:x=>x,get:()=>({fetch:async()=>{throw new DOMException('fixture timeout','TimeoutError');}})}}));assert.equal(calls,beforeFailure,'Coordinator timeout must not trigger a second provider timeout');
const fallback=await createTurnIceLoader({fetcher,now})({});assert.equal(fallback.configured,false);
// Malformed provider responses, redirects and expiry bounds fail closed.
for(const response of [()=>Response.json({iceServers:[]}),()=>Response.json({iceServers:[{urls:['https://unexpected.example.test']}]}),()=>new Response(null,{status:302,headers:{location:'https://unexpected.example.test'}})]){
 await assert.rejects(()=>createTurnIceLoader({fetcher:async()=>response(),now})(env));
}
assert.equal(turnCredentialsValid({...a,expiresAt:clock+3_600_001},clock),false);
console.log('TURN startup cache passed: independent Worker loaders, concurrent issuance, real hub routing, persisted reuse after eviction, early refresh, bounded failure backoff, rotation, expiry, redirects and legacy fallback.');
