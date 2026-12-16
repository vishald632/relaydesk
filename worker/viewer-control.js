// Browser input intent is separate from the server's exclusive control lease.
export const viewerControlScript = String.raw`
  function syncViewerMode(){
    var takeover=$("takeControl");if(takeover)takeover.disabled=!!state.controlPending||!(state.security&&state.security.current&&state.security.current.role==="administrator");
    var button=$("viewerViewOnly");if(!button)return;
    var restricted=state.security&&state.security.current&&state.security.current.role==="viewer";
    button.setAttribute("aria-pressed",String(!!state.viewerReadOnly||!!restricted));
    button.textContent="View only: "+(state.viewerReadOnly||restricted?"On":"Off");
    button.disabled=!!restricted||!state.streaming;
    button.title=restricted?"Your account has view-only permission.":"Switch between viewing and mouse/keyboard control without reconnecting.";
  }
  function updateControlState(control){
    control=control||{mode:"available"};
    var restricted=state.security&&state.security.current&&state.security.current.role==="viewer";
    if(state.viewerReadOnly||restricted)control=Object.assign({},control,{mode:"view-only",isController:false});
    state.controlMode=control.mode||"available";state.controlOwner=control.controller||null;
    if(control.isController&&state.selected){liveInput.start(state.selected.id)}
    else if(liveInput.deviceId)liveInput.stop();
    var label=state.viewerReadOnly||restricted?"View only":state.controlMode==="controller"?"You have control":state.controlOwner?"Viewing · "+state.controlOwner.name+" controls":state.streaming?"Connecting control…":"Control available";
    $("controlState").textContent=label;$("controlState").className="pill "+(state.controlMode==="controller"?"good":"warn");
    $("takeControl").hidden=!!restricted||!!state.viewerReadOnly||!state.streaming||!state.controlOwner||state.controlMode==="controller";
    $("takeControl").textContent="Take control";$("takeControl").disabled=state.controlPending||!(state.security&&state.security.current&&state.security.current.role==="administrator");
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
