// Browser input intent is separate from the server's exclusive control lease.
export const viewerControlScript = String.raw`
  function syncViewerMode(){
    var takeover=$("takeControl");
    if(takeover){
      var role=state.security?.current?.role;
      var paused=typeof inputRecoveryPaused==="function"&&inputRecoveryPaused();
      var canRetry=paused&&!state.inputRecoveryDeviceId&&(role==="administrator"||role==="technician");
      var canTakeOver=Boolean(state.controlOwner)&&state.controlMode!=="controller"&&role==="administrator";
      takeover.hidden=!state.streaming||state.viewerReadOnly||(!canRetry&&!canTakeOver);
      takeover.disabled=!!state.controlPending;
      takeover.textContent=canRetry&&state.inputOsBlocked?"Retry input":canRetry&&!canTakeOver?"Acquire control":"Take control";
    }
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
    state.sharedInput=Boolean(control.isController&&control.sharedInput);
    if(control.isController&&state.selected){liveInput.start(state.selected.id,recoveryAttempt)}
    else if(liveInput.deviceId)liveInput.stop();
    var label=state.viewerReadOnly||restricted?"View only":typeof inputRecoveryPaused==="function"&&inputRecoveryPaused()?(state.inputRecoveryDeviceId?"Input reconnecting":state.inputOsBlocked?"Windows blocked input":"Input paused"):state.controlMode==="controller"?(state.sharedInput?"Shared keyboard and mouse":"You have control"):state.controlOwner?"Viewing · "+state.controlOwner.name+" controls":state.streaming?"Connecting control…":"Control available";
    $("controlState").textContent=label;$("controlState").className="pill "+(state.controlMode==="controller"?"good":"warn");
    document.querySelectorAll('[data-key],#toolbarSendText').forEach(function(element){element.disabled=state.controlMode!=="controller"});
    document.querySelectorAll('#toolbarSetClipboard,#toggleClipboardSync,#sendLocalClipboard,#copyRemoteClipboard,#secureAttention,#privacyButton,#toolbarPrivacy,#blockInputButton,#toolbarInputPause,#runOperation').forEach(function(element){element.disabled=state.controlMode!=="controller"||state.sharedInput});
    syncViewerMode();syncCapabilities();
    if(typeof syncMonitorConfirmation==="function")syncMonitorConfirmation();
  }
  async function takeControl(force,automatic){
    if(!state.selected||state.controlPending||automatic&&state.wantsControl===false)return;
    if(state.security&&state.security.current&&state.security.current.role==="viewer")return;
    var deviceId=state.selected.id,revision=state.controlRevision||0,context=state.realtimeContext,control;
    state.controlPending=true;
    try{
      control=await api("/api/admin/devices/"+encodeURIComponent(deviceId)+"/control/acquire",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({force:!!force,viewerId:context?.viewerId}),signal:AbortSignal.timeout(10000)});
      if(context&&(context.closed||context!==state.realtimeContext)||!state.selected||state.selected.id!==deviceId||revision!==(state.controlRevision||0)||state.wantsControl===false){
        if(control.isController)await api("/api/admin/devices/"+encodeURIComponent(deviceId)+"/control/release",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({viewerId:context?.viewerId})}).catch(function(){});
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
    if(!automatic&&!state.inputOsBlocked&&control&&!control.isController&&!state.viewerReadOnly&&state.security&&state.security.current&&state.security.current.role==="administrator"&&confirm((control.controller&&control.controller.name||"Another technician")+" currently has control. Take over this device?"))return takeControl(true,false);
  }
  async function setViewerReadOnly(enabled){
    if(!state.selected)return;
    if(!enabled&&state.security&&state.security.current&&state.security.current.role==="viewer")return;
    if(typeof cancelInputRecovery==="function")cancelInputRecovery();
    state.controlRevision=(state.controlRevision||0)+1;state.wantsControl=!enabled;state.viewerReadOnly=!!enabled;state.acquireAfterVideo=false;
    var url=new URL(location.href);url.searchParams.delete("acquireAfterVideo");if(enabled)url.searchParams.set("access","view");else url.searchParams.delete("access");history.replaceState(null,"",url);
    if(!enabled){updateControlState({mode:"available"});return takeControl(false,false)}
    var deviceId=state.selected.id,viewerId=state.realtimeContext?.viewerId,sharedInput=state.sharedInput;if(state.realtimeContext)state.realtimeContext.hadControl=false;
    if(typeof stopClipboardSync==="function")stopClipboardSync(true);liveInput.stop();
    if(!sharedInput&&typeof releaseSafetyControls==="function")releaseSafetyControls({keepalive:true});
    updateControlState({mode:"view-only"});
    try{await api("/api/admin/devices/"+encodeURIComponent(deviceId)+"/control/release",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({viewerId:viewerId})})}
    catch(error){toast("View only is on. Control release could not be confirmed; retry or close this viewer.",true)}
  }
`;
