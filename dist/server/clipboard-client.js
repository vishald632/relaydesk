export const clipboardClientScript = String.raw`
  function clipboardStatus(message){var el=$("clipboardSyncStatus");if(el)el.textContent=message}
  function stopClipboardSync(notify){
    clearInterval(state.clipboardPoll);clearTimeout(state.clipboardStartTimer);state.clipboardPoll=null;
    if(notify&&state.clipboardSyncId&&liveInput.ready)try{liveInput.socket.send(JSON.stringify({type:"clipboard.stop",syncId:state.clipboardSyncId}))}catch(error){}
    state.clipboardEnabled=false;state.clipboardSyncId=null;state.clipboardLastLocal=null;state.clipboardRemoteText=null;state.clipboardPolling=false;
    if(state.clipboardWrites)state.clipboardWrites.forEach(function(p){clearTimeout(p.timer);p.reject(new Error("Clipboard sync stopped."))});state.clipboardWrites=new Map();
    var toggle=$("toggleClipboardSync");if(toggle){toggle.textContent="Clipboard sync: Off";toggle.setAttribute("aria-pressed","false")}
    if($("remoteClipboardText"))$("remoteClipboardText").value="";
    clipboardStatus("Text sync is off. Enable it for this control session.");
  }
  function clipboardChannelReady(){return state.clipboardEnabled&&state.clipboardSyncId&&liveInput.ready&&state.controlMode==="controller"&&!state.viewerReadOnly}
  async function toggleClipboardSync(){
    if(state.clipboardSyncId){stopClipboardSync(true);return}
    if(!state.selected||state.viewerReadOnly||state.controlMode!=="controller"||!liveInput.ready)return toast("Connect and acquire control before enabling clipboard sync.",true);
    if(!liveInput.clipboardSupported)return toast("Upgrade the remote computer to agent 2.6.13 for clipboard sync.",true);
    // Explicit gesture establishes a local baseline. Permission denial leaves manual paste/copy available.
    var deviceId=state.selected.id,socket=liveInput.socket,baseline=null;try{if(navigator.clipboard?.readText)baseline=await navigator.clipboard.readText()}catch(error){}
    if(!liveInput.ready||state.controlMode!=="controller"||state.selected?.id!==deviceId||liveInput.socket!==socket)return;
    state.clipboardLastLocal=baseline;state.clipboardWrites=new Map();state.clipboardSyncId="clip_"+Date.now()+"_"+Math.random().toString(36).slice(2,10);
    $("toggleClipboardSync").textContent="Clipboard sync: Awaiting approval";$("toggleClipboardSync").setAttribute("aria-pressed","true");
    clipboardStatus("Waiting for approval on the remote PC. Text only; up to 10000 characters.");
    liveInput.socket.send(JSON.stringify({type:"clipboard.start",syncId:state.clipboardSyncId}));
    var syncId=state.clipboardSyncId;state.clipboardStartTimer=setTimeout(function(){if(state.clipboardSyncId===syncId&&!state.clipboardEnabled){stopClipboardSync(true);clipboardStatus("Approval timed out. Enable sync to try again.")}},35000);
  }
  async function sendClipboardText(text){
    if(!clipboardChannelReady())throw new Error("Enable clipboard sync and wait for approval.");
    if(typeof text!=="string"||text.length>10000)throw new Error("Clipboard sync supports text up to 10000 characters.");
    if(liveInput.socket.bufferedAmount>32768)throw new Error("Input connection is busy. Try clipboard sharing again shortly.");
    if(state.clipboardWrites.size)throw new Error("A clipboard update is still pending. Try again shortly.");
    var requestId="write_"+Date.now()+"_"+Math.random().toString(36).slice(2,8),syncId=state.clipboardSyncId;
    await new Promise(function(resolve,reject){var timer=setTimeout(function(){state.clipboardWrites.delete(requestId);reject(new Error("Clipboard update timed out. Try again."))},5000);state.clipboardWrites.set(requestId,{resolve:resolve,reject:reject,timer:timer});try{liveInput.socket.send(JSON.stringify({type:"clipboard.write",syncId:syncId,requestId:requestId,text:text}))}catch(error){clearTimeout(timer);state.clipboardWrites.delete(requestId);reject(error)}});
    if(state.clipboardSyncId===syncId)state.clipboardLastLocal=text;
  }
  async function pollLocalClipboard(){
    if(!clipboardChannelReady()||state.clipboardPolling||document.hidden||!document.hasFocus()||state.clipboardWrites.size||!navigator.permissions?.query)return;
    state.clipboardPolling=true;var syncId=state.clipboardSyncId;
    try{
      var permission=await navigator.permissions.query({name:"clipboard-read"});if(permission.state!=="granted")return;
      var text=await navigator.clipboard.readText();if(!clipboardChannelReady()||state.clipboardSyncId!==syncId)return;
      if(state.clipboardLastLocal===null){state.clipboardLastLocal=text;return}
      if(text!==state.clipboardLastLocal&&text.length<=10000)await sendClipboardText(text);
    }catch(error){/* Never repeatedly prompt for background clipboard access. */}finally{state.clipboardPolling=false}
  }
  async function sendLocalClipboard(){try{var text=await navigator.clipboard.readText();await sendClipboardText(text);clipboardStatus("Local text copied to the remote clipboard.")}catch(error){toast(error.message||"Browser clipboard access was denied. Paste text into Set remote clipboard instead.",true)}}
  async function copyRemoteClipboard(){try{if(state.clipboardRemoteText===null||state.clipboardRemoteText===undefined)throw new Error("Copy text on the remote PC first.");await navigator.clipboard.writeText(state.clipboardRemoteText);state.clipboardLastLocal=state.clipboardRemoteText;clipboardStatus("Remote text copied to this computer.")}catch(error){toast(error.message||"Select and copy the remote text shown below.",true)}}
  async function handleClipboardMessage(message){
    if(!state.clipboardSyncId||message.syncId!==state.clipboardSyncId)return;
    var detail=message.detail||{},syncId=state.clipboardSyncId;
    if(message.type==="clipboard.state"){
      clearTimeout(state.clipboardStartTimer);
      if(!detail.enabled){stopClipboardSync(false);clipboardStatus(detail.message||"Clipboard sync stopped.");return}
      state.clipboardEnabled=true;$("toggleClipboardSync").textContent="Clipboard sync: On";clipboardStatus("Text sync active for this session. Browser permission is required for automatic local access.");
      clearInterval(state.clipboardPoll);state.clipboardPoll=setInterval(pollLocalClipboard,1000);
    }else if(message.type==="clipboard.update"){
      if(!state.clipboardEnabled||typeof detail.text!=="string"||detail.text.length>10000)return;
      state.clipboardRemoteText=detail.text;$("remoteClipboardText").value=detail.text;
      // The initial snapshot must not overwrite text the technician already copied locally.
      if(!detail.initial&&!document.hidden&&document.hasFocus())try{await navigator.clipboard.writeText(detail.text);if(state.clipboardSyncId===syncId)state.clipboardLastLocal=detail.text}catch(error){clipboardStatus("Remote text is ready. Click Copy remote text or select it below.")}
    }else if(message.type==="clipboard.written"){
      var pending=state.clipboardWrites.get(detail.requestId);if(pending){state.clipboardWrites.delete(detail.requestId);clearTimeout(pending.timer);pending.resolve()}
    }else if(message.type==="clipboard.error"){
      state.clipboardWrites.forEach(function(p){clearTimeout(p.timer);p.reject(new Error(detail.message||"Clipboard sharing failed."))});state.clipboardWrites.clear();clipboardStatus(detail.message||"Clipboard sharing failed.");
    }
  }
  async function pasteLocalClipboardToRemote(){try{var deviceId=state.selected&&state.selected.id,text=await navigator.clipboard.readText();await sendClipboardText(text);if(state.selected&&state.selected.id===deviceId&&clipboardChannelReady())await command("input",{action:"key",key:"CTRL+V"},true)}catch(error){toast(error.message||"Use Send local clipboard, then paste on the remote PC.",true)}}
  function installClipboardSync(){
    var panel=document.querySelector('[data-panel="Clipboard"]');if(!panel||$("toggleClipboardSync"))return;
    panel.insertAdjacentHTML("beforeend",'<section class="clipboard-sync-controls"><button class="button" id="toggleClipboardSync" type="button" aria-pressed="false">Clipboard sync: Off</button><p id="clipboardSyncStatus" class="field-help" role="status">Text sync is off. Enable it for this control session.</p><div class="toolbar-quick"><button class="button" id="sendLocalClipboard" type="button">Send local clipboard</button><button class="button" id="copyRemoteClipboard" type="button">Copy remote text</button></div><label>Remote clipboard text<textarea id="remoteClipboardText" readonly rows="3" maxlength="10000" placeholder="Copy text on the remote PC after enabling sync"></textarea></label><p class="field-help">Text only. Automatic clipboard access depends on browser permission and an active tab. Manual send/copy remains available. Sync stops on disconnect or loss of control.</p></section>');
    $("toggleClipboardSync").onclick=toggleClipboardSync;$("sendLocalClipboard").onclick=sendLocalClipboard;$("copyRemoteClipboard").onclick=copyRemoteClipboard;
  }
`;
