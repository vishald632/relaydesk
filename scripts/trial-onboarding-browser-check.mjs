import assert from 'node:assert/strict';
import {trialPage} from '../worker/trial-page.js';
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
  const email='trial-'+browserName+'@example.test',password=crypto.randomUUID();
  await page.goto(base+'/');await page.getByRole('link',{name:'Create account',exact:true}).first().click();await page.waitForURL('**/signup');
  for(const width of [320,390,768,1440])for(const theme of ['light','dark']){
   await page.setViewportSize({width,height:1000});await page.getByLabel('Theme',{exact:true}).selectOption(theme);
   await page.getByRole('complementary',{name:'Your subscription'}).waitFor();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`Signup overflows ${width} ${theme}`);
   if(width===390||width===1440)await page.screenshot({path:`test-results/trial-signup-${browserName}-${width}-${theme}.png`,fullPage:true});
   if(browserName==='chromium'&&width===390&&theme==='light')await reviewPreview(page,'signup-390-light');
  }
  await page.getByLabel('Your name',{exact:true}).fill('Trial reviewer');await page.getByLabel('Company name',{exact:true}).fill('Trial '+browserName);await page.getByLabel('Email address',{exact:true}).fill(email);await page.getByRole('button',{name:'Send verification email',exact:true}).click();await page.locator('#message').filter({hasText:'If this address is eligible'}).waitFor();
  const mail=await (await context.request.get(base+'/__test/trial/mail')).json();const verification=mail.emails.find(item=>item.to.includes(email)&&item.subject==='Verify your Nexas Remote email');assert.ok(verification);
  const link=new URL(verification.text.match(/https:\/\/\S+/)[0]);
  await page.goto(base+link.pathname+link.hash);assert.equal(new URL(page.url()).hash,'','Token retained in address bar');
  await page.locator('#password').fill(password);await page.getByLabel('Confirm new password',{exact:true}).fill(password);await page.getByRole('button',{name:'Verify email and create account',exact:true}).click();await page.waitForURL('**/login');
  await page.getByLabel('Email address',{exact:true}).fill(email);await page.locator('#password').fill(password);await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.waitForURL('**/app/overview');await page.getByRole('heading',{name:'Trial '+browserName,exact:true}).waitFor();
  const pending=await (await context.request.get(base+'/api/admin/subscription')).json();
  assert.equal(pending.subscription.active,false);assert.equal(pending.subscription.status,'past_due');
  await page.getByRole('button',{name:'Review payment',exact:true}).click();
  await page.getByRole('heading',{name:'Payment options',exact:true}).waitFor();
  await checkCheckout(page,base,pending,browserName);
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


