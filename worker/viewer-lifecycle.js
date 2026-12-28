import { DASHBOARD_VERSION } from "./release-metadata.js";

// A decorative illustration, independent from the actual network and media stages.
// No timeouts, external assets, account data or added wait before the first frame.
const flightArt = String.raw`
<div class="rd-journey">
  <div class="rd-sky" aria-hidden="true"></div>
  <div class="rd-scene" aria-hidden="true">
    <svg class="rd-art" viewBox="0 0 900 265" fill="none" xmlns="http://www.w3.org/2000/svg" focusable="false">
      <defs>
        <linearGradient id="rdPearl" x2=".2" y2="1"><stop stop-color="#fff"/><stop offset=".42" stop-color="#bae8ff"/><stop offset="1" stop-color="#5386ce"/></linearGradient>
        <linearGradient id="rdIndigo" x2=".6" y2="1"><stop stop-color="#7bcaff"/><stop offset=".42" stop-color="#546ce0"/><stop offset="1" stop-color="#263475"/></linearGradient>
        <linearGradient id="rdGold" x2=".25" y2="1"><stop stop-color="#ffefd1"/><stop offset=".48" stop-color="#ffbc70"/><stop offset="1" stop-color="#b35437"/></linearGradient>
        <linearGradient id="rdGlass" x2=".1" y2="1"><stop stop-color="#91f5ff"/><stop offset=".46" stop-color="#4787cb"/><stop offset="1" stop-color="#192f68"/></linearGradient>
        <linearGradient id="rdFace" x2=".25" y2="1"><stop stop-color="#d1fff4"/><stop offset=".7" stop-color="#42e6be"/><stop offset="1" stop-color="#18b3bf"/></linearGradient>
        <linearGradient id="rdScreen" x2="1" y2="1"><stop stop-color="#255981"/><stop offset=".6" stop-color="#153366"/><stop offset="1" stop-color="#181c47"/></linearGradient>
        <radialGradient id="rdAura"><stop stop-color="#4987fa" stop-opacity=".4"/><stop offset="1" stop-color="#375bf7" stop-opacity="0"/></radialGradient>
        <pattern id="rdSolar" width="11" height="12" patternUnits="userSpaceOnUse"><path d="M0 0H11V12" stroke="#acdaff" stroke-width="1.4"/></pattern>
        <pattern id="rdPanes" width="12" height="15" patternUnits="userSpaceOnUse"><rect width="7" height="9" x="2" y="3" fill="#132e61" rx="1"/></pattern>
        <g id="rdWing"><rect width="69" height="49" x="-1.5" y="-.5" rx="4" fill="url(#rdIndigo)" stroke="#a6dbff" stroke-width="2"/>
          <path d="M0 0H66V48H0Z" fill="url(#rdSolar)"/><path d="M33 0V48M0 24H66" stroke="#b9edff" stroke-width="1.5"/></g>
        <path id="rdStar" d="M0 -8 1.8 -1.8 8 0 1.8 1.8 0 8 -1.8 1.8 -8 0 -1.8 -1.8Z" fill="#b5eaff"/>
      </defs>
      <ellipse cx="148" cy="133" rx="153" ry="133" fill="url(#rdAura)"/><ellipse cx="450" cy="141" rx="151" ry="132" fill="url(#rdAura)"/><ellipse cx="750" cy="147" rx="141" ry="128" fill="url(#rdAura)"/>
      <g class="rd-stars"><use href="#rdStar" x="65" y="61"/><use href="#rdStar" x="245" y="105"/><use href="#rdStar" x="587" y="61"/><use href="#rdStar" x="807" y="43"/><use href="#rdStar" x="342" y="192"/></g>
      <g stroke="#9bbcff" opacity=".38" stroke-linecap="round" stroke-width="3">
        <path d="M35 159h.2M45 107h.2M217 203h.2M277 42h.2M358 95h.2M392 39h.2M513 74h.2M570 155h.2M652 185h.2M691 67h.2M852 134h.2M876 66h.2M568 215h.2"/>
      </g>
      <!-- One luminous packet travels from the dish to the office, then the remote screen. -->
      <g stroke-linecap="round">
        <path id="rdPath" pathLength="100" d="M199 151 Q315 18 450 67 Q582 12 676 128" stroke="#587ebc" stroke-width="2" stroke-dasharray=".65 1.45"/>
        <path class="rd-packet" pathLength="100" d="M199 151 Q315 18 450 67 Q582 12 676 128" stroke="#60fddb" stroke-width="4" stroke-dasharray="6 110"/>
        <path class="rd-packet" pathLength="100" d="M199 151 Q315 18 450 67 Q582 12 676 128" stroke="#eeffff" stroke-width="7" stroke-dasharray=".6 115.4"/>
      </g>
      <g class="rd-float">
        <g transform="translate(145 124) rotate(-32)">
          <rect x="-58" y="-8" width="116" height="14" rx="5" fill="url(#rdPearl)"/>
          <use href="#rdWing" x="-109" y="-25"/><use href="#rdWing" x="43" y="-25"/>
          <path d="M0 -35V-65M-13 -38V-55" stroke="#e9f6ff" stroke-width="3"/>
          <circle cx="0" cy="-65" r="4" fill="#ffa87c"/>
          <rect x="-26" y="-45" width="52" height="82" rx="11" fill="url(#rdPearl)"/>
          <path d="M-26 -21H26V20H-26Z" fill="url(#rdGold)"/>
          <path d="M-16 -20V19M-2 -20V19M12 -20V19" stroke="#fff3c1" opacity=".54" stroke-width="3"/>
          <rect x="-21" y="-38" width="23" height="8" rx="4" fill="#2c487c"/>
          <circle cx="-16" cy="-34" r="2.5" fill="#68ffdc"/>
          <g transform="translate(4 34) rotate(-22)">
            <path d="M-36 4 A37 34 0 0 1 36 4Z" fill="url(#rdPearl)"/>
            <ellipse cy="4" rx="36" ry="11" fill="#4b71ae" stroke="#d6f5ff" stroke-width="3"/>
            <path d="M-22 5 0 27 22 5M0 3V27" stroke="#c9eaff" stroke-width="3"/>
            <circle cy="27" r="5" fill="#86fff0"/>
          </g>
        </g>
      </g>
      <g transform="translate(450 207)">
        <ellipse cy="4" rx="100" ry="23" stroke="#6ab9ff" opacity=".28"/>
        <ellipse cy="4" rx="82" ry="15" fill="#17346b" stroke="#6193de" stroke-width="2"/>
        <path d="M-68 2V-72L-42 -84 -22 -73V2M30 2V-87L68 -69V2" fill="url(#rdIndigo)" stroke="#88bafb" stroke-width="2"/>
        <path d="M-63 -65H-25V0H-63ZM34 -66H63V0H34Z" fill="url(#rdPanes)"/>
        <path d="M0 -94V-141" stroke="#c1dfff" stroke-width="3"/>
        <circle class="rd-ping rd-company" cy="-140" r="18" stroke="#79f6ee" stroke-width="2"/>
        <circle cy="-140" r="5" fill="#edffff"/>
        <path d="M-38 2V-105L9 -122 36 -110V2Z" fill="url(#rdGlass)" stroke="#c0ecff" stroke-width="2"/>
        <path d="M9 -121 35 -110V2H9Z" fill="#213562"/>
        <path d="M-31 -97H6V2H-31Z" fill="url(#rdPanes)"/>
        <path d="M17 -102V-5M26 -98V-5" stroke="#6595e3" stroke-width="3"/>
        <path d="M-22 3V-17H-2V3" fill="#98fff2" stroke="#98caff" stroke-width="2"/>
        <g fill="#ffdda1"><path d="M-58 -57h7v9h-7ZM-58 -27h7v9h-7ZM50 -42h7v9h-7ZM38 -57h7v9h-7Z"/>
        <path class="rd-windows" d="M-22 -87h7v9h-7ZM-10 -57h7v9h-7ZM-22 -42h7v9h-7ZM-10 -87h7v9h-7Z"/></g>
      </g>
      <g transform="translate(750 131)">
        <ellipse cy="78" rx="86" ry="12" fill="#305483" opacity=".55"/>
        <path d="M-16 41H16L22 73H-22Z" fill="url(#rdPearl)"/>
        <rect x="-43" y="70" width="86" height="9" rx="4.5" fill="url(#rdPearl)"/>
        <rect x="-83" y="-61" width="166" height="113" rx="14" fill="url(#rdPearl)" stroke="#d6f7ff" stroke-width="2"/>
        <rect x="-76" y="-54" width="152" height="91" rx="8" fill="url(#rdScreen)"/>
        <circle cy="45" r="3" fill="#446199"/>
        <circle cy="-10" r="35" fill="#72dbea" fill-opacity=".12" stroke="#54dbc8" stroke-width="1.5"/>
        <circle cy="-19" r="12" fill="url(#rdFace)"/><path d="M-23 12C-22 -9 22 -9 23 12Q0 31 -23 12" fill="url(#rdFace)"/>
        <g transform="translate(69 37)">
          <circle class="rd-ping rd-user" r="20" stroke="#58f2ca" stroke-width="2"/>
          <circle r="14" fill="#58f2ca" stroke="#163554" stroke-width="4"/>
        </g>
      </g>
    </svg>
    <div class="rd-waypoints"><span>Satellite</span><span>Company</span><span>Remote user</span></div>
  </div>
  <div class="rd-title" role="status"><span>Connecting</span><i aria-hidden="true"><b></b><b></b><b></b></i></div>
  <div class="rd-horizon" aria-hidden="true"></div>
</div>`;

