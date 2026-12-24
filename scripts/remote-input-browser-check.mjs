import assert from 'node:assert/strict';
import {adminUiDefinition} from '../worker/pages.js';
import {normalizeLiveInput} from '../worker/live-input.js';
import {viewerControlScript} from '../worker/viewer-control.js';
import {liveInputClientScript} from '../worker/live-input-client.js';

// Exercise the actual browser listeners, control UI and input pump. The
// receiving socket is simulated so no keystrokes leave this test page.
export async function checkRemoteInput(browser, browserName) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/__input', route => route.fulfill({contentType:'text/html',
      body:'<canvas width="640" height="360"></canvas><button id="outside">Other app</button><button id="takeControl"></button><span id="controlState"></span><span id="inputTransportStatus"></span><button id="secureAttention"></button>'}));
    await page.goto('http://127.0.0.1:4178/__input');
    const source=adminUiDefinition.controller;
    const section=(from,to)=>{
      const start=source.indexOf(from),end=source.indexOf(to,start);
      assert.ok(start>=0&&end>start);
      return source.slice(start,end);
    };
    await page.evaluate(()=>{
      window.state={streaming:true,controlMode:'controller',security:{current:{role:'technician'}},
        selected:{id:'pc',agentVersion:'2.6.20'},pointerButton:'left',realtimeContext:{viewerId:'shared',inputReadyReported:true}};
      window.$=id=>document.getElementById(id);
      window.realtimeCurrent=()=>true;
      window.monitorInputPaused=()=>false;
      window.syncCapabilities=window.releaseTouchDrag=window.toast=()=>{};
      window.sent=[];window.acquisitions=[];
      window.api=async(path,options)=>{
        if(!path.endsWith('/control/acquire'))throw Error('Unexpected API call');
        acquisitions.push(JSON.parse(options.body));
        return {isController:true,mode:'controller',sharedInput:true};
      };
      window.WebSocket=class {
        readyState=1;bufferedAmount=0;
        constructor(url){
          if(url.searchParams.get('viewerId')!=='shared')throw Error('Lost shared input viewer');
          queueMicrotask(()=>this.receive({type:'input.ready'}));
        }
        receive(message){this.onmessage?.({data:JSON.stringify(message)});}
        close(){this.readyState=3;}
        send(value){
          const message=JSON.parse(value);
          if(message.type!=='input.batch')return;
          sent.push(...message.events);
          const blocked=window.rejectNext;
          window.rejectNext=false;
          queueMicrotask(()=>this.receive({type:'input.result',sequence:message.sequence,
            ok:!blocked,code:blocked?'INPUT_OS_BLOCKED':undefined}));
        }
      };
    });
    await page.addScriptTag({content:[
      viewerControlScript,liveInputClientScript,
      section('  async function commandForDevice(', '  function syncSafetyControls('),
      section('  function boundedPoint(', '  $("pointerMode").onclick='),
      `const surface=document.querySelector("canvas");
       installSurfaceInput(surface);installKeyboardCapture(surface);
       $("takeControl").onclick=()=>takeControl(false,false);
       updateControlState({mode:"controller",isController:true,sharedInput:true});`
    ].join('\n')});
    const surface=page.locator('canvas');
    await surface.click();
    await page.keyboard.down('Shift');
    await page.keyboard.press('Digit2');
    await page.keyboard.up('Shift');
    await surface.evaluate(el=>{
      for(const key of ['Unidentified','CapsLock','Process','AudioVolumeUp'])
        for(const type of ['keydown','keyup'])el.dispatchEvent(new KeyboardEvent(type,{key,code:key}));
    });
    await page.keyboard.down('Control');
    await page.locator('#outside').focus();
    await page.keyboard.up('Control');
    await surface.click({button:'right'});
    await page.keyboard.press('b');
    await page.waitForFunction(()=>sent.some(v=>v.key==='B'&&!v.pressed),null,{timeout:4000});
    const events=(await page.evaluate(()=>sent)).map(normalizeLiveInput);
    assert.deepEqual(events.filter(v=>v.action==='key-state').map(v=>v.key+(v.pressed?'+':'-')),
      ['SHIFT+','2+','2-','SHIFT-','CTRL+','CTRL-','B+','B-']);
    assert.deepEqual(events.filter(v=>v.action==='click').map(v=>v.button),['left','right']);
    await page.evaluate(()=>{window.rejectNext=true;});
    await page.keyboard.press('x');
    const retry=page.getByRole('button',{name:'Retry input',exact:true});
    await retry.waitFor({timeout:4000});
    const total=await page.evaluate(()=>sent.length);
    await page.keyboard.press('y');
    await retry.click();
    await page.waitForFunction(()=>document.getElementById('inputTransportStatus').textContent==='Live input');
    assert.equal(await page.evaluate(()=>sent.length),total,'Rejected input replayed on recovery');
    assert.deepEqual(await page.evaluate(()=>acquisitions),[{force:false,viewerId:'shared'}]);
    assert.equal(await page.locator('#controlState').textContent(),'Shared keyboard and mouse');
    assert.ok(await page.locator('#secureAttention').isDisabled());
    await surface.click();await page.keyboard.press('z');
    await page.waitForFunction(()=>sent.some(v=>v.key==='Z'&&!v.pressed),null,{timeout:4000});
    assert.deepEqual(errors,[]);
    console.log(browserName+' remote input passed with focus changes, unknown keys, pointer clicks and manual recovery of shared input.');
  } finally { await context.close(); }
}
