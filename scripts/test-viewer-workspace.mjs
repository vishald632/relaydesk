import assert from 'node:assert/strict';
import vm from 'node:vm';
import { normalizeLiveInput } from '../worker/live-input.js';
import { adminUiDefinition } from '../worker/pages.js';
import { capabilitiesFor, supportsCommand, supportsOperation, matchingWakeAdapter } from '../worker/device-capabilities.js';
const old = {agent_version:'2.5.9'};
assert.equal(supportsCommand(old,'wake-on-lan'),false);
assert.equal(supportsOperation(old,'flush-dns'),false);
assert.equal(supportsCommand(old,'input'),true);
const modern = {agent_version:'2.6.0',diagnostics_json:JSON.stringify({capabilities:{commands:['input','wake-on-lan'],operations:['inventory-refresh'],networkAdapters:[{address:'10.0.0.2',broadcast:'10.0.0.255'}]}})};
assert.equal(supportsOperation(modern,'inventory-refresh'),true);
assert.equal(supportsOperation(modern,'flush-dns'),false);
assert.equal(supportsCommand(modern,'file-upload'),false);
assert.equal(matchingWakeAdapter(modern,'192.168.1.255'),undefined);
assert.equal(matchingWakeAdapter(modern,'10.0.0.255').address,'10.0.0.2');
assert.deepEqual(capabilitiesFor(old).networkAdapters,[]);

