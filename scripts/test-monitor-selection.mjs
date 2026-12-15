import assert from 'node:assert/strict';
import vm from 'node:vm';
import {adminUiDefinition} from '../worker/pages.js';

const source=adminUiDefinition.controller;
const begin=source.indexOf('  var monitorSwitch=null;'),end=source.indexOf('  async function saveCurrentFrame(',begin);
assert.ok(begin>=0&&end>begin);
const events=source.split('\n').find(line=>line.includes('$("toolbarMonitorSelect").onchange='));
function fixture(){
 const select={value:'display-0',options:[{value:'display-0',textContent:'Screen 1'},{value:'display-1',textContent:'Screen 2'}],setAttribute(name,value){this[name]=value}};
 const frameCallbacks=[],timers=new Map();let timerId=0;const video={requestVideoFrameCallback(callback){frameCallbacks.push(callback);return frameCallbacks.length},cancelVideoFrameCallback(){}};
 const toolbar={...select},strip={setAttribute(){}},status={},nodes={monitorSelect:select,toolbarMonitorSelect:toolbar,monitorStrip:strip,monitorSwitchStatus:status,realtimeScreen:video};
 const pending=[],messages=[],stored=new Map(),renders=[];
 const state={selected:{id:'pc-a',selectedMonitorId:'display-0',monitors:[{id:'display-0'},{id:'display-1'}]},streaming:true,snapshotMode:false,realtimeContext:{deviceId:'pc-a'}};
 const context={Date,window:{},setTimeout:(fn)=>{timers.set(++timerId,fn);return timerId},clearTimeout:id=>timers.delete(id),state,$:id=>nodes[id],Array,Math,Number,localStorage:{setItem:(key,value)=>stored.set(key,value)},syncToolbarControls(){toolbar.value=select.value},renderMonitorStrip(_monitors,id){renders.push(id)},toast:(...args)=>messages.push(args),displaySettings:()=>({maxWidth:1920}),refreshFrame:async()=>{},commandForDevice(){throw Error('Unexpected snapshot command')},realtimePost(ctx,action,body){return new Promise((resolve,reject)=>pending.push({ctx,action,body,resolve,reject}))}};
 vm.runInNewContext(source.slice(begin,end)+'\n'+events,context);
 return {context,state,select,toolbar,pending,messages,stored,renders,status,frameCallbacks,timers};
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
// Exercise the actual visible select handler, not just a helper called by a test.
{
 const f=fixture();f.select.value='display-1';const first=f.select.onchange();
 assert.equal(f.pending.length,1,'Visible Screen selection must immediately issue a switch');
 assert.equal(f.pending[0].body.monitorId,'display-1');assert.equal(f.stored.size,0,'Do not persist an unaccepted selection');
 f.pending[0].resolve({ok:true});await first;
 assert.equal(f.stored.get('relaydesk-monitor:pc-a'),'display-1');assert.equal(f.toolbar.value,'display-1');
 f.select.value='display-0';const back=f.select.onchange();assert.equal(f.pending[1].body.monitorId,'display-0');
 f.pending[1].resolve({ok:true});await back;
 assert.equal(f.stored.get('relaydesk-monitor:pc-a'),'display-0');assert.equal(f.renders.at(-1),'display-0');assert.equal(f.select['aria-busy'],'false');
}
// Returning to Screen 1 while Screen 2 is pending must run last, not be discarded
// because Screen 1 was still the last accepted selection at click time.
{
 const f=fixture();f.select.value='display-1';const first=f.select.onchange();
 f.select.value='display-0';const back=f.select.onchange();assert.equal(f.pending.length,1,'Switches must be serialized');
 f.pending[0].resolve({ok:true});await flush();assert.equal(f.pending.length,2);assert.equal(f.pending[1].body.monitorId,'display-0');
 f.pending[1].resolve({ok:true});await Promise.all([first,back]);assert.equal(f.stored.get('relaydesk-monitor:pc-a'),'display-0');
}
{
 const f=fixture();f.select.value='display-1';const failed=f.select.onchange();
 f.pending[0].reject(Error('Acquire control before switching screens.'));await failed;
 assert.equal(f.select.value,'display-0');assert.equal(f.toolbar.value,'display-0');assert.equal(f.stored.size,0);assert.match(f.messages[0][0],/Acquire control/);
}
// A late result for a closed/switched device must not overwrite the new viewer.
{
 const f=fixture();f.select.value='display-1';const old=f.select.onchange();
 f.state.selected={...f.state.selected,id:'pc-b'};f.state.realtimeContext={deviceId:'pc-b'};
 const fresh=f.select.onchange();f.pending[0].resolve({ok:true});await old;
 assert.equal(f.stored.has('relaydesk-monitor:pc-a'),false);assert.equal(f.pending[1].ctx.deviceId,'pc-b');
 f.pending[1].resolve({ok:true});await fresh;assert.equal(f.stored.get('relaydesk-monitor:pc-b'),'display-1');
}
// The shared Apply settings path also handles snapshot quality changes. It must
// still send settings when the monitor itself has not changed.
{
 const f=fixture(),commands=[];f.state.realtimeContext=null;f.state.snapshotMode=true;
 f.context.commandForDevice=async(id,type,payload)=>commands.push({id,type,payload});
 f.context.displaySettings=()=>({maxWidth:960});
 await f.context.applySettings();
 assert.equal(commands.length,1);assert.equal(commands[0].payload.monitorId,'display-0');assert.equal(commands[0].payload.maxWidth,960);
}
console.log('Monitor selection passed: immediate visible selector, screen 1→2→1, queued return during a pending switch, accepted-only persistence, rejected-selection rollback and late-result isolation.');

// HTTP acceptance is not capture readiness, and an arbitrary video frame cannot
// confirm a monitor until the exact agent selection revision is acknowledged.
{
 const f=fixture();f.select.value='display-1';const pending=f.select.onchange();
 f.pending[0].resolve({ok:true,generation:8,monitorRevision:101,captureConfirmation:true});await pending;
 assert.match(f.status.textContent,/waiting for agent capture/);assert.equal(f.frameCallbacks.length,0);
 f.context.monitorCaptureReady(f.state.realtimeContext,{type:'monitor.capture_ready',generation:8,monitorId:'display-1',monitorRevision:100});
 assert.equal(f.frameCallbacks.length,0,'Old acknowledgements must not arm browser frame confirmation');
 f.context.monitorCaptureReady(f.state.realtimeContext,{type:'monitor.capture_ready',generation:8,monitorId:'display-1',monitorRevision:101});
 assert.equal(f.frameCallbacks.length,1);assert.match(f.status.textContent,/waiting for a browser frame/);
 f.frameCallbacks[0]();assert.match(f.status.textContent,/video receiving/);assert.equal(f.timers.size,0);
 assert.equal(f.context.window.relaydeskMonitorTimings.length,1);
}
{
 const f=fixture();f.select.value='display-1';const pending=f.select.onchange();
 f.context.monitorCaptureReady(f.state.realtimeContext,{type:'monitor.capture_ready',generation:8,monitorId:'display-1',monitorRevision:102});
 f.pending[0].resolve({ok:true,generation:8,monitorRevision:102,captureConfirmation:true});await pending;
 assert.equal(f.frameCallbacks.length,1,'A readiness signal arriving before the HTTP response must be retained');
 f.state.realtimeContext={deviceId:'pc-b'};f.frameCallbacks[0]();assert.equal(f.context.window.relaydeskMonitorTimings,undefined,'Closed viewer callbacks cannot report success');
}
{
 const f=fixture();f.select.value='display-1';const pending=f.select.onchange();
 f.pending[0].resolve({ok:true,generation:8,monitorRevision:103,captureConfirmation:true});await pending;
 [...f.timers.values()][0]();assert.match(f.status.textContent,/confirmation delayed/);
 await flush();const retry=f.select.onchange();assert.equal(f.pending.length,2,'Timed-out selection can be retried without reconnect');
 f.pending[1].resolve({ok:true});await retry;
}
console.log('Monitor readiness passed: accepted/capture/browser stages, stale revision rejection, early-signal race, closed-viewer isolation and retryable timeout.');
