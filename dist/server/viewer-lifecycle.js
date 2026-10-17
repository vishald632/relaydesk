// This script runs inside the authenticated dashboard. Keeping lifecycle code in
// one module lets the regression harness exercise the same code shipped to users.
export const viewerLifecycleScript = String.raw`
  function reportViewerConnection(ctx,code,detail){
    if(typeof CustomEvent!=="function"||!window.dispatchEvent||!ctx||!ctx.deviceId)return;
    // Use fetch directly: telemetry must not open a login/reauthentication flow
    // or disturb the video lifecycle when its storage endpoint is unavailable.
    fetch("/api/admin/devices/"+encodeURIComponent(ctx.deviceId)+"/connection-events",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({viewerId:ctx.viewerId,generation:ctx.generation||0,code:code,detail:detail||{}}),signal:AbortSignal.timeout(4000)}).then(function(response){if(response.ok)window.dispatchEvent(new CustomEvent("relaydesk:connection-event"))}).catch(function(){});
  }
  function waitRealtime(ms){return new Promise(function(resolve){setTimeout(resolve,ms)})}
  function waitForIce(pc,timeout){
    if(pc.iceGatheringState==="complete")return Promise.resolve();
    return new Promise(function(resolve){
      var done=false;var settle=null;var timer=setTimeout(finish,timeout||5000);
      function finish(){if(done)return;done=true;clearTimeout(timer);clearTimeout(settle);pc.removeEventListener("icegatheringstatechange",changed);pc.removeEventListener("icecandidate",candidate);resolve()}
      function changed(){if(pc.iceGatheringState==="complete")finish()}
      function candidate(event){var c=event.candidate;if(c&&(c.type==="srflx"||c.type==="relay"||/ typ (srflx|relay)(?: |$)/.test(c.candidate||""))&&!settle)settle=setTimeout(finish,150)}
      pc.addEventListener("icegatheringstatechange",changed);
      pc.addEventListener("icecandidate",candidate);
      if(/ typ (srflx|relay)(?: |\r|\n|$)/.test(pc.localDescription&&pc.localDescription.sdp||""))candidate({candidate:{type:"srflx"}});
    });
  }
  function realtimeCurrent(ctx){return state.realtimeContext===ctx&&!ctx.closed&&state.selected&&state.selected.id===ctx.deviceId}
  function startupProgress(ctx,label){ctx.startupStage=label;if(!realtimeCurrent(ctx)||ctx.startupTimes&&ctx.startupTimes.first_frame!==undefined)return;var elapsed=((Date.now()-(ctx.startedAt||Date.now()))/1000).toFixed(1);$("viewerMode").textContent="Connecting · "+elapsed+" s · "+label;if($("streamStartup"))$("streamStartup").textContent=elapsed+" s · "+label;}
  function startupTiming(ctx,stage){
    if(stage==="first_frame"&&ctx.startupTimes&&ctx.startupTimes.first_frame!==undefined)return;
    ctx.startupTimes=ctx.startupTimes||{};ctx.startupTimes[stage]=Date.now()-(ctx.startedAt||Date.now());
    if(stage==="first_frame"){clearInterval(ctx.startupTimer);if($("streamStartup"))$("streamStartup").textContent=(ctx.startupTimes[stage]/1000).toFixed(2)+" s";toast("First screen received in "+(ctx.startupTimes[stage]/1000).toFixed(2)+" seconds.")}
    if(typeof window!=="undefined")window.relaydeskStartupTiming={deviceId:ctx.deviceId,generation:ctx.generation,times:Object.assign({},ctx.startupTimes),warmResume:!!ctx.warmResume};
  }
  function openRealtimeSignal(ctx){
    if(typeof WebSocket!=="function"||ctx.signalSocket)return;
    var url=new URL(realtimeUrl(ctx,"signal"),location.href);url.protocol=url.protocol==="https:"?"wss:":"ws:";
    try{var socket=new WebSocket(url);ctx.signalSocket=socket;socket.onmessage=function(){if(!realtimeCurrent(ctx))return;ctx.signalPending=true;if(ctx.wakeWait)ctx.wakeWait()};socket.onerror=function(){};socket.onclose=function(){if(ctx.signalSocket===socket)ctx.signalSocket=null;if(realtimeCurrent(ctx))ctx.signalRetry=setTimeout(function(){if(realtimeCurrent(ctx))openRealtimeSignal(ctx)},1000)};}catch(error){}
  }
  function waitRealtimeState(ctx,ms){
    if(ctx.signalPending){ctx.signalPending=false;return Promise.resolve()}
    return new Promise(function(resolve){var done=false;var timer=setTimeout(finish,ms);function finish(){if(done)return;done=true;ctx.signalPending=false;clearTimeout(timer);if(ctx.wakeWait===finish)ctx.wakeWait=null;resolve()}ctx.wakeWait=finish});
  }
  function checkRealtime(ctx){if(!realtimeCurrent(ctx))throw new Error("Viewer closed")}
  function checkRealtimePeer(ctx,pc){checkRealtime(ctx);if(ctx.pc!==pc)throw new Error("Viewer replaced")}
  function realtimeUrl(ctx,action){return "/api/admin/devices/"+encodeURIComponent(ctx.deviceId)+"/realtime/"+action}
  function realtimePost(ctx,action,body){
    var payload=Object.assign({},body||{});
    if(ctx.viewerId)payload.viewerId=ctx.viewerId;
    return api(realtimeUrl(ctx,action),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
  }
  function transientRealtimeError(error){return error&&(error.name==="TimeoutError"||error.name==="AbortError"||!error.status||error.status>=500)}
  function harmlessVideoPlayError(error){return error&&(error.name==="AbortError"||/interrupted by a new load request/i.test(error.message||""))}
  function releaseRealtimePeer(ctx){
    clearTimeout(ctx.disconnectTimer);ctx.disconnectTimer=null;
    // A transport can connect while media negotiation/decoding is incompatible.
    // If it never displayed a frame, recovery must try the media-only path once.
    if(ctx.transportChannel&&ctx.pc&&!ctx.pc.relaydeskFrameReported)ctx.transportDisabled=true;
    if(ctx.pc){ctx.pc.ontrack=null;ctx.pc.onconnectionstatechange=null;ctx.pc.close();ctx.pc=null}
    if(ctx.subscriberSessionId){
      fetch(realtimeUrl(ctx,"close"),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({subscriberSessionId:ctx.subscriberSessionId,viewerId:ctx.viewerId}),keepalive:true}).catch(function(){});
      ctx.subscriberSessionId="";
    }
    ctx.transportChannel=null;ctx.lastStats=null;ctx.statsPc=null;
    var video=$("realtimeScreen");video.onplaying=null;video.srcObject=null;video.hidden=true;
  }
  function finishRealtime(ctx,message){
    if(!realtimeCurrent(ctx))return;
    state.streaming=false;state.autoConnect=false;state.streamAction++;
    closeRealtimeViewer();releaseViewerWakeLock();showViewerFailure(new Error(message));syncViewerActionButtons();
  }
  function realtimeFailure(ctx,error){
    if(!realtimeCurrent(ctx))return;
    reportViewerConnection(ctx,"connection_failed",{httpStatus:error.status});
    if([401,403,404].includes(error.status)||/paused|expired or was disconnected|viewer expired/i.test(error.message||"")){
      finishRealtime(ctx,error.message);return;
    }
    reconnectRealtime(ctx);
  }
  async function renewRealtimeLease(ctx){
    if(!realtimeCurrent(ctx)||ctx.renewing)return;
    ctx.renewing=true;
    try{
      var status=await realtimePost(ctx,"keepalive",{generation:ctx.generation,summaryOnly:true});
      checkRealtime(ctx);ctx.leaseFailures=0;updateControlState(status.control);
      if(status.control&&status.control.mode==="available"&&ctx.hadControl){
        // Reacquire only if nobody else owns control; never force-take it.
        try{
          var control=await api("/api/admin/devices/"+encodeURIComponent(ctx.deviceId)+"/control/acquire",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({force:false}),signal:AbortSignal.timeout(10000)});
          if(realtimeCurrent(ctx))updateControlState(control);
        }catch(controlError){if(controlError.status===403)ctx.hadControl=false}
      }
      if(status.publisherSessionId&&ctx.publisherSessionId&&status.publisherSessionId!==ctx.publisherSessionId)reconnectRealtime(ctx);
    }catch(error){
      if(!realtimeCurrent(ctx))return;
      ctx.leaseFailures=(ctx.leaseFailures||0)+1;
      if(ctx.leaseFailures===1)reportViewerConnection(ctx,"signaling_delayed",{httpStatus:error.status});
      if(error.status===409){
        try{
          var fresh=await api(realtimeUrl(ctx,"state"),{signal:AbortSignal.timeout(10000)});checkRealtime(ctx);
          if(fresh.localPaused||!fresh.desiredActive){finishRealtime(ctx,fresh.localPaused?"Remote access was paused on this computer.":"Screen sharing ended. Reopen the remote screen to connect again.");return}
          if(fresh.generation!==ctx.generation){ctx.generation=fresh.generation;reportViewerConnection(ctx,"generation_changed");reconnectRealtime(ctx);return}
          if(/expired|disconnected/i.test(error.message||"")){finishRealtime(ctx,error.message);return}
        }catch(stateError){if(!transientRealtimeError(stateError))realtimeFailure(ctx,stateError)}
      }else if(!transientRealtimeError(error))realtimeFailure(ctx,error);
      // An HTTP/status or control-lease hiccup is not a WebRTC failure. Preserve
      // the peer; a confirmed media failure uses the separate recovery path.
    }finally{ctx.renewing=false}
  }
  function adaptiveSettings(ctx,level){
    var requested=ctx.requestedSettings||{fps:60,maxWidth:1920};
    var width=Number(requested.maxWidth)||3840;
    return {fps:level>0?Math.min(30,Number(requested.fps)||60):Number(requested.fps)||60,maxWidth:level>=3?Math.min(width,1280):level>=2?Math.min(width,1600):Number(requested.maxWidth)||0};
  }
  async function adaptRealtimeQuality(ctx,loss,latency){
    if(state.controlMode!=="controller"||ctx.adapting||!realtimeCurrent(ctx))return;
    var bad=loss>.10||latency!=null&&latency>700;
    ctx.badQualitySamples=bad?(ctx.badQualitySamples||0)+1:0;
    ctx.goodQualitySamples=!bad&&loss<.02&&(latency==null||latency<250)?(ctx.goodQualitySamples||0)+1:0;
    var level=ctx.adaptationLevel||0;
    var next=ctx.badQualitySamples>=3?Math.min(3,level+1):ctx.goodQualitySamples>=20?Math.max(0,level-1):level;
    if(next===level||Date.now()-(ctx.lastQualityChangeAt||0)<30000)return;
    ctx.adapting=true;
    try{
      await realtimePost(ctx,"keepalive",Object.assign({generation:ctx.generation,summaryOnly:true},adaptiveSettings(ctx,next)));
      if(realtimeCurrent(ctx)){ctx.adaptationLevel=next;ctx.lastQualityChangeAt=Date.now();ctx.badQualitySamples=0;ctx.goodQualitySamples=0;reportViewerConnection(ctx,"quality_adapted",{adaptationLevel:next,latencyMs:latency,lossPercent:loss*100})}
    }catch(error){}finally{ctx.adapting=false}
  }
  async function updateRealtimeStats(ctx){
    var pc=ctx.pc;
    if(!realtimeCurrent(ctx)||!pc||pc.connectionState!=="connected"||ctx.statsPc===pc)return;
    ctx.statsPc=pc;
    try{
      var stats=await pc.getStats();checkRealtimePeer(ctx,pc);
      var inbound=null;var pair=null;
      stats.forEach(function(report){if(report.type==="inbound-rtp"&&(report.kind==="video"||report.mediaType==="video"))inbound=report;if(report.type==="candidate-pair"&&report.state==="succeeded"&&(report.nominated||report.selected))pair=report});
      var video=$("realtimeScreen");
      var decoded=inbound&&inbound.framesDecoded;
      var hasFrame=Number(decoded||0)>0||video.videoWidth>0&&video.readyState>=2;
      if(!hasFrame){
        ctx.noMediaSince=ctx.noMediaSince||Date.now();
        $("viewerMode").className="pill info viewer-badge";$("viewerMode").textContent="Auto HD · waiting for video frames";
        $("adaptiveState").className="pill info";$("adaptiveState").textContent="Checking video";$("streamFps").textContent="0 FPS";
        if(Date.now()-ctx.noMediaSince>=15000)recoverRealtimeVideo(ctx,"No video frames reached the viewer.");
        return;
      }
      ctx.noMediaSince=0;
      if(!inbound)return; // Safari may display video before exposing RTP statistics.
      var candidate=pair&&stats.get(pair.localCandidateId);var path="Cloudflare SFU";
      if(candidate&&candidate.candidateType==="relay"){
        var protocol=String(candidate.relayProtocol||candidate.protocol||"").toUpperCase();
        path=String(candidate.url||"").indexOf("turns:")===0?"TURN/TLS":protocol==="TCP"?"TURN/TCP":"TURN/UDP";
      }
      if($("streamPath"))$("streamPath").textContent=path;
      var previous=ctx.lastStats;var elapsed=previous&&inbound.timestamp>previous.timestamp?inbound.timestamp-previous.timestamp:0;
      var fps=inbound.framesPerSecond;
      if(fps==null&&elapsed&&decoded!=null&&previous.framesDecoded!=null)fps=Math.max(0,(decoded-previous.framesDecoded)*1000/elapsed);
      var bitrate=elapsed?Math.max(0,(Number(inbound.bytesReceived||0)-previous.bytesReceived)*8000/elapsed):0;
      var latency=pair&&pair.currentRoundTripTime!=null?Math.round(pair.currentRoundTripTime*1000):null;
      var lost=previous?Math.max(0,Number(inbound.packetsLost||0)-previous.packetsLost):0;
      var received=previous?Math.max(0,Number(inbound.packetsReceived||0)-previous.packetsReceived):0;
      var loss=lost+received>0?lost/(lost+received):0;
      var framesAdvanced=!previous||decoded!=null&&decoded>previous.framesDecoded;
      var packetsAdvanced=previous&&Number(inbound.bytesReceived||0)>previous.bytesReceived;
      if(framesAdvanced){ctx.lastDecodedAt=Date.now();ctx.subscriberRecoveryCount=0}
      // A connected peer holding a decoded static desktop is healthy, even when
      // all byte/frame counters stay still. Rebuild only a confirmed decoder stall.
      if(decoded!=null&&packetsAdvanced&&!framesAdvanced&&Date.now()-(ctx.lastDecodedAt||Date.now())>20000){recoverRealtimeVideo(ctx,"Video packets arrived but decoding stalled.");return}
      ctx.lastStats={timestamp:inbound.timestamp,framesDecoded:decoded,bytesReceived:Number(inbound.bytesReceived||0),packetsLost:Number(inbound.packetsLost||0),packetsReceived:Number(inbound.packetsReceived||0)};
      await adaptRealtimeQuality(ctx,loss,latency);checkRealtimePeer(ctx,pc);
      var rounded=fps==null?null:Math.round(fps);var resolution=inbound.frameWidth?inbound.frameWidth+"×"+inbound.frameHeight:video.videoWidth+"×"+video.videoHeight;
      var quality=!packetsAdvanced&&!framesAdvanced?"Stable":rounded>=45&&(!latency||latency<220)&&loss<.03?"Excellent":rounded>=28&&loss<.08?"Good":"Adapting";
      var tone=quality==="Adapting"?"info":"good";
      $("viewerMode").className="pill "+tone+" viewer-badge";$("viewerMode").textContent="Auto HD · "+quality+" · "+resolution;
      $("adaptiveState").className="pill "+tone;$("adaptiveState").textContent=quality;
      $("streamResolution").textContent=resolution;$("streamFps").textContent=rounded==null?"—":rounded+" FPS";
      $("streamBitrate").textContent=bitrate?(bitrate/1000000).toFixed(2)+" Mbps":quality==="Stable"?"Static screen":"Measuring";
      $("streamLatency").textContent=latency==null?"—":latency+" ms";$("streamPacketLoss").textContent=(loss*100).toFixed(loss>.01?1:2)+"%";
      updateMonitorPreview();
    }catch(error){}finally{if(ctx.statsPc===pc)ctx.statsPc=null}
  }
  function createRealtimePeer(ctx){
    var pc=new RTCPeerConnection(rtcConfig);ctx.pc=pc;state.realtimePc=pc;ctx.lastStats=null;ctx.lastDecodedAt=Date.now();
      pc.ontrack=function(event){
        if(!realtimeCurrent(ctx)||ctx.pc!==pc)return;
        var video=$("realtimeScreen"),stream=event.streams&&event.streams[0];
        video.onplaying=function(){if(realtimeCurrent(ctx)&&ctx.pc===pc){$("viewerEmpty").hidden=true;applyViewerScale();if(!pc.relaydeskFrameReported){pc.relaydeskFrameReported=true;startupTiming(ctx,"first_frame");reportViewerConnection(ctx,"first_frame",{width:video.videoWidth,height:video.videoHeight,startupMs:ctx.startupTimes.first_frame,startupStages:ctx.startupTimes,warmResume:!!ctx.warmResume})}}};
        function playTrack(){
          if(!realtimeCurrent(ctx)||ctx.pc!==pc)return;
          if(!stream)stream=new MediaStream([event.track]);
          if(video.srcObject!==stream)video.srcObject=stream;
          video.hidden=false;$("agentScreen").hidden=true;
          video.play().catch(function(error){if(realtimeCurrent(ctx)&&ctx.pc===pc&&!harmlessVideoPlayError(error))toast("Tap the screen to resume video playback.",true)});
        }
        // Follow the WebRTC reception pattern: attach when packets unmute the
        // track, and preserve its native stream when the SFU supplies one.
        event.track.onunmute=playTrack;if(!event.track.muted)playTrack();
        event.track.onended=function(){if(realtimeCurrent(ctx)&&ctx.pc===pc)reconnectRealtime(ctx)};
      };
    return pc;
  }
  function waitForPreparedTransport(ctx,pc){
    if(pc.connectionState==="connected")return Promise.resolve();
    return new Promise(function(resolve,reject){
      var timer=setTimeout(function(){finish(new Error("Browser transport preparation timed out."))},10000);
      function finish(error){clearTimeout(timer);pc.removeEventListener("connectionstatechange",changed);error?reject(error):resolve()}
      function changed(){if(!realtimeCurrent(ctx)||ctx.pc!==pc)finish(new Error("Viewer closed"));else if(pc.connectionState==="connected")finish();else if(["failed","closed"].includes(pc.connectionState))finish(new Error("Browser transport preparation failed."))}
      pc.addEventListener("connectionstatechange",changed);changed();
    });
  }
  async function prepareRealtimeTransport(ctx,iceReady){
    await iceReady;checkRealtime(ctx);
    var pc=createRealtimePeer(ctx),prepared=null;
    try{
      prepared=await realtimePost(ctx,"subscribe",{prepareOnly:true,transport:true});
      if(!realtimeCurrent(ctx)||ctx.pc!==pc){
        if(prepared.preparedSessionId)fetch(realtimeUrl(ctx,"close"),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({subscriberSessionId:prepared.preparedSessionId,viewerId:ctx.viewerId}),keepalive:true}).catch(function(){});
        throw new Error("Viewer closed");
      }
      ctx.subscriberSessionId=prepared.preparedSessionId;
      if(!prepared.preparedSessionId||!Number.isInteger(prepared.dataChannelId)||!prepared.sessionDescription)throw new Error("Browser transport preparation is unavailable.");
      ctx.transportChannel=pc.createDataChannel("server-events",{negotiated:true,id:prepared.dataChannelId});
      await pc.setRemoteDescription(prepared.sessionDescription);checkRealtimePeer(ctx,pc);
      await pc.setLocalDescription(await pc.createAnswer());await waitForIce(pc,5000);checkRealtimePeer(ctx,pc);
      startupTiming(ctx,"transport_candidates_ready");
      await realtimePost(ctx,"answer",{subscriberSessionId:prepared.preparedSessionId,transportOnly:true,sessionDescription:pc.localDescription});checkRealtimePeer(ctx,pc);
      await waitForPreparedTransport(ctx,pc);checkRealtimePeer(ctx,pc);
      startupTiming(ctx,"browser_transport_ready");
      return {preparedSessionId:prepared.preparedSessionId,pc:pc,connected:true,receivedAt:Date.now()};
    }catch(error){
      if(ctx.pc===pc)releaseRealtimePeer(ctx);
      if(realtimeCurrent(ctx))ctx.transportDisabled=true;
      return {error:error};
    }
  }
  async function connectRealtime(ctx){
    ctx.reconnecting=true;
    try{
      var ready=null;openRealtimeSignal(ctx);
      var iceReady=ctx.iceReady||(ctx.iceReady=loadIceConfiguration());
      // Cold starts negotiate both endpoints concurrently. Warm resumes keep the
      // shorter existing media-only path instead of adding a transport round trip.
      var preparation=ctx.warmResume||ctx.transportDisabled?realtimePost(ctx,"subscribe",{prepareOnly:true}).then(function(value){value.receivedAt=Date.now();return value}).catch(function(){return null}):prepareRealtimeTransport(ctx,iceReady).catch(function(error){return {error:error}});
      startupProgress(ctx,"Preparing secure connections");
      for(var attempt=0,deadline=Date.now()+30000;attempt<120&&Date.now()<deadline;attempt++){
        checkRealtime(ctx);
        try{ready=await api(realtimeUrl(ctx,"state")+"?startup=1",{signal:AbortSignal.timeout(10000)})}
        catch(error){if(!transientRealtimeError(error))throw error;await waitRealtime(1500);continue}
        checkRealtime(ctx);updateControlState(ready.control);
        if(ready.localPaused||!ready.desiredActive){var ended=new Error(ready.localPaused?"Remote access was paused on this computer.":"This screen stream has stopped.");ended.status=409;throw ended}
        ctx.generation=ready.generation;
        if(ready.publisherReady)break;
        await waitRealtimeState(ctx,ctx.signalSocket&&ctx.signalSocket.readyState===1?1000:500);
      }
      if(!ready||!ready.publisherReady)throw new Error(ready&&ready.lastError||"The desktop agent is still preparing video. Retrying automatically.");
      startupTiming(ctx,"publisher_ready");checkRealtime(ctx);await iceReady;checkRealtime(ctx);
      var prepared=await preparation;checkRealtime(ctx);
      if(prepared&&prepared.error){
        if([401,403,404].includes(prepared.error.status))throw prepared.error;
        prepared=null;startupTiming(ctx,"transport_fallback");
      }
      var pc=prepared&&prepared.connected?prepared.pc:createRealtimePeer(ctx);checkRealtimePeer(ctx,pc);
      startupProgress(ctx,"SFU subscription");
      var subscription=await realtimePost(ctx,"subscribe",prepared&&(prepared.connected||Date.now()-prepared.receivedAt<10000)?{preparedSessionId:prepared.preparedSessionId}:{});
      if(!realtimeCurrent(ctx)||ctx.pc!==pc){
        fetch(realtimeUrl(ctx,"close"),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({subscriberSessionId:subscription.subscriberSessionId,viewerId:ctx.viewerId}),keepalive:true}).catch(function(){});
        throw new Error("Viewer closed");
      }
      ctx.subscriberSessionId=subscription.subscriberSessionId;ctx.publisherSessionId=subscription.publisherSessionId;
      startupTiming(ctx,"subscribed");
      await pc.setRemoteDescription(subscription.sessionDescription);checkRealtimePeer(ctx,pc);
      startupProgress(ctx,"Browser network negotiation");
      await pc.setLocalDescription(await pc.createAnswer());if(!prepared||!prepared.connected)await waitForIce(pc,5000);checkRealtimePeer(ctx,pc);
      startupTiming(ctx,"browser_candidates_ready");
      startupProgress(ctx,"SFU answer");
      await realtimePost(ctx,"answer",{subscriberSessionId:ctx.subscriberSessionId,sessionDescription:pc.localDescription});checkRealtimePeer(ctx,pc);
      startupTiming(ctx,"answer_accepted");startupProgress(ctx,"Waiting for video");
      await new Promise(function(resolve,reject){
        var connectedOnce=false;var timer=setTimeout(function(){reject(new Error("The high-resolution video path timed out."))},15000);
        function changed(){
          if(!realtimeCurrent(ctx)||ctx.pc!==pc){clearTimeout(timer);reject(new Error("Viewer closed"));return}
          if(pc.connectionState==="connected"){clearTimeout(timer);clearTimeout(ctx.disconnectTimer);ctx.disconnectTimer=null;connectedOnce=true;resolve()}
          else if(pc.connectionState==="disconnected"){
            if(!connectedOnce)return;
            reportViewerConnection(ctx,"network_interrupted");
            if(!ctx.disconnectTimer)ctx.disconnectTimer=setTimeout(function(){ctx.disconnectTimer=null;if(realtimeCurrent(ctx)&&ctx.pc===pc&&pc.connectionState==="disconnected")reconnectRealtime(ctx)},15000);
          }else if(["failed","closed"].includes(pc.connectionState)){
            clearTimeout(timer);reject(new Error("Video connection interrupted."));if(connectedOnce)reconnectRealtime(ctx);
          }
        }
        pc.onconnectionstatechange=changed;changed();
      });
      checkRealtimePeer(ctx,pc);state.autoConnectFailures=0;state.nextAutoConnectAt=0;requestViewerWakeLock();
    }finally{ctx.reconnecting=false}
  }
  function reconnectRealtime(ctx){
    if(!realtimeCurrent(ctx)||ctx.reconnecting||ctx.publisherRestarting)return;
    ctx.reconnecting=true;releaseRealtimePeer(ctx);ctx.retryCount=(ctx.retryCount||0)+1;
    reportViewerConnection(ctx,"recovery_started",{attempt:ctx.retryCount});
    var delay=Math.min(15000,1000*Math.pow(1.65,Math.min(ctx.retryCount,6)));
    $("viewerEmpty").hidden=false;$("viewerEmpty").innerHTML='<strong>Reconnecting video</strong><p>The session remains enrolled. RelayDesk is restoring the network path.</p>';
    $("viewerMode").className="pill info viewer-badge";$("viewerMode").textContent="Auto HD reconnecting…";
    $("adaptiveState").className="pill info";$("adaptiveState").textContent="Reconnecting";
    if($("streamPath"))$("streamPath").textContent="Reconnecting";
    ctx.reconnectTimer=setTimeout(async function(){
      if(!realtimeCurrent(ctx))return;
      try{await connectRealtime(ctx);ctx.retryCount=0}
      catch(error){ctx.reconnecting=false;if(error.status===409&&/stopped|paused/i.test(error.message||""))finishRealtime(ctx,error.message);else realtimeFailure(ctx,error)}
    },delay);
  }
  function recoverRealtimeVideo(ctx,reason){
    if(!realtimeCurrent(ctx)||ctx.reconnecting||ctx.publisherRestarting)return;
    reportViewerConnection(ctx,/No video frames/.test(reason)?"video_wait_timeout":"decoder_stall");
    ctx.noMediaSince=0;ctx.lastDecodedAt=Date.now();ctx.subscriberRecoveryCount=(ctx.subscriberRecoveryCount||0)+1;
    if(ctx.subscriberRecoveryCount<=2||state.controlMode!=="controller"||Date.now()-(ctx.lastPublisherRestartAt||0)<60000){reconnectRealtime(ctx);return}
    restartRealtimePublisher(ctx,reason);
  }
  async function restartRealtimePublisher(ctx,reason){
    if(!realtimeCurrent(ctx)||ctx.publisherRestarting||state.controlMode!=="controller")return;
    reportViewerConnection(ctx,"publisher_restart");
    ctx.publisherRestarting=true;ctx.reconnecting=true;ctx.lastPublisherRestartAt=Date.now();releaseRealtimePeer(ctx);
    var failed=null;
    try{
      var response=await realtimePost(ctx,"start",Object.assign({},ctx.requestedSettings,{restartPublisher:true}));checkRealtime(ctx);
      ctx.generation=response.generation;ctx.viewerId=response.viewerId;ctx.publisherSessionId="";
      await connectRealtime(ctx);ctx.retryCount=0;
    }catch(error){failed=error}
    finally{ctx.publisherRestarting=false;ctx.reconnecting=false;if(failed)realtimeFailure(ctx,failed)}
  }
  async function startRealtimeStream(deviceId,settings,ticket){
    var ctx={deviceId:deviceId,viewerId:crypto.randomUUID(),generation:null,closed:false,pc:null,subscriberSessionId:"",reconnecting:true,publisherRestarting:false,retryCount:0,reconnectTimer:null,disconnectTimer:null,noMediaSince:0,lastDecodedAt:Date.now(),subscriberRecoveryCount:0,lastPublisherRestartAt:0,requestedSettings:Object.assign({},settings),adaptationLevel:0};
    if(typeof popupLaunchViewerId==="string"&&popupLaunchViewerId){ctx.viewerId=popupLaunchViewerId;popupLaunchViewerId=""}
    ctx.startedAt=state.connectionClickedAt||Date.now();ctx.startupTimes=Object.assign({},typeof popupStartupStages==="undefined"?{}:popupStartupStages);ctx.iceReady=loadIceConfiguration();
    if($("streamStartup"))$("streamStartup").textContent="Measuring…";
    state.realtimeContext=ctx;state.realtimeMode=true;state.streaming=true;syncViewerActionButtons();stopFrameLoop();openRealtimeSignal(ctx);
    reportViewerConnection(ctx,"connecting");
    $("agentScreen").hidden=true;$("realtimeScreen").hidden=true;$("viewerEmpty").hidden=false;
    $("viewerEmpty").innerHTML='<strong>Starting Auto HD</strong><p>The background desktop agent is preparing the secure video path.</p>';
    $("viewerMode").className="pill info viewer-badge";$("viewerMode").textContent="Auto HD connecting…";
    $("adaptiveState").className="pill info";$("adaptiveState").textContent="Connecting";
    startupProgress(ctx,"Starting publisher");ctx.startupTimer=setInterval(function(){startupProgress(ctx,ctx.startupStage||"Connecting")},1000);
    startupTiming(ctx,"start_requested");
    settings=Object.assign({},settings,{viewOnly:!!state.viewerReadOnly});
    var launch=state.launchStart;state.launchStart=null;
    var response=launch?await launch.catch(function(){return realtimePost(ctx,"start",settings)}):await realtimePost(ctx,"start",settings);if(launch&&response.__requestTiming&&state.requestTimings){state.requestTimings.push(response.__requestTiming);window.relaydeskRequestTimings=state.requestTimings}ctx.generation=response.generation;ctx.viewerId=response.viewerId;ctx.hadControl=!!(response.control&&response.control.isController);
    ctx.warmResume=!!response.warmResume;
    startupTiming(ctx,"start_accepted");
    updateControlState(response.control);
    if(!realtimeCurrent(ctx)||ticket!==state.streamAction){fetch(realtimeUrl(ctx,"stop"),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({generation:ctx.generation,viewerId:ctx.viewerId}),keepalive:true}).catch(function(){});return}
    ctx.leaseTimer=setInterval(function(){renewRealtimeLease(ctx)},5000);
    ctx.statsTimer=setInterval(function(){updateRealtimeStats(ctx)},2000);
    try{await connectRealtime(ctx);ctx.retryCount=0}
    catch(error){ctx.reconnecting=false;if(error.status===409&&/paused|stopped/i.test(error.message||""))throw error;realtimeFailure(ctx,error)}
  }
`;