// Execute actual shipped gesture handlers, with a minimal event surface and deterministic clock.
const script=adminUiDefinition.controller;
function extract(name,next){const start=script.indexOf('  function '+name+'(');const end=script.indexOf('  function '+next+'(',start);assert.ok(start>=0&&end>start);return script.slice(start,end);}
class Surface {
  handlers=new Map();hidden=false;
  addEventListener(name,fn){const list=this.handlers.get(name)||[];list.push(fn);this.handlers.set(name,list);}
  fire(name,props={}){for(const fn of this.handlers.get(name)||[])fn({pointerId:1,pointerType:'touch',clientX:100,clientY:100,button:0,preventDefault(){},...props});}
  focus(){} setPointerCapture(){} getBoundingClientRect(){return {width:1000,height:600};}
}
const surface=new Surface(),win=new Surface(),doc=new Surface(),commands=[],timers=new Map();let id=0;
const scroll={scrollLeft:100,scrollTop:100};
const state={controlMode:'controller',inputMode:'trackpad',pointerButton:'left',remotePointer:{x:.5,y:.5},mobileModifiers:{},pointerSensitivity:1,scrollSensitivity:1};
const context={state,monitorInputPaused:()=>!!state.screenSwitchPending,window:win,document:Object.assign(doc,{querySelectorAll:()=>[],hidden:false}),navigator:{},Map,Set,Math,Date,Array,
 setTimeout(fn){timers.set(++id,fn);return id;},clearTimeout(id){timers.delete(id);},
 boundedPoint:x=>Math.min(1,Math.max(0,x)),surfacePoint:(_s,x,y)=>({x:x/1000,y:y/600}),isMobileViewer:()=>true,
 sendPointerAt:(point,button,action)=>commands.push({point,button,action}),command:async(type,payload)=>commands.push({type,...payload}),toast(){},updateTouchCursor(){},revealRemotePointer(){},zoomViewerAt(){},setViewerZoom(){},
 releaseTouchDrag(){if(state.touchDrag){state.touchDrag=false;commands.push({action:'up',button:'left'});}},
 $:()=>scroll,
};vm.createContext(context);vm.runInContext(extract('installSurfaceInput','installKeyboardCapture'),context);context.installSurfaceInput(surface);
function flush(){const pending=[...timers.values()];timers.clear();pending.forEach(fn=>fn());}
surface.fire('pointerdown');surface.fire('pointermove',{clientX:150});surface.fire('pointerup',{clientX:150});flush();
assert.ok(commands.some(c=>c.action==='move'));assert.ok(!commands.some(c=>['down','click','double-click'].includes(c.action)),'Moving must never select or click');
commands.length=0;state.touchPan=true;surface.fire('pointerdown');surface.fire('pointermove',{clientX:140,clientY:120});surface.fire('pointerup',{clientX:140,clientY:120});flush();assert.equal(scroll.scrollLeft,60);assert.equal(scroll.scrollTop,80);assert.equal(commands.length,0,'Pan must not send remote input');
state.touchPan=false;state.touchDrag=true;surface.fire('pointerdown');surface.fire('pointercancel');assert.equal(state.touchDrag,false);assert.ok(commands.some(c=>c.action==='up'),'Cancelled drag releases mouse');
commands.length=0;surface.fire('pointerdown');surface.fire('pointermove',{clientX:160});win.fire('blur');flush();assert.equal(commands.length,0,'Blur clears queued movement and clicks');
state.controlMode='view-only';surface.fire('pointerdown');surface.fire('pointerup');flush();assert.equal(commands.length,0,'View-only touch sends no input');
state.controlMode='controller';commands.length=0;
surface.fire('pointerdown');surface.fire('pointerup');
assert.equal(commands.length,1,'Touch tap must send immediately, without waiting for timers');
assert.equal(commands[0].action,'click');
surface.fire('pointerdown');surface.fire('pointerup');
assert.deepEqual(commands.map(c=>c.action),['click','click'],'Two taps produce exactly two native clicks, not a third click');
flush();assert.equal(commands.length,2,'No delayed duplicate click');
commands.length=0;state.nextPointerAction='double-click';surface.fire('pointerdown');surface.fire('pointerup');assert.equal(commands[0].action,'double-click');
commands.length=0;surface.fire('pointerdown',{pointerType:'mouse',clientX:250,clientY:120});surface.fire('pointerup',{pointerType:'mouse',clientX:250,clientY:120});assert.equal(commands.length,1);assert.equal(commands[0].point.x,.25,'A hardware mouse uses its own coordinates even with saved trackpad mode');
commands.length=0;surface.fire('pointerdown',{pointerType:'mouse'});surface.fire('pointermove',{pointerType:'mouse',clientX:200});surface.fire('pointerup',{pointerType:'mouse',clientX:250});flush();assert.deepEqual(commands.map(c=>c.action),['down','up'],'No stale move after drag release');assert.equal(commands[1].point.x,.25);
commands.length=0;
state.streaming=true;
surface.fire('pointermove',{pointerType:'mouse',clientX:180});
surface.fire('pointerdown',{pointerType:'mouse',button:2,clientX:250});
let browserMenuPrevented=false;
surface.fire('contextmenu',{pointerType:'mouse',button:2,clientX:250,preventDefault(){browserMenuPrevented=true;}});
surface.fire('pointerup',{pointerType:'mouse',button:0,clientX:250});
flush();
assert.equal(browserMenuPrevented,true,'The browser menu must not take over the remote gesture');
assert.equal(commands.length,1,'A queued hover must not move the pointer after the context click');
assert.equal(commands[0].action,'click');
assert.equal(commands[0].button,'right','The context click uses the button captured on press');
assert.equal(commands[0].point.x,.25);
assert.ok(!adminUiDefinition.styles.includes('cursor:crosshair'));
console.log('Viewer input checks passed: immediate mouse/touch clicks, no delayed duplicates, double-click tool, drag release coordinates, cancellation and capabilities.');

