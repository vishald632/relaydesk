import assert from 'node:assert/strict';
export async function checkViewerUi(browser,cookies,deviceId,browserName){
 for(const [width,height,touch] of [[1440,1000,false],[390,844,true],[844,390,true]]){
  const context=await browser.newContext({viewport:{width,height},hasTouch:touch});await context.addCookies(cookies);
  const page=await context.newPage(),errors=[],requests=[];
  page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>requests.push(new URL(request.url()).pathname));
  await page.goto('http://127.0.0.1:4178/admin?viewer='+encodeURIComponent(deviceId));
  await page.waitForFunction(()=>document.body.classList.contains('viewer-layout-ready')&&document.getElementById('deviceTitle').textContent==='Bravo device');
  assert.equal(await page.locator('#viewerToolbar').count(),1);
  assert.equal(await page.locator('#viewerClientMode').count(),0,'Redundant browser badge remains');
  assert.equal(await page.locator('.viewer-head #deviceMeta').count(),0);
  assert.equal(await page.locator('.viewer-head #closeViewerWindow').count(),0);
  assert.equal(await page.locator('#mobileViewSettings').isVisible(),false,'Duplicate settings entry remains');
  assert.equal(await page.locator('#mobileInputMode').isVisible(),touch);
  assert.equal(await page.locator('#mobileKeyboard').isVisible(),touch);
  assert.equal(await page.locator('#headerFullscreen').isVisible(),true);
  const before=requests.filter(path=>/\/operations$|\/files\/transfers$/.test(path)).length;
  await page.locator('#toggleViewerTools').click();await page.locator('#toolPanelDisplay').waitFor({state:'visible'});
  assert.equal(await page.locator('#toolPanelDisplay #mobileQuality').isVisible(),true,'Display settings missing');
  assert.equal(requests.filter(path=>/\/operations$|\/files\/transfers$/.test(path)).length,before,'Display menu fetches unrelated data');
  await page.getByRole('tab',{name:'Display',exact:true}).press('ArrowRight');
  await page.locator('#toolPanelInput').waitFor({state:'visible'});
  assert.equal(await page.getByRole('tab',{name:'Input',exact:true}).getAttribute('aria-selected'),'true');
  await page.getByRole('button',{name:'Open remote keyboard',exact:true}).click();
  await page.locator('#mobileKeyboardDrawer').waitFor({state:'visible'});
  await page.locator('#closeMobileKeyboard').click();
  await page.locator('#headerFullscreen').click();
  await page.waitForFunction(()=>document.getElementById('headerFullscreen').textContent==='Exit full screen');
  await page.locator('#headerFullscreen').click();
  await page.waitForFunction(()=>document.getElementById('headerFullscreen').textContent==='Full screen');
  await page.locator('#togglePopupDetails').click();
  await page.locator('.viewer-connection-meta').waitFor({state:'visible'});
  assert.equal(await page.locator('.viewer-connection-meta #deviceMeta').count(),1);
  assert.equal(await page.locator('.viewer-connection-meta #closeViewerWindow').isVisible(),true);
  await page.locator('#closePopupDetails').click();
  for(const theme of ['dark','light']){
   await page.evaluate(theme=>{document.documentElement.dataset.theme=theme},theme);
   await page.screenshot({path:`test-results/relaydesk-viewer-${browserName}-${width}-${theme}.png`,fullPage:true});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Viewer overflows horizontally');
   const bounds=await page.locator('#viewerToolbar').boundingBox();assert.ok(bounds&&bounds.x>=-1&&bounds.x+bounds.width<=width+1,'Toolbar leaves the viewport');
   await page.locator('#toggleViewerTools').click();await page.locator('#toolPanelInput').waitFor({state:'visible'});
   await page.screenshot({path:`test-results/relaydesk-viewer-tools-${browserName}-${width}-${theme}.png`,fullPage:true});
   await page.locator('#closeViewerTools').click();
  }
  await page.getByRole('button',{name:'Collapse session controls',exact:true}).click();
  assert.equal(await page.locator('#togglePopupDetails').isVisible(),false,'Collapse leaves Connection visible');
  const expand=page.getByRole('button',{name:'Show remote session controls',exact:true});assert.equal(await expand.isVisible(),true,'Collapsed controls cannot be reopened');
  await expand.click();assert.equal(await page.locator('#togglePopupDetails').isVisible(),true);
  const duplicates=await page.evaluate(()=>{const ids=[...document.querySelectorAll('[id]')].map(el=>el.id);return ids.filter((id,i)=>ids.indexOf(id)!==i)});
  assert.deepEqual(duplicates,[],'Duplicate viewer control IDs');assert.deepEqual(errors,[]);
  console.log(`Viewer cleanup passed: ${browserName}, ${width}x${height}, touch=${touch}`);
  await context.close();
 }
}
