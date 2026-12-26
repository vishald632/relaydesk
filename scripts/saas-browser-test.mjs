import {checkEventHistory} from './event-history-browser-check.mjs';
import {checkSecurityWorkspaces} from './security-workspaces-browser-check.mjs';
import {checkDeviceAccess} from './device-access-browser-check.mjs';
import {checkCompanyUsers} from './company-users-browser-check.mjs';
import {checkPlatformSettings} from './platform-settings-browser-check.mjs';
import {checkAdminFoundation} from './admin-foundation-browser-check.mjs';
import {checkEnquiries} from './enquiries-browser-check.mjs';
import {checkPlanEditorFocus,checkNavigationFocus} from './plan-focus-browser-check.mjs';
import {checkSubscriptionManagement} from './subscription-management-browser-check.mjs';
import {checkCompanySetup} from './company-setup-browser-check.mjs';
import {checkEmailDelivery} from './email-delivery-browser-check.mjs';
import {checkTeamInvitations} from './team-invitations-browser-check.mjs';
import {checkTrialOnboarding} from './trial-onboarding-browser-check.mjs';
import {checkOwnerConsole} from './owner-console-browser-check.mjs';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
await mkdir('test-results',{recursive:true});
import {chromium,firefox,webkit} from 'playwright';
import {checkMfaPages} from './mfa-browser-check.mjs';
import {checkAccountEmailPages} from './account-email-browser-check.mjs';
function renderedContrast(selectors){
  const rgba=value=>{
   const components=[...value.matchAll(/[\d.]+/g)].map(match=>Number(match[0]));
   return [components[0]/255,components[1]/255,components[2]/255,components[3]??1];
  };
  const over=(front,back)=>front.slice(0,3).map((channel,index)=>channel*front[3]+back[index]*(1-front[3]));
  const luminance=rgb=>{const c=rgb.map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return .2126*c[0]+.7152*c[1]+.0722*c[2];};
  return [...document.querySelectorAll(selectors)].map(el=>{
   // Composite translucent hover surfaces over their ancestors before measuring.
   const layers=[];for(let parent=el;parent;parent=parent.parentElement)layers.push(rgba(getComputedStyle(parent).backgroundColor));
   const background=layers.reverse().reduce((back,front)=>over(front,back),[1,1,1]);
   const foreground=over(rgba(getComputedStyle(el).color),background);
   const fg=luminance(foreground),back=luminance(background);
   return {text:el.textContent.slice(0,60),element:el.tagName+'.'+el.className,foreground,background,contrast:(Math.max(fg,back)+.05)/(Math.min(fg,back)+.05)};
  });
}
const browserName=process.env.RELAYDESK_TEST_BROWSER||'chromium';
const browserType={chromium,firefox,webkit}[browserName];
assert.ok(browserType,'Choose chromium, firefox or webkit');
const browser=await browserType.launch({headless:true,...(browserName==='chromium'?{args:['--no-sandbox','--disable-dev-shm-usage',...(process.env.RELAYDESK_BROWSER_EXECUTABLE?['--no-zygote','--use-angle=swiftshader','--enable-unsafe-swiftshader']:[])],...(process.env.RELAYDESK_BROWSER_EXECUTABLE?{executablePath:process.env.RELAYDESK_BROWSER_EXECUTABLE}:{})}: {})});
console.log('Audit browser:',browserName,await browser.version());
const page=await browser.newPage({viewport:{width:1440,height:1000}});
await page.addInitScript(()=>window.addEventListener('relaydesk:dashboard',event=>{window.__drawerSnapshot=structuredClone(event.detail)}));
const errors=[];page.on('pageerror',error=>errors.push(error.message));
const providerBillingPaths=['/api/admin/billing/test','/api/admin/billing/razorpay'];
const providerBillingReads=[];
page.on('request',request=>{
 const path=new URL(request.url()).pathname;
 if(request.method()==='GET'&&providerBillingPaths.includes(path))providerBillingReads.push(path);
});
page.on('requestfailed',request=>{
 const path=new URL(request.url()).pathname;
 if(providerBillingPaths.includes(path))console.log('Billing transport diagnostic:',path,request.failure()?.errorText,new URL(page.url()).pathname);
});
function waitForCustomerBillingReads(){
 return Promise.all(providerBillingPaths.map(path=>page.waitForResponse(response=>response.request().method()==='GET'&&new URL(response.url()).pathname===path)));
}
for(let attempt=0;attempt<60;attempt++){
 try{const ready=await fetch('http://127.0.0.1:4178/admin');if(ready.ok)break;}catch{}
 if(attempt===59)throw new Error('Browser verification server did not start.');
 await new Promise(resolve=>setTimeout(resolve,500));
}
await page.goto('http://127.0.0.1:4178/admin?view=billing');
await page.getByLabel('Theme',{exact:true}).selectOption('dark');
assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
await page.getByRole('heading',{name:'Customer companies',exact:true}).waitFor();
await page.getByRole('heading',{name:'Account emails',exact:true}).waitFor();
await page.getByLabel('Company name',{exact:true}).fill('Browser beta company');
await page.getByLabel('Administrator name',{exact:true}).fill('Browser admin');
await page.getByLabel('Administrator email',{exact:true}).fill('browser-admin@example.test');
await page.getByRole('button',{name:'Create company trial',exact:true}).click();
await page.getByRole('heading',{name:'Administrator setup link',exact:true}).waitFor();
assert.ok((await page.getByLabel('Administrator setup link',{exact:true}).inputValue()).includes('#token=setup_'));
await page.getByRole('button',{name:'Dismiss link',exact:true}).click();
const row=page.getByRole('row').filter({has:page.getByText('Browser beta company',{exact:true})});
await row.getByRole('button',{name:'Manage access',exact:true}).click();
const dialog=page.getByRole('dialog');await dialog.waitFor();
await dialog.getByRole('button',{name:'Activate',exact:true}).click();
await dialog.getByLabel('Reason / billing reference',{exact:true}).fill('Browser beta manual activation');
await dialog.getByRole('button',{name:'Review access change',exact:true}).click();
assert.ok(await dialog.getByRole('heading',{name:'Confirm activate for Browser beta company',exact:true}).isVisible());
await dialog.getByRole('button',{name:'Confirm activate',exact:true}).click();
await dialog.waitFor({state:'hidden'});
await row.getByText('active',{exact:true}).first().waitFor();
await page.screenshot({path:'test-results/relaydesk-billing-desktop.png',fullPage:true});
// Existing plan values and immutable identity, discard protection, and explicit save preview.
const planCard=page.locator('.plan-card').filter({has:page.getByRole('heading',{name:'Starter',exact:true})});
await planCard.getByRole('button',{name:'Edit plan',exact:true}).click();
const editor=page.getByRole('dialog',{name:'Edit Starter',exact:true});
await editor.waitFor();assert.equal(await editor.getByLabel('Plan ID',{exact:true}).inputValue(),'starter');
assert.equal(await editor.getByLabel('Plan ID',{exact:true}).getAttribute('readonly'),'');
await editor.getByLabel('Plan name',{exact:true}).fill('Starter unsaved');
await page.keyboard.press('Escape');
await editor.getByRole('heading',{name:'Discard unsaved plan changes?',exact:true}).waitFor();
await editor.getByRole('button',{name:'Keep editing',exact:true}).click();
assert.equal(await editor.getByLabel('Plan name',{exact:true}).inputValue(),'Starter unsaved');
await editor.getByRole('button',{name:'Review plan changes',exact:true}).click();
await editor.getByRole('heading',{name:'Review changes to Starter unsaved',exact:true}).waitFor();
await page.screenshot({path:'test-results/relaydesk-plan-preview-dark.png',fullPage:true});
await editor.getByRole('button',{name:'Close plan editor',exact:true}).click();
await editor.getByRole('button',{name:'Discard changes',exact:true}).click();await editor.waitFor({state:'hidden'});
await page.waitForFunction(()=>document.activeElement?.textContent==='Edit plan');
assert.equal(await planCard.getByRole('button',{name:'Edit plan',exact:true}).evaluate(el=>el===document.activeElement),true,'Plan editor did not restore focus');
await checkPlanEditorFocus(browser,browserName);
await checkNavigationFocus(browser,browserName);
// Distinct access operations preserve the exact expiry for Suspend and Resume.
for(const action of ['Suspend','Resume']){
 await row.getByRole('button',{name:'Manage access',exact:true}).click();await dialog.waitFor();
 await dialog.getByRole('button',{name:action,exact:true}).click();
 assert.equal(await dialog.getByLabel('Access expires (your local time)',{exact:true}).isDisabled(),true);
 await dialog.getByLabel('Reason / billing reference',{exact:true}).fill('Browser '+action+' verification');
 await dialog.getByRole('button',{name:'Review access change',exact:true}).click();
 await dialog.getByRole('button',{name:'Confirm '+action.toLowerCase(),exact:true}).click();await dialog.waitFor({state:'hidden'});
}
await row.getByRole('button',{name:'Manage access',exact:true}).click();await dialog.waitFor();
await dialog.getByRole('button',{name:'Extend',exact:true}).click();
await dialog.getByLabel('Reason / billing reference',{exact:true}).fill('Browser extend verification');
await dialog.getByRole('button',{name:'Review access change',exact:true}).click();
await page.screenshot({path:'test-results/relaydesk-access-preview-dark.png',fullPage:true});
await dialog.getByRole('button',{name:'Confirm extend',exact:true}).click();await dialog.waitFor({state:'hidden'});