// Wheel normalization and target ordering across browsers and high-resolution trackpads.
commands.length=0;surface.fire('wheel',{deltaX:0,deltaY:100,deltaMode:0,clientX:600,clientY:300});flush();
assert.deepEqual(commands.map(c=>c.action),['move','wheel']);assert.equal(commands[0].point.x,.6);assert.equal(commands[1].deltaY,-120);
commands.length=0;surface.fire('wheel',{deltaX:3,deltaY:-3,deltaMode:1});flush();assert.equal(commands.at(-1).deltaX,120);assert.equal(commands.at(-1).deltaY,120);
commands.length=0;surface.fire('wheel',{deltaX:0,deltaY:1,deltaMode:2});flush();assert.equal(commands.at(-1).deltaY,-720);
commands.length=0;for(let i=0;i<10;i++){surface.fire('wheel',{deltaX:0,deltaY:.1,deltaMode:0});flush();}assert.equal(commands.filter(c=>c.action==='wheel').reduce((n,c)=>n+c.deltaY,0),-1,'Fractional trackpad scroll was discarded');
win.fire('blur');commands.length=0;surface.fire('wheel',{deltaX:0,deltaY:100,deltaMode:0});state.controlMode='view-only';flush();assert.equal(commands.length,0);
state.controlMode='controller';surface.fire('wheel',{deltaX:0,deltaY:100,deltaMode:0});flush();assert.equal(commands.at(-1).deltaY,-120,'View-only transition left a dead scroll timer');
commands.length=0;surface.fire('wheel',{deltaX:0,deltaY:100000,deltaMode:0});flush();assert.equal(commands.at(-1).deltaY,-2400);win.fire('blur');flush();
console.log('Wheel checks passed: pixel/line/page units, fractional deltas, horizontal direction, cursor target ordering, cancellation and bounded packets.');

commands.length=0;surface.fire('wheel',{deltaX:0,deltaY:100,deltaMode:0});win.fire('blur');flush();assert.equal(commands.length,0,'Blur sent cancelled scroll');
surface.fire('wheel',{deltaX:0,deltaY:100,deltaMode:0});flush();assert.equal(commands.at(-1).deltaY,-120,'Blur left a dead wheel timer');
commands.length=0;state.streaming=true;surface.fire('pointerdown',{pointerType:'mouse'});surface.fire('pointermove',{pointerType:'mouse',clientX:200});surface.fire('pointerup',{pointerType:'mouse',clientX:250});commands.length=0;surface.fire('pointermove',{pointerType:'mouse',clientX:500});flush();assert.equal(commands.at(-1).action,'move','Drag release left a dead motion timer');assert.equal(commands.at(-1).point.x,.5);

// Mac Command clipboard shortcuts map to Ctrl while sync is on, and release
// the exact modifier even if sync is disabled before keyup.
const keyboardSurface=new Surface();context.navigator.platform='MacIntel';state.clipboardEnabled=true;let pasteCount=0;context.pasteLocalClipboardToRemote=()=>{pasteCount++};
vm.runInContext(script.slice(script.indexOf('  function installKeyboardCapture('),script.indexOf('  $("pointerMode").onclick=')),context);context.installKeyboardCapture(keyboardSurface);
commands.length=0;
state.screenSwitchPending=true;
keyboardSurface.fire('keydown',{key:'a',code:'KeyA'});
assert.equal(commands.length,0,'A keydown during a screen transition must not reach the input channel');
state.screenSwitchPending=false;
keyboardSurface.fire('keydown',{key:'Meta',code:'MetaLeft',metaKey:true});assert.equal(commands[0].key,'CTRL');
keyboardSurface.fire('keydown',{key:'v',code:'KeyV',metaKey:true});assert.equal(pasteCount,1);assert.equal(commands.length,1);
state.clipboardEnabled=false;keyboardSurface.fire('keyup',{key:'Meta',code:'MetaLeft'});assert.equal(commands.at(-1).key,'CTRL');assert.equal(commands.at(-1).pressed,false);
keyboardSurface.fire('keydown',{key:'Meta',code:'MetaLeft',metaKey:true});assert.equal(commands.at(-1).key,'WIN');keyboardSurface.fire('keyup',{key:'Meta',code:'MetaLeft'});
console.log('Mac clipboard keys passed: Command+C/V mapping and modifier release across sync changes.');

