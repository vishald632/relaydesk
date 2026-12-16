import assert from 'node:assert/strict';
export async function checkViewerPopup(browser,browserName){
 const context=await browser.newContext({viewport:{width:768,height:900},hasTouch:true,userAgent:'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/153 Safari/537.36'}),page=await context.newPage();
 const root='http://127.0.0.1:4178';
 const r=await context.request.post(root+'/api/admin/agents',{data:{name:'Popup regression PC'}});assert.equal(r.status(),201);const device=await r.json();
 const hb=await context.request.post(root+'/api/agent/heartbeat?agentId='+device.agentId,{headers:{authorization:'Bearer '+device.config.secret},data:{hostname:'POPUP',agentVersion:'2.6.15',platform:'Windows',monitors:[{id:'display-0',name:'Primary',width:1920,height:1080,x:0,y:0,primary:true},{id:'display-1',name:'Secondary',width:1920,height:1080,x:-1920,y:0,primary:false}]}});assert.equal(hb.status(),200);
 await page.goto(root+'/app/devices');
 const row=page.getByRole('row').filter({hasText:'Popup regression PC'}),connect=row.getByRole('button',{name:'Connect',exact:true});
 const popupEvent=context.waitForEvent('page');await connect.click();const popup=await popupEvent;await popup.waitForLoadState('domcontentloaded');assert.ok(popup.url().includes('viewer='+device.agentId));assert.equal(new URL(page.url()).pathname,'/app/devices');
 // Use the rendered dashboard with fixture displays. This checks layout only.
 const tiles=popup.locator('.viewer-head #monitorStrip .monitor-tile');
 await tiles.nth(1).waitFor({state:'visible'});
 for(const [width,height] of [[1440,900],[768,900],[390,844],[844,390]]){
  await popup.setViewportSize({width,height});
  await popup.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  const strip=await popup.locator('.viewer-head #monitorStrip').boundingBox();
  const viewport=await popup.locator('.viewer .screen-scroll').boundingBox();
  assert.equal(await tiles.count(),2);
  assert.ok(strip&&viewport&&strip.height>0&&strip.y+strip.height<=viewport.y+1,
   'Screen tabs overlap the remote viewport at '+width+'px');
  assert.ok(strip.x>=-1&&strip.x+strip.width<=width+1,'Screen selector extends outside the viewer at '+width+'px');
 }
 await popup.close();
 await page.evaluate(()=>{window.open=()=>null});await connect.click();await page.getByText('Your browser blocked the remote screen window.',{exact:false}).waitFor();assert.equal(new URL(page.url()).pathname,'/app/devices');
 await context.close();console.log(browserName+': two-screen header layout, touch/narrow Windows popup and blocked-popup dashboard preservation passed.');
}
