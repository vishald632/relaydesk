import assert from 'node:assert/strict';
import vm from 'node:vm';
import {transferClientScript} from '../worker/transfer-client.js';
import {transferDisposition,transferFilenameHeader} from '../worker/transfer-filenames.js';
function harness(){
 const elements=new Map(), timers=new Map(), requests=[], messages=[], uploads=[], links=[];
 let timerId=0;
 const h={state:{selected:{id:'pc-1'}},statuses:[202],transfers:[],reauth:0,requests,messages,uploads,timers,links};
 function element(){return {value:'',disabled:false,hidden:true,files:[],children:[],appendChild(n){this.children.push(n)},firstElementChild:{appendChild(n){links.push(n)}},lastElementChild:{appendChild(n){links.push(n)}},set innerHTML(v){this.html=v;this.children=[]},get innerHTML(){return this.html},click(){this.clicked=true},remove(){this.removed=true}}}
 const $=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id)};
 class XHR{
  constructor(){this.upload={};this.headers={}}
  open(method,path){this.path=path}
  setRequestHeader(k,v){assert.match(v,/^[\x00-\xff]*$/,'XHR must reject raw Unicode just like the browser');this.headers[k]=v}
  send(file){uploads.push({file,headers:this.headers,path:this.path});const status=h.statuses.shift()??202;if(status==='network')return this.onerror();if(status==='timeout')return this.ontimeout();this.status=status;this.responseText=JSON.stringify(status===428?{error:'Verify identity'}:{message:'Queued'});this.onload()}
 }
 const ctx=vm.createContext({state:h.state,$,XMLHttpRequest:XHR,AbortSignal,encodeURIComponent,clearTimeout:id=>timers.delete(id),setTimeout:fn=>{timers.set(++timerId,fn);return timerId},
 api:async(path,options)=>{requests.push({path,options});if(path.endsWith('/transfers'))return {transfers:h.transfers};return {message:'Requested'}},
 reauthenticateInteractive:async()=>{h.reauth++},syncCapabilities:()=>{$('uploadTransfer').disabled=false;$('requestTransfer').disabled=false},applyPlanUi(){},toast:(...args)=>messages.push(args),escapeHtml:x=>String(x),formatBytes:x=>String(x),
 window:{isSecureContext:false},command:async(type,payload)=>requests.push({type,payload}),navigator:{clipboard:{writeText:async value=>{h.copied=value}}},document:{body:{appendChild(n){links.push(n)}},createElement:()=>element()},URL:{createObjectURL:()=> 'blob:test',revokeObjectURL(){}},
 fetch:async()=>({status:h.downloadStatus??200,ok:!h.downloadStatus||h.downloadStatus===200,json:async()=>({error:'Denied'}),blob:async()=>new Blob(['payload'])})
 });
 vm.runInContext(transferClientScript,ctx);return Object.assign(h,{ctx,$});
}
const name='रिपोर्ट 📄 6.57.50\u202fPM.txt';
assert.equal(transferFilenameHeader(new Headers({'x-relaydesk-filename-utf8':encodeURIComponent(name)})),name);
assert.equal(transferFilenameHeader(new Headers({'x-relaydesk-filename':'old%20file.txt'})),'old%20file.txt');
assert.equal(transferFilenameHeader(new Headers({'x-relaydesk-filename-utf8':'%ZZ'})),null);
assert.match(transferDisposition(name),/^[\x20-\x7e]+$/);
assert.ok(transferDisposition(name).endsWith(encodeURIComponent(name)));
{
 const h=harness();h.$('transferFile').files=[{name,size:136000}];await h.ctx.uploadTransfer();
 assert.equal(h.uploads.length,1);assert.equal(decodeURIComponent(h.uploads[0].headers['x-relaydesk-filename-utf8']),name);
 assert.equal(h.$('uploadTransfer').disabled,false);assert.equal(h.$('transferProgress').hidden,true);
}
{
 const h=harness();h.statuses=[428,202];h.$('transferFile').files=[{name,size:1}];await h.ctx.uploadTransfer();
 assert.equal(h.reauth,1);assert.equal(h.uploads.length,2);assert.equal(h.uploads[0].file,h.uploads[1].file);
}
for(const failure of ['network','timeout']){
 const h=harness();h.statuses=[failure];h.$('transferFile').files=[{name,size:1}];h.$('transferFile').value='selected';await h.ctx.uploadTransfer();
 assert.equal(h.$('transferFile').value,'selected');assert.equal(h.$('uploadTransfer').disabled,false);assert.equal(h.messages.at(-1)[1],true);
}
{
 const h=harness();h.$('transferFile').files=[{name,size:0}];await h.ctx.uploadTransfer();assert.equal(h.uploads.length,0);
}
{
 const h=harness();h.$('remoteFilePath').value='"C:/Users/Test/रिपोर्ट.txt"';await h.ctx.requestTransfer();
 assert.equal(JSON.parse(h.requests[0].options.body).remotePath,'C:\\Users\\Test\\रिपोर्ट.txt');
}
{
 const h=harness();h.transfers=[{id:'t1',filename:name,direction:'from_device',status:'awaiting_approval'}];await h.ctx.loadTransfers();
 assert.equal(h.timers.size,1,'Pending receive automatically refreshes');
 const poll=[...h.timers.values()][0];h.timers.clear();h.transfers=[{id:'t1',filename:name,direction:'from_device',status:'ready',downloadable:true}];await poll();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(h.links[0].textContent,'Download');assert.equal(h.timers.size,0,'Stop polling completed transfers');
 await h.ctx.downloadTransfer(h.transfers[0]);const link=h.links.at(-1);assert.equal(link.download,name);assert.equal(link.clicked,true);assert.equal(link.removed,true);
}
{
 const h=harness();h.transfers=[{status:'queued'}];await h.ctx.loadTransfers();const poll=[...h.timers.values()][0];h.state.selected={id:'pc-2'};await poll();assert.equal(h.requests.length,1,'Old device must not poll after switching');
}
{
 const h=harness();h.downloadStatus=403;await h.ctx.downloadTransfer({id:'t1',filename:name});assert.equal(h.links.length,0);assert.equal(h.messages.at(-1)[1],true);
}
{
 const h=harness();h.state.controlMode='controller';await h.ctx.openRemoteExplorer();
 assert.deepEqual(h.requests.map(r=>[r.payload.key,r.payload.pressed]),[['WIN',true],['E',true],['E',false],['WIN',false]]);
 h.requests.length=0;h.state.viewerReadOnly=true;await h.ctx.openRemoteExplorer();assert.equal(h.requests.length,0,'View-only cannot open Explorer');
}
{
 const h=harness();h.transfers=[{filename:name,status:'completed',direction:'to_device',destinationPath:'C:\\Users\\Test\\Downloads\\RelayDesk\\transfer_1\\'+name}];await h.ctx.loadTransfers();
 assert.ok(h.links[0].textContent.startsWith('Saved on remote PC: '));await h.links[1].onclick();assert.equal(h.copied,h.transfers[0].destinationPath);
}
{
 const h=harness();let saved='',closed=false,picked=false;h.ctx.window.showSaveFilePicker=async options=>{picked=true;assert.equal(options.suggestedName,name);return {name,createWritable:async()=>({write:async blob=>{saved=await blob.text()},close:async()=>{closed=true}})}};
 await h.ctx.saveReceivedTransfer({id:'t1',filename:name});assert.equal(picked,true);assert.equal(saved,'payload');assert.equal(closed,true);
}
{
 const h=harness();h.ctx.window.showSaveFilePicker=async()=>{const e=new Error('Cancelled');e.name='AbortError';throw e};await h.ctx.saveReceivedTransfer({id:'t1',filename:name});assert.equal(h.messages.length,0,'Picker cancellation must be quiet');
}
console.log('File transfer checks passed: Unicode headers, reauthentication, retries, path normalization, receive polling, downloads, and device switching.');