// Two-finger gestures are sampled once per frame, avoiding false scroll/zoom
// classification while the browser delivers one finger's event before the other.
state.viewerZoom=1;state.viewerFit=false;const zooms=[];context.zoomViewerAt=(...args)=>zooms.push(args);
commands.length=0;state.controlMode='controller';state.inputMode='trackpad';state.touchPan=false;
surface.fire('pointerdown',{pointerId:1,clientX:100});surface.fire('pointerdown',{pointerId:2,clientX:200});
surface.fire('pointermove',{pointerId:1,clientX:80});surface.fire('pointermove',{pointerId:2,clientX:220});flush();flush();
assert.equal(zooms.length,1,'Pinch did not zoom');assert.ok(zooms[0][0]>1);assert.equal(commands.length,0,'Pinch leaked mouse or wheel input');
surface.fire('pointerup',{pointerId:1,clientX:80});surface.fire('pointerup',{pointerId:2,clientX:220});
commands.length=0;zooms.length=0;
surface.fire('pointerdown',{pointerId:1,clientX:100});surface.fire('pointerdown',{pointerId:2,clientX:200});
surface.fire('pointermove',{pointerId:1,clientX:120,clientY:120});surface.fire('pointermove',{pointerId:2,clientX:220,clientY:120});flush();flush();
assert.equal(zooms.length,0,'Parallel fingers incorrectly zoomed');assert.ok(commands.some(c=>c.action==='wheel'),'Two-finger swipe did not scroll');
surface.fire('pointerup',{pointerId:1});surface.fire('pointerup',{pointerId:2});
commands.length=0;state.controlMode='view-only';const beforePan=scroll.scrollLeft;
surface.fire('pointerdown');surface.fire('pointermove',{clientX:140});surface.fire('pointerup',{clientX:140});flush();
assert.equal(scroll.scrollLeft,beforePan-40,'View-only session cannot pan');assert.equal(commands.length,0);
surface.fire('pointerdown',{pointerId:1,clientX:100});surface.fire('pointerdown',{pointerId:2,clientX:200});
surface.fire('pointermove',{pointerId:1,clientX:80});surface.fire('pointermove',{pointerId:2,clientX:220});flush();
assert.equal(zooms.length,1,'View-only session cannot pinch');assert.equal(commands.length,0);
surface.fire('pointercancel',{pointerId:1});surface.fire('pointercancel',{pointerId:2});
// The blank space surrounding a fitted image is usable as a trackpad.
state.controlMode='controller';commands.length=0;const canvasTarget=new Surface();canvasTarget.id='screenCanvas';const imageTarget=new Surface();imageTarget.parentElement=canvasTarget;
context.installSurfaceInput(imageTarget);canvasTarget.fire('pointerdown');canvasTarget.fire('pointerup');assert.equal(commands.at(-1).action,'click');
imageTarget.hidden=true;commands.length=0;canvasTarget.fire('pointerdown');canvasTarget.fire('pointerup');assert.equal(commands.length,0,'Hidden display still receives input');
// Mobile IME deletion does not depend on a physical keydown event.
const typing=new Surface(),mobileKeys=[];typing.value='';context.sendMobileKey=key=>mobileKeys.push(key);context.Event=class {constructor(type){this.type=type}};
typing.dispatchEvent=event=>typing.fire(event.type,event);
const typingStart=script.indexOf('  function installMobileTyping('),typingEnd=script.indexOf('  async function sendMobileKey(',typingStart);
vm.runInContext(script.slice(typingStart,typingEnd),context);context.installMobileTyping(typing);
typing.fire('beforeinput',{inputType:'deleteContentBackward',cancelable:true});typing.fire('input',{inputType:'deleteContentBackward'});assert.deepEqual(mobileKeys,['BACKSPACE']);flush();
typing.fire('input',{inputType:'deleteContentForward'});assert.deepEqual(mobileKeys,['BACKSPACE','DELETE']);flush();
typing.fire('keydown',{key:'Backspace'});typing.fire('beforeinput',{inputType:'deleteContentBackward',cancelable:true});assert.equal(mobileKeys.length,3,'One backspace sent twice');flush();
commands.length=0;typing.value='नमस्ते';typing.fire('input',{isComposing:true});assert.equal(commands.length,0);typing.fire('compositionend');typing.fire('input');assert.equal(commands.length,1);assert.equal(commands[0].text,'नमस्ते');
console.log('Mobile regressions passed: pinch/scroll separation, view-only navigation, canvas trackpad, hidden display isolation and IME deletion/composition.');

