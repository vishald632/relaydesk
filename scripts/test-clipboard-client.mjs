import assert from 'node:assert/strict';
import vm from 'node:vm';
import {clipboardClientScript} from '../worker/clipboard-client.js';
function harness(){
 const elements=new Map(),frames=[],writes=[],commands=[],timers=new Map();let timer=0,reads=0;
 const state={selected:{id:'pc'},controlMode:'controller',clipboardWrites:new Map()};
 const $=id=>{if(!elements.has(id))elements.set(id,{value:'',textContent:'',setAttribute(){}});return elements.get(id)};
 const liveInput={ready:true,clipboardSupported:true,socket:{bufferedAmount:0,send(s){frames.push(JSON.parse(s))}}};
 const h={state,frames,writes,commands,liveInput,local:'local baseline',focused:true,permission:'granted'};
 const context=vm.createContext({state,liveInput,$,Date,Math,Map,Error,navigator:{clipboard:{readText:async()=>{reads++;return h.local},writeText:async text=>{writes.push(text);h.local=text}},permissions:{query:async()=>({state:h.permission})}},document:{hidden:false,hasFocus:()=>h.focused},
 clearTimeout:id=>timers.delete(id),clearInterval:id=>timers.delete(id),setTimeout:fn=>{timers.set(++timer,fn);return timer},setInterval:fn=>{timers.set(++timer,fn);return timer},toast(){},command:async(type,payload)=>commands.push({type,payload})});
 vm.runInContext(clipboardClientScript,context);return Object.assign(h,{context,$,timers,get reads(){return reads}});
}
const h=harness();await h.context.toggleClipboardSync();const syncId=h.state.clipboardSyncId;
assert.equal(h.frames.at(-1).type,'clipboard.start');assert.equal(h.state.clipboardEnabled,undefined);
await h.context.handleClipboardMessage({type:'clipboard.state',syncId,detail:{enabled:true}});assert.equal(h.state.clipboardEnabled,true);
await h.context.handleClipboardMessage({type:'clipboard.update',syncId,detail:{text:'remote baseline',initial:true}});assert.equal(h.writes.length,0,'Initial snapshot overwrote local clipboard');
await h.context.handleClipboardMessage({type:'clipboard.update',syncId,detail:{text:'remote copied नमस्ते',initial:false}});assert.equal(h.writes.at(-1),'remote copied नमस्ते');
const frameCount=h.frames.length;await h.context.pollLocalClipboard();assert.equal(h.frames.length,frameCount,'Remote clipboard echo was sent back');
h.local='new local';const polling=h.context.pollLocalClipboard();await new Promise(r=>setImmediate(r));const write=h.frames.at(-1);assert.equal(write.type,'clipboard.write');
await h.context.handleClipboardMessage({type:'clipboard.written',syncId,detail:{requestId:write.requestId}});await polling;assert.equal(h.state.clipboardLastLocal,'new local');
h.focused=false;const reads=h.reads;await h.context.pollLocalClipboard();assert.equal(h.reads,reads,'Unfocused tab read local clipboard');h.focused=true;
h.local='paste path';const paste=h.context.pasteLocalClipboardToRemote();await new Promise(r=>setImmediate(r));const pasteWrite=h.frames.at(-1);assert.equal(h.commands.length,0,'Paste ran before remote clipboard acknowledgement');
await h.context.handleClipboardMessage({type:'clipboard.written',syncId,detail:{requestId:pasteWrite.requestId}});await paste;assert.equal(h.commands[0].payload.key,'CTRL+V');
h.context.stopClipboardSync(true);assert.equal(h.state.clipboardRemoteText,null);assert.equal(h.$('remoteClipboardText').value,'');assert.equal(h.frames.at(-1).type,'clipboard.stop');
await h.context.handleClipboardMessage({type:'clipboard.update',syncId,detail:{text:'late',initial:false}});assert.notEqual(h.writes.at(-1),'late');
const old=harness();old.liveInput.clipboardSupported=false;await old.context.toggleClipboardSync();assert.equal(old.frames.length,0,'Old agent received an unsupported clipboard frame');
const denied=harness();denied.state.viewerReadOnly=true;await denied.context.toggleClipboardSync();assert.equal(denied.frames.length,0,'View-only session enabled clipboard sync');
console.log('Clipboard client passed: explicit enable, initial baseline, Unicode, echo suppression, permission/focus guards, paste acknowledgement, old agent and stop/late-update isolation.');
