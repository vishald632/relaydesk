export const liveInputClientScript=String.raw`
  class LiveInputPump {
    constructor(options){this.options=options;this.deviceId='';this.socket=null;this.queue=[];this.sequence=0;this.pending=new Map();this.kinds=new Map();this.acknowledged=0;this.awaitingAcceptance=new Set();this.ready=false;this.started=false;this.blocked=false;this.suspendedUntil=0;this.flushing=false;this.samples=[];this.timings=new Map();this.stageSamples=[];this.compatibility=false;this.fallbackChain=Promise.resolve();}
    stop(){if(typeof stopClipboardSync==="function")stopClipboardSync(false);this.clipboardSupported=false;this.ready=false;this.queue=[];this.pending.clear();this.kinds.clear();this.acknowledged=0;this.awaitingAcceptance.clear();this.timings.clear();this.samples=[];this.stageSamples=[];clearTimeout(this.timer);clearTimeout(this.connectDeadline);this.connectDeadline=null;this.timer=null;clearInterval(this.ping);const socket=this.socket;this.socket=null;this.deviceId='';this.started=false;this.blocked=false;this.suspendedUntil=0;this.remoteHold='';this.lastResponse=0;this.flushing=false;if(socket){
      socket.onclose=null;
      if(socket.readyState===1)try{socket.send(JSON.stringify({type:'input.release'}));}catch{}
      try{socket.close();}catch{}
    }}
    start(deviceId,recoveryAttempt=false){
      if(inputRecoveryPaused(deviceId)&&!recoveryAttempt)return;
      if(this.deviceId===deviceId&&!this.blocked&&(this.compatibility||this.socket&&this.socket.readyState<2))return;this.stop();this.deviceId=deviceId;const version=String(state.selected?.agentVersion||'0').split('.').map(Number);if(version[0]<2||version[0]===2&&(version[1]<6||version[1]===6&&version[2]<12)){this.compatibility=true;this.status('Compatibility input · agent update required');return;}this.compatibility=false;const url=new URL('/api/admin/devices/'+encodeURIComponent(deviceId)+'/input-socket',location.href);const scope=new URL(location.href).searchParams.get('supportCompany');if(scope)url.searchParams.set('supportCompany',scope);url.protocol=url.protocol==='https:'?'wss:':'ws:';const socket=new WebSocket(url);this.socket=socket;this.status('Connecting live input…');this.connectDeadline=setTimeout(()=>{if(this.socket===socket&&!this.ready)this.fail('Live input connection timed out. Reconnect or use compatibility input.','INPUT_CONNECT');},5000);
      socket.onmessage=event=>{if(this.socket!==socket)return;let data;try{data=JSON.parse(event.data)}catch{return;}
        if(data.type==='input.pong'||data.type==='input.result'||data.type==='input.ready')this.lastResponse=performance.now();
        if(data.type==='input.pong')return;
        if(data.type?.startsWith('clipboard.')){this.options.clipboard?.(data);return;}
        if(data.type==='input.ready'){if(this.ready)return;this.clipboardSupported=data.clipboardSupported===true;this.ready=true;this.started=true;clearTimeout(this.connectDeadline);this.connectDeadline=null;this.sequence=0;this.ping=setInterval(()=>{if(this.socket!==socket||!this.checkConnection())return;if(socket.readyState===1){try{socket.send(JSON.stringify({type:'input.ping'}));}catch{this.fail('Live input disconnected. Reconnecting…','INPUT_TRANSPORT');return;}}const oldest=[...this.pending.values()].find(v=>performance.now()-v>4000);if(oldest!==undefined)this.fail('Remote input acknowledgements stopped. Reconnect before continuing.','INPUT_TIMEOUT');},1000);this.options.connected?.();this.status('Live input');this.flush();}
        if(data.type==='input.accepted'){const at=this.pending.get(data.sequence);if(at!==undefined)this.timings.set(data.sequence,{acceptanceMs:performance.now()-at,authorizationMs:data.authorizationMs,serverQueueMs:data.serverQueueMs});this.awaitingAcceptance.delete(data.sequence);this.flush();}
        if(data.type==='input.result'){const at=this.pending.get(data.sequence),timing=this.timings.get(data.sequence)||{};const kind=this.kinds.get(data.sequence)||0;
          this.kinds.delete(data.sequence);this.pending.delete(data.sequence);this.awaitingAcceptance.delete(data.sequence);this.timings.delete(data.sequence);if(!data.ok){
          if(['INPUT_DESKTOP_NOT_READY','INPUT_CONSENT_PENDING'].includes(data.code)){this.suspendedUntil=performance.now()+750;this.queue=[];this.remoteHold=data.code==='INPUT_CONSENT_PENDING'?'Waiting for approval':'Desktop preparing';this.options.changed?.();this.options.suspended?.();this.status(data.code==='INPUT_CONSENT_PENDING'?'Waiting for approval on remote PC':'Remote desktop preparing · try again shortly');return;}
          const messages={INPUT_LOCAL_PAUSED:'Remote access is paused on the remote PC. Resume it locally, then acquire control.',INPUT_OS_BLOCKED:'Windows rejected input. Check the other remote session and any Windows prompts before acquiring control again.',INPUT_ACTION_FAILED:'Windows could not apply this input action. Acquire control again.',INPUT_EXECUTION_FAILED:'Remote input execution failed. Reconnecting…',INPUT_EXECUTION_BUDGET:'The remote computer is busy. Input paused; reconnecting…'};
          this.fail((messages[data.code]||'The remote computer could not apply input. Reconnecting…')+(data.code?' ['+data.code+']':''),data.code||'INPUT_EXECUTION');return;
        }if(performance.now()<this.suspendedUntil)return;
        // Only a matched desktop receipt can confirm delivery. A pong, a server
        // acceptance or a discarded move says nothing about a click or key.
        if(at!==undefined&&!data.discarded&&(this.remoteHold||(kind&~this.acknowledged))){
          this.remoteHold='';this.acknowledged|=kind;this.options.changed?.();
        }
        this.flush();if(at!==undefined&&!data.discarded){this.stageSamples.push({...timing,executionMs:data.executionMs});this.stageSamples=this.stageSamples.slice(-100);const median=name=>{const values=this.stageSamples.map(v=>v[name]).filter(Number.isFinite).sort((a,b)=>a-b);return values.length?Math.round(values[Math.floor(values.length*.5)]):null;};this.samples.push(performance.now()-at);this.samples=this.samples.slice(-100);const sorted=this.samples.slice().sort((a,b)=>a-b);const stats={transport:'websocket',samples:sorted.length,medianMs:Math.round(sorted[Math.floor(sorted.length*.5)]),p95Ms:Math.round(sorted[Math.min(sorted.length-1,Math.floor(sorted.length*.95))]),executionMs:data.executionMs,acceptanceMedianMs:median('acceptanceMs'),authorizationMedianMs:median('authorizationMs'),serverQueueMedianMs:median('serverQueueMs'),executionMedianMs:median('executionMs')};window.relaydeskInputStats=stats;this.status('Input RTT '+stats.medianMs+' ms · p95 '+stats.p95Ms+' ms');const el=document.getElementById('inputTransportStatus');if(el)el.title='Execution acknowledgement RTT (not video latency). Median acceptance: '+stats.acceptanceMedianMs+' ms; server authorization: '+stats.authorizationMedianMs+' ms; server queue: '+stats.serverQueueMedianMs+' ms; remote execution: '+stats.executionMedianMs+' ms.';}}
        if(data.type==='input.error')this.fail(data.message+(data.code?' ['+data.code+']':''),data.code);
      };
      socket.onclose=event=>{
        if(this.socket!==socket)return;
        const refusal=['INPUT_AUTHORITY','INPUT_PROTOCOL','INPUT_RATE_LIMIT'].includes(event?.reason);
        this.fail(refusal?'Live input stopped. Check access and acquire control again.':'Live input disconnected.',refusal?event.reason:'INPUT_TRANSPORT');
      };
      socket.onerror=()=>{};
    }
    checkConnection(){
      if(this.compatibility||!this.ready)return true;
      if(this.socket?.readyState===1&&performance.now()-this.lastResponse<6500)return true;
      this.fail('Input heartbeat expired. Reconnecting…','INPUT_TRANSPORT');
      return false;
    }
    status(text){const el=document.getElementById('inputTransportStatus');if(el)el.textContent=text;}
    fail(message,code){if(this.blocked)return;this.blocked=true;clearTimeout(this.connectDeadline);this.connectDeadline=null;this.ready=false;this.queue=[];this.pending.clear();this.kinds.clear();this.acknowledged=0;this.awaitingAcceptance.clear();clearInterval(this.ping);try{this.socket?.close()}catch{}if(typeof stopClipboardSync==="function")stopClipboardSync(false);this.status('Input paused · reconnect');this.options.failed(message,code);}
    releaseForScreenSwitch(){
      this.screenEpoch=(this.screenEpoch||0)+1;this.kinds.clear();this.acknowledged=0;this.options.changed?.();
      this.queue=[];
      if(this.ready&&this.socket?.readyState===1){
        try{this.socket.send(JSON.stringify({type:'input.release'}));}catch{}
      }
    }
    async send(payload){if(this.blocked)throw Error('Input paused. Reconnect and acquire control.');if(!this.checkConnection())return {status:'paused'};if(this.compatibility){const at=performance.now(),deviceId=this.deviceId,epoch=this.screenEpoch;const next=this.fallbackChain.catch(()=>{}).then(()=>{if(epoch!==this.screenEpoch)return {status:"paused"};if(this.deviceId!==deviceId||performance.now()-at>500)throw Error('Compatibility input fell behind. Reconnect.');return this.options.fallback(payload,deviceId)});this.fallbackChain=next;return next;}
      if(performance.now()<this.suspendedUntil)return {status:'paused',live:true};
      // Do not buffer clicks/keys before readiness: a slow handshake must not replay old input.
      if(!this.ready){this.status('Connecting live input…');return {status:'connecting',live:true};}
      if(payload.action==='move'&&this.queue.at(-1)?.payload.action==='move')this.queue[this.queue.length-1]={payload,at:performance.now()};else this.queue.push({payload,at:performance.now()});
      if(this.queue.length>128){this.fail('Remote input fell behind. Reconnecting…','INPUT_BACKLOG');throw Error('Input queue limit exceeded');}
      if(!this.timer)this.timer=setTimeout(()=>{this.timer=null;this.flush()},8);return {status:'buffered',live:true};
    }
    flush(){
      if(!this.ready||!this.queue.length)return;
      // Pointer positions can be replaced; never replay a stale path after a busy tab.
      this.queue=this.queue.filter(v=>v.payload.action!=='move'||performance.now()-v.at<=500);
      if(!this.queue.length)return;
      if(performance.now()-this.queue[0].at>2000){this.fail('Input delivery stalled. Reconnecting…','INPUT_BACKLOG');return;}
      if(this.socket.bufferedAmount>32768){this.fail('Input connection is congested. Reconnecting…','INPUT_TRANSPORT');return;}
      // Two unaccepted batches keep network RTT from blocking every new event.
      // The server/agent still enforce ordering, authority, delivery deadlines and receipts.
      while(this.queue.length&&this.awaitingAcceptance.size<2){
        const events=this.queue.splice(0,32).map(v=>v.payload),sequence=++this.sequence;
        this.pending.set(sequence,performance.now());this.awaitingAcceptance.add(sequence);
        // Record two category flags only, with no text, key values or coordinates.
        let kinds=0;
        for(const event of events){
          if(['click','double-click','down'].includes(event.action))kinds|=1;
          if(['key','type'].includes(event.action)||event.action==='key-state'&&event.pressed)kinds|=2;
        }
        if(kinds)this.kinds.set(sequence,kinds);
        try{this.socket.send(JSON.stringify({type:'input.batch',sequence,events}));}catch{this.fail('Live input disconnected. Reconnecting…','INPUT_TRANSPORT');return;}
      }
    }
  }
  function inputRecoveryPaused(deviceId=state.selected?.id){
    return !!deviceId&&state.inputPausedDeviceId===deviceId;
  }
  function cancelInputRecovery(){
    state.inputRecoveryDeviceId='';
    state.inputPausedDeviceId='';state.inputBlockCode='';
    state.inputRecoveryEpoch=(state.inputRecoveryEpoch||0)+1;
    clearTimeout(state.inputRecoveryTimer);
    state.inputRecoveryTimer=null;
  }
  function pauseLiveInput(deviceId,message,code){
    cancelInputRecovery();state.inputBlockCode=code||'';
    if(code==='INPUT_OS_BLOCKED')state.inputHelpOpen=true;
    state.inputPausedDeviceId=deviceId;
    liveInput.status("Input paused · acquire control");
    if(typeof syncInputBadge==='function')syncInputBadge();
    if(typeof syncViewerMode==="function")syncViewerMode();
    toast(message,true);
  }
  function recoverLiveInput(deviceId){
    if(!state.streaming||state.viewerReadOnly||state.wantsControl===false||state.selected?.id!==deviceId){
      cancelInputRecovery();
      return;
    }
    if(state.inputRecoveryWindowDeviceId!==deviceId||Date.now()-(state.inputRecoveryWindow||0)>30000){
      state.inputRecoveryWindowDeviceId=deviceId;
      state.inputRecoveryWindow=Date.now();
      state.inputRecoveryAttempts=0;
    }
    const count=state.inputRecoveryAttempts=(state.inputRecoveryAttempts||0)+1;
    if(count>2){
      pauseLiveInput(deviceId,"Live input could not reconnect. Select Acquire control to try again.");
      return;
    }
    state.inputRecoveryDeviceId=deviceId;
    state.inputPausedDeviceId=deviceId;
    const epoch=state.inputRecoveryEpoch=(state.inputRecoveryEpoch||0)+1;
    const viewer=state.realtimeContext,revision=state.controlRevision;
    const sameViewer=()=>epoch===state.inputRecoveryEpoch&&state.selected?.id===deviceId&&state.streaming&&
      state.realtimeContext===viewer&&state.controlRevision===revision&&!state.viewerReadOnly&&state.wantsControl!==false;
    clearTimeout(state.inputRecoveryTimer);
    liveInput.status("Reconnecting input…");
    state.inputRecoveryTimer=setTimeout(async function(){
      if(!sameViewer()||liveInput.ready)return;
      try{
        // Leave any reauthentication prompt to an explicit user action.
        const control=await api('/api/admin/devices/'+encodeURIComponent(deviceId)+'/control/acquire',{
          method:'POST',headers:{'content-type':'application/json'},body:'{}',signal:AbortSignal.timeout(5000)
        },true);
        if(!sameViewer())return;
        if(!control.isController){
          pauseLiveInput(deviceId,"Control is unavailable. Check who has control before retrying.");
          updateControlState(control);
          return;
        }
        updateControlState(control,true);
      }catch(error){
        if(!sameViewer())return;
        if([401,403,428].includes(error.status))pauseLiveInput(deviceId,"Your session or permissions changed. Sign in or acquire control again.");
        else recoverLiveInput(deviceId);
      }
    },count===1?1200:3000);
  }
  const liveInput=new LiveInputPump({
    fallback:(payload,deviceId)=>api('/api/admin/devices/'+encodeURIComponent(deviceId)+'/commands',{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type:'input',payload})
    }),
    clipboard:message=>handleClipboardMessage(message),
    changed:()=>{if(typeof syncInputBadge==='function')syncInputBadge()},
    connected:()=>{
      if(typeof syncInputBadge==='function')syncInputBadge();
      const recovering=inputRecoveryPaused(liveInput.deviceId);
      cancelInputRecovery();
      if(recovering&&state.controlMode==="controller"){
        updateControlState({mode:state.controlMode,isController:true,controller:state.controlOwner});
      }
      const ctx=state.realtimeContext;
      if(ctx&&realtimeCurrent(ctx)&&liveInput.deviceId===state.selected?.id&&!ctx.inputReadyReported){
        ctx.inputReadyReported=true;
        startupTiming(ctx,"input_ready");
        reportViewerConnection(ctx,"input_ready",{startupMs:ctx.startupTimes?.input_ready});
      }
    },
    suspended:()=>window.dispatchEvent(new Event('relaydesk-release-input')),
    failed:(message,code)=>{
      const deviceId=state.selected?.id;
      const requested=(state.controlMode==='controller'||state.inputRecoveryDeviceId===deviceId)&&
        !state.viewerReadOnly&&state.wantsControl!==false&&state.streaming;
      const transient=['INPUT_TRANSPORT','INPUT_TIMEOUT','INPUT_CONNECT','INPUT_BACKLOG','INPUT_AGENT_OFFLINE',
        'INPUT_SERVER_ERROR','INPUT_EXECUTION','INPUT_EXECUTION_FAILED','INPUT_EXECUTION_BUDGET'].includes(code);
      if(!deviceId)return;
      state.inputPausedDeviceId=deviceId;
      if(requested&&transient)state.inputRecoveryDeviceId=deviceId;
      window.dispatchEvent(new Event('relaydesk-release-input'));
      updateControlState({mode:'available'});
      if(requested&&transient)recoverLiveInput(deviceId);
      else pauseLiveInput(deviceId,message,code);
    }
  });
`;
