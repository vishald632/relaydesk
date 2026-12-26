import assert from 'node:assert/strict';

export async function checkQuickSupport(browser,browserName) {
  const tech=await browser.newContext(),customer=await browser.newContext();
  try {
    const operator=await tech.newPage(),guest=await customer.newPage();
    await guest.addInitScript(()=>{
      Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{value:async()=>{
        throw new DOMException('Cancelled by fixture','NotAllowedError');
      }});
    });
    await operator.goto('http://127.0.0.1:4178/app/devices');
    await operator.getByRole('link',{name:'Quick support',exact:true}).click();
    await operator.getByRole('button',{name:'Create support code'}).click();
    const link=operator.getByLabel('Customer link',{exact:true});
    await link.waitFor();
    await guest.goto(await link.inputValue());
    await guest.getByLabel('Your name').fill('Test customer');
    await guest.getByRole('checkbox').check();
    await guest.getByRole('button',{name:'Join support',exact:true}).click();
    const message=guest.getByRole('textbox',{name:'Message',exact:true});
    await guest.getByText('Technician connected.',{exact:true}).waitFor();
    await guest.getByRole('button',{name:'Share screen',exact:true}).click();
    await guest.getByText('Screen sharing was cancelled.',{exact:true}).waitFor();
    await message.fill('Can you hear me?');
    await guest.route('**/api/signal/send',route=>route.fulfill({status:503,json:{error:'Fixture failure'}}));
    await guest.getByRole('button',{name:'Send',exact:true}).click();
    await guest.getByText('Could not send. Your message is still here.',{exact:true}).waitFor();
    assert.equal(await message.inputValue(),'Can you hear me?');
    assert.equal(await guest.getByText('Can you hear me?',{exact:true}).count(),0);
    await guest.unroute('**/api/signal/send');
    await guest.getByRole('button',{name:'Send',exact:true}).click();
    await operator.getByText('Customer: Can you hear me?',{exact:true}).waitFor();
    await operator.getByRole('textbox',{name:'Message',exact:true}).fill('Yes.');
    await operator.getByRole('button',{name:'Send',exact:true}).click();
    await guest.getByText('Yes.',{exact:true}).waitFor();
    await operator.getByRole('button',{name:'End session',exact:true}).click();
    await guest.getByRole('button',{name:'Join support',exact:true}).waitFor();
    console.log(browserName+': Quick support code, two-way chat, sharing cancellation, failed-send draft and session end passed.');
  } finally {
    await Promise.all([tech.close(),customer.close()]);
  }
}