await page.setViewportSize({width:390,height:844});
await page.screenshot({path:'test-results/relaydesk-billing-mobile.png',fullPage:true});
assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'Billing causes horizontal page overflow on mobile');
await row.getByRole('button',{name:'Manage access',exact:true}).click();
await dialog.waitFor();
assert.ok(await dialog.getByRole('button',{name:'Review access change',exact:true}).isVisible());
await page.screenshot({path:'test-results/relaydesk-billing-mobile-dialog.png',fullPage:true});
await dialog.getByRole('button',{name:'Close',exact:true}).click();
await page.evaluate(()=>window.dispatchEvent(new CustomEvent('relaydesk:entitlements',{detail:{features:{clipboard:false},active:true}})));
assert.equal(await page.locator('#toolbarSetClipboard').getAttribute('data-plan-disabled'),'');
await page.evaluate(()=>window.dispatchEvent(new CustomEvent('relaydesk:entitlements',{detail:{features:{clipboard:true},active:true}})));
assert.equal(await page.locator('#toolbarSetClipboard').getAttribute('data-plan-disabled'),null,'Re-enabling a feature did not restore its control');
await page.getByLabel('Theme',{exact:true}).selectOption('light');
assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
await page.reload();
await page.getByRole('heading',{name:'Customer companies',exact:true}).waitFor();
assert.equal(await page.locator('html').getAttribute('data-theme'),'light','Theme selection was not retained');
const statusContrast=await page.evaluate(renderedContrast,'.state-badge.good,.identity-state strong,.fleet-table th');
assert.ok(statusContrast.length>0);for(const sample of statusContrast)assert.ok(sample.contrast>=4.5,`Owner light: ${sample.text} contrast ${sample.contrast}`);
await page.screenshot({path:'test-results/relaydesk-owner-light.png',fullPage:true});
await page.getByRole('button',{name:'Toggle navigation',exact:true}).click();
const nav=page.getByRole('dialog',{name:'Workspace navigation',exact:true});await nav.waitFor();
await page.keyboard.press('Shift+Tab');assert.ok(await nav.evaluate(el=>el.contains(document.activeElement)),'Navigation focus escaped');
await page.keyboard.press('Escape');await nav.waitFor({state:'hidden'});
assert.equal(await page.getByRole('button',{name:'Toggle navigation',exact:true}).evaluate(el=>el===document.activeElement),true);
assert.deepEqual(providerBillingReads,[],'Internal owner workspace must not fetch payment-provider status.');
const initialCustomerBilling=waitForCustomerBillingReads();
await page.goto('http://127.0.0.1:4178/__test/login?workspace=bravo');
await page.getByRole('heading',{name:'Company Bravo',exact:true}).waitFor();
for(const response of await initialCustomerBilling)assert.equal(response.status(),200,'Customer billing read failed: '+new URL(response.url()).pathname);
assert.equal(await page.getByRole('heading',{name:'Customer companies',exact:true}).count(),0);
assert.equal(await page.getByRole('heading',{name:'Subscription plans',exact:true}).count(),0);
assert.equal(await page.getByRole('heading',{name:'Configure plan and feature permissions',exact:true}).count(),0);
assert.equal(await page.getByText('Starter',{exact:true}).count(),0,'Another plan leaked into the company view');
await page.getByRole('button',{name:'Toggle navigation',exact:true}).click();
await page.locator('.sidebar [data-view="devices"]').click();
await page.getByRole('dialog',{name:'Workspace navigation',exact:true}).waitFor({state:'hidden'});
await page.waitForFunction(()=>!document.querySelector('.main').inert);
const detailButton=page.getByRole('button',{name:'Details for Bravo device',exact:true});await detailButton.waitFor();
const {checkFleetControls}=await import('./viewer-ui-browser-check.mjs');await checkFleetControls(page,browserName);
await detailButton.focus();assert.equal(await detailButton.evaluate(el=>el===document.activeElement),true);await page.keyboard.press('Enter');
const drawer=page.getByRole('complementary',{name:'Device details for Bravo device',exact:true});await drawer.waitFor();
assert.equal(await detailButton.getAttribute('aria-expanded'),'true');
assert.equal(await drawer.locator('xpath=ancestor::tr[contains(@class,"fleet-inline-detail")]').count(),1,'Details must expand directly below their device row');
await page.getByRole('region',{name:'Fleet analytics',exact:true}).waitFor();
const deviceAnalytics=drawer.getByRole('region',{name:'Performance and history for Bravo device',exact:true});
await deviceAnalytics.waitFor();
for(const label of ['CPU utilization','Memory usage','Storage used','System uptime','System health','Windows Update','Agent update status','Connection quality'])assert.match(await deviceAnalytics.innerText(),new RegExp(label));
assert.equal(await page.evaluate(()=>document.querySelector('.main').inert),false,'Inline details must leave the rest of Devices accessible');
assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Expanded device details overflow viewport');
// Diagnosis must never invoke the mutating video-reset endpoint.
const unexpectedResets=[];const watchReset=request=>{if(request.method()==='POST'&&/\/devices\/[^/]+\/repair$/.test(new URL(request.url()).pathname))unexpectedResets.push(request.url())};
page.on('request',watchReset);
await drawer.getByRole('button',{name:'Diagnose',exact:true}).click();
await drawer.getByText('No reset was performed.',{exact:false}).waitFor();
assert.deepEqual(unexpectedResets,[],'Diagnose unexpectedly reset video');
page.off('request',watchReset);
// Refreshing metadata and changing optional sections must not duplicate keyed drawer components.
for(let update=0;update<20;update++){
 await page.evaluate(i=>{const next=structuredClone(window.__drawerSnapshot);next.features={...next.features,nativeViewer:i%2===0};next.devices=next.devices.map(d=>({...d,readiness:{...d.readiness,videoState:i%2?'ready':'capturing'}}));window.dispatchEvent(new CustomEvent('relaydesk:dashboard',{detail:next}));},update);
 await page.evaluate(()=>new Promise(requestAnimationFrame));
 assert.equal(await drawer.locator('.device-readiness').count(),1,'Readiness section duplicated on refresh');
 assert.equal(await drawer.locator('.device-policy').count(),1,'Device policy duplicated on refresh');
 assert.equal(await drawer.locator('.device-preview').count(),1,'Preview duplicated on refresh');
}
await page.screenshot({path:'test-results/relaydesk-inline-device-single-sections.png',fullPage:true});
await drawer.getByRole('button',{name:'Close device details',exact:true}).focus();
await page.keyboard.press('Escape');await drawer.waitFor({state:'hidden'});
const {checkViewerUi}=await import('./viewer-ui-browser-check.mjs');
const viewerDeviceId=await page.evaluate(()=>window.__drawerSnapshot.devices.find(device=>device.name==='Bravo device').id);
await checkViewerUi(browser,await page.context().cookies(),viewerDeviceId,browserName);
const {checkParallelTransport}=await import('./parallel-transport-browser-check.mjs');await checkParallelTransport(browser,browserName);
const {checkFileTransfers}=await import("./transfer-browser-check.mjs");await checkFileTransfers(browser,browserName);
assert.equal(await detailButton.evaluate(el=>el===document.activeElement),true,'Device details did not return keyboard focus');
const reopenedCustomerBilling=waitForCustomerBillingReads();
await page.getByRole('button',{name:'Toggle navigation',exact:true}).click();await page.locator('.sidebar [data-view="billing"]').click();
for(const response of await reopenedCustomerBilling)assert.equal(response.status(),200,'Reopened customer billing read failed: '+new URL(response.url()).pathname);
console.log(browserName+': customer billing endpoints returned 200 after opening and reopening the customer workspace.');
await page.getByRole('button',{name:'Enroll device',exact:true}).click();
await page.getByRole('heading',{name:'Enroll a Windows device',exact:true}).waitFor();
assert.equal(await page.getByText('Publish Windows installer (platform owner)',{exact:true}).isVisible(),false);
await page.screenshot({path:'test-results/relaydesk-customer-enrollment-light.png',fullPage:true});
await page.getByRole('button',{name:'Done',exact:true}).click();
await page.getByLabel('Theme',{exact:true}).selectOption('dark');
await page.screenshot({path:'test-results/relaydesk-customer-billing-dark.png',fullPage:true});
assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'Customer billing overflows on mobile');
await page.goto('http://127.0.0.1:4178/login');
await page.getByLabel('Theme',{exact:true}).selectOption('light');
assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
await page.screenshot({path:'test-results/relaydesk-login-light.png',fullPage:true});

