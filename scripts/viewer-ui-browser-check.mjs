import assert from 'node:assert/strict';
export async function checkViewerUi(browser,cookies,deviceId,browserName){
 for(const [width,height,touch] of [[1440,1000,false],[390,844,true],[844,390,true]]){
  const context=await browser.newContext({viewport:{width,height},hasTouch:touch});await context.addCookies(cookies);
  const page=await context.newPage(),errors=[],requests=[];
  page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>requests.push(new URL(request.url()).pathname));
  await page.goto('http://127.0.0.1:4178/admin?viewer='+encodeURIComponent(deviceId));
  await page.addStyleTag({content:'*,*::before,*::after{transition:none!important;animation:none!important}'});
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
   const contrast=await page.evaluate(()=>{
    const rgb=value=>[...value.matchAll(/[\d.]+/g)].slice(0,3).map(x=>Number(x[0])/255);
    const lum=value=>{const c=rgb(value).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return .2126*c[0]+.7152*c[1]+.0722*c[2]};
    return [...document.querySelectorAll('.viewer-head #controlState,.viewer-empty strong,.viewer-empty p,#viewerToolbar .button:not(:disabled):not([data-plan-disabled])')].filter(el=>el.getClientRects().length).map(el=>{let node=el,bg='';while(node){const color=getComputedStyle(node).backgroundColor;if(color!=='transparent'&&color!=='rgba(0, 0, 0, 0)'){bg=color;break}node=node.parentElement}const a=lum(getComputedStyle(el).color),b=lum(bg);return {text:el.textContent,ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)}});
   });
   for(const item of contrast)assert.ok(item.ratio>=4.5,`${theme} viewer contrast: ${item.text} = ${item.ratio}`);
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
