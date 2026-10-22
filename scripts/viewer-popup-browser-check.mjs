import assert from 'node:assert/strict';
export async function checkViewerPopup(browser,browserName){
 const context=await browser.newContext({viewport:{width:768,height:900},hasTouch:true,userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/153 Safari/537.36'}),page=await context.newPage();
 const root='http://127.0.0.1:4178';
 const r=await context.request.post(root+'/api/admin/agents',{data:{name:'Popup regression PC'}});assert.equal(r.status(),201);const device=await r.json();
 const hb=await context.request.post(root+'/api/agent/heartbeat?agentId='+device.agentId,{headers:{authorization:'Bearer '+device.config.secret},data:{hostname:'POPUP',agentVersion:'2.6.15',platform:'Windows',monitors:[{id:'display-0',name:'Primary',width:1920,height:1080,primary:true}]}});assert.equal(hb.status(),200);
 await page.goto(root+'/app/devices');
 const row=page.getByRole('row').filter({hasText:'Popup regression PC'}),connect=row.getByRole('button',{name:'Connect',exact:true});
 const popupEvent=context.waitForEvent('page');await connect.click();const popup=await popupEvent;await popup.waitForLoadState('domcontentloaded');assert.ok(popup.url().includes('viewer='+device.agentId));assert.equal(new URL(page.url()).pathname,'/app/devices');await popup.close();
 await page.evaluate(()=>{window.open=()=>null});await connect.click();await page.getByText('Your browser blocked the remote screen window.',{exact:false}).waitFor();assert.equal(new URL(page.url()).pathname,'/app/devices');
 await context.close();console.log(browserName+': touch/narrow Windows popup and blocked-popup dashboard preservation passed.');
}
