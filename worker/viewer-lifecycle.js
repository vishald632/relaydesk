import { DASHBOARD_VERSION } from "./release-metadata.js";

// This script runs inside the authenticated dashboard. Keeping lifecycle code in
// one module lets the regression harness exercise the same code shipped to users.
export const viewerLifecycleScript = String.raw`
  function reportViewerConnection(ctx,code,detail){
    if(typeof CustomEvent!=="function"||!window.dispatchEvent||!ctx||!ctx.deviceId)return;
    // Use fetch directly: telemetry must not open a login/reauthentication flow
    // or disturb the video lifecycle when its storage endpoint is unavailable.
    var eventPath="/api/admin/devices/"+encodeURIComponent(ctx.deviceId)+"/connection-events";
    fetch(typeof scopedSupportUrl==="function"?scopedSupportUrl(eventPath):eventPath,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({viewerId:ctx.viewerId,generation:ctx.generation||0,code:code,detail:detail||{}}),signal:AbortSignal.timeout(4000)}).then(function(response){if(response.ok)window.dispatchEvent(new CustomEvent("relaydesk:connection-event"))}).catch(function(){});
  }
  function waitRealtime(ms){return new Promise(function(resolve){setTimeout(resolve,ms)})}
  function waitForIce(pc,timeout){
    if(pc.iceGatheringState==="complete")return Promise.resolve();
    return new Promise(function(resolve){
      var done=false;var settle=null;var timer=setTimeout(finish,timeout||5000);
      function finish(){if(done)return;done=true;clearTimeout(timer);clearTimeout(settle);pc.removeEventListener("icegatheringstatechange",changed);pc.removeEventListener("icecandidate",candidate);resolve()}
      function changed(){if(pc.iceGatheringState==="complete")finish()}
      function candidate(event){var c=event.candidate;if(!pc.relaydeskRelayOnly&&c&&(c.type==="srflx"||c.type==="relay"||/ typ (srflx|relay)(?: |$)/.test(c.candidate||""))&&!settle)settle=setTimeout(finish,150)}
      pc.addEventListener("icegatheringstatechange",changed);
      pc.addEventListener("icecandidate",candidate);
      if(/ typ (srflx|relay)(?: |\r|\n|$)/.test(pc.localDescription&&pc.localDescription.sdp||""))candidate({candidate:{type:"srflx"}});
    });
  }
  function realtimeCurrent(ctx){return state.realtimeContext===ctx&&!ctx.closed&&state.selected&&state.selected.id===ctx.deviceId}
  function startupProgress(ctx,label){ctx.startupStage=label;if(!realtimeCurrent(ctx)||ctx.startupTimes&&ctx.startupTimes.first_frame!==undefined)return;var elapsed=((Date.now()-(ctx.startedAt||Date.now()))/1000).toFixed(1);$("viewerMode").textContent="Connecting · "+elapsed+" s · "+label;if($("streamStartup"))$("streamStartup").textContent=elapsed+" s · "+label;}
  function startupTiming(ctx,stage){
    if((stage==="first_frame"||stage==="input_ready")&&ctx.startupTimes&&ctx.startupTimes[stage]!==undefined)return;
    ctx.startupTimes=ctx.startupTimes||{};ctx.startupTimes[stage]=Date.now()-(ctx.startedAt||Date.now());
    if(stage==="first_frame"){clearInterval(ctx.startupTimer);if($("streamStartup"))$("streamStartup").textContent=(ctx.startupTimes[stage]/1000).toFixed(2)+" s";toast("First screen received in "+(ctx.startupTimes[stage]/1000).toFixed(2)+" seconds.")}
    if(typeof window!=="undefined")window.relaydeskStartupTiming={deviceId:ctx.deviceId,generation:ctx.generation,times:Object.assign({},ctx.startupTimes),warmResume:!!ctx.warmResume};
  }
  // A readiness notice avoids a status round trip, not an authorization check.
  // Only the generation-matched, recent warm-start notice is eligible. The
  // subscription endpoint independently validates lease, pause and publisher.
  function notePublisherSignal(ctx, message){
    if(message?.type!=="publisher.changed")return;
    var generation=Number(message.generation);
    if(!Number.isInteger(generation)||generation<=0)return;
    if(message.ready===true)ctx.publisherReadyHint={generation:generation,receivedAt:Date.now()};
    else if(ctx.publisherReadyHint?.generation===generation)ctx.publisherReadyHint=null;
  }
  function consumePublisherHint(ctx){
    var hint=ctx.publisherReadyHint;
    if(!ctx.warmResume||ctx.startupTimes?.first_frame!==undefined||!hint||hint.generation!==ctx.generation||Date.now()-hint.receivedAt>2000||Date.now()<hint.receivedAt)return false;
    ctx.publisherReadyHint=null;return true;
  }
  function openRealtimeSignal(ctx){
    if(typeof WebSocket!=="function"||ctx.signalSocket)return;
    var url=new URL(realtimeUrl(ctx,"signal"),location.href);url.protocol=url.protocol==="https:"?"wss:":"ws:";
    try{var socket=new WebSocket(url);ctx.signalSocket=socket;socket.onmessage=function(event){if(!realtimeCurrent(ctx))return;try{var signal=JSON.parse(event.data),message=signal.message||signal;notePublisherSignal(ctx,message);if(typeof monitorCaptureReady==="function")monitorCaptureReady(ctx,message)}catch(error){}ctx.signalPending=true;if(ctx.wakeWait)ctx.wakeWait()};socket.onerror=function(){};socket.onclose=function(){if(ctx.signalSocket===socket)ctx.signalSocket=null;if(realtimeCurrent(ctx))ctx.signalRetry=setTimeout(function(){if(realtimeCurrent(ctx))openRealtimeSignal(ctx)},1000)};}catch(error){}
  }
  function waitRealtimeState(ctx,ms){
    if(ctx.signalPending){ctx.signalPending=false;return Promise.resolve()}
    return new Promise(function(resolve){var done=false;var timer=setTimeout(finish,ms);function finish(){if(done)return;done=true;ctx.signalPending=false;clearTimeout(timer);if(ctx.wakeWait===finish)ctx.wakeWait=null;resolve()}ctx.wakeWait=finish});
  }
  function checkRealtime(ctx){if(!realtimeCurrent(ctx))throw new Error("Viewer closed")}
  function checkRealtimePeer(ctx,pc){checkRealtime(ctx);if(ctx.pc!==pc)throw new Error("Viewer replaced")}
  function realtimeUrl(ctx,action){var path="/api/admin/devices/"+encodeURIComponent(ctx.deviceId)+"/realtime/"+action;return typeof scopedSupportUrl==="function"?scopedSupportUrl(path):path}
  function realtimePost(ctx,action,body){
    var payload=Object.assign({},body||{});
    if(ctx.viewerId)payload.viewerId=ctx.viewerId;
    return api(realtimeUrl(ctx,action),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
  }
  function transientRealtimeError(error){return error&&(error.name==="TimeoutError"||error.name==="AbortError"||!error.status||error.status>=500)}
  function harmlessVideoPlayError(error){return error&&(error.name==="AbortError"||/interrupted by a new load request/i.test(error.message||""))}
  function videoPlaybackDiagnostics(ctx,inbound){
    if(typeof window==="undefined"||!realtimeCurrent(ctx))return;
    var video=$("realtimeScreen"),pc=ctx.pc;
    // Deliberately omit SDP, ICE addresses, candidate URLs and credentials.
    window.relaydeskVideoDiagnostics={dashboardVersion:"${DASHBOARD_VERSION}",connectionPipeline:"warm-signal-v1",reportedAgentVersion:String(state.selected?.agentVersion||"").slice(0,80)||null,capturedAt:new Date().toISOString(),
      browser:typeof navigator==="undefined"?null:{userAgent:String(navigator.userAgent||"").slice(0,350),platform:String(navigator.platform||"").slice(0,80)},
      viewport:{width:window.innerWidth,height:window.innerHeight},connectionState:pc&&pc.connectionState,iceConnectionState:pc&&pc.iceConnectionState,
      playback:{paused:video.paused,readyState:video.readyState,width:video.videoWidth,height:video.videoHeight,muted:video.muted,playsInline:video.playsInline,displayed:!!(pc&&pc.relaydeskFrameReported),blocked:!!ctx.playbackBlocked,error:ctx.playbackError||null},
      track:ctx.videoTrack?{muted:ctx.videoTrack.muted,readyState:ctx.videoTrack.readyState}:null,
      inbound:inbound?{bytesReceived:inbound.bytesReceived,packetsReceived:inbound.packetsReceived,framesReceived:inbound.framesReceived,framesDecoded:inbound.framesDecoded,keyFramesDecoded:inbound.keyFramesDecoded}:ctx.videoInbound||null};
    if(inbound)ctx.videoInbound=window.relaydeskVideoDiagnostics.inbound;
  }
  function showVideoResume(ctx,pc){
    if(!realtimeCurrent(ctx)||ctx.pc!==pc)return;
    var button=$("resumeVideo");if(!button)return;
    button.hidden=false;
    button.onpointerdown=function(event){event.stopPropagation()};
    button.onclick=function(event){event.preventDefault();event.stopPropagation();if(realtimeCurrent(ctx)&&ctx.pc===pc)playRealtimeVideo(ctx,pc)};
  }
  function playRealtimeVideo(ctx,pc){
    if(!realtimeCurrent(ctx)||ctx.pc!==pc||ctx.playPending)return;
    var video=$("realtimeScreen");if(!video.srcObject)return;
    // Reassert properties as well as HTML attributes after each mobile navigation.
    video.muted=true;video.defaultMuted=true;video.playsInline=true;
    ctx.playPending=true;ctx.playAttempts=(ctx.playAttempts||0)+1;
    var pending;
    try{pending=video.play()}catch(error){pending=Promise.reject(error)}
    Promise.resolve(pending).then(function(){
      if(!realtimeCurrent(ctx)||ctx.pc!==pc)return;
      ctx.playbackBlocked=false;ctx.playbackError=null;videoPlaybackDiagnostics(ctx);
    },function(error){
      if(!realtimeCurrent(ctx)||ctx.pc!==pc||harmlessVideoPlayError(error))return;
      ctx.playbackBlocked=error.name==="NotAllowedError";ctx.playbackError=String(error.name||"PlaybackError").slice(0,80);
      showVideoResume(ctx,pc);videoPlaybackDiagnostics(ctx);
    }).finally(function(){if(ctx.pc===pc)ctx.playPending=false});
  }
  async function acquireControlAfterVideo(ctx){
    if(typeof inputRecoveryPaused==="function"&&inputRecoveryPaused(ctx.deviceId))return;
    if(!realtimeCurrent(ctx)||state.wantsControl===false||ctx.controlAfterVideoPending)return;
    if(state.wantsControl!==true&&!state.acquireAfterVideo&&!ctx.hadControl)return;
    if(ctx.lastControlAttemptAt&&Date.now()-ctx.lastControlAttemptAt<3000)return;
    ctx.controlAfterVideoPending=true;ctx.lastControlAttemptAt=Date.now();state.acquireAfterVideo=false;
    try{await takeControl(false,true)}finally{ctx.controlAfterVideoPending=false}
  }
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
    var video=$("realtimeScreen");video.onplaying=null;video.onloadeddata=null;video.onpause=null;video.srcObject=null;video.hidden=true;ctx.playPending=false;ctx.playbackBlocked=false;ctx.playAttempts=0;ctx.videoTrack=null;ctx.videoInbound=null;ctx.noPresentationSince=0;var resume=$("resumeVideo");if(resume){resume.hidden=true;resume.onclick=null;resume.onpointerdown=null}
  }
  function finishRealtime(ctx,message){
    if(!realtimeCurrent(ctx))return;
    state.streaming=false;state.autoConnect=false;state.streamAction++;
    closeRealtimeViewer();releaseViewerWakeLock();showViewerFailure(new Error(message));syncViewerActionButtons();
  }
  function enableRelayRecovery(ctx,pc){
    if(!pc||!Array.isArray(rtcConfig.iceServers))return false;
    var hasTurn=rtcConfig.iceServers.some(function(server){var urls=Array.isArray(server.urls)?server.urls:[server.urls];return urls.some(function(url){return typeof url==="string"&&/^turns?:/.test(url)})});
    if(!hasTurn)return false;
    ctx.relayOnly=true;ctx.transportDisabled=true;return true;
  }
  function realtimeFailure(ctx,error){
    if(!realtimeCurrent(ctx))return;
    reportViewerConnection(ctx,"connection_failed",{httpStatus:error.status});
    if([401,403,404].includes(error.status)||/paused|expired or was disconnected|viewer expired/i.test(error.message||"")){
      finishRealtime(ctx,error.message);return;
    }
    if(ctx.pc&&["failed","disconnected"].includes(ctx.pc.connectionState))enableRelayRecovery(ctx,ctx.pc);
    reconnectRealtime(ctx);
  }
  async function renewRealtimeLease(ctx){
    if(!realtimeCurrent(ctx)||ctx.renewing)return;
    ctx.renewing=true;
    try{
      var status=await realtimePost(ctx,"keepalive",{generation:ctx.generation,summaryOnly:true});
      checkRealtime(ctx);ctx.leaseFailures=0;updateControlState(status.control);
      if(status.monitorCapture&&typeof monitorCaptureReady==="function")monitorCaptureReady(ctx,status.monitorCapture);
      if(status.control&&status.control.mode==="available"&&state.wantsControl!==false&&(state.wantsControl===true||ctx.hadControl))await acquireControlAfterVideo(ctx);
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
      videoPlaybackDiagnostics(ctx,inbound);
      // Decoding is not presentation: a paused/blocked element can decode forever.
      if(!pc.relaydeskFrameReported||video.paused===true){
        ctx.noPresentationSince=ctx.noPresentationSince||Date.now();
        if(ctx.playbackBlocked){showVideoResume(ctx,pc);return}
        if(video.srcObject&&ctx.playAttempts<3&&!ctx.playPending)playRealtimeVideo(ctx,pc);
        if(Date.now()-ctx.noPresentationSince>=15000){recoverRealtimeVideo(ctx,"Video did not start displaying.");return}
      }else ctx.noPresentationSince=0;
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
      if(fps==null&&elapsed&&previous.id===inbound.id&&decoded!=null&&previous.framesDecoded!=null&&decoded>=previous.framesDecoded)fps=Math.max(0,(decoded-previous.framesDecoded)*1000/elapsed);
      var bitrate=elapsed?Math.max(0,(Number(inbound.bytesReceived||0)-previous.bytesReceived)*8000/elapsed):0;
      var latency=pair&&pair.currentRoundTripTime!=null?Math.round(pair.currentRoundTripTime*1000):null;
      var countersValid=previous&&previous.id===inbound.id&&Number.isFinite(previous.packetsLost)&&Number.isFinite(previous.packetsReceived)&&Number.isFinite(inbound.packetsLost)&&Number.isFinite(inbound.packetsReceived)&&inbound.packetsLost>=previous.packetsLost&&inbound.packetsReceived>=previous.packetsReceived;
      var lost=countersValid?inbound.packetsLost-previous.packetsLost:0;
      var received=countersValid?inbound.packetsReceived-previous.packetsReceived:0;
      var measuredLoss=lost+received>0?lost/(lost+received):null;
      var loss=measuredLoss??0;
      var framesAdvanced=!previous||decoded!=null&&decoded>previous.framesDecoded;
      var packetsAdvanced=previous&&Number(inbound.bytesReceived||0)>previous.bytesReceived;
      if(framesAdvanced){ctx.lastDecodedAt=Date.now();ctx.subscriberRecoveryCount=0}
      // A connected peer holding a decoded static desktop is healthy, even when
      // all byte/frame counters stay still. Rebuild only a confirmed decoder stall.
      if(decoded!=null&&packetsAdvanced&&!framesAdvanced&&Date.now()-(ctx.lastDecodedAt||Date.now())>20000){recoverRealtimeVideo(ctx,"Video packets arrived but decoding stalled.");return}
      ctx.lastStats={id:inbound.id,timestamp:inbound.timestamp,framesDecoded:decoded,bytesReceived:Number(inbound.bytesReceived||0),packetsLost:inbound.packetsLost,packetsReceived:inbound.packetsReceived};
      await adaptRealtimeQuality(ctx,loss,latency);checkRealtimePeer(ctx,pc);
      var rounded=fps==null?null:Math.round(fps);var resolution=inbound.frameWidth?inbound.frameWidth+"×"+inbound.frameHeight:video.videoWidth+"×"+video.videoHeight;
      var quality=!packetsAdvanced&&!framesAdvanced?"Stable":rounded>=45&&(!latency||latency<220)&&loss<.03?"Excellent":rounded>=28&&loss<.08?"Good":"Adapting";
      var tone=quality==="Adapting"?"info":"good";
      $("viewerMode").className="pill "+tone+" viewer-badge";$("viewerMode").textContent="Auto HD · "+quality+" · "+resolution;
      $("adaptiveState").className="pill "+tone;$("adaptiveState").textContent=quality;
      $("streamResolution").textContent=resolution;$("streamFps").textContent=rounded==null?"—":rounded+" FPS";
      $("streamBitrate").textContent=bitrate?(bitrate/1000000).toFixed(2)+" Mbps":quality==="Stable"?"Static screen":"Measuring";
      $("streamLatency").textContent=latency==null?"—":latency+" ms";$("streamPacketLoss").textContent=measuredLoss==null?"—":(measuredLoss*100).toFixed(measuredLoss>.01?1:2)+"%";
      if(pc.relaydeskFrameReported&&previous&&(!ctx.lastQualityReportAt||Date.now()-ctx.lastQualityReportAt>=60000)){
        var detail={path:path};
        if(Number.isFinite(rounded)&&rounded>=0&&rounded<=120)detail.fps=rounded;
        if(Number.isFinite(latency)&&latency>=0)detail.latencyMs=latency;
        if(measuredLoss!==null)detail.lossPercent=measuredLoss*100;
        if(Object.keys(detail).length>1){ctx.lastQualityReportAt=Date.now();reportViewerConnection(ctx,"quality_sample",detail)}
      }
      updateMonitorPreview();
    }catch(error){}finally{if(ctx.statsPc===pc)ctx.statsPc=null}
  }
  function createRealtimePeer(ctx){
    var config=ctx.relayOnly?Object.assign({},rtcConfig,{iceTransportPolicy:"relay"}):rtcConfig;
    var pc=new RTCPeerConnection(config);pc.relaydeskRelayOnly=!!ctx.relayOnly;ctx.pc=pc;state.realtimePc=pc;ctx.lastStats=null;ctx.lastDecodedAt=Date.now();
      pc.ontrack=function(event){
        if(!realtimeCurrent(ctx)||ctx.pc!==pc)return;
        var video=$("realtimeScreen"),stream=event.streams&&event.streams[0];
        ctx.videoTrack=event.track;
        function displayed(){
          if(!realtimeCurrent(ctx)||ctx.pc!==pc||video.paused===true||!video.videoWidth||video.readyState<2)return;
          $("viewerEmpty").hidden=true;var resume=$("resumeVideo");if(resume)resume.hidden=true;
          ctx.playbackBlocked=false;ctx.playbackError=null;ctx.noPresentationSince=0;applyViewerScale();
          if(!pc.relaydeskFrameReported){pc.relaydeskFrameReported=true;startupTiming(ctx,"first_frame");reportViewerConnection(ctx,"first_frame",{width:video.videoWidth,height:video.videoHeight,startupMs:ctx.startupTimes.first_frame,startupStages:ctx.startupTimes,warmResume:!!ctx.warmResume});acquireControlAfterVideo(ctx)}
          videoPlaybackDiagnostics(ctx);
        }
        video.onplaying=displayed;
        video.onloadeddata=function(){if(video.paused===false)displayed()};
        video.onpause=function(){if(realtimeCurrent(ctx)&&ctx.pc===pc&&video.srcObject){showVideoResume(ctx,pc);videoPlaybackDiagnostics(ctx)}};
        function playTrack(){
          if(!realtimeCurrent(ctx)||ctx.pc!==pc)return;
          if(!stream)stream=new MediaStream([event.track]);
          if(video.srcObject!==stream)video.srcObject=stream;
          video.hidden=false;$("agentScreen").hidden=true;
          playRealtimeVideo(ctx,pc);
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
      if(ctx.pc===pc){releaseRealtimePeer(ctx);if(realtimeCurrent(ctx))ctx.transportDisabled=true;}
      return {error:error};
    }
  }
  async function finishTransportPreparation(ctx,preparation){
    var timer,expired={pending:true};
    var prepared=await Promise.race([preparation,new Promise(function(resolve){timer=setTimeout(function(){resolve(expired)},750)})]);
    clearTimeout(timer);checkRealtime(ctx);
    if(prepared===expired){
      ctx.transportDisabled=true;releaseRealtimePeer(ctx);startupTiming(ctx,"transport_fallback");return null;
    }
    return prepared;
  }
  async function waitForRealtimePublisher(ctx,allowHint){
    var ready=null;
    for(var attempt=0,deadline=Date.now()+30000;attempt<120&&Date.now()<deadline;attempt++){
      checkRealtime(ctx);
      if(allowHint&&consumePublisherHint(ctx)){
        startupTiming(ctx,"publisher_ready_hint");
        return true;
      }
      try{ready=await api(realtimeUrl(ctx,"state")+"?startup=1",{signal:AbortSignal.timeout(10000)})}
      catch(error){if(!transientRealtimeError(error))throw error;await waitRealtime(1500);continue}
      checkRealtime(ctx);updateControlState(ready.control);
      if(ready.localPaused||!ready.desiredActive){var ended=new Error(ready.localPaused?"Remote access was paused on this computer.":"This screen stream has stopped.");ended.status=409;throw ended}
      ctx.generation=ready.generation;
      if(ready.publisherReady)return false;
      await waitRealtimeState(ctx,ctx.signalSocket&&ctx.signalSocket.readyState===1?1000:500);
    }
    throw new Error(ready&&ready.lastError||"The desktop agent is still preparing video. Retrying automatically.");
  }
  async function connectRealtime(ctx){
    ctx.reconnecting=true;
    try{
      openRealtimeSignal(ctx);
      var iceReady=ctx.iceReady||(ctx.iceReady=loadIceConfiguration());
      // Cold starts negotiate both endpoints concurrently. Warm resumes keep the
      // shorter existing media-only path instead of adding a transport round trip.
      var parallelTransport=!ctx.warmResume&&!ctx.transportDisabled;
      var preparation=!parallelTransport?realtimePost(ctx,"subscribe",{prepareOnly:true}).then(function(value){value.receivedAt=Date.now();if(realtimeCurrent(ctx)&&value.preparedSessionId)startupTiming(ctx,"subscriber_session_prepared");return value}).catch(function(){return null}):prepareRealtimeTransport(ctx,iceReady).catch(function(error){return {error:error}});
      startupProgress(ctx,"Preparing secure connections");
      var usedReadinessHint=await waitForRealtimePublisher(ctx,true);
      startupTiming(ctx,"publisher_ready");checkRealtime(ctx);await iceReady;checkRealtime(ctx);
      var prepared=parallelTransport?await finishTransportPreparation(ctx,preparation):await preparation;checkRealtime(ctx);
      if(prepared&&prepared.error){
        if([401,403,404].includes(prepared.error.status))throw prepared.error;
        prepared=null;startupTiming(ctx,"transport_fallback");
      }
      var pc=prepared&&prepared.connected?prepared.pc:createRealtimePeer(ctx);checkRealtimePeer(ctx,pc);
      startupProgress(ctx,"SFU subscription");
      var subscribeBody=prepared&&(prepared.connected||Date.now()-prepared.receivedAt<10000)?{preparedSessionId:prepared.preparedSessionId}:{};
      var subscription;
      try{subscription=await realtimePost(ctx,"subscribe",subscribeBody)}
      catch(error){
        // Retry ONLY the explicit pre-allocation not-ready rejection. An
        // expired/revoked lease, paused stream, or ambiguous SFU mutation must
        // follow the normal recovery path; never treat a notice as permission.
        if(!usedReadinessHint||error.status!==409||error.message!=="The realtime agent is still preparing the screen stream.")throw error;
        checkRealtimePeer(ctx,pc);startupTiming(ctx,"publisher_hint_fallback");
        await waitForRealtimePublisher(ctx,false);checkRealtimePeer(ctx,pc);
        startupTiming(ctx,"publisher_ready");
        subscription=await realtimePost(ctx,"subscribe",subscribeBody);
      }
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
        var connectedOnce=false;var timer=setTimeout(function(){if(realtimeCurrent(ctx)&&ctx.pc===pc)enableRelayRecovery(ctx,pc);reject(new Error("The high-resolution video path timed out."))},15000);
        function changed(){
          if(!realtimeCurrent(ctx)||ctx.pc!==pc){clearTimeout(timer);reject(new Error("Viewer closed"));return}
          if(pc.connectionState==="connected"){clearTimeout(timer);clearTimeout(ctx.disconnectTimer);ctx.disconnectTimer=null;connectedOnce=true;resolve()}
          else if(pc.connectionState==="disconnected"){
            if(!connectedOnce)return;
            reportViewerConnection(ctx,"network_interrupted");
            if(!ctx.disconnectTimer)ctx.disconnectTimer=setTimeout(function(){ctx.disconnectTimer=null;if(realtimeCurrent(ctx)&&ctx.pc===pc&&pc.connectionState==="disconnected")reconnectRealtime(ctx)},15000);
          }else if(["failed","closed"].includes(pc.connectionState)){
            clearTimeout(timer);enableRelayRecovery(ctx,pc);reject(new Error("Video connection interrupted."));if(connectedOnce)reconnectRealtime(ctx);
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
