import assert from 'node:assert/strict';
import vm from 'node:vm';
import {repairClientScript} from '../worker/repair-client.js';
function harness(){
 let now=100000;const messages=[],requests=[];const health={controllerOnline:true,agentOnline:true,configured:true,desiredActive:true,publisherReady:true};
 const state={selected:{id:'one',name:'Test PC'},streaming:false};
 const h={state,health,messages,requests,confirm:true,status:'completed',frames:10};
 const context=vm.createContext({state,Map,Set,Date:class extends Date{constructor(...args){super(...(args.length?args:[now]))}static now(){return now}},AbortSignal,Number,Error,encodeURIComponent,
  $:()=>({readyState:4,videoWidth:1920}),window:{dispatchEvent:event=>messages.push(event.detail),confirm:()=>h.confirm},CustomEvent:class{constructor(type,value){this.type=type;this.detail=value.detail}},
  api:async(path,options)=>{requests.push({path,method:options?.method||'GET'});if(path.endsWith('/repair'))return {commandId:'cmd-one'};if(path.includes('/commands/'))return {status:h.status,result:{message:'Remote failure'}};return {...health}},
  waitRealtime:async ms=>{now+=ms;h.wait?.()},
 });
 vm.runInContext(repairClientScript,context);h.context=context;h.last=()=>messages.at(-1)?.message||'';return h;
}
{
 const h=harness();await h.context.diagnoseRepair();
 assert.equal(h.requests.length,1);assert.equal(h.requests[0].method,'GET');assert.match(h.last(),/No reset was performed/);
 assert.match(h.last(),/does not by itself prove/);
}
{
 const h=harness();h.confirm=false;await h.context.resetDeviceVideo();assert.ok(h.requests.every(r=>r.method==='GET'),'Cancelled reset must not queue a command');
}
{
 const h=harness();h.health.localPaused=true;await assert.rejects(h.context.resetDeviceVideo(),/Resume remote/);assert.ok(!h.requests.some(r=>r.method==='POST'));
}
{
 const h=harness();h.status='failed';await assert.rejects(h.context.resetDeviceVideo(),/Remote failure/);assert.doesNotMatch(h.last(),/Recovery verified/);
}
{
 const h=harness();h.status='approved';await assert.rejects(h.context.resetDeviceVideo(),/did not confirm completion/);assert.doesNotMatch(h.last(),/Recovery verified/,'Approval is not execution');
}
{
 const h=harness();await h.context.resetDeviceVideo();assert.match(h.last(),/Connect in this window/);assert.doesNotMatch(h.last(),/Recovery verified/);
 assert.ok(h.requests.find(r=>r.path==='/api/admin/commands/cmd-one'),'Polls exact returned command');
}
function video(h,advance){h.state.streaming=true;h.state.realtimeContext={deviceId:'one',closed:false};h.state.realtimePc={connectionState:'connected',getStats:async()=>new Map([['video',{type:'inbound-rtp',kind:'video',framesDecoded:advance?h.frames++:h.frames}]])};}
{
 const h=harness();video(h,true);await h.context.resetDeviceVideo();assert.match(h.last(),/Recovery verified/);
}
{
 const h=harness();video(h,false);await assert.rejects(h.context.resetDeviceVideo(),/not verified/);assert.doesNotMatch(h.last(),/Recovery verified/,'Static decoded-frame counters cannot prove recovery');
}
{
 const h=harness();h.status='running';h.wait=()=>{h.status='completed';h.state.selected={id:'two',name:'Other PC'}};await h.context.resetDeviceVideo();assert.ok(h.requests.every(r=>!r.path.includes('/devices/two')));assert.ok(h.messages.every(m=>m.deviceId==='one'),'Progress remains scoped to original device');assert.doesNotMatch(h.last(),/Recovery verified/);
}
{
 const h=harness();h.health.configured=false;await assert.rejects(h.context.resetDeviceVideo(),/Configure the video relay/);assert.ok(h.requests.every(r=>r.method==='GET'));
}
{
 const h=harness();h.state.streaming=true;h.state.realtimeContext={deviceId:'one',closed:false};h.wait=()=>{video(h,true);h.wait=null};await h.context.resetDeviceVideo();assert.match(h.last(),/Recovery verified/,'An active viewer waits for its reconnecting peer');
}
console.log('Repair lifecycle passed: read-only diagnosis, explicit confirmation, exact command tracking, approval/failure/timeout handling, decoded-frame verification and device-switch isolation.');
