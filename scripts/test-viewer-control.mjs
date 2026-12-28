import assert from 'node:assert/strict';
import vm from 'node:vm';
import {viewerControlScript} from '../worker/viewer-control.js';
function harness(role='technician') {
 const elements=new Map(),requests=[];
 const state={selected:{id:'pc'},streaming:true,wantsControl:true,security:{current:{role}},realtimeContext:{hadControl:true}};
 const input={deviceId:'pc',start(){this.started=true},stop(){this.deviceId='';this.started=false}};
 const h={state,input,requests,clipboardStops:0,safetyReleases:0,confirmations:0,api:async()=>({mode:'controller',isController:true})};
 const context={state,liveInput:input,URL,AbortSignal,location:{href:'https://example.test/admin?viewer=pc'},history:{replaceState(){}},document:{querySelectorAll:()=>[]},$:id=>{if(!elements.has(id))elements.set(id,{setAttribute(){}});return elements.get(id)},api:async(path,options)=>{requests.push({path,body:options.body&&JSON.parse(options.body)});return h.api(path)},syncCapabilities(){},toast(){},confirm(){h.confirmations++;return false},stopClipboardSync(){h.clipboardStops++},releaseSafetyControls(){h.safetyReleases++}};
 vm.createContext(context);vm.runInContext(viewerControlScript,context);return Object.assign(h,{context,elements});
}
{
 const h=harness();await h.context.takeControl(false,true);
 assert.equal(h.input.started,true);assert.equal(h.requests[0].body.force,false);
 const media=h.state.realtimeContext;await h.context.setViewerReadOnly(true);
 assert.equal(h.input.started,false);assert.equal(h.clipboardStops,1);assert.equal(h.safetyReleases,1);assert.equal(h.requests.at(-1).path,'/api/admin/devices/pc/control/release');
 assert.equal(h.state.realtimeContext,media);assert.equal(h.state.wantsControl,false);
 await h.context.takeControl(false,true);assert.equal(h.requests.length,2,'View-only intent blocks automatic reacquisition');
 await h.context.setViewerReadOnly(false);assert.equal(h.input.started,true);assert.equal(h.state.realtimeContext,media);
}
{
 const h=harness('viewer');await h.context.takeControl(false,true);await h.context.setViewerReadOnly(false);assert.equal(h.requests.length,0);
 h.context.updateControlState({mode:'controller',isController:true});assert.equal(h.state.controlMode,'view-only');assert.notEqual(h.input.started,true);
}
{
 const h=harness('administrator');h.api=async()=>({mode:'view-only',isController:false,controller:{name:'Other'}});
 await h.context.takeControl(false,true);assert.equal(h.confirmations,0);assert.equal(h.requests.length,1);
 assert.equal(h.elements.get('takeControl').disabled,false,'Pending acquisition cannot leave takeover permanently disabled');
 await h.context.takeControl(false,false);assert.equal(h.confirmations,1);
 assert.ok(h.requests.every(r=>r.body.force===false));
}
{
 const h=harness();let resolve;h.api=path=>path.endsWith('/acquire')?new Promise(done=>{resolve=done}):Promise.resolve({});
 const pending=h.context.takeControl(false,true);await h.context.setViewerReadOnly(true);resolve({mode:'controller',isController:true});await pending;
 assert.equal(h.state.viewerReadOnly,true);assert.notEqual(h.input.started,true);
 assert.equal(h.requests.filter(r=>r.path.endsWith('/release')).length,2,'A late control grant is released without enabling input');
}
{
 const h=harness();h.api=async()=>{throw Object.assign(new Error('Feature unavailable'),{status:403})};await h.context.takeControl(false,true);
 assert.equal(h.state.wantsControl,false);assert.equal(h.state.viewerReadOnly,true);
 await h.context.takeControl(false,true);assert.equal(h.requests.length,1,'A permission denial does not generate an acquisition retry loop');
}
console.log('Viewer control passed: automatic acquisition, view-only switching, clipboard/safety cleanup, single-controller contention and late response safety.');

// A technician can explicitly retry their input channel without a takeover.
{
 const h=harness();
 h.context.inputRecoveryPaused=()=>true;
 h.context.cancelInputRecovery=()=>{h.context.inputRecoveryPaused=()=>false;};
 h.state.inputRecoveryDeviceId='pc';
 h.context.updateControlState({mode:'available'});
 assert.equal(h.elements.get('takeControl').hidden,true,'Manual acquisition appears during automatic recovery');
 h.state.inputRecoveryDeviceId='';
 h.context.updateControlState({mode:'available'});
 const retry=h.elements.get('takeControl');
 assert.equal(retry.hidden,false);
 assert.equal(retry.disabled,false);
 assert.equal(retry.textContent,'Acquire control');
 await h.context.takeControl(false,false);
 assert.equal(h.requests.at(-1).body.force,false);
 assert.equal(h.elements.get('takeControl').hidden,true);
}
console.log('Browser retry button passed: available to a technician after terminal pause, no forced acquisition, and hidden while retrying.');

