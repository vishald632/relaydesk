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
