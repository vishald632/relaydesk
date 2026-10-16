import assert from 'node:assert/strict';
import vm from 'node:vm';
import {liveInputClientScript} from '../worker/live-input-client.js';
function harness(){
 const timers=new Map(),requests=[],sockets=[];let next=0;
 class Socket{constructor(){this.readyState=1;this.bufferedAmount=0;this.sent=[];sockets.push(this)}send(s){this.sent.push(JSON.parse(s))}close(){this.readyState=3}}
 const state={streaming:true,controlMode:'controller',selected:{id:'pc',agentVersion:'2.6.13'}};
 const h={state,timers,requests,sockets,response:{mode:'controller',isController:true}};
 const context=vm.createContext({state,WebSocket:Socket,URL,Event,Map,Set,Date,Math,Error,performance:{now:()=>1},location:{href:'https://example.test/admin'},document:{getElementById:()=>({})},window:{dispatchEvent(){}},toast(){},
 setTimeout:(fn,ms)=>{timers.set(++next,{fn,ms});return next},clearTimeout:id=>timers.delete(id),setInterval:()=>0,clearInterval(){},
 api:async(path,options)=>{requests.push({path,body:JSON.parse(options.body)});if(h.error)throw h.error;return h.response},
 updateControlState(value){state.controlMode=value.mode;if(value.isController)context.pump.start('pc');else context.pump.stop()}
 });
 vm.runInContext(liveInputClientScript+';globalThis.pump=liveInput;',context);
 context.pump.start('pc');sockets[0].onmessage({data:JSON.stringify({type:'input.ready'})});
 return Object.assign(h,{context,async recover(){const pending=[...timers.values()].find(t=>t.ms===1200||t.ms===3000);assert.ok(pending);await pending.fn()}});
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