// This script runs inside the authenticated dashboard. Keeping lifecycle code in
// one module lets the regression harness exercise the same code shipped to users.
export const viewerLifecycleScript = String.raw`
  function showConnectionJourney(retry){
    var slot=$("viewerEmpty");
    if(!slot)return;
    slot.hidden=false;
    if(!slot.firstElementChild?.classList?.contains("rd-journey")){
      slot.innerHTML=${JSON.stringify(flightArt)};
      var scroll=$("screenScroll");if(scroll){scroll.scrollLeft=0;scroll.scrollTop=0;}
    }
    var title=slot.querySelector?.(".rd-title>span");
    if(title){
      var name=state.selected?.name;
      var text=(retry?"Reconnecting":"Connecting")+(name?" to "+name:"");
      if(title.textContent!==text)title.textContent=text;
    }
  }
  function hideConnectionJourney(){
    var slot=$("viewerEmpty");
    slot.hidden=true;slot.innerHTML="";
  }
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
  function openRealtimeSignal(ctx){
    if(typeof WebSocket!=="function"||ctx.signalSocket)return;
    var url=new URL(realtimeUrl(ctx,"signal"),location.href);url.protocol=url.protocol==="https:"?"wss:":"ws:";
    try{var socket=new WebSocket(url);ctx.signalSocket=socket;socket.onmessage=function(event){if(!realtimeCurrent(ctx))return;try{var signal=JSON.parse(event.data);if(typeof monitorCaptureReady==="function")monitorCaptureReady(ctx,signal.message||signal)}catch(error){}ctx.signalPending=true;if(ctx.wakeWait)ctx.wakeWait()};socket.onerror=function(){};socket.onclose=function(){if(ctx.signalSocket===socket)ctx.signalSocket=null;if(realtimeCurrent(ctx))ctx.signalRetry=setTimeout(function(){if(realtimeCurrent(ctx))openRealtimeSignal(ctx)},1000)};}catch(error){}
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
    window.relaydeskVideoDiagnostics={dashboardVersion:"${DASHBOARD_VERSION}",capturedAt:new Date().toISOString(),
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
          hideConnectionJourney();var resume=$("resumeVideo");if(resume)resume.hidden=true;
          ctx.playbackBlocked=false;ctx.playbackError=null;ctx.noPresentationSince=0;applyViewerScale();
          if(!pc.relaydeskFrameReported){$("viewerMode").textContent="Auto HD";pc.relaydeskFrameReported=true;startupTiming(ctx,"first_frame");reportViewerConnection(ctx,"first_frame",{width:video.videoWidth,height:video.videoHeight,startupMs:ctx.startupTimes.first_frame,startupStages:ctx.startupTimes,warmResume:!!ctx.warmResume});acquireControlAfterVideo(ctx)}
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
  async function connectRealtime(ctx){
    ctx.reconnecting=true;
    try{
      var ready=null;openRealtimeSignal(ctx);
      var iceReady=ctx.iceReady||(ctx.iceReady=loadIceConfiguration());
      // Cold starts negotiate both endpoints concurrently. Warm resumes keep the
      // shorter existing media-only path instead of adding a transport round trip.
      var parallelTransport=!ctx.warmResume&&!ctx.transportDisabled;
      var preparation=!parallelTransport?realtimePost(ctx,"subscribe",{prepareOnly:true}).then(function(value){value.receivedAt=Date.now();return value}).catch(function(){return null}):prepareRealtimeTransport(ctx,iceReady).catch(function(error){return {error:error}});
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
      var prepared=parallelTransport?await finishTransportPreparation(ctx,preparation):await preparation;checkRealtime(ctx);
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
    showConnectionJourney(true);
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
    ctx.publisherRestarting=true;ctx.reconnecting=true;ctx.lastPublisherRestartAt=Date.now();releaseRealtimePeer(ctx);showConnectionJourney(true);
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
    showConnectionJourney(false);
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
