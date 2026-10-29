import assert from 'node:assert/strict';
export async function checkAdminFoundation(browser,browserName){
 const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage();
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 try{
  await page.goto('http://127.0.0.1:4178/owner/overview');
  await page.getByRole('heading',{name:'Needs attention',exact:true}).waitFor();
  assert.equal(await page.locator('.workspace-metric').count(),4);
  await page.getByRole('button',{name:/Trials ending soon/}).click();
  await page.waitForURL('**/owner/customers?status=trial_expiring');
  assert.equal(await page.getByLabel('Company status',{exact:true}).inputValue(),'trial_expiring');
  await page.goto('http://127.0.0.1:4178/app/security');
  await page.getByRole('navigation',{name:'Team and access sections'}).waitFor();
  await page.getByText('Advanced: manual account access',{exact:true}).click();
  await page.locator('#technicianName').fill('Unsubmitted draft');
  await page.getByRole('navigation',{name:'Team and access sections'}).getByRole('button',{name:'Device groups',exact:true}).click();
  await page.waitForFunction(()=>document.activeElement?.id==='team-groups');
  assert.equal(await page.locator('#team-users').isVisible(),false);
  await page.getByRole('navigation',{name:'Team and access sections'}).getByRole('button',{name:'Users',exact:true}).click();
  await page.locator('#team-users').waitFor({state:'visible'});
  assert.equal(await page.locator('#technicianName').inputValue(),'Unsubmitted draft');
  for(const width of [320,390,768,1440])for(const theme of ['light','dark']){
   await page.setViewportSize({width,height:1000});
   await page.getByLabel('Theme',{exact:true}).selectOption(theme);
   for(const path of ['/owner/overview','/owner/customers','/app/security']){
    await page.goto('http://127.0.0.1:4178'+path);
    await page.locator('#pageTitle').waitFor();
    await page.getByRole('button',{name:'Refresh dashboard',exact:true}).waitFor();
    if(path==='/owner/overview')await page.getByRole('heading',{name:'Needs attention',exact:true}).waitFor();
    if(path==='/owner/customers')await page.getByRole('button',{name:'Open Company Bravo',exact:true}).waitFor();
    if(path==='/app/security')await page.getByRole('heading',{name:'Technicians and roles',exact:true}).waitFor();
    assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${browserName} ${path} ${theme} ${width} overflows`);
    if(width===390||width===1440)await page.screenshot({path:`test-results/foundation-${browserName}-${path.split('/').at(-1)}-${theme}-${width}.png`,fullPage:true});
   }
  }
  assert.deepEqual(errors,[],'Administration foundation runtime errors');
  console.log(`${browserName}: owner follow-up filters, team section focus, draft preservation, both themes and responsive administration passed.`);
 }finally{await context.close()}
}
