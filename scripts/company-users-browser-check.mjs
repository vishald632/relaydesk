import assert from 'node:assert/strict';
export async function checkCompanyUsers(browser,browserName){
 const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const name='Typed reviewer '+browserName,email='typed-reviewer-'+browserName+'@example.test';
 async function settle(message){const notice=page.getByRole('status').filter({hasText:message}),confirm=page.getByRole('button',{name:'Confirm identity',exact:true});await Promise.race([notice.waitFor(),confirm.waitFor()]);if(await confirm.isVisible()){await page.getByLabel('Current password',{exact:true}).fill('Beta-test-password-2026!');await confirm.click()}await notice.waitFor()}
 try{
  await page.goto('http://127.0.0.1:4178/app/security');
  await page.getByRole('region',{name:'Company users',exact:true}).waitFor();
  await page.getByRole('button',{name:'Refresh users',exact:true}).waitFor({state:'visible'});
  await page.getByText('Advanced: manual account access',{exact:true}).click();
  await page.locator('#technicianName').fill(name);await page.locator('#technicianEmail').fill(email);await page.locator('#technicianRole').selectOption('viewer');
  await page.getByRole('button',{name:'Review account access',exact:true}).click();await page.getByRole('region',{name:'Manual account review',exact:true}).waitFor();
  assert.equal(await page.getByRole('row').filter({hasText:email}).count(),0,'Review must not create an account');
  await page.getByRole('button',{name:'Confirm account access',exact:true}).click();await settle('Account access saved.');
  await page.getByLabel('Search users',{exact:true}).fill(email);
  const row=page.getByRole('row').filter({hasText:email});await row.waitFor();
  await row.getByRole('button',{name:'View user '+name,exact:true}).click();await page.getByRole('region',{name:'User details',exact:true}).waitFor();
  await page.getByRole('button',{name:'Close user details',exact:true}).click();
  await row.getByRole('button',{name:'Disable',exact:true}).click();await page.getByRole('region',{name:'Account status review',exact:true}).waitFor();
  await page.getByRole('button',{name:'Cancel account change',exact:true}).click();await row.getByText('active',{exact:true}).waitFor();
  await row.getByRole('button',{name:'Disable',exact:true}).click();await page.getByRole('button',{name:'Confirm disable',exact:true}).click();await settle('Account disabled.');
  await row.getByText('disabled',{exact:true}).waitFor();await row.getByRole('cell',{name:'View only',exact:true}).waitFor();
  await row.getByRole('button',{name:'Enable',exact:true}).click();await page.getByRole('button',{name:'Confirm enable',exact:true}).click();await settle('Account enabled.');await row.getByText('active',{exact:true}).waitFor();
  await page.getByLabel('Search users',{exact:true}).fill('no-user-with-this-name');await page.getByText('No users found',{exact:true}).waitFor();
  await page.getByLabel('Search users',{exact:true}).fill('');
  for(const width of [320,390,768,1440])for(const theme of ['light','dark']){
   await page.setViewportSize({width,height:1000});await page.getByLabel('Theme',{exact:true}).selectOption(theme);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${browserName} users overflow ${width} ${theme}`);
   if(width===390||width===1440)await page.screenshot({path:`test-results/users-${browserName}-${theme}-${width}.png`,fullPage:true});
  }
  await page.waitForLoadState('networkidle');
  await page.goto('http://127.0.0.1:4178/__test/login?workspace=bravo');
  await page.getByRole('heading',{name:'Company & subscription',exact:true}).waitFor();
  await page.waitForLoadState('networkidle');
  // Legacy billing navigation must enter the canonical company settings route.
  await page.locator('[data-view="company-settings"]').click();await page.waitForURL('**/app/settings');
  await page.getByRole('heading',{name:'Workspace settings',exact:true}).waitFor();
  await page.getByRole('heading',{name:'Company Bravo',exact:true}).waitFor();assert.equal(await page.locator('[data-view="settings"]').count(),0);
  assert.equal((await context.request.get('http://127.0.0.1:4178/api/admin/saas/email-status')).status(),403);
  await page.waitForLoadState('networkidle');
  await page.getByRole('link',{name:'Manage company security policy',exact:true}).click();await page.waitForURL('**/app/security?section=team-policy');await page.locator('#team-policy').waitFor({state:'visible'});assert.equal(await page.locator('#team-users').isVisible(),false);
  await page.getByLabel('Session inactivity timeout (minutes)',{exact:true}).waitFor();
  await page.waitForLoadState('networkidle');
  await page.goto('http://127.0.0.1:4178/app/settings');await page.getByRole('heading',{name:'Company Bravo',exact:true}).waitFor();
  for(const width of [320,390,768,1440])for(const theme of ['light','dark']){
   await page.setViewportSize({width,height:1000});await page.getByLabel('Theme',{exact:true}).selectOption(theme);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${browserName} company settings overflow ${width} ${theme}`);
   if(width===390||width===1440)await page.screenshot({path:`test-results/company-settings-${browserName}-${theme}-${width}.png`,fullPage:true});
  }
  assert.deepEqual(errors,[],'Company user/settings runtime errors');
  console.log(`${browserName}: typed account review/create, details/search, cancellation, disable/enable preserving role, company-only settings, policy deep link, legacy navigation and responsive themes passed.`);
 }finally{await context.close()}
}
