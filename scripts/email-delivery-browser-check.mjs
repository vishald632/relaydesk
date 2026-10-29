import assert from 'node:assert/strict';
export async function checkEmailDelivery(browser,browserName){
 const base='http://127.0.0.1:4178',context=await browser.newContext({serviceWorkers:'block',extraHTTPHeaders:{'cf-connecting-ip':'198.51.100.219'}}),page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 const initial='delivery-browser-'+browserName+'@example.test',corrected='corrected-browser-'+browserName+'@example.test';
 try{
  await page.goto(base+'/__test/invitations/start');await page.getByRole('navigation',{name:'Team and access sections'}).getByRole('button',{name:'Invitations',exact:true}).click();const panel=page.locator('.team-workspace');await page.waitForFunction(()=>!document.querySelector('.team-workspace fieldset')?.disabled);
  await panel.getByLabel('Invitee name',{exact:true}).fill('Delivery reviewer');await panel.getByLabel('Invitee email',{exact:true}).fill(initial);await panel.getByLabel('Invitation role',{exact:true}).selectOption('viewer');await panel.getByRole('button',{name:'Review invitation',exact:true}).click();await panel.getByRole('button',{name:'Confirm and send invitation',exact:true}).click();
  const confirm=page.getByRole('button',{name:'Confirm identity',exact:true});
  await Promise.race([panel.getByRole('row').filter({hasText:initial}).waitFor(),confirm.waitFor()]);
  if(await confirm.isVisible()){await page.getByLabel('Current password',{exact:true}).fill('Beta-test-password-2026!');await confirm.click();}
  const row=panel.getByRole('row').filter({hasText:initial});await row.waitFor();
  const listing=await (await context.request.get(base+'/api/admin/team-invitations')).json(),item=listing.invitations.find(x=>x.email===initial);assert.ok(item);
  const inbox=await (await context.request.get(base+'/__test/trial/mail')).json(),oldMail=inbox.emails.findLast(x=>x.to.includes(initial));
  const bounce=await context.request.post(base+'/__test/invitations/delivery',{form:{provider:oldMail.fixtureProviderId,type:'bounced'}});assert.ok(bounce.ok());
  await context.request.post(base+'/__test/invitations/age',{data:{id:item.id}});await panel.getByRole('button',{name:'Refresh invitations',exact:true}).click();await row.getByText('Bounced · correct the email address',{exact:true}).waitFor();assert.equal(await row.getByRole('button',{name:'Resend invitation',exact:true}).isDisabled(),true);
  await row.getByRole('button',{name:'Correct email',exact:true}).click();await page.getByLabel('Corrected invitation email',{exact:true}).fill(corrected);await page.getByRole('button',{name:'Confirm corrected invitation',exact:true}).click();const fixed=panel.getByRole('row').filter({hasText:corrected});await fixed.waitFor();await fixed.getByText('Provider accepted · delivery unconfirmed',{exact:true}).waitFor();
  const oldToken=new URLSearchParams(new URL(oldMail.text.match(/https:\/\/\S+/)[0]).hash.slice(1)).get('token');assert.equal((await context.request.post(base+'/api/auth/invitations/preview',{data:{token:oldToken}})).status(),400);
  const replaced=await (await context.request.get(base+'/__test/trial/mail')).json(),newIndex=replaced.emails.findLastIndex(x=>x.to.includes(corrected));assert.ok(newIndex>=0);
  assert.ok((await context.request.post(base+'/__test/invitations/delivery',{form:{provider:replaced.emails[newIndex].fixtureProviderId,type:'delivered'}})).ok());await panel.getByRole('button',{name:'Refresh invitations',exact:true}).click();await fixed.getByText('Delivered to recipient mail server',{exact:true}).waitFor();
  for(const width of [320,390,768,1440])for(const theme of ['light','dark']){await page.setViewportSize({width,height:1000});await page.getByLabel('Theme',{exact:true}).selectOption(theme);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`Delivery UI overflow ${width} ${theme}`);if(width===390||width===1440)await page.screenshot({path:`test-results/email-delivery-${browserName}-${width}-${theme}.png`,fullPage:true});}
  assert.deepEqual(errors,[]);console.log('Email delivery browser flow passed:',browserName,'bounce, blocked resend, correction, old link denial, delivered state, mobile and both themes.');
 }finally{await context.close();}
}
