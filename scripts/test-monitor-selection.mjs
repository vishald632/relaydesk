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
 const toolbar={...select},strip={setAttribute(){}},status={},confirm={},nodes={monitorSelect:select,toolbarMonitorSelect:toolbar,monitorStrip:strip,monitorSwitchStatus:status,realtimeScreen:video,confirmMonitor:confirm};
 const pending=[],messages=[],stored=new Map(),renders=[];
 const state={selected:{id:'pc-a',selectedMonitorId:'display-0',monitors:[{id:'display-0'},{id:'display-1'}]},streaming:true,snapshotMode:false,controlMode:'controller',realtimeContext:{deviceId:'pc-a'}};
 const context={Date,window:{},setTimeout:(fn)=>{timers.set(++timerId,fn);return timerId},clearTimeout:id=>timers.delete(id),state,$:id=>nodes[id],Array,Math,Number,localStorage:{setItem:(key,value)=>stored.set(key,value)},syncToolbarControls(){toolbar.value=select.value},renderMonitorStrip(_monitors,id){renders.push(id)},toast:(...args)=>messages.push(args),displaySettings:()=>({maxWidth:1920}),refreshFrame:async()=>{},commandForDevice(){throw Error('Unexpected snapshot command')},realtimePost(ctx,action,body){return new Promise((resolve,reject)=>pending.push({ctx,action,body,resolve,reject}))}};
 vm.runInNewContext(source.slice(begin,end)+'\n'+events,context);
 return {context,state,select,toolbar,pending,messages,stored,renders,status,confirm,frameCallbacks,timers};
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
// View only has the same selector, with a lease-scoped request and no prompt to resume input.
{
 const f=fixture();f.state.controlMode='view-only';f.toolbar.value='display-1';f.toolbar.onchange();
 assert.equal(f.pending[0].body.monitorId,'display-1');
 assert.equal(f.pending[0].body.viewOnly,true);
 f.pending[0].resolve({ok:true,generation:8,monitorRevision:100,captureConfirmation:false});await flush();
 f.frameCallbacks[0]();
 assert.equal(f.select.value,'display-1');
 assert.equal(f.confirm.hidden,true);
 assert.equal(f.status.textContent,'Video receiving on the selected screen.');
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
 f.frameCallbacks[0]();assert.match(f.status.textContent,/Video receiving/);assert.equal(f.timers.size,0);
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

// Start on screen 1. Request screen 2, then immediately ask to return to 1.
// Use a deterministic clock to separate actual click time from dispatch time.
{
 const f=fixture();
 let now=1000;
 f.context.Date={now:()=>now};
 f.select.value='display-1';
 const first=f.select.onchange();
 now=1100;
 const clicked=now;
 f.select.value='display-0';
 const back=f.select.onchange();
 assert.equal(f.pending.length,1);
 now=1350;
 const duplicate=f.select.onchange();
 now=1500;
 f.pending[0].resolve({ok:true,generation:8,monitorRevision:201,captureConfirmation:true});
 await flush();
 assert.equal(f.pending.length,2);
 assert.equal(f.pending[1].body.monitorId,'display-0');
 now=1550;
 f.pending[1].resolve({ok:true,generation:8,monitorRevision:202,captureConfirmation:true});
 await Promise.all([first,back,duplicate]);
 now=1600;
 f.context.monitorCaptureReady(f.state.realtimeContext,{type:'monitor.capture_ready',generation:8,monitorId:'display-0',monitorRevision:202});
 now=1650;
 f.frameCallbacks[0]();
 const timings=f.context.window.relaydeskMonitorTimings;
 assert.equal(timings.length,2);
 assert.equal(timings[0].outcome,'superseded');
 const t=timings[1];
 assert.equal(f.pending.length,2);
 assert.equal(t.nextBrowserFrameMs,now-clicked,'Queued monitor timing must include time since selection');
 assert.equal(t.acceptedMs,450);
 assert.equal(t.captureReadyMs,500);
 assert.equal(t.queueMs,400);
}

// A browser without a video frame callback can still record the first two
// stages. It must not report a fabricated frame time or a duplicate result.
{
 const f=fixture();
 let now=1000;
 f.context.Date={now:()=>now};
 const video=f.context.$('realtimeScreen');
 delete video.requestVideoFrameCallback;
 f.select.value='display-1';
 const pending=f.select.onchange();
 now=1060;
 f.pending[0].resolve({ok:true,generation:8,monitorRevision:301,captureConfirmation:true});
 await pending;
 now=1100;
 const ready={type:'monitor.capture_ready',generation:8,monitorId:'display-1',monitorRevision:301};
 f.context.monitorCaptureReady(f.state.realtimeContext,ready);
 f.context.monitorCaptureReady(f.state.realtimeContext,ready);
 const timings=f.context.window.relaydeskMonitorTimings;
 assert.equal(timings.length,1);
 assert.equal(timings[0].queueMs,0);
 assert.equal(timings[0].acceptedMs,60);
 assert.equal(timings[0].captureReadyMs,100);
 assert.equal(timings[0].nextBrowserFrameMs,undefined);
 assert.equal(f.timers.size,0);
 assert.match(f.status.textContent,/Check the visible screen/);
}
// Keep acceptance-only timing accurate on old agents, even as the 30-entry
// history rolls over. There can be no claim of a received frame.
{
 const f=fixture();
 delete f.context.$('realtimeScreen').requestVideoFrameCallback;
 let now=1000;
 f.context.Date={now:()=>now};
 for(let i=0;i<32;i++){
  f.select.value=i%2===0?'display-1':'display-0';
  const switching=f.select.onchange();
  now+=70;
  f.pending[i].resolve({ok:true,generation:8,monitorRevision:400+i,captureConfirmation:false});
  await switching;
 }
 const history=f.context.window.relaydeskMonitorTimings;
 assert.equal(history.length,30);
 assert.equal(history[0].revision,402);
 assert.equal(history.at(-1).revision,431);
 assert.ok(history.every(t=>t.queueMs===0&&t.acceptedMs===70&&t.captureReadyMs==null&&t.nextBrowserFrameMs==null));
}
console.log('Monitor timing passed: queued selection, repeated clicks, partial browser timings and bounded older-agent history.');

// A verified frame restores existing control without a second user action.
{
 const f=fixture();
 f.select.value='display-1';const pending=f.select.onchange();
 assert.equal(f.context.monitorInputPaused(),true);
 f.pending[0].resolve({ok:true,generation:8,monitorRevision:601,captureConfirmation:true});await pending;
 f.context.monitorCaptureReady(f.state.realtimeContext,{type:'monitor.capture_ready',generation:8,monitorId:'display-1',monitorRevision:601});
 assert.equal(f.confirm.hidden,true);
 f.frameCallbacks[0]();
 assert.equal(f.confirm.hidden,true);
 assert.equal(f.context.monitorInputPaused(),false);
}
for(const mode of ['legacy','lost','shared','stale','timeout','readonly']){
 const f=fixture();
 f.context.window.performance={now:()=>100};
 f.state.sharedInput=mode==='shared';
 if(mode==='readonly')f.state.controlMode='view-only';
 f.select.value='display-1';const pending=f.select.onchange();
 f.pending[0].resolve({ok:true,generation:8,monitorRevision:602,captureConfirmation:mode!=='legacy'});await pending;
 if(mode!=='legacy')f.context.monitorCaptureReady(f.state.realtimeContext,{type:'monitor.capture_ready',generation:8,monitorId:'display-1',monitorRevision:602});
 if(mode==='lost')f.state.controlMode='view-only';
 if(mode==='timeout')[...f.timers.values()][0]();
 f.frameCallbacks[0](120,{captureTime:mode==='stale'?90:110});
 assert.equal(f.context.monitorInputPaused(),mode!=='shared',mode);
 assert.equal(f.confirm.hidden,mode!=='legacy',mode);
 if(mode==='legacy')f.context.confirmVisibleMonitor();
 else if(mode==='stale')f.frameCallbacks[1](140,{captureTime:125});
 else continue;
 assert.equal(f.context.monitorInputPaused(),false);
}
{
 const f=fixture();f.select.options.push({value:'display-2'});
 f.select.value='display-1';const first=f.select.onchange();
 f.select.value='display-2';const latest=f.select.onchange();
 f.pending[0].reject(Error('Screen no longer available.'));
 await flush();
 assert.equal(f.pending[1].body.monitorId,'display-2');
 f.pending[1].resolve({ok:true});await Promise.all([first,latest]);
 assert.equal(f.select.value,'display-2');
 assert.equal(f.context.monitorInputPaused(),true);
}
console.log('Screen-switch input pause, visual confirmation and newest-eligible-choice recovery passed.');
