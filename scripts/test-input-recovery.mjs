import assert from 'node:assert/strict';
import vm from 'node:vm';
import {liveInputClientScript} from '../worker/live-input-client.js';
function harness(){
 const timers=new Map(),requests=[],sockets=[],status={};let next=0;
 class Socket{constructor(){this.readyState=1;this.bufferedAmount=0;this.sent=[];sockets.push(this)}send(s){this.sent.push(JSON.parse(s))}close(){this.readyState=3}}
 const state={streaming:true,controlMode:'controller',selected:{id:'pc',agentVersion:'2.6.13'}};
 const h={state,timers,requests,sockets,clipboardStops:0,response:{mode:'controller',isController:true}};
 const context=vm.createContext({state,WebSocket:Socket,URL,Event,Map,Set,Date,Math,Error,performance:{now:()=>h.clock??1},location:{href:'https://example.test/admin'},document:{getElementById:()=>status},window:{dispatchEvent(){}},toast(){},
 setTimeout:(fn,ms)=>{timers.set(++next,{fn,ms});return next},clearTimeout:id=>timers.delete(id),setInterval:()=>0,clearInterval(){},
 api:async(path,options)=>{requests.push({path,body:JSON.parse(options.body)});if(h.error)throw h.error;return h.response},
 stopClipboardSync(){h.clipboardStops++},
 updateControlState(value){state.controlMode=value.mode;if(value.isController)context.pump.start('pc');else context.pump.stop()}
 });
 vm.runInContext(liveInputClientScript+';globalThis.pump=liveInput;',context);
 context.pump.start('pc');sockets[0].onmessage({data:JSON.stringify({type:'input.ready'})});
 return Object.assign(h,{context,status,async recover(){const entry=[...timers.entries()].find(([,t])=>t.ms===1200||t.ms===3000);assert.ok(entry);timers.delete(entry[0]);await entry[1].fn()}});
}
{
 const h=harness();await h.context.pump.send({action:'key',key:'ENTER'});h.sockets[0].onclose();assert.equal(h.context.pump.queue.length,0);await h.recover();assert.equal(h.sockets.length,2);assert.equal(h.requests[0].body.force,undefined,'Recovery must never force a control takeover');assert.equal(h.sockets[1].sent.length,0,'Recovery replayed old input');
}
{
 const h=harness();h.sockets[0].onmessage({data:JSON.stringify({type:'input.error',code:'INPUT_AUTHORITY',message:'permission changed'})});assert.equal(h.timers.size,0,'Permission denial auto-retried');
}
{
 const h=harness();h.sockets[0].onclose();h.context.cancelInputRecovery();assert.equal(h.timers.size,0,'Leaving viewer did not cancel recovery');
}
{
 const h=harness();h.response={mode:'view-only',isController:false};h.sockets[0].onclose();await h.recover();assert.equal(h.state.controlMode,'view-only');assert.equal(h.sockets.length,1,'Recovery replaced another controller');
}
console.log('Input recovery passed: bounded retry, no forced takeover, no stale replay, permission denial, cancellation and changed controller.');

// A failed handshake during recovery must retain eligibility for the second attempt.
{
 const h=harness();h.sockets[0].onclose();assert.equal(h.status.textContent,'Reconnecting input…');await h.recover();
 assert.equal(h.state.controlMode,'controller');
 // Health refresh can report available while the agent reconnects.
 h.state.controlMode='available';h.sockets[1].onclose();await h.recover();assert.equal(h.sockets.length,3);
 h.sockets[2].onclose();assert.equal(h.timers.size,0,'Recovery exceeded two retries');
 assert.equal(h.status.textContent,'Input paused · acquire control');
 assert.ok(h.requests.every(r=>r.body.force===undefined));
}
for(const code of ['INPUT_BACKLOG','INPUT_EXECUTION','INPUT_AGENT_OFFLINE']){
 const h=harness();h.sockets[0].onmessage({data:JSON.stringify({type:'input.error',code,message:'temporary interruption'})});await h.recover();
 h.sockets[1].onmessage({data:JSON.stringify({type:'input.ready'})});assert.equal(h.state.inputRecoveryDeviceId,'');
 assert.equal(h.timers.size,0,'Ready connection left a recovery timer');
}
for(const status of [401,403,428]){
 const h=harness();h.error={status};h.sockets[0].onclose();await h.recover();assert.equal(h.timers.size,0);assert.equal(h.state.inputRecoveryDeviceId,'');
}
console.log('Input recovery regressions passed: retry after failed reconnect, stable status, bounded attempts, execution recovery and authentication stop.');

for(const code of ['INPUT_DESKTOP_NOT_READY','INPUT_CONSENT_PENDING']){
 const h=harness();const stops=h.clipboardStops;
 await h.context.pump.send({action:'key-state',key:'A',pressed:true});h.context.pump.flush();
 h.sockets[0].onmessage({data:JSON.stringify({type:'input.result',sequence:1,ok:false,code})});
 assert.equal(h.state.controlMode,'controller');assert.equal(h.sockets.length,1);assert.equal(h.clipboardStops,stops,'A temporary desktop state stopped clipboard sync');
 const before=h.sockets[0].sent.length;await h.context.pump.send({action:'key',key:'ENTER'});h.context.pump.flush();assert.equal(h.sockets[0].sent.length,before,'Paused input was transmitted');
 h.clock=1000;await h.context.pump.send({action:'key',key:'TAB'});h.context.pump.flush();
 assert.equal(h.sockets[0].sent.length,before+1);assert.equal(h.sockets[0].sent.at(-1).events.length,1);assert.equal(h.sockets[0].sent.at(-1).events[0].key,'TAB','Old input was replayed after desktop resumed');
 assert.equal(h.requests.length,0,'Temporary desktop state reacquired control');
}
for(const code of ['INPUT_LOCAL_PAUSED','INPUT_OS_BLOCKED','INPUT_ACTION_FAILED']){
 const h=harness();h.sockets[0].onmessage({data:JSON.stringify({type:'input.result',sequence:1,ok:false,code})});
 assert.equal(h.timers.size,0,'A local Windows restriction automatically retried');assert.equal(h.state.controlMode,'available');
}
console.log('Native outcome browser handling passed: transient pause, no replay, clipboard preserved, local restrictions stop recovery.');
