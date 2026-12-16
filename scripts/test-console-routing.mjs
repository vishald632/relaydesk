import assert from 'node:assert/strict';
import vm from 'node:vm';
import {consoleRoutingScript} from '../worker/console-routing.js';
function fixture(role='administrator',platformAdmin=false,path='/app/devices'){
 const state={consolePrincipal:{role,platformAdmin,nextRoute:platformAdmin?'/owner/overview':role==='administrator'?'/app/overview':'/app/devices'},consoleCanonical:true,security:{current:{role,platformAdmin}}},history=[];
 const context=vm.createContext({state,popupMode:false,URL,location:new URL('https://example.test'+path),CustomEvent:class{constructor(type){this.type=type}},window:{dispatchEvent(){}},$:()=>({hidden:false}),loadSecurity(){},loadAudit(){},loadAutomations(){},publishDashboard(){},api:async()=>state.consolePrincipal});
 context.history={pushState(_s,_t,url){context.location=new URL(url);history.push('push')},replaceState(_s,_t,url){context.location=new URL(url);history.push('replace')}};
 vm.runInContext(consoleRoutingScript,context);context.setView=(view,fromHistory)=>context.routeConsoleView(view,fromHistory);return {state,context,history};
}
for(const role of ['technician','viewer'])for(const view of ['settings','enquiries','owner-overview','customers','plans','subscriptions','email','operations','company-overview','company-settings','security','billing','automation','audit']){
 const h=fixture(role);h.context.routeConsoleView(view,false);assert.equal(h.state.currentView,'devices');assert.equal(h.context.location.pathname,'/app/devices');assert.equal(h.state.consoleMode,'company');
}
{
 const h=fixture('administrator',true,'/owner/overview');h.context.routeConsoleView('devices');assert.equal(h.context.location.pathname,'/app/devices');h.context.routeConsoleView('owner-overview');assert.equal(h.context.location.pathname,'/owner/overview');
 h.context.location=new URL('https://example.test/owner/customers/company-123');h.context.routeConsoleView('customers',true);assert.equal(h.context.location.pathname,'/owner/customers/company-123');assert.equal(h.state.currentView,'customers');
 h.context.api=async()=>({role:'viewer',platformAdmin:false,workspace:{id:'global',name:'workspace'},nextRoute:'/app/devices'});await h.context.loadConsoleIdentity();assert.equal(h.context.location.pathname,'/app/devices');assert.equal(h.state.security.current.platformAdmin,false);assert.equal(h.state.security.current.role,'viewer');
}
for(const [role,owner,target] of [['administrator',true,'/owner/overview'],['administrator',false,'/app/overview'],['technician',false,'/app/devices'],['viewer',false,'/app/devices']]){
 const h=fixture(role,owner,'/admin');await h.context.loadConsoleIdentity();assert.equal(h.context.location.pathname,target);
}
{
 const h=fixture('administrator',true,'/admin?view=billing');await h.context.loadConsoleIdentity();assert.equal(h.state.consoleMode,'legacy');assert.equal(h.context.routeConsoleView('billing'),false);assert.equal(h.context.location.href,'https://example.test/admin?view=billing');
 h.context.popupMode=true;h.context.location=new URL('https://example.test/admin?viewer=device&access=view&acquireAfterVideo=1');assert.equal(h.context.routeConsoleView('owner-overview'),false);assert.ok(h.context.location.searchParams.has('viewer'));
}
{
 const h=fixture('administrator',true,'/admin?view=billing');await h.context.loadConsoleIdentity();h.context.location=new URL('https://example.test/admin');h.state.currentView='devices';await h.context.loadConsoleIdentity();assert.equal(h.state.consoleMode,'legacy');assert.equal(h.context.location.pathname,'/admin','Periodic identity refresh must not redirect a legacy workspace');
}
{
 const h=fixture('administrator',true,'/owner/customers/company-123');await h.context.loadConsoleIdentity();let navigations=0;h.context.setView=()=>{navigations++};await h.context.loadConsoleIdentity();assert.equal(navigations,0,'Identity refresh must preserve customer tab, pagination and in-progress UI');
}
console.log('Console client routing: role landing, owner workspace switch, customer deep links, immediate role downgrade, legacy bookmarks and popup isolation passed.');
