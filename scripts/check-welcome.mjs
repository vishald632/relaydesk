import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {accountEntryPage} from '../worker/account-pages.js';
import {trialPage} from '../worker/trial-page.js';
import {productPage} from '../worker/product-site.js';
import {mkdir} from 'node:fs/promises';
const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
const plans=['Starter','Team','Business'].map((name,i)=>({id:name.toLowerCase(),name,devices:[10,100,500][i],technicians:[2,10,50][i],trialDays:14,price:null,features:{remoteView:true,remoteControl:true,clipboard:true,fileTransfer:i>0}}));
const offer={planId:'starter',planName:'Starter',devices:10,technicians:2,trialDays:18};
const pages={
 signup:accountEntryPage('signup',{signupAvailable:true,trialOffer:offer}),
 pricing:productPage('/pricing',plans,'https://relaydesk.example',offer),
 pilot:trialPage(true),autopay:trialPage(false)
};
try{
 const page=await browser.newPage({reducedMotion:'reduce'});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>{
  const path=new URL(r.request().url()).pathname.slice(1);
  if(pages[path])return r.fulfill({contentType:'text/html',body:pages[path]});
  if(path.endsWith('verify-code'))return r.fulfill({json:{trialEnd:Math.floor(Date.now()/1000)+87000,plans:[{name:'Starter',devices:10,accounts:2,amountMinor:100,cycles:1}]}});
  return r.fulfill({json:{challenge:'test',message:'If eligible, check your inbox.'}});
 });
 await mkdir('test-results',{recursive:true});
 for(const route of Object.keys(pages)){
  await page.goto('https://relaydesk.example/'+route);
  for(const width of [320,390,768,850,1440])for(const theme of ['light','dark']){
   await page.setViewportSize({width,height:900});
   await page.getByLabel('Theme',{exact:true}).selectOption(theme);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),route+' '+width);
   if([1440,390].includes(width))await page.screenshot({path:'test-results/'+route+width+theme+'.png'});
  }
  if(route==='pricing'){
   const match=page.locator('.matched h2');
   assert.equal(await match.innerText(),'Starter');
   await page.locator('#accounts').fill('3');
   assert.equal(await match.innerText(),'Team');
   await page.locator('#devices').fill('101');
   assert.equal(await match.innerText(),'Business');
   await page.locator('#accounts').fill('51');
   assert.equal(await match.count(),0);
   assert.equal(await page.locator('#fit a').getAttribute('href'),'/contact?topic=rollout');
   await page.getByLabel('Decrease Accounts').click();
   assert.equal(await match.innerText(),'Business');
   await page.locator('#differences').check();
   assert.equal(await page.locator('.comparison tbody tr:visible').count(),3);
  }else if(route==='signup'){
   await page.fill('#name','Morgan');await page.fill('#company','Field');
   assert.equal(await page.innerText('#who'),'Morgan');
   await page.fill('#email','tester@example.test');
   await page.click('#sendEmail');
   await page.waitForSelector('#message:not(:empty)');
  }else{
   await page.fill('#email','tester@example.test');await page.click('#emailForm button');
   await page.fill('#code','123456');await page.click('#codeForm button:not(.secondary)');
   await page.check('.plan input');
   assert.match(await page.innerText('#terms'),/scheduled debit/);
   assert.equal(await page.isChecked('#consent'),false);
  }
 }
 assert.deepEqual(errors,[]);
 console.log('Signup, plan selector, comparison, OTP and consent checks passed');
}finally{await browser.close()}
