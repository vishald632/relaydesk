import assert from 'node:assert/strict';
export async function checkTrialOnboarding(browser,browserName){
 const base='http://127.0.0.1:4178',context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 try{
  // Enabling this disposable fixture changes no deployed environment and traps all mail locally.
  await page.goto(base+'/__test/trial/start');
  const email='trial-'+browserName+'@example.test',password='Browser trial passphrase 2026!';
  await page.goto(base+'/');await page.getByRole('link',{name:'Start free trial',exact:true}).first().click();await page.waitForURL('**/signup');
  for(const width of [320,390,768,1440])for(const theme of ['light','dark']){
   await page.setViewportSize({width,height:1000});await page.getByLabel('Theme',{exact:true}).selectOption(theme);
   await page.getByRole('complementary',{name:'Your trial plan'}).waitFor();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`Signup overflows ${width} ${theme}`);
   if(width===390||width===1440)await page.screenshot({path:`test-results/trial-signup-${browserName}-${width}-${theme}.png`,fullPage:true});
  }
  await page.getByLabel('Your name',{exact:true}).fill('Trial reviewer');await page.getByLabel('Company name',{exact:true}).fill('Trial '+browserName);await page.getByLabel('Email address',{exact:true}).fill(email);await page.getByRole('button',{name:'Send verification email',exact:true}).click();await page.locator('#message').filter({hasText:'If this address is eligible'}).waitFor();
  const mail=await (await context.request.get(base+'/__test/trial/mail')).json();const verification=mail.emails.find(item=>item.to.includes(email)&&item.subject==='Verify your RelayDesk email');assert.ok(verification);
  const link=new URL(verification.text.match(/https:\/\/\S+/)[0]);
  await page.goto(base+link.pathname+link.hash);assert.equal(new URL(page.url()).hash,'','Token retained in address bar');
  await page.locator('#password').fill(password);await page.getByLabel('Confirm new password',{exact:true}).fill(password);await page.getByRole('button',{name:'Verify email and create account',exact:true}).click();await page.waitForURL('**/login');
  await page.getByLabel('Email address',{exact:true}).fill(email);await page.locator('#password').fill(password);await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.waitForURL('**/app/overview');await page.getByRole('heading',{name:'Trial '+browserName,exact:true}).waitFor();
  const progress=page.getByRole('region',{name:'Company setup progress'});await progress.waitFor();
  assert.match(await progress.innerText(),/1 of 4 complete/);assert.match(await progress.innerText(),/email verification: recorded/);assert.match(await page.locator('.trial-summary').innerText(),/14 days left/);
  assert.equal((await context.request.get(base+'/api/owner/companies')).status(),403);
  for(const width of [320,390,768,1440])for(const theme of ['light','dark']){
   await page.setViewportSize({width,height:1100});await page.getByLabel('Theme',{exact:true}).selectOption(theme);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`Onboarding overflows ${width} ${theme}`);
   if(width===390||width===1440)await page.screenshot({path:`test-results/trial-overview-${browserName}-${width}-${theme}.png`,fullPage:true});
  }
  await page.getByRole('button',{name:'Refresh setup progress',exact:true}).click();await progress.waitFor();assert.match(await progress.innerText(),/1 of 4 complete/);
  // Clear fixture auth before returning to its synthetic owner, then confirm metadata progress.
  await page.goto(base+'/__test/trial/stop');await page.getByRole('heading',{name:'Your customer operations',exact:true}).waitFor();await page.goto(base+'/owner/customers');await page.getByLabel('Search companies',{exact:true}).fill(email);await page.getByRole('button',{name:'Open Trial '+browserName,exact:true}).click();await page.getByRole('region',{name:'Company setup progress'}).waitFor();
  assert.match(await page.getByRole('region',{name:'Company setup progress'}).innerText(),/1 of 4 complete/);
  assert.deepEqual(errors,[],'Trial onboarding runtime errors');console.log(`${browserName}: real local trial request → trapped email → one-use verification → password login → isolated onboarding and owner progress passed. No real email sent.`);
 }finally{await context.request.get(base+'/__test/trial/stop');await context.close()}
}
