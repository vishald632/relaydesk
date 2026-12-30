import assert from 'node:assert/strict';
export async function checkEnquiries(browser,browserName){
 const context=await browser.newContext({viewport:{width:390,height:844}});
 try{
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:4178/__test/enquiries/start');
  const html=await page.content();assert.ok(!html.includes('vishaldubey.in'));assert.ok(!html.includes('private-owner@gmail.com'));assert.equal(await page.locator('a[href*="gmail.com"]').count(),0);
  await page.getByLabel('Your name *',{exact:true}).fill('Website enquiry fixture');
  await page.getByLabel('Work email *',{exact:true}).fill('visitor-browser@example.test');
  await page.getByLabel('Company',{exact:true}).fill('Contact test company');
  const message='Please arrange a demo <img src=x onerror="window.enquiryXss=true">';
  await page.getByLabel('What needs to work better? *',{exact:true}).fill(message);
  await page.waitForTimeout(2100); // The public form requires two seconds of review time.
  const response=page.waitForResponse(r=>r.url().endsWith('/api/public/enquiries')&&r.request().method()==='POST');
  await page.getByRole('button',{name:'Send enquiry',exact:false}).click();
  const accepted=await response;assert.equal(accepted.status(),202,await accepted.text());const {id}=await accepted.json();
  await page.locator('#enquiry-result').getByText('Enquiry received.',{exact:false}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Enquiry received',exact:true}).isDisabled(),true);
  const duplicate=await context.request.post('http://127.0.0.1:4178/api/public/enquiries',{headers:{origin:'http://127.0.0.1:4178'},data:accepted.request().postDataJSON()});assert.equal(duplicate.status(),202);assert.equal((await duplicate.json()).id,id);
  let mail=await (await context.request.get('http://127.0.0.1:4178/__test/trial/mail')).json();
  const notifications=mail.emails.filter(m=>m.subject.startsWith('New Nexas Remote enquiry'));assert.equal(notifications.length,1);assert.deepEqual(notifications[0].to,['private-owner@gmail.com']);assert.equal(notifications[0].reply_to,'visitor-browser@example.test');
  await page.goto('http://127.0.0.1:4178/owner/enquiries');
  await page.getByRole('heading',{name:'Website enquiry fixture',exact:true}).waitFor();
  await page.getByText(message,{exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.enquiryXss),undefined);
  await page.getByText('Provider accepted',{exact:true}).waitFor();
  await context.request.post('http://127.0.0.1:4178/__test/invitations/delivery',{form:{provider:notifications[0].fixtureProviderId,type:'delivered'}});
  await page.getByRole('button',{name:'Refresh enquiries',exact:true}).click();await page.getByText('Delivered to mail server',{exact:true}).waitFor();
  await page.getByLabel('Enquiry status for '+id,{exact:true}).selectOption('reviewed');await page.getByRole('button',{name:'Save status',exact:true}).click();
  await page.getByLabel('Enquiry filter',{exact:true}).selectOption('reviewed');await page.getByRole('heading',{name:'Website enquiry fixture',exact:true}).waitFor();
  for(const width of [320,390,768,1440])for(const theme of ['light','dark']){
   await page.setViewportSize({width,height:900});await page.getByLabel('Theme',{exact:true}).selectOption(theme);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,`Enquiries overflow at ${width} ${theme}`);
   await page.screenshot({path:`test-results/enquiries-${browserName}-${width}-${theme}.png`,fullPage:true});
  }
  await page.goto('http://127.0.0.1:4178/__test/login?workspace=bravo');
  // Finish company sign-in before navigating away; WebKit rejects in-flight auth fetches on unload.
  await page.getByRole('heading',{name:'Company & subscription',exact:true}).waitFor();
  const denied=await page.goto('http://127.0.0.1:4178/owner/enquiries');assert.equal(denied.status(),403);assert.equal((await page.content()).includes(message),false);
  assert.deepEqual(errors,[]);
  await page.goto('http://127.0.0.1:4178/__test/trial/stop');
  console.log(`${browserName}: direct enquiry submission, idempotent retries, fixed domain notification, signed delivery, owner status, customer denial and 320–1440 light/dark passed. No real mail sent.`);
 }finally{await context.close();}
}
