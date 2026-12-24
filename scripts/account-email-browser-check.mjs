import assert from 'node:assert/strict';
import {accountEntryPage} from '../dist/server/account-pages.js';
import {passwordPage} from '../dist/server/auth-pages.js';
export async function checkAccountEmailPages(browser,browserName){
 const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage(),errors=[],posts=[];
 page.on('pageerror',error=>errors.push(error.message));
 await context.route('**/api/auth/**',async route=>{
  posts.push({path:new URL(route.request().url()).pathname,body:route.request().postDataJSON()});
  await route.fulfill({status:202,contentType:'application/json',body:JSON.stringify({ok:true,message:'If this address is eligible, an email will arrive shortly.'})});
 });
 // Render production templates with enabled options, while intercepting every email API call.
 await context.route(/^http:\/\/127\.0\.0\.1:4178\/(signup|password\/forgot|signup\/verify|login)(?:[?#].*)?$/,async route=>{
  const path=new URL(route.request().url()).pathname;
  await route.fulfill({contentType:'text/html',body:path==='/signup'?accountEntryPage('signup',{signupAvailable:true}):path==='/password/forgot'?accountEntryPage('forgot',{emailRecoveryAvailable:true}):passwordPage(path==='/signup/verify'?'verify':'login',{signupAvailable:true})});
 });
 for(const width of [320,1440])for(const theme of ['dark','light'])for(const path of ['/signup','/password/forgot','/signup/verify']){
  await page.setViewportSize({width,height:900});await page.goto('http://127.0.0.1:4178'+path+(path.endsWith('verify')?'#token=fixture-secret-token':''));
  await page.getByLabel('Theme',{exact:true}).selectOption(theme);
  assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${path} ${theme} overflows at ${width}`);
  if(path.endsWith('verify'))assert.equal(new URL(page.url()).hash,'','Verification token must leave address bar');
  await page.screenshot({path:`test-results/account-${path.replaceAll('/','-')}-${theme}-${width}.png`,fullPage:true});
 }
 await page.goto('http://127.0.0.1:4178/signup');
 await page.getByLabel('Your name',{exact:true}).fill('Fixture owner');await page.getByLabel('Company name',{exact:true}).fill('Fixture company');await page.getByLabel('Email address',{exact:true}).fill('fixture@example.test');
 await page.getByRole('button',{name:'Send verification email',exact:true}).click();await page.locator('#message').filter({hasText:'If this address is eligible, an email will arrive shortly.'}).waitFor();
 assert.equal(posts.at(-1).path,'/api/auth/signup');assert.equal(posts.at(-1).body.company,'Fixture company');
 await page.goto('http://127.0.0.1:4178/password/forgot');await page.getByLabel('Email address',{exact:true}).fill('unknown@example.test');await page.getByRole('button',{name:'Send reset email',exact:true}).click();await page.locator('#message').filter({hasText:'If this address is eligible, an email will arrive shortly.'}).waitFor();assert.equal(posts.at(-1).path,'/api/auth/forgot-password');
 await page.goto('http://127.0.0.1:4178/signup/verify#token=fixture-secret-token');
 await page.locator('#password').fill('Fixture passphrase 12345');await page.getByLabel('Confirm new password',{exact:true}).fill('Different passphrase 12345');await page.getByRole('button',{name:'Verify email and create account',exact:true}).click();await page.locator('#message').filter({hasText:'Passwords do not match.'}).waitFor();
 const reminders=page.locator('#expiryReminders');
 assert.equal(await reminders.isChecked(),false);
 const before=posts.length;await page.getByLabel('Confirm new password',{exact:true}).fill('Fixture passphrase 12345');await page.getByRole('button',{name:'Verify email and create account',exact:true}).click();await page.waitForURL('**/login');
 assert.equal(posts.length,before+1);assert.deepEqual(posts.at(-1),{path:'/api/auth/verify-email',body:{token:'fixture-secret-token',password:'Fixture passphrase 12345',expiryReminders:false}});
 await page.goto('http://127.0.0.1:4178/signup/verify#token=fixture-opt-in');
 await reminders.check();
 await page.locator('#password').fill('Fixture passphrase 12345');
 await page.getByLabel('Confirm new password',{exact:true}).fill('Fixture passphrase 12345');
 await page.getByRole('button',{name:'Verify email and create account',exact:true}).click();
 await page.waitForURL('**/login');
 assert.equal(posts.length,before+2);
 assert.deepEqual(posts.at(-1),{path:'/api/auth/verify-email',body:{token:'fixture-opt-in',password:'Fixture passphrase 12345',expiryReminders:true}});
 assert.deepEqual(errors,[]);await context.close();console.log('Account email page checks passed:',browserName,'themes, 320px/desktop layout, generic feedback, mismatch handling and fragment-token verification. No real email sent.');
}
