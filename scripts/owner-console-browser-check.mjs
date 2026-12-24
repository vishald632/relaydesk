import assert from 'node:assert/strict';
export async function handleOwnerConfirmation(page){
  // A long browser run can outlast the five-minute confirmation. Use the
  // normal dialog for the disposable owner without changing the session policy.
  const confirmation=page.getByRole('dialog',{name:'Confirm sensitive action',exact:true});
  await page.addLocatorHandler(confirmation,async dialog=>{
    assert.equal(new URL(page.url()).origin,'http://127.0.0.1:4178');
    await dialog.getByLabel('Current password',{exact:true}).fill('Beta-test-password-2026!');
    await dialog.getByRole('button',{name:'Confirm identity',exact:true}).click();
  });
}

export async function checkOwnerConsole(browser,browserName){
 const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 try{
  await page.goto('http://127.0.0.1:4178/admin');await page.waitForURL('**/owner/overview');await page.getByRole('heading',{name:'Your customer operations',exact:true}).waitFor();
  const list=await page.evaluate(async()=>fetch('/api/owner/companies').then(r=>r.json()));const company=list.companies.find(c=>c.name==='Company Bravo');assert.ok(company);
  await page.getByRole('button',{name:'Manage customers',exact:true}).click();await page.getByRole('button',{name:'Open Company Bravo',exact:true}).waitFor();
  await page.getByLabel('Search companies',{exact:true}).fill('bravo@example.test');await page.getByRole('button',{name:'Open Company Bravo',exact:true}).waitFor();
  await page.getByRole('button',{name:'Open Company Bravo',exact:true}).click();await page.waitForURL('**/owner/customers/'+company.id);await page.getByRole('heading',{name:'Company Bravo',exact:true}).waitFor();
  await page.getByRole('button',{name:'Users',exact:true}).click();await page.locator('.customer-workspace').getByText('bravo@example.test',{exact:true}).waitFor();assert.equal(await page.locator('.customer-workspace').getByText('alpha@example.test',{exact:true}).count(),0);
  await page.getByRole('button',{name:'Devices',exact:true}).click();
  const deviceRow = page.getByRole('row').filter({hasText:'Bravo device'});
  await deviceRow.waitFor();
  assert.ok(await deviceRow.getByRole('button',{name:'View only',exact:true}).isDisabled());
  assert.ok(await deviceRow.getByRole('button',{name:'Connect',exact:true}).isDisabled());
  assert.equal(await deviceRow.getByRole('link',{name:'Connect',exact:true}).count(),0,'Device without support access exposed a remote-control link');
  await page.reload();await page.getByRole('heading',{name:'Company Bravo',exact:true}).waitFor();
  await page.getByRole('button',{name:'Subscription',exact:true}).click();await page.getByRole('button',{name:'Manage subscription',exact:true}).click();await page.getByRole('dialog',{name:'Company Bravo · subscription access',exact:true}).waitFor();await page.getByRole('button',{name:'Close',exact:true}).click();
  await page.goto('http://127.0.0.1:4178/owner/plans');await page.getByRole('heading',{name:'Subscription plans',exact:true}).waitFor();assert.equal(await page.getByRole('heading',{name:'Account emails',exact:true}).count(),0,'Plans page fetched/rendered unrelated operations');
  await page.getByRole('button',{name:'Edit plan',exact:true}).first().click();await page.getByLabel('Plan name',{exact:true}).fill('Unsaved owner plan');await page.keyboard.press('Escape');await page.getByRole('heading',{name:'Discard unsaved plan changes?',exact:true}).waitFor();await page.getByRole('button',{name:'Keep editing',exact:true}).click();await page.getByRole('button',{name:'Close plan editor',exact:true}).click();await page.getByRole('button',{name:'Discard changes',exact:true}).click();
  for(const width of [320,390,768,1440])for(const theme of ['light','dark']){
   await page.setViewportSize({width,height:900});await page.goto('http://127.0.0.1:4178/owner/customers');await page.getByRole('button',{name:'Open Company Bravo',exact:true}).waitFor();await page.getByLabel('Theme',{exact:true}).selectOption(theme);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${width} ${theme}: console overflow`);
   await page.screenshot({path:`test-results/relaydesk-owner-${browserName}-${width}-${theme}.png`,fullPage:true});
   if(browserName==='chromium'&&((width===1440&&theme==='dark')||(width===390&&theme==='light'))){
    const name=`owner-${width}-${theme}`,bytes=await page.screenshot({path:`test-results/console-review-${name}.jpg`,type:'jpeg',quality:60,fullPage:true});
    // Disposable fixture only. Bounded previews let source reviewers inspect CI
    // rendering when the local browser download is unavailable.
    const encoded=bytes.toString('base64');if(encoded.length<300000){console.log('CONSOLE_REVIEW_BEGIN:'+name);for(let i=0;i<encoded.length;i+=8000)console.log(encoded.slice(i,i+8000));console.log('CONSOLE_REVIEW_END:'+name)}
   }
   if(width<760)assert.equal(await page.locator('.customer-workspace td[data-label="Ends"]').first().evaluate(cell=>{const content=getComputedStyle(cell,"::before").content;return content==="attr(data-label)"?JSON.stringify(cell.getAttribute("data-label")):content}),'"Ends"',"Customer card inherited a device-table label");
   if(width===390){await page.getByRole('button',{name:'Toggle navigation',exact:true}).click();await page.getByRole('dialog',{name:'Workspace navigation',exact:true}).waitFor();await page.keyboard.press('Escape');assert.equal(await page.getByRole('dialog',{name:'Workspace navigation',exact:true}).count(),0);}
  }
  await page.setViewportSize({width:1440,height:1000});await page.goto('http://127.0.0.1:4178/owner/overview');await page.getByRole('button',{name:'Open my workspace',exact:true}).first().click();await page.waitForURL('**/app/devices');await page.locator('#devicesView').waitFor({state:'visible'});
  await handleOwnerConfirmation(page);
  await page.getByRole('button',{name:'Automation',exact:true}).click();await page.waitForURL('**/app/automation');
  await page.getByRole('heading',{name:'Staged automatic updates',exact:true}).waitFor();
  await page.getByRole('button',{name:'Save rollout policy',exact:true}).waitFor();
  await page.getByRole('button',{name:'Back to platform',exact:true}).click();await page.waitForURL('**/owner/overview');
  await page.goto('http://127.0.0.1:4178/owner/customers');await page.getByLabel('Search companies',{exact:true}).fill('no such customer 987654');await page.getByText('No companies found',{exact:true}).waitFor();await page.screenshot({path:`test-results/relaydesk-owner-empty-${browserName}.png`,fullPage:true});
  await context.route('**/api/owner/companies?*',route=>route.fulfill({status:503,json:{error:'Customer fixture unavailable'}}));await page.getByRole('button',{name:'Refresh customers',exact:true}).click();await page.getByRole('alert').filter({hasText:'Customer fixture unavailable'}).waitFor();await page.screenshot({path:`test-results/relaydesk-owner-error-${browserName}.png`,fullPage:true});await context.unroute('**/api/owner/companies?*');await page.getByRole('button',{name:'Retry customers',exact:true}).click();await page.getByText('No companies found',{exact:true}).waitFor();
  // Switch only the disposable fixture's authentication, then verify customer isolation.
  await page.goto('http://127.0.0.1:4178/__test/login?workspace=bravo');await page.getByRole('heading',{name:'Company & subscription',exact:true}).waitFor();await page.goto('http://127.0.0.1:4178/app/overview');await page.getByRole('heading',{name:'Company Bravo',exact:true}).waitFor();assert.equal(await page.locator('[data-view="customers"]').count(),0);assert.equal(await page.locator('[data-view="plans"]').count(),0);
  await page.getByRole('button',{name:'View plan and usage',exact:true}).click();await page.waitForURL('**/app/billing');await page.getByRole('heading',{name:'Included features',exact:true}).waitFor();assert.equal(await page.getByRole('heading',{name:'Customer companies',exact:true}).count(),0);
  await page.goto('http://127.0.0.1:4178/app/automation');
  await page.getByRole('heading',{name:'Run an approved job across computers',exact:true}).waitFor();
  assert.equal(await page.getByRole('heading',{name:'Staged automatic updates',exact:true}).count(),0);
  assert.equal(await page.evaluate(async()=>{const r=await fetch('/api/owner/overview');return r.status}),403);
  assert.deepEqual(errors,[],'Console page runtime errors');
  console.log(`${browserName}: owner/company landing, customer search/details, deep links, metadata-only access, guarded editors, workspace switch, responsive themes, empty/error recovery and company separation passed.`);
 }finally{await context.close()}
}
