import assert from 'node:assert/strict';
export async function checkViewerUi(browser,cookies,deviceId,browserName){
 for(const [width,height,touch] of [[1440,1000,false],[320,720,true],[390,844,true],[768,1024,true],[844,390,true]]){
  const context=await browser.newContext({viewport:{width,height},hasTouch:touch,serviceWorkers:"block"});await context.addCookies(cookies);
  const page=await context.newPage(),errors=[],requests=[];
  page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>requests.push(new URL(request.url()).pathname));
  // Hold the first fixture response so even fast agents exercise the loading UI.
  let release;
  const boot=new Promise(done=>{release=done});
  await page.route('**/viewer-bootstrap*',async route=>{await boot;await route.continue()},{times:1});
  try{
    await page.goto('http://127.0.0.1:4178/admin?viewer='+encodeURIComponent(deviceId),{waitUntil:'domcontentloaded'});
    const scene=page.locator('#viewerEmpty .rd-journey');
    await scene.waitFor({state:'visible',timeout:8000});
    const fitsScene=await scene.evaluate(el=>{
      const stage=document.getElementById('viewer').getBoundingClientRect();
      return [...el.querySelectorAll('.rd-art,.rd-title')].every(item=>{
        const r=item.getBoundingClientRect();
        return r.width>0&&r.height>0&&r.top>=stage.top-1&&r.bottom<=stage.bottom+1&&r.left>=stage.left-1&&r.right<=stage.right+1;
      });
    });
    assert.ok(fitsScene,'Connection illustration outside the viewer at '+width+'x'+height);
    assert.equal(await page.locator('#viewerMode').isVisible(),false);
    if(width===1440||width===390||width===844)await page.screenshot({path:'test-results/connection-'+browserName+'-'+width+'.png'});
    if(width===390){
      await page.emulateMedia({reducedMotion:'reduce'});
      assert.equal(await scene.locator('.rd-float').evaluate(el=>getComputedStyle(el).animationName),'none');
      await page.emulateMedia({reducedMotion:'no-preference'});
    }
  }finally{release()}

  await page.addStyleTag({content:'*,*::before,*::after{transition:none!important;animation:none!important}'});
  await page.waitForFunction(()=>document.body.classList.contains('viewer-layout-ready')&&document.getElementById('deviceTitle').textContent==='Bravo device');
  await page.locator('.rd-journey').waitFor({state:'hidden'});
  assert.equal(await page.locator('#viewerToolbar').count(),1);
  assert.equal(await page.locator('#viewerClientMode').count(),0,'Redundant browser badge remains');
  assert.equal(await page.locator('.viewer-head #deviceMeta').count(),0);
  assert.equal(await page.locator('.viewer-head #closeViewerWindow').count(),0);
  assert.equal(await page.locator('#mobileViewSettings').isVisible(),false,'Duplicate settings entry remains');
  assert.equal(await page.locator('#mobileInputMode').isVisible(),touch);
  assert.equal(await page.locator('#mobileKeyboard').isVisible(),touch);
  assert.equal(await page.locator('#headerFullscreen').isVisible(),true);
  // Show the in-session controls on this disconnected fixture, without sending input.
  const fits=await page.evaluate(()=>{
    const elements=['inputHelp','showInputHelp','reconnectInput'].map(id=>document.getElementById(id));
    const hidden=elements.map(el=>el.hidden);
    const label=document.getElementById('controlState'),old=label.textContent;
    try{
      elements.forEach(el=>el.hidden=false);label.textContent='Agent accepted input';
      const help=elements[0].getBoundingClientRect(),viewer=document.getElementById('viewer').getBoundingClientRect();
      return viewer.height>40&&viewer.bottom<=innerHeight+2&&help.bottom<=viewer.top+2&&
        elements.every(el=>{const r=el.getBoundingClientRect();return r.width>0&&r.left>=-1&&r.right<=innerWidth+1});
    }finally{elements.forEach((el,i)=>el.hidden=hidden[i]);label.textContent=old}
  });
  assert.ok(fits,'Input help or reconnect button obscures the viewer at '+width+'x'+height);
  const before=requests.filter(path=>/\/operations$|\/files\/transfers$/.test(path)).length;
  await page.locator('#toggleViewerTools').click();await page.locator('#toolPanelDisplay').waitFor({state:'visible'});
  assert.equal(await page.locator('#toolPanelDisplay #mobileQuality').isVisible(),true,'Display settings missing');
  assert.equal(await page.locator('#toggleViewerStats').isVisible(),false,'Duplicate statistics button remains');
  assert.equal(await page.locator('#toolPanelDisplay #pointerSensitivity').count(),0);
  assert.equal(await page.locator('#toolPanelDisplay #mobileCursor').count(),0);
  assert.equal(await page.locator('#toolPanelDisplay #capabilityNotice').count(),0);
  const actionButtons=await page.locator('.viewer-display-actions .button').evaluateAll(buttons=>buttons.map(button=>{const r=button.getBoundingClientRect();return {text:button.textContent,width:r.width,height:r.height}}));
  for(const button of actionButtons)assert.ok(button.height>=39&&button.height<=56,`Stretched display action: ${button.text} ${button.height}px`);
  const outOfBounds=await page.locator('#toolPanelDisplay').evaluate(panel=>[...panel.querySelectorAll('select,input,.viewer-display-actions')].filter(el=>el.getClientRects().length).some(el=>el.getBoundingClientRect().right>panel.getBoundingClientRect().right+1));
  assert.equal(outOfBounds,false,'Display controls overflow their panel');
  assert.equal(requests.filter(path=>/\/operations$|\/files\/transfers$/.test(path)).length,before,'Display menu fetches unrelated data');
  await page.getByRole('tab',{name:'Display',exact:true}).press('ArrowRight');
  await page.locator('#toolPanelInput').waitFor({state:'visible'});
  assert.equal(await page.getByRole('tab',{name:'Input',exact:true}).getAttribute('aria-selected'),'true');
  assert.equal(await page.locator('.viewer-touch-options').isVisible(),touch,'Desktop exposes touch-only tuning');
  if(touch){await page.getByText('Touch input options',{exact:true}).click();assert.equal(await page.locator('#pointerSensitivity').isVisible(),true);await page.getByText('Touch input options',{exact:true}).click()}

  const attention=page.getByRole('region',{name:'Windows Security',exact:true});
  await attention.waitFor();
  assert.ok(await attention.getByRole('button',{name:'Ctrl+Alt+Delete',exact:true}).isDisabled());
  assert.ok((await attention.locator('#attentionDetail').innerText()).length>10);
  assert.ok(await page.locator('#toolPanelInput').evaluate(el=>el.scrollWidth<=el.clientWidth+2),'Input panel overflow');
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
   assert.equal(await page.locator('#resumeVideo').isVisible(),false,'Playback action must be hidden during normal viewing');
   await page.locator('#resumeVideo').evaluate(button=>{button.hidden=false});
   const resume=await page.locator('#resumeVideo').boundingBox();
   assert.ok(resume&&resume.height>=44&&resume.x>=0&&resume.x+resume.width<=width+1&&resume.y>=0&&resume.y+resume.height<=height+1,'Resume playback tap target must fit the viewport');
   assert.equal(await page.locator('#resumeVideo').evaluate(button=>button.closest('#screenCanvas')===null),true,'Playback tap target must remain outside remote input surface');
   await page.locator('#resumeVideo').evaluate(button=>{button.hidden=true});
   const contrast=await page.evaluate(()=>{
    const rgb=value=>[...value.matchAll(/[\d.]+/g)].slice(0,3).map(x=>Number(x[0])/255);
    const lum=value=>{const c=rgb(value).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return .2126*c[0]+.7152*c[1]+.0722*c[2]};
    return [...document.querySelectorAll('.viewer-head #controlState,.viewer-empty strong,.viewer-empty p,#viewerToolbar .button:not(:disabled):not([data-plan-disabled])')].filter(el=>el.getClientRects().length).map(el=>{let node=el,bg='';while(node){const color=getComputedStyle(node).backgroundColor;if(color!=='transparent'&&color!=='rgba(0, 0, 0, 0)'){bg=color;break}node=node.parentElement}const a=lum(getComputedStyle(el).color),b=lum(bg);return {text:el.textContent,ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)}});
   });
   for(const item of contrast)assert.ok(item.ratio>=4.5,`${theme} viewer contrast: ${item.text} = ${item.ratio}`);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Viewer overflows horizontally');
   const bounds=await page.locator('#viewerToolbar').boundingBox();assert.ok(bounds&&bounds.x>=-1&&bounds.x+bounds.width<=width+1,'Toolbar leaves the viewport');
   await page.locator('#toggleViewerTools').click();await page.getByRole('tab',{name:'Input',exact:true}).click();await page.locator('#toolPanelInput').waitFor({state:'visible'});
   await page.screenshot({path:`test-results/relaydesk-viewer-tools-${browserName}-${width}-${theme}.png`,fullPage:true});
   await page.getByRole('tab',{name:'Display',exact:true}).click();
   await page.locator('#toolPanelDisplay').waitFor({state:'visible'});
   await page.screenshot({path:`test-results/relaydesk-viewer-display-${browserName}-${width}-${theme}.png`,fullPage:true});
   await page.locator('#closeViewerTools').click();
  }
  await context.route('**/api/admin/devices/*/files/transfers',route=>route.fulfill({json:{transfers:[{id:'sent-fixture',filename:'report.txt',direction:'to_device',status:'completed',sizeBytes:12,destinationPath:'C:\\Users\\Remote\\Downloads\\RelayDesk\\transfer_fixture\\report.txt'},{id:'received-fixture',filename:'source.txt',direction:'from_device',status:'ready',downloadable:true,sizeBytes:12,sourcePath:'C:\\Users\\Remote\\Documents\\source.txt'}]}}));
  await page.locator('#toggleViewerTools').click();await page.getByRole('tab',{name:'Files',exact:true}).click();
  const [transferResponse]=await Promise.all([page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/files/transfers')),page.locator('#refreshTransfers').click()]);
  assert.equal((await transferResponse.json()).transfers[0]?.id,'sent-fixture','Transfer fixture response was not delivered');
  await page.waitForFunction(()=>document.getElementById('transferRows').textContent.includes('Saved on remote PC:'),null,{timeout:5000}).catch(async error=>{console.log('Files diagnostics',browserName,await page.locator('#transferRows').textContent(),await page.locator('#toasts').textContent(),errors);throw error});
  await page.locator('#transferRows').scrollIntoViewIfNeeded();
  await page.getByText('Saved on remote PC:',{exact:false}).waitFor();
  assert.equal(await page.locator('#openRemoteExplorer').count(),1);
  assert.equal(await page.getByRole('button',{name:'Copy path',exact:true}).count(),2);
  assert.equal(await page.getByRole('button',{name:'Download',exact:true}).count(),1);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Files controls overflow page');
  await page.screenshot({path:`test-results/relaydesk-viewer-files-${browserName}-${width}.png`,fullPage:true});
  await page.locator('#closeViewerTools').click();
  await page.locator('#toggleViewerTools').click();await page.getByRole('tab',{name:'Clipboard',exact:true}).click();
  await page.locator('#toggleClipboardSync').scrollIntoViewIfNeeded();
  assert.equal(await page.locator('#toggleClipboardSync').isVisible(),true);
  assert.equal(await page.locator('#remoteClipboardText').getAttribute('readonly'),'');
  assert.equal(await page.locator('#sendLocalClipboard').count(),1);assert.equal(await page.locator('#copyRemoteClipboard').count(),1);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Clipboard panel overflows page');
  await page.screenshot({path:`test-results/relaydesk-viewer-clipboard-${browserName}-${width}.png`,fullPage:true});
  await page.locator('#closeViewerTools').click();
  await page.getByRole('button',{name:'Collapse session controls',exact:true}).click();
  assert.equal(await page.locator('#togglePopupDetails').isVisible(),false,'Collapse leaves Connection visible');
  const expand=page.getByRole('button',{name:'Show remote session controls',exact:true});assert.equal(await expand.isVisible(),true,'Collapsed controls cannot be reopened');
  await expand.click();assert.equal(await page.locator('#togglePopupDetails').isVisible(),true);
  if(touch){
   // Exercise real CSS sizing and the shipped touch handlers with a 4K fixture.
   const fitted=await page.evaluate(async()=>{
    const image=document.getElementById('agentScreen');document.getElementById('realtimeScreen').hidden=true;document.getElementById('viewerEmpty').hidden=true;image.hidden=false;
    await new Promise((resolve,reject)=>{image.addEventListener('load',resolve,{once:true});image.addEventListener('error',reject,{once:true});image.src='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="3840" height="2160"><rect width="3840" height="2160" fill="#123149"/><path d="M1920 0V2160M0 1080H3840" stroke="#58e0b5" stroke-width="8"/><text x="150" y="250" fill="white" font-size="110">Mobile remote screen fixture</text></svg>')});
    const rect=image.getBoundingClientRect(),scroll=document.getElementById('screenScroll'),style=getComputedStyle(scroll);
    return {width:rect.width,height:rect.height,availableWidth:scroll.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight),availableHeight:scroll.clientHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom)};
   });
   assert.ok(fitted.width<=fitted.availableWidth+1&&fitted.height<=fitted.availableHeight+1,'Fitted desktop is clipped by mobile controls');
   assert.ok(Math.abs(fitted.width/fitted.height-16/9)<.03,'Mobile desktop aspect ratio changed');
   await page.evaluate(()=>{
    const canvas=document.getElementById('screenCanvas'),rect=document.getElementById('agentScreen').getBoundingClientRect(),x=rect.left+rect.width/2,y=rect.top+rect.height/2;
    function fire(type,id,px){canvas.dispatchEvent(new PointerEvent(type,{pointerId:id,pointerType:'touch',clientX:px,clientY:y,bubbles:true,cancelable:true}))}
    fire('pointerdown',11,x-30);fire('pointerdown',12,x+30);fire('pointermove',11,x-60);fire('pointermove',12,x+60);
   });
   await page.waitForFunction(width=>document.getElementById('agentScreen').getBoundingClientRect().width>width*1.6,fitted.width,{timeout:5000});
   await page.evaluate(()=>{for(const id of [11,12])document.getElementById('screenCanvas').dispatchEvent(new PointerEvent('pointerup',{pointerId:id,pointerType:'touch',bubbles:true,cancelable:true}))});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Pinch zoom caused page overflow');
   await page.screenshot({path:`test-results/relaydesk-mobile-pinch-${browserName}-${width}.png`,fullPage:true});
   await page.locator('#mobileKeyboard').click();await page.locator('#mobileTypeInput').focus();
   await page.setViewportSize({width,height:Math.min(height,300)});
   await page.waitForFunction(()=>parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--viewer-height'))<=301);
   const keyboard=await page.locator('#mobileTypeInput').boundingBox();assert.ok(keyboard&&keyboard.y>=0&&keyboard.y+keyboard.height<=Math.min(height,300),'Typing field is hidden when the phone keyboard shrinks the viewport');
   await page.screenshot({path:`test-results/relaydesk-mobile-keyboard-${browserName}-${width}.png`,fullPage:true});
   await page.locator('#closeMobileKeyboard').click();await page.setViewportSize({width,height});
  }
  const duplicates=await page.evaluate(()=>{const ids=[...document.querySelectorAll('[id]')].map(el=>el.id);return ids.filter((id,i)=>ids.indexOf(id)!==i)});
  assert.deepEqual(duplicates,[],'Duplicate viewer control IDs');assert.deepEqual(errors,[]);
  console.log(`Viewer cleanup passed: ${browserName}, ${width}x${height}, touch=${touch}`);
  await context.close();
 }
}

