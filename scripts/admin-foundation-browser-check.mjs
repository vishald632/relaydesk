import assert from 'node:assert/strict';
export async function checkAdminFoundation(browser,browserName){
 const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage();
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 try{
  await page.goto('http://127.0.0.1:4178/owner/overview');
  await page.getByRole('heading',{name:'Needs attention',exact:true}).waitFor();
  const metrics=page.locator('.workspace-metric');
  assert.equal(await metrics.count(),16);
  for(const heading of ['Recurring revenue','Payment reconciliation','Customer growth and devices'])await page.getByRole('heading',{name:heading,exact:true}).waitFor();
  const labels=['Customers','Awaiting payment','Active access','Access ending within 7 days','Monthly run rate','Annualized run rate','Verified paid customers','Recurring customers','Recorded gross payments','Recorded refunds','Recorded net payments','Payments needing review','Active free trials','Trial conversion','Other active access','Online devices'];
  for(const label of labels)assert.equal(await metrics.getByText(label,{exact:true}).count(),1,'Missing/duplicate business metric: '+label);
  const business=await page.evaluate(async()=>{const response=await fetch('/api/owner/overview');if(!response.ok)throw new Error('Owner overview API failed: '+response.status);return (await response.json()).business});
  assert.equal(business.currency,'INR');
  const money=minor=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(minor/100);
  for(const [label,value] of [['Monthly run rate',money(business.monthlyRunRateMinor)],['Annualized run rate',money(business.annualizedRunRateMinor)],['Recorded gross payments',money(business.recordedGrossMinor)],['Recorded refunds',money(business.recordedRefundsMinor)],['Recorded net payments',money(business.recordedNetMinor)],['Verified paid customers',String(business.verifiedPaid)],['Active free trials',String(business.activeTrials)],['Online devices',business.onlineDevices+' / '+business.registeredDevices]]){
   const metric=metrics.filter({has:page.getByText(label,{exact:true})});
   assert.equal(await metric.count(),1);await metric.getByText(value,{exact:true}).waitFor();
  }
  const costs=page.getByLabel('Estimated monthly operating costs (₹)',{exact:true});
  assert.equal(await costs.inputValue(),'');
  await costs.fill('1234.56');
  await page.getByText('Run rate less entered costs: '+money(business.monthlyRunRateMinor-123456),{exact:true}).waitFor();
  await costs.fill('-1');
  await page.getByText('Run rate less entered costs: —',{exact:true}).waitFor();
  await page.reload();await page.getByRole('heading',{name:'Recurring revenue',exact:true}).waitFor();
  assert.equal(await costs.inputValue(),'','Cost estimate must not persist after reload');
  await page.getByRole('button',{name:/Awaiting payment/}).click();
  await page.waitForURL('**/owner/customers?status=past_due');
  assert.equal(await page.getByLabel('Company status',{exact:true}).inputValue(),'past_due');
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
