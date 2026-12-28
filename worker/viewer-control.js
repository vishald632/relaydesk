// Browser input intent is separate from the server's exclusive control lease.
export const viewerControlScript = String.raw`
  // Secure attention is a Windows service action. Never turn it into a key
  // sequence, assume support from the version, or change the PC's policy.
  function attentionAvailability(){
    var d=state.selected,user=state.security?.current,features=state.planFeatures||user?.features||{};
    if(state.viewerReadOnly||user?.role==="viewer"||d?.permissions?.canControl===false)return ["View only","Control permission is required."];
    if(state.planActive===false||features.remoteView===false||features.remoteControl===false)return ["Access restricted","Your subscription must include remote control."];
    if(!d?.online||!state.streaming)return ["No connection","Connect to the remote computer first."];
    if(state.controlMode!=="controller"||state.wantsControl===false)return ["Control required","Acquire control of the remote computer first."];
    if(typeof monitorInputPaused==="function"&&monitorInputPaused())return ["Switching screens","Wait for the selected screen to be ready."];
    var caps=d.capabilities;
    if(!Array.isArray(caps?.commands)||caps.reported===false)return ["Waiting for the agent","Check that the installed RelayDesk agent is running, then check again.","agent"];
    if(caps.privilegedReady===false||(!caps.privilegedReady&& !caps.commands.includes("secure-attention")))return ["Service unavailable","Ask the PC administrator to check the RelayDesk service and repair the installation if necessary.","service"];
    if(!caps.commands.includes("secure-attention"))return ["Check Windows policy","The last device report did not include Ctrl+Alt+Delete permission. Check again after administrator review.","policy"];
    if(d.readiness?.desktopState==="no-user-signed-in")return ["No active desktop","The Windows service needs an active console session.","console"];
    return ["Ready","Opens Windows Security on the active console. You’ll confirm before sending."];
  }
  function sameAttentionSession(request){
    return request&&request.device===state.selected?.id&&request.session===state.streamAction&&state.streaming;
  }
  function syncSecureAttention(){
    var action=$("secureAttention"),label=$("attentionLabel"),detail=$("attentionDetail");
    if(!action||!label||!detail)return;
    var availability=attentionAvailability(),ready=availability[0]==="Ready";
    var report=sameAttentionSession(state.attentionReport)?state.attentionReport:null;
    var working=sameAttentionSession(state.attentionPending);
    var status=working?state.attentionPending:report&&(ready||report.reason===availability[0])?report:null;
    var text=status?status.message:availability[1];
    action.disabled=!ready||!!working;
    action.setAttribute("aria-disabled",String(action.disabled));
    action.title=action.disabled?text:"Send Ctrl+Alt+Delete to the remote PC";
    if(label.textContent!==(status?.label||availability[0]))label.textContent=status?.label||availability[0];
    if(detail.textContent!==text)detail.textContent=text;
    var retry=$("attentionRefresh"),help=$("attentionPolicy");
    if(retry){retry.hidden=!availability[2]&&!(status&&status.failed);retry.disabled=!!working}
    if(help)help.hidden=availability[2]!=="policy"&&!status?.policy;
  }
  async function requestSecureAttention(refresh){
    if(!state.selected||!state.streaming||sameAttentionSession(state.attentionPending))return;
    var device=state.selected,availability=attentionAvailability();
    if(!refresh&&(availability[0]!=="Ready"||!confirm("Send Ctrl+Alt+Delete to "+device.name+"?")))return;
    var task={device:device.id,session:state.streamAction,label:refresh?"Checking…":"Requesting…",
      message:refresh?"Reading the latest device report.":"Waiting for the RelayDesk service."};
    state.attentionPending=task;state.attentionReport=null;syncSecureAttention();
    try{
      if(refresh){
        var before=device.lastSeenAt;
        for(var attempt=0;attempt<4;attempt++){
          if(attempt){
            task.message="Waiting for a new device report ("+attempt+"/3)…";
            syncSecureAttention();
            await new Promise(function(done){setTimeout(done,5000)});
          }
          if(!sameAttentionSession(task)||state.attentionPending!==task)return;
          await loadViewerDevice();
          if(!sameAttentionSession(task)||state.attentionPending!==task)return;
          var current=attentionAvailability();
          if(current[2]!=="policy"&&current[2]!=="agent"&&current[2]!=="service")break;
        }
        var newer=!!before&&state.selected.lastSeenAt>before;
        toast(current[0]==="Ready"?"Agent reports Ctrl+Alt+Delete support.":newer?current[1]:"No newer check-in confirmed. "+current[1]);
        return;
      }
      var queued=await commandForDevice(device.id,"secure-attention",{},true);
      if(!queued?.commandId)throw new Error("No command reference returned. Check the remote screen.");
      var reply=await waitForCommand(queued.commandId,15000);
      if(!sameAttentionSession(task)||state.attentionPending!==task)return;
      if(reply.deviceId!==device.id||reply.type!=="secure-attention")throw new Error("Could not match the response to this computer.");
      if(reply.status!=="completed"&&reply.status!=="approved")throw new Error(reply.result?.message||"Request "+reply.status+". Check the service and control permissions.");
      state.attentionReport={device:task.device,session:task.session,label:"Requested",message:"The service requested Windows Security. Check the remote screen. Windows does not confirm display."};
      toast("Ctrl+Alt+Delete requested on the remote PC.");
    }catch(error){
      if(!sameAttentionSession(task)||state.attentionPending!==task)return;
      var message=String(error.message||"Check the connection to the remote computer.");
      state.attentionReport={device:task.device,session:task.session,label:refresh?"Check failed":"Request unconfirmed",message:message,
        failed:true,policy:/policy|Software Secure Attention/i.test(message),reason:attentionAvailability()[0]};
      toast(message,true);
    }finally{if(state.attentionPending===task){state.attentionPending=null;syncSecureAttention()}}
  }
  function syncInputBadge(){
    const badge=$("controlState");if(!badge)return;
    const restricted=state.viewerReadOnly||state.security?.current?.role==="viewer";
    const paused=typeof inputRecoveryPaused==="function"&&inputRecoveryPaused();
    const controller=state.controlMode==="controller"&&!restricted;
    const switching=controller&&typeof monitorInputPaused==="function"&&monitorInputPaused();
    const ready=controller&&liveInput.deviceId===state.selected?.id&&
      (liveInput.compatibility||liveInput.ready&&liveInput.socket?.readyState===1);
    const blocked=paused&&state.inputBlockCode==="INPUT_OS_BLOCKED";
    const delivered=ready&&!switching&&!paused&&!liveInput.remoteHold?(liveInput.acknowledged||0):0;
    const label=restricted?"View only":blocked?"Windows blocked input":paused?(state.inputRecoveryDeviceId?"Input reconnecting":"Input paused"):
      switching?"Switching screen":controller?(!ready?"Connecting input…":liveInput.remoteHold||
        (liveInput.compatibility?"Compatibility input":delivered?"Agent accepted input":"Input connected")):
      state.controlOwner?"Viewing · "+state.controlOwner.name+" controls":state.streaming?"Connecting control…":"Control available";
    badge.textContent=label;badge.className="pill "+(delivered?"good":"warn");
    const toggle=$("showInputHelp"),panel=$("inputHelp");
    if(toggle&&panel){
      toggle.hidden=!state.streaming||restricted||(!controller&&!paused);
      panel.hidden=toggle.hidden||!state.inputHelpOpen;
      toggle.setAttribute("aria-expanded",String(!panel.hidden));
      if(!panel.hidden){
        const detail=$("inputReceipt");
        if(detail)detail.textContent=blocked?"Windows rejected the input request. No input will be replayed.":
          !ready||paused||switching||liveInput.remoteHold?label:liveInput.compatibility?"Update the Windows agent to see input receipts.":
          "Windows agent · Click "+(delivered&1?"accepted":"unconfirmed")+" · Keyboard "+(delivered&2?"accepted":"unconfirmed");
      }
    }
    const retry=$("reconnectInput");
    if(retry){
      retry.hidden=!state.streaming||!controller||!!paused||!!switching;
      retry.disabled=!!state.controlPending;
    }
  }
  async function reconnectViewerInput(){
    if(!state.streaming||state.viewerReadOnly||state.wantsControl===false||state.controlMode!=="controller"||
       state.controlPending||state.security?.current?.role==="viewer"||
       typeof monitorInputPaused==="function"&&monitorInputPaused())return;
    const device=state.selected?.id,viewer=state.realtimeContext;
    if(!device)return;
    if(typeof window!=="undefined")window.dispatchEvent(new Event("relaydesk-release-input"));
    cancelInputRecovery();state.inputRecoveryAttempts=0;
    liveInput.stop();state.controlMode="available";state.controlOwner=null;syncInputBadge();
    // A repair may renew our lease, never seize another technician's control.
    await takeControl(false,true);
    if(state.selected?.id!==device||state.realtimeContext!==viewer||!state.streaming||state.viewerReadOnly)return;
    if(state.controlMode!=="controller"&&!state.controlOwner&&typeof pauseLiveInput==="function"){
      pauseLiveInput(device,"Could not reconnect input. Check your session and acquire control again.");
    }
    if(state.controlMode==="controller"&&typeof activeScreen==="function")activeScreen()?.focus({preventScroll:true});
    syncInputBadge();
  }
  function syncViewerMode(){
    var takeover=$("takeControl");
    if(takeover){
      var role=state.security?.current?.role;
      var paused=typeof inputRecoveryPaused==="function"&&inputRecoveryPaused();
      var canRetry=paused&&!state.inputRecoveryDeviceId&&(role==="administrator"||role==="technician");
      var canTakeOver=Boolean(state.controlOwner)&&state.controlMode!=="controller"&&role==="administrator";
      takeover.hidden=!state.streaming||state.viewerReadOnly||(!canRetry&&!canTakeOver);
      takeover.disabled=!!state.controlPending;
      takeover.textContent=canRetry&&!canTakeOver?"Acquire control":"Take control";
    }
    var retryButton=$("reconnectInput");
    if(retryButton)retryButton.disabled=!!state.controlPending;
    var button=$("viewerViewOnly");if(!button)return;
    var restricted=state.security&&state.security.current&&state.security.current.role==="viewer";
    button.setAttribute("aria-pressed",String(!!state.viewerReadOnly||!!restricted));
    button.textContent="View only: "+(state.viewerReadOnly||restricted?"On":"Off");
    button.disabled=!!restricted||!state.streaming;
    button.title=restricted?"Your account has view-only permission.":"Switch between viewing and mouse/keyboard control without reconnecting.";
  }
  function updateControlState(control,recoveryAttempt=false){
    control=control||{mode:"available"};
    var restricted=state.security&&state.security.current&&state.security.current.role==="viewer";
    if(state.viewerReadOnly||restricted)control=Object.assign({},control,{mode:"view-only",isController:false});
    state.controlMode=control.mode||"available";state.controlOwner=control.controller||null;
    if(restricted||state.viewerReadOnly)state.inputHelpOpen=false;
    if(control.isController&&state.selected){liveInput.start(state.selected.id,recoveryAttempt)}
    else if(liveInput.deviceId)liveInput.stop();
    syncInputBadge();
    document.querySelectorAll('[data-key],#toolbarSendText,#toolbarSetClipboard,#toggleClipboardSync,#sendLocalClipboard,#copyRemoteClipboard,#secureAttention,#privacyButton,#toolbarPrivacy,#blockInputButton,#toolbarInputPause,#runOperation').forEach(function(element){element.disabled=state.controlMode!=="controller"});
    syncViewerMode();syncCapabilities();
    if(typeof syncMonitorConfirmation==="function")syncMonitorConfirmation();
  }
  async function takeControl(force,automatic){
    if(!state.selected||state.controlPending||automatic&&state.wantsControl===false)return;
    if(state.security&&state.security.current&&state.security.current.role==="viewer")return;
    var deviceId=state.selected.id,revision=state.controlRevision||0,context=state.realtimeContext,control;
    state.controlPending=true;
    try{
      control=await api("/api/admin/devices/"+encodeURIComponent(deviceId)+"/control/acquire",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({force:!!force}),signal:AbortSignal.timeout(10000)});
      if(context&&(context.closed||context!==state.realtimeContext)||!state.selected||state.selected.id!==deviceId||revision!==(state.controlRevision||0)||state.wantsControl===false){
        if(control.isController)await api("/api/admin/devices/"+encodeURIComponent(deviceId)+"/control/release",{method:"POST"}).catch(function(){});
        return;
      }
      if(control.isController){state.viewerReadOnly=false;state.wantsControl=true;if(state.realtimeContext)state.realtimeContext.hadControl=true;var url=new URL(location.href);url.searchParams.delete("access");history.replaceState(null,"",url)}
      if(control.isController&&!automatic&&typeof cancelInputRecovery==="function"){
        cancelInputRecovery();
        state.inputRecoveryAttempts=0;
      }
      updateControlState(control);
    }catch(error){
      if(state.selected&&state.selected.id===deviceId&&revision===(state.controlRevision||0)){
        if(error.status===403){state.wantsControl=false;state.viewerReadOnly=true;updateControlState({mode:"view-only"})}
        if(!automatic)toast(error.message,true);
      }
    }finally{state.controlPending=false;syncViewerMode()}
    if(!automatic&&control&&!control.isController&&!state.viewerReadOnly&&state.security&&state.security.current&&state.security.current.role==="administrator"&&confirm((control.controller&&control.controller.name||"Another technician")+" currently has control. Take over this device?"))return takeControl(true,false);
  }
  async function setViewerReadOnly(enabled){
    if(!state.selected)return;
    if(!enabled&&state.security&&state.security.current&&state.security.current.role==="viewer")return;
    if(typeof cancelInputRecovery==="function")cancelInputRecovery();
    state.controlRevision=(state.controlRevision||0)+1;state.wantsControl=!enabled;state.viewerReadOnly=!!enabled;state.acquireAfterVideo=false;
    var url=new URL(location.href);url.searchParams.delete("acquireAfterVideo");if(enabled)url.searchParams.set("access","view");else url.searchParams.delete("access");history.replaceState(null,"",url);
    if(!enabled){updateControlState({mode:"available"});return takeControl(false,false)}
    var deviceId=state.selected.id;if(state.realtimeContext)state.realtimeContext.hadControl=false;
    if(typeof stopClipboardSync==="function")stopClipboardSync(true);liveInput.stop();
    if(typeof releaseSafetyControls==="function")releaseSafetyControls({keepalive:true});
    updateControlState({mode:"view-only"});
    try{await api("/api/admin/devices/"+encodeURIComponent(deviceId)+"/control/release",{method:"POST"})}
    catch(error){toast("View only is on. Control release could not be confirmed; retry or close this viewer.",true)}
  }
`;
