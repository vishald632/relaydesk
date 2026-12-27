import assert from 'node:assert/strict';
async function reviewPreview(page,name){
 const bytes=await page.screenshot({type:'jpeg',quality:50,fullPage:true}),encoded=bytes.toString('base64');
 if(encoded.length<300000){console.log('TRIAL_REVIEW_BEGIN:'+name);for(let i=0;i<encoded.length;i+=8000)console.log(encoded.slice(i,i+8000));console.log('TRIAL_REVIEW_END:'+name)}
}
export async function checkTrialOnboarding(browser,browserName){
 const base='http://127.0.0.1:4178',context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 try{
  await page.goto(base+'/');assert.equal(await page.getByRole('link',{name:'Start free trial',exact:true}).count(),0);await page.goto(base+'/signup');assert.equal(await page.locator('#accountEmailForm').count(),0);
  // Enabling this disposable fixture changes no deployed environment and traps all mail locally.
  await page.goto(base+'/__test/trial/start');
  const email='trial-'+browserName+'@example.test',password='Browser trial passphrase 2026!';
  await page.goto(base+'/');await page.getByRole('link',{name:'Create account',exact:true}).first().click();await page.waitForURL('**/signup');
  for(const width of [320,390,768,1440])for(const theme of ['light','dark']){
   await page.setViewportSize({width,height:1000});await page.getByLabel('Theme',{exact:true}).selectOption(theme);
   await page.getByRole('complementary',{name:'Your subscription'}).waitFor();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`Signup overflows ${width} ${theme}`);
   if(width===390||width===1440)await page.screenshot({path:`test-results/trial-signup-${browserName}-${width}-${theme}.png`,fullPage:true});
   if(browserName==='chromium'&&width===390&&theme==='light')await reviewPreview(page,'signup-390-light');
  }
  await page.getByLabel('Your name',{exact:true}).fill('Trial reviewer');await page.getByLabel('Company name',{exact:true}).fill('Trial '+browserName);await page.getByLabel('Email address',{exact:true}).fill(email);await page.getByRole('button',{name:'Send verification email',exact:true}).click();await page.locator('#message').filter({hasText:'If this address is eligible'}).waitFor();
  const mail=await (await context.request.get(base+'/__test/trial/mail')).json();const verification=mail.emails.find(item=>item.to.includes(email)&&item.subject==='Verify your RelayDesk email');assert.ok(verification);
  const link=new URL(verification.text.match(/https:\/\/\S+/)[0]);
  await page.goto(base+link.pathname+link.hash);assert.equal(new URL(page.url()).hash,'','Token retained in address bar');
  await page.locator('#password').fill(password);await page.getByLabel('Confirm new password',{exact:true}).fill(password);await page.getByRole('button',{name:'Verify email and create account',exact:true}).click();await page.waitForURL('**/login');
  await page.getByLabel('Email address',{exact:true}).fill(email);await page.locator('#password').fill(password);await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.waitForURL('**/app/overview');await page.getByRole('heading',{name:'Trial '+browserName,exact:true}).waitFor();
  const pending=await (await context.request.get(base+'/api/admin/subscription')).json();
  assert.equal(pending.subscription.active,false);assert.equal(pending.subscription.status,'past_due');
  await page.getByRole('button',{name:'Review payment',exact:true}).click();
  await page.getByRole('heading',{name:'Payment options',exact:true}).waitFor();
  assert.equal((await context.request.post(base+'/__test/subscriptions/activate-fixture')).status(),200);
  await page.goto(base+'/app/overview');
  const progress=page.getByRole('region',{name:'Company setup progress'});await progress.waitFor();
  await page.getByRole('button',{name:'Add your first device',exact:true}).click();await page.getByRole('heading',{name:'Enroll a Windows device',exact:true}).waitFor();await page.locator('#enrollDialog').getByRole('button',{name:'Done',exact:true}).click();
  assert.match(await progress.innerText(),/no domain or email setup is needed/);
  assert.match(await progress.innerText(),/1 of 4 complete/);assert.match(await progress.innerText(),/email verification: recorded/);assert.match(await page.locator('.trial-summary').innerText(),/Access ends/);
  const analytics=page.getByRole('region',{name:'Workspace analytics'});await analytics.waitFor();
  for(const label of ['Online devices','Needs attention','Open sessions','Actions today'])assert.match(await analytics.innerText(),new RegExp(label));
  await page.getByRole('progressbar',{name:'Devices capacity used',exact:true}).waitFor();
  await page.getByRole('button',{name:'Manage devices Search, connect and review computer health',exact:false}).click();
  await page.waitForURL('**/app/devices');
  const health=page.getByRole('region',{name:'Fleet health'});await health.waitFor();
  await health.getByRole('button',{name:/^Offline/}).click();
  assert.equal(await page.getByLabel('Device status',{exact:true}).inputValue(),'offline');
  await page.getByRole('button',{name:'Clear filters',exact:true}).click();
  assert.equal(await page.getByLabel('Device status',{exact:true}).inputValue(),'all');
  await page.getByRole('button',{name:'Enroll your first computer',exact:true}).waitFor();
  await page.goto(base+'/app/overview');await progress.waitFor();
  assert.equal((await context.request.get(base+'/api/owner/companies')).status(),403);
  for(const width of [320,390,768,1440])for(const theme of ['light','dark']){
   await page.setViewportSize({width,height:1100});await page.getByLabel('Theme',{exact:true}).selectOption(theme);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`Onboarding overflows ${width} ${theme}`);
   if(width===390||width===1440)await page.screenshot({path:`test-results/trial-overview-${browserName}-${width}-${theme}.png`,fullPage:true});
   if(browserName==='chromium'&&(width===390&&theme==='light'||width===1440&&theme==='dark'))await reviewPreview(page,'overview-'+width+'-'+theme);
  }
  await page.getByRole('button',{name:'Refresh setup progress',exact:true}).click();await progress.waitFor();assert.match(await progress.innerText(),/1 of 4 complete/);
  const summary=await (await context.request.get(base+'/api/admin/subscription')).json();
  await context.route('**/api/admin/subscription',route=>route.fulfill({json:{...summary,subscription:{...summary.subscription,status:'expired',active:false,expiresAt:Date.now()-1000}}}));
  await page.getByRole('button',{name:'Refresh setup progress',exact:true}).click();await page.getByText('Remote access is paused.',{exact:false}).waitFor();assert.ok(!(await page.locator('.trial-summary').innerText()).includes('days left'));
  await context.unroute('**/api/admin/subscription');
  await context.route('**/api/admin/onboarding',route=>route.fulfill({status:503,json:{error:'Setup fixture unavailable'}}));
  await page.getByRole('button',{name:'Refresh setup progress',exact:true}).click();await page.getByRole('alert').filter({hasText:'Setup fixture unavailable'}).waitFor();await context.unroute('**/api/admin/onboarding');await page.getByRole('button',{name:'Retry company overview',exact:true}).click();await progress.waitFor();
  // Clear fixture auth before returning to its synthetic owner, then confirm metadata progress.
  await page.goto(base+'/__test/trial/stop');await page.getByRole('heading',{name:'Your customer operations',exact:true}).waitFor();await page.goto(base+'/owner/customers');await page.getByLabel('Search companies',{exact:true}).fill(email);await page.getByRole('button',{name:'Open Trial '+browserName,exact:true}).click();await page.getByRole('region',{name:'Company setup progress'}).waitFor();
  assert.match(await page.getByRole('region',{name:'Company setup progress'}).innerText(),/1 of 4 complete/);
  await page.goto(base+'/owner/email');await page.getByRole('region',{name:'Subscription signup readiness'}).waitFor();await page.setViewportSize({width:320,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Owner trial readiness overflows');
  assert.deepEqual(errors,[],'Trial onboarding runtime errors');console.log(`${browserName}: local paid signup → trapped email → one-use verification → password login → isolated onboarding and owner progress passed. No real email sent.`);
 }finally{await context.request.get(base+'/__test/trial/stop');await context.close()}
}

