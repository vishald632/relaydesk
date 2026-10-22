import assert from 'node:assert/strict';
import {viewerControlScript} from '../worker/viewer-control.js';
import {viewerLifecycleScript} from '../worker/viewer-lifecycle.js';

// Real browser WebRTC, with a second local peer standing in for the SFU.
// No provider credentials or production media are used in this compatibility test.
export async function checkParallelTransport(browser,browserName){
  for(const fixture of [{streamless:false},{streamless:true},{streamless:false,mobile:true},{streamless:true,mobile:true,blocked:true}]){
  const {streamless,mobile=false,blocked=false}=fixture;
  const context=await browser.newContext(mobile?{viewport:{width:390,height:844},hasTouch:true}:{});
  try{
    const page=await context.newPage();
    await page.route('**/__transport-fixture',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'}));
    await page.goto('http://127.0.0.1:4178/__transport-fixture');
    await page.addScriptTag({content:viewerLifecycleScript+viewerControlScript});
    await page.evaluate(({streamless,mobile,blocked})=>{window.runParallelFixture=async()=>{
      const elements=new Map(),operations=[],playbackErrors=[];
      let resumeAllowed=!blocked,blockedPlayAttempts=0;const originalPlay=HTMLMediaElement.prototype.play;
      const nativeSource=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,"srcObject");
      const heldSources=new WeakMap();
      HTMLMediaElement.prototype.play=function(){if(!resumeAllowed){blockedPlayAttempts++;this.pause();return Promise.reject(new DOMException("Fixture requires a tap","NotAllowedError"));}if(heldSources.has(this))nativeSource.set.call(this,heldSources.get(this));const playing=originalPlay.call(this);playing.catch(error=>playbackErrors.push(error.name+': '+error.message));return playing};
      window.$=id=>{
        if(!elements.has(id)){const el=document.createElement(id==='realtimeScreen'?'video':id==='resumeVideo'?'button':'div');el.id=id;if(id==='realtimeScreen'){el.muted=true;el.autoplay=!blocked;el.playsInline=true;
          // WebKit can auto-start a MediaStream before play() is called. A
          // deterministic policy fixture must withhold native attachment too;
          // the production setter still sees the same native stream identity.
          if(blocked)Object.defineProperty(el,'srcObject',{configurable:true,get(){return heldSources.has(this)?heldSources.get(this):nativeSource.get.call(this)},set(value){heldSources.set(this,value);if(resumeAllowed||!value)nativeSource.set.call(this,value)}});
        }if(id==='resumeVideo'){el.hidden=true;el.textContent="Tap to display screen";el.addEventListener("click",()=>{resumeAllowed=true},true)}document.body.append(el);elements.set(id,el)}
        return elements.get(id);
      };
      const ctx={deviceId:'fixture',viewerId:'viewer-fixture',generation:1,startedAt:Date.now(),closed:false};
      window.liveInput={deviceId:'',start(){},stop(){}};window.syncCapabilities=()=>{};
      window.state={selected:{id:'fixture'},realtimeContext:ctx,controlMode:mobile?'view-only':'controller',viewerReadOnly:mobile,acquireAfterVideo:mobile};
      window.rtcConfig={iceServers:[]};window.loadIceConfiguration=async()=>{};
      for(const name of ['applyViewerScale','toast','requestViewerWakeLock'])window[name]=()=>{};
      window.WebSocket=undefined;window.fetch=async()=>({ok:true});
      const sfu=new RTCPeerConnection({iceServers:[]});
      const gather=pc=>pc.iceGatheringState==='complete'?Promise.resolve():new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('Fixture candidate gathering timed out')),8000);
        pc.addEventListener('icegatheringstatechange',()=>{if(pc.iceGatheringState==='complete'){clearTimeout(timer);resolve()}});
      });
      const transportConnected=new Promise((resolve,reject)=>{
        sfu.addEventListener('connectionstatechange',()=>{if(sfu.connectionState==='connected')resolve();else if(sfu.connectionState==='failed')reject(Error('Fixture transport failed'))});
      });
      let mediaTimer;
      window.api=async(path,options)=>{
        const body=JSON.parse(options?.body||'{}');
        if(path.endsWith('/control/acquire')){if(ctx.startupTimes?.first_frame===undefined)throw Error('Control requested before first display');if(body.force!==false)throw Error('Unexpected force takeover');operations.push('acquire_control');return {mode:'controller',isController:true}};
        if(path.includes('/state')){
          // The publisher is deliberately withheld until the browser transport
          // connects: a serial implementation would deadlock and fail this test.
          await transportConnected;operations.push('publisher_ready');
          return {generation:1,desiredActive:true,publisherReady:true,control:{mode:'controller'}};
        }
        if(body.prepareOnly){
          operations.push('transport_offer');
          sfu.createDataChannel('server-events',{negotiated:true,id:7});
          await sfu.setLocalDescription(await sfu.createOffer());await gather(sfu);
          return {preparedSessionId:'prepared-fixture',dataChannelId:7,sessionDescription:sfu.localDescription};
        }
        if(path.endsWith('/answer')){
          await sfu.setRemoteDescription(body.sessionDescription);
          operations.push(body.transportOnly?'transport_answer':'media_answer');return {ok:true};
        }
        if(path.endsWith('/subscribe')){
          operations.push('media_offer');
          const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;document.body.append(canvas);let frame=0;
          const draw=()=>{const paint=canvas.getContext('2d');paint.fillStyle='hsl('+(frame++%360)+',60%,40%)';paint.fillRect(0,0,320,180)};draw();mediaTimer=setInterval(draw,40);
          const stream=canvas.captureStream(25);sfu.addTrack(stream.getVideoTracks()[0],...(streamless?[]:[stream]));
          await sfu.setLocalDescription(await sfu.createOffer());await gather(sfu);
          return {subscriberSessionId:'prepared-fixture',publisherSessionId:'publisher-fixture',sessionDescription:sfu.localDescription};
        }
        throw Error('Unexpected fixture API: '+path);
      };
      try{
        await Promise.race([connectRealtime(ctx),new Promise((_,reject)=>setTimeout(()=>reject(Error('Parallel connection timed out '+JSON.stringify({operations,times:ctx.startupTimes,stage:ctx.startupStage,peer:ctx.pc?.connectionState}))),20000))]);
        const deadline=Date.now()+10000;
        while(ctx.startupTimes?.first_frame===undefined&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,50));
        const stats=await ctx.pc.getStats(),sent=await sfu.getStats();
        return {operations,blockedPlayAttempts,times:ctx.startupTimes,connected:ctx.pc.connectionState,channel:ctx.transportChannel.id,readOnly:state.viewerReadOnly,controlMode:state.controlMode,resumeHidden:$('resumeVideo').hidden,width:$('realtimeScreen').videoWidth,playbackErrors,video:{paused:$('realtimeScreen').paused,readyState:$('realtimeScreen').readyState,error:$('realtimeScreen').error?.message},received:[...stats.values()].filter(s=>s.type==='inbound-rtp'||s.type==='codec'),sent:[...sent.values()].filter(s=>s.type==='outbound-rtp'||s.type==='codec')};
      }finally{clearInterval(mediaTimer);ctx.closed=true;ctx.pc?.close();sfu.close();HTMLMediaElement.prototype.play=originalPlay}
    };
    const button=document.createElement('button');button.id='fixtureConnect';button.textContent='Connect';button.onclick=()=>{window.parallelFixtureResult=window.runParallelFixture()};document.body.append(button);
    },fixture);
    // Reproduce the real Connect gesture, including WebKit media activation.
    await page.click('#fixtureConnect');
    if(blocked){await page.locator('#resumeVideo').waitFor({state:'visible',timeout:25000});await page.click('#resumeVideo')}
    const result=await page.evaluate(()=>window.parallelFixtureResult);
    assert.equal(result.connected,'connected');assert.equal(result.channel,7);
    assert.equal(result.width,320,JSON.stringify(result));assert.ok(result.times.first_frame>=0);
    assert.equal(result.operations.filter(item=>item==='acquire_control').length,mobile?1:0,JSON.stringify(result));
    if(mobile){assert.equal(result.readOnly,false);assert.equal(result.controlMode,'controller')}
    if(blocked){assert.ok(result.blockedPlayAttempts>0,"Permission fixture did not reject playback");assert.equal(result.resumeHidden,true);}
    assert.ok(result.operations.indexOf('transport_answer')<result.operations.indexOf('publisher_ready'));
    assert.ok(result.operations.indexOf('publisher_ready')<result.operations.indexOf('media_offer'));
    assert.ok(result.times.browser_transport_ready<=result.times.subscribed);
    console.log(`${browserName} (streamless=${streamless}, mobile=${mobile}, gestureResume=${blocked}): real local WebRTC transport preparation, video renegotiation and first-frame playback passed (not a Cloudflare/production speed test).`);
  }finally{await context.close()}
  }
}