export async function checkFleetControls(page,browserName){
 const originalWidth=page.viewportSize(),theme=await page.locator('html').getAttribute('data-theme');
 for(const width of [320,390,768,1440]){
  await page.setViewportSize({width,height:1000});
  const buttons=page.locator('.fleet-row-actions').first().getByRole('button');
  const first=await buttons.nth(0).boundingBox(),second=await buttons.nth(1).boundingBox();
  assert.ok(first&&second&&Math.abs(first.height-second.height)<=1,'Fleet actions have different heights');
  assert.ok(second.x>=first.x+first.width+3,'Fleet action buttons overlap');
  assert.equal(await page.locator('.fleet-pagination button').count(),0,'Single-page fleet shows redundant pagination');
  for(const value of ['dark','light']){await page.evaluate(value=>document.documentElement.dataset.theme=value,value);await page.screenshot({path:`test-results/relaydesk-fleet-controls-${browserName}-${width}-${value}.png`,fullPage:true})}
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Fleet page overflows');
 }
 await page.setViewportSize(originalWidth);await page.evaluate(value=>document.documentElement.dataset.theme=value,theme||'dark');
 const fixtureOrigin=new URL(page.url()).origin;
 assert.equal(fixtureOrigin,'http://127.0.0.1:4178','Pagination fixture must use the isolated local browser server');
 const search=page.getByRole('textbox',{name:'Search devices',exact:true});
 const setup=await page.request.post(fixtureOrigin+'/__test/fleet/start');assert.equal(setup.status(),200);
 try{
  // Real D1/SQLite fixture rows and the same overview endpoint used by customers.
  const waitPage=number=>page.waitForResponse(response=>{
   const url=new URL(response.url());
   return url.pathname==='/api/admin/overview' && url.searchParams.get('fleet')==='1' &&
     url.searchParams.get('search')==='Pagination device' && (Number(url.searchParams.get('page'))||1)===number && response.ok();
  });
  const first=waitPage(1);await search.fill('Pagination device');const firstData=await (await first).json();
  assert.equal(firstData.fleet.total,26);assert.equal(firstData.devices.length,25);
  await page.getByRole('button',{name:'Details for Pagination device 00',exact:true}).waitFor();
  assert.equal(await page.locator('.fleet-pagination .page-count').textContent(),'1 / 2');
  const second=waitPage(2);await page.locator('.fleet-pagination').getByRole('button',{name:'Next',exact:true}).click();
  const secondData=await (await second).json();assert.equal(secondData.fleet.page,2);assert.equal(secondData.devices.length,1);
  await page.getByRole('button',{name:'Details for Pagination device 25',exact:true}).waitFor();
  assert.equal(await page.locator('.fleet-pagination .page-count').textContent(),'2 / 2');
  assert.equal(await page.locator('.fleet-pagination').getByRole('button',{name:'Next',exact:true}).isDisabled(),true);
  const previous=waitPage(1);await page.locator('.fleet-pagination').getByRole('button',{name:'Previous',exact:true}).click();await previous;
  await page.getByRole('button',{name:'Details for Pagination device 00',exact:true}).waitFor();
 }finally{
  const cleaned=await page.request.post(fixtureOrigin+'/__test/fleet/stop');assert.equal(cleaned.status(),200);
  const refreshed=page.waitForResponse(response=>{const url=new URL(response.url());return url.pathname==='/api/admin/overview'&&url.searchParams.get('fleet')==='1'&&!url.searchParams.get('search')&&response.ok()});
  await search.fill('');await refreshed;
 }
 await page.getByRole('button',{name:'Details for Bravo device',exact:true}).waitFor();
}