{
 const h=harness();h.context.cancelInputRecovery=()=>{};
 const ctx=h.state.realtimeContext;
 h.input.start=id=>{h.input.deviceId=id;h.input.ready=false};
 await h.context.takeControl(false,true);
 const badge=h.elements.get('controlState'),retry=h.elements.get('reconnectInput');
 assert.equal(badge.textContent,'Connecting input…');assert.equal(retry.hidden,false);
 h.input.ready=true;h.input.socket={readyState:1};h.context.syncInputBadge();
 assert.equal(badge.textContent,'Input connected');
 h.state.inputHelpOpen=true;h.input.acknowledged=1;h.context.syncInputBadge();
 assert.equal(badge.textContent,'Agent accepted input');
 assert.match(h.elements.get('inputReceipt').textContent,/Click accepted.*Keyboard unconfirmed/);
 h.context.inputRecoveryPaused=()=>true;h.state.inputBlockCode='INPUT_OS_BLOCKED';h.context.syncInputBadge();
 assert.equal(badge.textContent,'Windows blocked input');assert.equal(h.elements.get('inputHelp').hidden,false);
 h.context.inputRecoveryPaused=()=>false;h.state.inputBlockCode='';
 h.input.remoteHold='Waiting for approval';h.context.syncInputBadge();assert.equal(badge.textContent,'Waiting for approval');
 h.input.remoteHold='';h.input.socket.readyState=3;h.context.syncInputBadge();assert.notEqual(badge.textContent,'Agent accepted input');
 await h.context.reconnectViewerInput();
 assert.equal(h.state.realtimeContext,ctx);assert.equal(h.requests.length,2);
 assert.equal(h.requests[1].body.force,false);assert.equal(badge.textContent,'Connecting input…');
 await h.context.setViewerReadOnly(true);await h.context.reconnectViewerInput();assert.equal(h.requests.length,3);
 assert.equal(retry.hidden,true);assert.equal(badge.textContent,'View only');
}

// A delayed report can enable the button but must never send a command.
for(const outcome of ['ready','stale','switched']){
 const {state,context:c,elements}=harness();
 Object.assign(state,{controlMode:'controller',streamAction:10});
 const caps={reported:true,commands:[],privilegedReady:true};
 Object.assign(state.selected,{online:true,capabilities:caps,lastSeenAt:100});
 let reads=0,sends=0,notice='';
 c.toast=text=>{notice=text};
 c.setTimeout=resolve=>{if(outcome==='switched')state.streamAction++;resolve()};
 c.commandForDevice=()=>sends++;
 c.loadViewerDevice=async()=>{reads++;if(outcome==='ready'&&reads===2)caps.commands.push('secure-attention')};
 await c.requestSecureAttention(true);
 assert.equal(reads,outcome==='ready'?2:outcome==='switched'?1:4);
 assert.equal(sends,0);assert.equal(elements.get('secureAttention').disabled,outcome!=='ready');
 if(outcome==='stale')assert.match(notice,/No newer/);
 if(outcome==='switched')assert.equal(notice,'');
}
// No keyboard fallback or forced control for Windows Security. Exercise real
// viewer state, refreshing an agent report and matching a queued command.
{
 const {state,context:c,elements}=harness();
 state.controlMode='controller';state.streamAction=61;
 state.selected.online=true;state.selected.name='Test desktop';
 const caps=state.selected.capabilities={commands:['input'],reported:true,privilegedReady:false};
 const issued=[];c.commandForDevice=async(...args)=>{issued.push(args);return {commandId:'cmd_action'}};
 c.confirm=()=>true;
 const action=()=>elements.get('secureAttention'),reason=()=>elements.get('attentionLabel').textContent;
 c.syncSecureAttention();assert.equal(reason(),'Service unavailable');assert.ok(action().disabled);
 caps.privilegedReady=true;c.syncSecureAttention();assert.equal(reason(),'Check Windows policy');
 assert.equal(elements.get('attentionPolicy').hidden,false);
 await c.requestSecureAttention(false);assert.equal(issued.length,0);
 c.loadViewerDevice=async()=>caps.commands.push('secure-attention');
 await c.requestSecureAttention(true);assert.equal(issued.length,0);assert.ok(!action().disabled);
 assert.equal(reason(),'Ready');assert.equal(elements.get('attentionPolicy').hidden,true);
 for(const changes of [{planActive:false},{viewerReadOnly:true},{controlMode:'available'},{wantsControl:false},{streaming:false}]){
   const [key]=Object.keys(changes),previous=state[key];Object.assign(state,changes);await c.requestSecureAttention(false);state[key]=previous;
 }
 c.monitorInputPaused=()=>true;await c.requestSecureAttention(false);c.monitorInputPaused=()=>false;
 c.confirm=()=>false;await c.requestSecureAttention(false);assert.equal(issued.length,0);
 c.confirm=()=>true;let finish;
 c.waitForCommand=()=>new Promise(resolve=>{finish=resolve});
 const send=c.requestSecureAttention(false);await Promise.resolve();
 await c.requestSecureAttention(false);assert.equal(issued.length,1);assert.equal(issued[0][0],'pc');assert.equal(issued[0][1],'secure-attention');
 finish({status:'completed',deviceId:'pc',type:'secure-attention'});await send;
 assert.equal(reason(),'Requested');assert.match(elements.get('attentionDetail').textContent,/does not confirm/);
 c.waitForCommand=async()=>({status:'failed',deviceId:'pc',type:'secure-attention',result:{message:'Windows policy check failed'}});
 await c.requestSecureAttention(false);assert.equal(reason(),'Request unconfirmed');assert.equal(elements.get('attentionPolicy').hidden,false);
 state.streamAction++;c.syncSecureAttention();assert.equal(reason(),'Ready');
}
console.log('Windows Security action passed permission, service, policy, duplicate, refresh and acknowledgement checks.');