// Public consent and header contrast is measured from rendered styles in both themes.
for(const route of ['join','install'])for(const theme of ['light','dark'])for(const width of [390,1440]){
 await page.setViewportSize({width,height:900});await page.goto('http://127.0.0.1:4178/'+route);
 await page.getByLabel('Theme',{exact:true}).selectOption(theme);
 const checks=await page.evaluate(renderedContrast,'.check-row label,.check-row .field-help,.consent-box strong,.consent-box .field-help,.join-head strong,.join-head small,.install-head strong,.install-head small,.secure-label');
 assert.ok(checks.length>=5,`${route}: no consent/header contrast samples were collected`);
 for(const check of checks)assert.ok(check.contrast>=4.5,`${route} ${theme} ${width}: ${check.text} contrast ${check.contrast}`);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${route} overflows at ${width}`);
 if(width===390)await page.screenshot({path:`test-results/relaydesk-${route}-${theme}-mobile.png`,fullPage:true});
}
// Product pages are tested without the dashboard session cookie.
await page.context().clearCookies();
for(const width of [390,768,1440])for(const route of ['/','/features','/pricing','/requirements','/help','/contact'])for(const theme of ['light','dark']){
 await page.setViewportSize({width,height:1000});await page.goto('http://127.0.0.1:4178'+route);
 await page.getByLabel('Theme',{exact:true}).selectOption(theme);
 assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
 assert.equal(await page.locator('main h1').count(),1);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`Product ${route} ${theme} overflows at ${width}`);
 const contrast=await page.evaluate(renderedContrast,'.hero-copy>p,.feature-card>p,.plan-sub,.pricing-note,.requirements-card>p,.form-note');
 for(const item of contrast)assert.ok(item.contrast>=4.5,`Product ${route} ${theme}: ${item.text} contrast ${item.contrast}`);
 if(route==='/'&&width===1440||route==='/'&&width===390)await page.screenshot({path:`test-results/relaydesk-product-${theme}-${width}.png`,fullPage:true});
}
await page.setViewportSize({width:1440,height:1000});await page.goto('http://127.0.0.1:4178/');
await page.getByRole('tab',{name:'Managed devices',exact:true}).click();
await page.getByRole('tabpanel',{name:'Managed devices'}).waitFor({state:'visible'});
await page.getByRole('tab',{name:'Managed devices',exact:true}).press('ArrowRight');
await page.getByRole('tabpanel',{name:'Control & consent'}).waitFor({state:'visible'});
await page.getByLabel('Theme',{exact:true}).selectOption('dark');await page.reload();assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
await page.setViewportSize({width:390,height:900});await page.getByRole('button',{name:'Open navigation',exact:true}).click();
await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Pricing',exact:true}).click();
assert.equal(new URL(page.url()).pathname,'/pricing');
await page.goto('http://127.0.0.1:4178/contact?topic=support');assert.equal(await page.locator('select[name=topic]').inputValue(),'support');
await page.getByLabel('Your name *',{exact:true}).fill('Review tester');await page.getByLabel('Work email *',{exact:true}).fill('tester@example.test');await page.getByLabel('What needs to work better? *',{exact:true}).fill('Test product brief');
if(browserName==='chromium'){
 await page.context().grantPermissions(['clipboard-read','clipboard-write']);await page.getByRole('button',{name:'Copy brief',exact:true}).click();
 await page.getByRole('status').getByText('Brief copied.',{exact:false}).waitFor();assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/Test product brief/);
}else console.log('Manual check still required: operating-system clipboard permissions for',browserName);
const customerBillingReadCount=providerBillingReads.length;
await page.goto('http://127.0.0.1:4178/__test/login');
await page.getByRole('heading',{name:'Company & subscription',exact:true}).waitFor();
await page.waitForFunction(()=>window.__drawerSnapshot?.ready===true);
await page.setViewportSize({width:1440,height:1000});
for(const [view,title] of Object.entries({devices:'Devices',recordings:'Recordings',diagnostics:'Diagnostics',automation:'Automation',security:'Team & access',audit:'Audit history',billing:'Company & billing'})){
 await page.locator('.nav [data-view="'+view+'"]').click();
 await page.locator('#pageTitle').getByText(title,{exact:true}).waitFor();
 assert.ok(await page.locator('#'+view+'View').isVisible(),view+' did not open');
 console.log('Admin navigation passed:',view);
}
// Retired bookmarks open Devices and never reintroduce attended sharing controls.
await page.goto('http://127.0.0.1:4178/admin?view=sessions');
await page.waitForFunction(()=>window.__drawerSnapshot?.ready===true);
await page.locator('#devicesView').waitFor({state:'visible'});
await page.waitForURL(url=>!url.searchParams.has('view'));
assert.equal(await page.locator('[data-view="sessions"],#newSessionButton,#sessionsView,#createSession').count(),0);
assert.equal(await page.locator('#metricAttention').count(),1);
for(const width of [320,390,768,1440])for(const theme of ['light','dark']){
 await page.setViewportSize({width,height:1000});
 await page.getByLabel('Theme',{exact:true}).selectOption(theme);
 // Measure the settled palette, after finite color transitions finish.
 await page.evaluate(async()=>{
  await new Promise(requestAnimationFrame);
  await Promise.all(document.getAnimations().filter(animation=>animation.constructor.name==='CSSTransition').map(animation=>animation.finished.catch(()=>{})));
 });
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`Dashboard overflows at ${width} ${theme}`);
 for(const selector of ['#refreshButton','#enrollButton']){
  const box=await page.locator(selector).boundingBox();assert.ok(box&&box.x>=0&&box.x+box.width<=width+1,selector+' outside viewport');
 }
 if(width<=540){
  const refresh=await page.locator('#refreshButton').boundingBox(),enroll=await page.locator('#enrollButton').boundingBox();
  assert.ok(Math.abs(refresh.y-enroll.y)<=1,'Mobile header actions must align on one row');
 }
 const contrast=await page.evaluate(renderedContrast,'.fleet-metric>span:not(.metric-icon),.fleet-metric strong,.fleet-metric small,.nav-button>span,.network-strip>div>span:first-child,#refreshButton,.fleet-display-actions .button');
 for(const sample of contrast)assert.ok(sample.contrast>=4.5,`Dashboard ${theme} ${width}: ${JSON.stringify(sample)}`);
 const overlappingLabels=await page.evaluate(()=>[...document.querySelectorAll('.fleet-metric')].flatMap(card=>{
  const label=card.querySelector('span:not(.metric-icon)'),icon=card.querySelector('.metric-icon');
  const range=document.createRange();range.selectNodeContents(label);const bounds=icon.getBoundingClientRect();
  return [...range.getClientRects()].some(text=>text.left<bounds.right&&text.right>bounds.left&&text.top<bounds.bottom&&text.bottom>bounds.top)?[label.textContent]:[];
 }));
 assert.deepEqual(overlappingLabels,[],`Summary labels overlap icons at ${width} ${theme}`);
 assert.equal(await page.getByRole('button',{name:'Close navigation',exact:true}).isVisible(),false,'Closed/desktop navigation must not show a close button');
 if(width<851){
  await page.getByRole('button',{name:'Toggle navigation',exact:true}).click();
  await page.getByRole('navigation',{name:'Primary'}).getByRole('button',{name:'Team & access',exact:true}).click();
  await page.locator('#securityView').waitFor({state:'visible'});
  assert.equal(await page.getByRole('button',{name:'Toggle navigation',exact:true}).getAttribute('aria-expanded'),'false');
  await page.getByRole('button',{name:'Toggle navigation',exact:true}).click();
  await page.getByRole('navigation',{name:'Primary'}).getByRole('button',{name:/^Devices/}).click();
  await page.locator('#devicesView').waitFor({state:'visible'});
 }
 if(width===320||width===1440)await page.screenshot({path:`test-results/dashboard-${browserName}-${theme}-${width}.png`,fullPage:true});
}
// Review every management surface in each palette at desktop and phone widths.
for(const width of [390,1440])for(const theme of ['light','dark']){
 await page.setViewportSize({width,height:1000});
 await page.getByLabel('Theme',{exact:true}).selectOption(theme);
 for(const view of ['devices','recordings','diagnostics','automation','security','audit','billing']){
  if(width<851)await page.getByRole('button',{name:'Toggle navigation',exact:true}).click();
  await page.locator('.nav [data-view="'+view+'"]').click();
  await page.locator('#'+view+'View').waitFor({state:'visible'});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`Management ${view} overflows at ${width} ${theme}`);
  await page.screenshot({path:`test-results/workspace-${browserName}-${view}-${theme}-${width}.png`,fullPage:true});
 }
}
await page.reload();
await page.waitForFunction(()=>window.__drawerSnapshot?.ready===true);
assert.equal(await page.locator('html').getAttribute('data-theme'),'dark','Dashboard theme persists after refresh');
console.log('Dashboard cleanup passed: retired controls absent, old links canonicalized, mobile navigation and both themes at 320/390/768/1440px.');
await checkAccountEmailPages(browser,browserName);
await checkMfaPages(browser,browserName);
assert.equal(providerBillingReads.length,customerBillingReadCount,'Owner navigation or reload started a payment-provider read.');
assert.deepEqual(errors,[],`Browser page errors: ${errors.join('; ')}`);
console.log(browserName+': repeated owner navigation/reload generated no unnecessary payment reads or page errors.');

console.log('Browser checks passed: billing navigation, actual API company creation, setup link, activation, mobile dialog and no horizontal page overflow.');
await checkCompanyUsers(browser,browserName);
await checkDeviceAccess(browser,browserName);
await checkSecurityWorkspaces(browser,browserName);
await checkEventHistory(browser,browserName);
await checkPlatformSettings(browser,browserName);
await checkAdminFoundation(browser,browserName);
await checkOwnerConsole(browser,browserName);
await checkTrialOnboarding(browser,browserName);
await checkTeamInvitations(browser,browserName);
await checkEmailDelivery(browser,browserName);
await checkCompanySetup(browser,browserName);
await checkSubscriptionManagement(browser,browserName);
await checkEnquiries(browser,browserName);


import {checkViewerPopup} from './viewer-popup-browser-check.mjs';
await checkViewerPopup(browser,browserName);
const {checkQuickSupport}=await import("./quick-support-browser-check.mjs");
await checkQuickSupport(browser,browserName);
await browser.close();
