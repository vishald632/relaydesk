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
