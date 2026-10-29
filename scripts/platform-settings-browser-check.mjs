import assert from 'node:assert/strict';
export async function checkPlatformSettings(browser,browserName){
 const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 try{
  // Status pages must stay usable when the unrelated subscription summary is unavailable.
  await context.route('**/api/admin/subscription',route=>route.fulfill({status:503,json:{error:'Subscription fixture unavailable'}}));
  await page.goto('http://127.0.0.1:4178/owner/email');
  await page.getByRole('region',{name:'Account email status',exact:true}).waitFor();
  assert.equal(await page.getByText('Subscription management',{exact:true}).count(),0);
  assert.equal(await page.getByRole('heading',{name:'Included features',exact:true}).count(),0);
  await page.getByRole('button',{name:'All platform settings',exact:true}).click();
  await page.waitForURL('**/owner/settings');
  await page.getByRole('button',{name:'Open release settings',exact:true}).click();
  await page.waitForURL('**/owner/operations');
  await page.getByRole('region',{name:'Release qualification',exact:true}).waitFor();
  await page.getByText('Production qualification incomplete',{exact:true}).waitFor();
  assert.equal(await page.getByRole('heading',{name:'Account emails',exact:true}).count(),0);
  await context.unroute('**/api/admin/subscription');
  // A failing email status must not hide release information or render stale healthy state.
  await context.route('**/api/admin/saas/email-status',route=>route.fulfill({status:503,json:{error:'Email status fixture unavailable'}}));
  await page.getByRole('button',{name:'All platform settings',exact:true}).click();
  await page.getByRole('alert').filter({hasText:'Email status fixture unavailable'}).waitFor();
  await page.getByText('Published agent:',{exact:false}).waitFor();
  assert.equal(await page.getByText('Email configured',{exact:true}).count(),0);
  await context.unroute('**/api/admin/saas/email-status');
  await page.getByRole('button',{name:'Retry account emails',exact:true}).click();
  await page.getByText(/^Email (configured|setup required)$/).waitFor();
  for(const width of [320,390,768,1440])for(const theme of ['light','dark']){
   await page.setViewportSize({width,height:1000});await page.getByLabel('Theme',{exact:true}).selectOption(theme);
   for(const view of ['settings','email','operations']){
    await page.goto('http://127.0.0.1:4178/owner/'+view);
    await page.getByRole('heading',{name:view==='settings'?'Platform settings':view==='email'?'Account email operations':'Platform operations',exact:true}).waitFor();
    if(view==='settings')await page.getByText('Published agent:',{exact:false}).waitFor();
    else await page.getByRole('region',{name:view==='email'?'Account email status':'Release qualification',exact:true}).waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${browserName} ${view} ${width} ${theme} overflows`);
    if(width===390||width===1440)await page.screenshot({path:`test-results/settings-${browserName}-${view}-${theme}-${width}.png`,fullPage:true});
   }
  }
  assert.deepEqual(errors,[],'Platform settings runtime errors');
  console.log(`${browserName}: settings navigation, independent subscription-free pages, partial failure/retry, qualification evidence and responsive light/dark layouts passed.`);
 }finally{await context.close()}
}
