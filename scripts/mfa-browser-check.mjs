import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
function totp(secret){let bits=0,value=0,bytes=[];for(const c of secret){value=(value<<5)|'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c);bits+=5;if(bits>=8){bytes.push((value>>>(bits-8))&255);bits-=8;}}const buffer=Buffer.alloc(8);buffer.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));const digest=createHmac('sha1',Buffer.from(bytes)).update(buffer).digest(),offset=digest[19]&15,n=((digest[offset]&127)<<24)|(digest[offset+1]<<16)|(digest[offset+2]<<8)|digest[offset+3];return String(n%1000000).padStart(6,'0');}
export async function checkMfaPages(browser,browserName){
 const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 await page.goto('http://127.0.0.1:4178/__test/mfa-login');
 await page.locator('#email').fill('mfa-browser@example.test');await page.locator('#password').fill('Browser MFA password 2026!');await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.waitForURL('**/admin');
 await page.goto('http://127.0.0.1:4178/account/mfa');await page.getByRole('button',{name:'Set up authenticator',exact:true}).click();await page.locator('#setup').waitFor({state:'visible'});const secret=(await page.locator('#secret').textContent()).trim();assert.match(secret,/^[A-Z2-7]+$/);
 await page.getByLabel('Current authenticator code',{exact:true}).fill(totp(secret));await page.getByRole('button',{name:'Verify and enable MFA',exact:true}).click();await page.locator('#codes').waitFor({state:'visible'});
 const recovery=(await page.getByLabel('Recovery codes',{exact:true}).inputValue()).trim().split(/\r?\n/);assert.equal(recovery.length,10,'Recovery codes must be separate lines');
 assert.equal(await page.locator('#secret').textContent(),'','Setup secret must leave the page after enrollment');assert.equal(await page.getByRole('button',{name:'Finish setup',exact:true}).isDisabled(),true);
 for(const width of [320,1440])for(const theme of ['light','dark']){
  await page.setViewportSize({width,height:900});await page.getByLabel('Theme',{exact:true}).selectOption(theme);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`MFA page ${theme} overflows at ${width}`);await page.screenshot({path:`test-results/mfa-recovery-${theme}-${width}.png`,fullPage:true});
 }
 await page.getByLabel('I have saved these recovery codes securely.',{exact:true}).check();await page.getByRole('button',{name:'Finish setup',exact:true}).click();assert.equal(await page.getByLabel('Recovery codes',{exact:true}).inputValue(),'');
 const logout=await page.evaluate(async()=>{const r=await fetch('/api/auth/logout',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});return r.status});assert.equal(logout,200);
 await page.setViewportSize({width:320,height:900});await page.goto('http://127.0.0.1:4178/login');assert.equal(await page.locator('#factorLabel').isVisible(),false);await page.locator('#email').fill('mfa-browser@example.test');await page.locator('#password').fill('Browser MFA password 2026!');await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.getByRole('button',{name:'Verify and sign in',exact:true}).waitFor();
 assert.equal(await page.locator('#password').inputValue(),'');assert.equal(await page.locator('#passwordLabel').isVisible(),false);assert.equal((await context.request.get('http://127.0.0.1:4178/api/admin/overview')).status(),401,'No session before MFA verification');
 await page.locator('#code').fill('invalid');await page.getByRole('button',{name:'Verify and sign in',exact:true}).click();await page.locator('#message').filter({hasText:'Verification code is incorrect'}).waitFor();
 await page.screenshot({path:`test-results/mfa-signin-${browserName}-320.png`,fullPage:true});
 await page.locator('#code').fill(recovery[0]);await page.getByRole('button',{name:'Verify and sign in',exact:true}).click();await page.waitForURL('**/admin');
 await context.request.get('http://127.0.0.1:4178/__test/mfa-stale');await page.goto('http://127.0.0.1:4178/account/mfa');await page.getByRole('button',{name:'Replace recovery codes',exact:true}).click();
 const confirmation=page.getByRole('dialog',{name:'Confirm sensitive action',exact:true});await confirmation.waitFor();await confirmation.getByLabel('Current password',{exact:true}).fill('Browser MFA password 2026!');await confirmation.getByLabel('Authenticator or recovery code',{exact:true}).fill(recovery[1]);await confirmation.getByRole('button',{name:'Confirm identity',exact:true}).click();await confirmation.waitFor({state:'hidden'});await page.locator('#codes').waitFor({state:'visible'});
 assert.notEqual((await page.getByLabel('Recovery codes',{exact:true}).inputValue()).split(/\r?\n/)[0],recovery[0]);await page.getByLabel('I have saved these recovery codes securely.',{exact:true}).check();await page.getByRole('button',{name:'Finish setup',exact:true}).click();
 assert.deepEqual(errors,[]);await context.close();console.log('MFA browser passed:',browserName,'actual fixture enrollment, one-time code display, mobile themes, password/challenge sign-in, no pre-MFA session, recovery and fresh-auth dialog. No real email.');
}
