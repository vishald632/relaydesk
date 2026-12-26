import assert from 'node:assert/strict';
import vm from 'node:vm';
import {adminUiDefinition} from '../worker/pages.js';
const source=adminUiDefinition.controller,start=source.indexOf('  function openViewerWindow('),end=source.indexOf('\n  }\n',start)+5;
const fn=source.slice(start,end);assert.ok(start>=0&&end>start);
for(const [userAgent,platform,touch,blocked,mobile] of [['Windows NT 10.0','Win32',0,false,false],['Windows NT 10.0','Win32',10,false,false],['Windows NT 10.0','Win32',0,true,false],['Android','Linux',5,false,true],['Macintosh','MacIntel',5,false,true]]){
 const calls=[],state={devices:[{id:'pc',online:true}],planFeatures:{remoteView:true},security:{current:{role:'administrator'}}};
 const context={state,navigator:{userAgent,platform,maxTouchPoints:touch},crypto:{randomUUID:()=> 'viewer-test'},Date,screen:{availWidth:1400,availHeight:900},localStorage:{getItem:()=>null},setTimeout(){},networkProfile:()=>({fps:30,maxWidth:1440}),api:async()=>{calls.push('start');return {}},isMobileViewer:()=>true,toast:m=>calls.push(m),location:{assign:()=>calls.push('same-tab')},window:{open:()=>{calls.push('popup');return blocked?null:{focus:()=>calls.push('focus')}}}};
 vm.runInNewContext(fn,context);context.openViewerWindow('pc');
 if(mobile){assert.ok(calls.includes('same-tab'));assert.ok(!calls.includes('popup'))}
 else{assert.ok(calls.includes('popup'));assert.ok(!calls.includes('same-tab'));assert.equal(context.location.href,undefined);assert.equal(calls.includes('start'),!blocked);if(blocked)assert.ok(calls.some(c=>c.includes('Allow popups')))}
}
console.log('Viewer window passed: desktop, narrow/touch Windows and blocked popup preserve dashboard; Android/iPad retain same-tab mode; blocked launch starts no remote session.');

// A repeated Connect action focuses the same-mode active viewer instead of opening
// a new session; mode changes and stopped viewers still pass normal authorization.
{
 const calls=[],state={devices:[{id:'pc',online:true}],planFeatures:{remoteView:true},security:{current:{role:'administrator'}},iceExpiresAt:Date.now()+1000000};
 let active=true,readOnly=false,seq=0;
 const viewer={closed:false,location:{origin:'https://support.example.test'},relaydeskViewerStatus:()=>({deviceId:'pc',viewOnly:readOnly,active}),focus:()=>calls.push('focus')};
 const context={state,navigator:{userAgent:'Windows NT 10.0',platform:'Win32',maxTouchPoints:0},crypto:{randomUUID:()=> 'viewer-test-'+(++seq)},Date,screen:{availWidth:1400,availHeight:900},localStorage:{getItem:()=>null},setTimeout(){},networkProfile:()=>({fps:30,maxWidth:1440}),rtcConfig:{iceServers:[{urls:['stun:fixture']}],bundlePolicy:'max-bundle'},api:async()=>{calls.push('start');return {}},toast:m=>calls.push(m),location:{origin:'https://support.example.test'},window:{open(){calls.push('popup');return viewer}}};
 vm.runInNewContext(fn,context);
 context.openViewerWindow('pc',false);
 assert.deepEqual(calls,['popup','start','focus']);
 assert.equal(context.window.relaydeskLaunchIce['viewer-test-1'].expiresAt,state.iceExpiresAt);
 context.openViewerWindow('pc',false);
 assert.deepEqual(calls,['popup','start','focus','focus']);
 context.openViewerWindow('pc',true);
 assert.deepEqual(calls.slice(-3),['popup','start','focus']);
 readOnly=true;active=false;
 context.openViewerWindow('pc',true);
 assert.deepEqual(calls.slice(-3),['popup','start','focus']);
 state.iceExpiresAt=Date.now()+2000;
 context.openViewerWindow('pc',false);
 assert.equal(context.window.relaydeskLaunchIce['viewer-test-4'],undefined);
 console.log('Instant-connect popup regression passed: focus same-mode active viewer, start when stopped/mode changed, do not transfer expiring ICE credentials.');
}