// The browser exercises the actual signup, checkout and billing views. Provider and
// authentication requests stay in the browser fixture. No external checkout opens.
async function checkCheckout(page,base,pending,browserName){
 const endpoint=base+'/api/admin/billing/razorpay',routes=[];
 const route=async(pattern,handler)=>{await page.route(pattern,handler);routes.push([pattern,handler])};
 const plans=[{planId:'starter',name:'Starter',devices:10,accounts:2,amountMinor:59900},
   {planId:'team',name:'Team',devices:100,accounts:10,amountMinor:149900},
   {planId:'business',name:'Business',devices:1000,accounts:50,amountMinor:599900}].map(p=>({...p,cycles:12,interval:'month'}));
 const order={...plans[0],id:'browserfixture',reference:'sub_browser',checkoutUrl:'https://rzp.io/test',status:'created',canCancel:true,paidThrough:0};
 const billing={mode:'test',available:true,plans,subscription:order,quote:plans[0],canStart:false,activity:[],canSelect:false};
 let confirmed=false,loggedIn=false,dismiss=false,stops=0;
 const end=Date.now()+29*86400000;
 try{
   await route(base+'/signup?plan=starter',r=>r.fulfill({contentType:'text/html',body:trialPage()}));
   for(const [path,reply] of Object.entries({signup:{challenge:'browser'},'verify-code':{token:'one-use',plans},
       'verify-email':billing,login:{ok:true,redirectTo:'/admin'}}))
     await route(base+'/api/auth/'+path,r=>{if(path==='login')loggedIn=true;return r.fulfill({json:reply})});
   await route('https://checkout.razorpay.com/**',r=>r.fulfill({contentType:'application/javascript',
     body:`window.Razorpay=class {constructor(opts){this.o=opts}open(){
       if(this.o.subscription_id!=='sub_browser')throw Error('Mismatched checkout');
       if(${dismiss})return this.o.modal.ondismiss();
       this.o.handler({razorpay_payment_id:'pay_browser',razorpay_subscription_id:'sub_browser',razorpay_signature:'fixture'});
       this.o.modal.ondismiss();
     }}`}));
   await route(base+'/api/admin/subscription',r=>r.fulfill({json:{...pending,subscription:{...pending.subscription,
     planName:'Starter',planId:'starter',active:confirmed,expiresAt:confirmed?end:0,status:confirmed?'active':'past_due',priceMinor:59900,billingInterval:'month',currency:'INR',limits:{devices:10,technicians:2}}}}));
   await route(endpoint+'**',async r=>{
     const req=r.request(),path=new URL(req.url()).pathname.split('/').at(-1);
     if(path==='checkout')return r.fulfill({json:{...order,keyId:'rzp_test_browser',subscriptionId:order.reference}});
     if(path==='confirm'){
       const body=req.postDataJSON();
       confirmed=loggedIn&&body.id===order.id&&body.razorpay_subscription_id===order.reference&&body.razorpay_payment_id==='pay_browser';
       if(confirmed){Object.assign(order,{checkoutUrl:null,status:'active',paidThrough:end});billing.canSelect=true;}
     }
     if(path==='invoices')return r.fulfill({json:{reference:order.reference,hasOlder:false,invoices:[{id:'inv_test',number:'RD-001',issued:Date.now(),amount:59900,status:'paid',plan:'starter'}]}});
     if(path==='change'||path==='cancel')stops++;
     return r.fulfill({json:billing});
   });
   await page.goto(base+'/signup?plan=starter');
   await page.locator('#email').fill(crypto.randomUUID()+'@example.test');
   await page.getByRole('button',{name:'Send verification code'}).click();
   await page.locator('#code').fill('123456');
   await page.getByRole('button',{name:'Verify and see plans'}).click();
   await page.locator('#person').fill('Billing reviewer');await page.locator('#company').fill('Browser fixture');
   await page.locator('#password').fill(crypto.randomUUID());await page.locator('#consent').check();
   await page.getByRole('button',{name:'Continue to payment'}).click();
   await page.waitForURL('**/app/billing*');await page.getByText('Payment confirmed.',{exact:false}).first().waitFor();
   assert.ok(confirmed);assert.equal(new URL(page.url()).search,'');
   await page.getByRole('button',{name:'Upgrade or change plan'}).click();
   await page.getByRole('button',{name:'Upgrade to Team'}).click();
   const change=page.getByRole('region',{name:'Review plan'});
   assert.ok(await change.getByRole('button',{name:'Stop renewal and save plan'}).isDisabled());
   await change.getByRole('checkbox').check();
   assert.ok(await change.getByRole('button',{name:'Stop renewal and save plan'}).isEnabled());
   for(const width of [320,390,1440]){
     await page.setViewportSize({width,height:1000});
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Billing overflow at '+width);
     if(width!==320)await page.screenshot({path:`test-results/paid-billing-${browserName}-${width}.png`,fullPage:true});
   }
   await change.getByRole('button',{name:'Go back'}).click();
   await page.getByRole('button',{name:'Cancel renewal',exact:true}).click();
   await page.getByRole('button',{name:'Keep subscription'}).click();assert.equal(stops,0);
   await page.getByRole('button',{name:'View invoices'}).click();await page.getByText('RD-001',{exact:false}).first().waitFor();
   dismiss=true;confirmed=false;Object.assign(order,{checkoutUrl:'https://rzp.io/test',status:'created',paidThrough:0});
   await page.goto(base+'/billing/checkout#browserfixture');
   await page.waitForURL('**/app/billing*');await page.getByText('Checkout closed.',{exact:false}).first().waitFor();
   assert.equal(confirmed,false);assert.ok(await page.getByRole('link',{name:'Continue to Razorpay'}).isVisible());
   console.log('Paid signup and Razorpay return, close, upgrade consent, cancellation review, invoice and responsive checks passed.',browserName);
 }finally{for(const [pattern,handler] of routes)await page.unroute(pattern,handler)}
}