// Real scale/anchor functions with a 4K desktop and a padded phone viewport.
const geometryState={viewerFit:true,viewerZoom:1,scaleMode:'fit',remotePointer:{x:.5,y:.5}};
const geometryScroll={clientWidth:320,clientHeight:600,scrollLeft:0,scrollTop:0,getBoundingClientRect(){return {left:0,top:0,right:320,bottom:600}}};
const geometryCanvas={style:{},classList:{remove(){}}},geometryImage={naturalWidth:3840,naturalHeight:2160,hidden:false,style:{},getBoundingClientRect(){const width=parseFloat(this.style.width),height=parseFloat(this.style.height);return {left:4+(Math.max(312,width)-width)/2-geometryScroll.scrollLeft,top:48+(Math.max(452,height)-height)/2-geometryScroll.scrollTop,width,height}}};
const geometryContext=vm.createContext({state:geometryState,activeScreen:()=>geometryImage,$:id=>id==='screenCanvas'?geometryCanvas:id==='screenScroll'?geometryScroll:{},getComputedStyle:()=>({paddingLeft:'4px',paddingRight:'4px',paddingTop:'48px',paddingBottom:'100px'}),Math,parseFloat,boundedPoint:x=>Math.max(0,Math.min(1,x)),updateTouchCursor(){}});
const geometryStart=script.indexOf('  function applyViewerScale('),geometryEnd=script.indexOf('  function ',script.indexOf('  function zoomViewer(delta)',geometryStart)+3);
vm.runInContext(script.slice(geometryStart,geometryEnd),geometryContext);
geometryContext.applyViewerScale();assert.equal(geometryImage.style.width,'312px');assert.ok(parseFloat(geometryImage.style.height)<=452);
const anchor={x:.5,y:.5},center={x:160,y:274};geometryContext.zoomViewerAt(1,center.x,center.y,anchor);
let bounds=geometryImage.getBoundingClientRect();assert.equal(bounds.left+bounds.width*.5,center.x);assert.equal(bounds.top+bounds.height*.5,center.y);
geometryContext.setViewerZoom(.1);assert.equal(geometryState.viewerZoom,.1,'Phone zoom jumps to the old 25% minimum');
geometryState.scaleMode='fill';geometryContext.fitViewer();assert.equal(geometryState.scaleMode,'fit');assert.equal(geometryImage.style.width,'312px');
console.log('Mobile geometry passed: padded fit, 4K screen, anchored pinch, small scale and Fit after Fill.');

// A single malformed key used to tear down both pointer and keyboard input.
commands.length=0;state.controlMode='controller';state.clipboardEnabled=false;
function keystroke(key,code,extra={}){
  for(const event of ['keydown','keyup'])keyboardSurface.fire(event,{key,code,...extra});
}
for(const name of ['CapsLock','ScrollLock','NumLock','AudioVolumeUp','Unidentified','Dead','Process','F24'])keystroke(name,name);
keystroke('a','KeyA',{isComposing:true});
assert.equal(commands.length,0,'Unsupported keys or IME composition entered the input stream');
keystroke('@','Digit2');keystroke('Unidentified','KeyB');keystroke('é','');keystroke('a','KeyA');
assert.deepEqual(commands.map(x=>x.key||x.text),['2','2','B','B','é','A','A']);
for(const down of ['ShiftLeft','ShiftRight'])keyboardSurface.fire('keydown',{key:'Shift',code:down});
keyboardSurface.fire('keyup',{key:'Shift',code:'ShiftLeft'});
assert.equal(commands.at(-1).pressed,true,'Releasing one Shift released both');
win.fire('blur');const countAfterBlur=commands.length;
keyboardSurface.fire('keyup',{key:'Shift',code:'ShiftRight'});
assert.equal(commands.length,countAfterBlur,'Late keyup sent a duplicate release');
assert.equal(commands.at(-1).pressed,false);
for(const payload of commands)normalizeLiveInput(payload);
commands.length=0;surface.fire('pointerdown',{pointerType:'mouse'});surface.fire('pointerup',{pointerType:'mouse'});
assert.equal(commands.at(-1).action,'click');
console.log('Remote keyboard compatibility passed, including unsupported keys, scan codes, shifted digits, overlapping modifiers and a following click.');
