// This controller operates only inside the authenticated remote viewer.
export const recordingClientScript = String.raw`
  function notifyRecordingChanged(){if(typeof CustomEvent==="function")window.dispatchEvent(new CustomEvent("relaydesk:recording-event"))}
  function recordingState(current,status,errorCode){
    return api("/api/admin/recordings/"+encodeURIComponent(current.id)+"/state",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({status:status,errorCode:errorCode}),signal:AbortSignal.timeout(5000)}).catch(function(){});
  }
  function syncRecordingControls(){
    var button=$("recordSession");if(!button)return;
    button.disabled=!!state.recordingUploadBusy;
    button.textContent=state.recordingUploadBusy?"Uploading…":state.pendingRecording?"Retry upload":state.recording?"Stop recording":"Start recording";
    button.classList.toggle("recording-live",!!state.recording);
    if($("saveUnsavedRecording"))$("saveUnsavedRecording").hidden=!state.pendingRecording||!state.pendingRecording.allowLocalDownload;
    if($("discardUnsavedRecording"))$("discardUnsavedRecording").hidden=!state.pendingRecording||!!state.recordingUploadBusy;
  }
  function saveUnsavedRecording(){
    var current=state.pendingRecording;if(!current||!current.allowLocalDownload)return;
    var link=document.createElement("a");link.href=URL.createObjectURL(current.blob);link.download="RelayDesk-"+current.id+(current.mime.indexOf("video/mp4")===0?".mp4":".webm");link.click();setTimeout(function(){URL.revokeObjectURL(link.href)},10000);
    toast("Local copy downloaded. Use Retry upload to save it to recording storage.");
  }
  function discardUnsavedRecording(){
    if(!state.pendingRecording||state.recordingUploadBusy)return;
    if(!confirm("Discard the unsaved recording held in this viewer? It will not be available in recording storage."))return;
    state.pendingRecording=null;$("recordingState").textContent="Unsaved recording discarded";syncRecordingControls();
  }
  async function toggleRecording(){
    if(state.recordingUploadBusy)return;
    if(state.pendingRecording){state.recordingUploadPromise=uploadPendingRecording();return state.recordingUploadPromise}
    if(state.recording&&state.recording.recorder.state!=="inactive"){state.recording.recorder.stop();return}
    if(!state.selected||!state.realtimeMode||!$("realtimeScreen").srcObject)return toast("Connect the Auto HD screen before recording.",true);
    if(typeof MediaRecorder!=="function")return toast("This browser cannot record the remote video. Try a browser with MediaRecorder support.",true);
    var mime=["video/webm;codecs=vp9","video/webm;codecs=vp8","video/mp4","video/webm"].find(function(value){return MediaRecorder.isTypeSupported(value)});
    if(!mime)return toast("This browser has no supported WebM or MP4 recording encoder.",true);
    var current=null;
    try{
      var policy=await api("/api/admin/recording-policy");
      if(!policy.enabled)throw new Error("Session recording is disabled. Enable a policy in the dashboard’s Recordings workspace.");
      var reason=$("recordingReason").value.trim();
      if(policy.requireReason&&!reason)throw new Error("Enter a recording reason in Tools before starting.");
      var recorder=new MediaRecorder($("realtimeScreen").srcObject,{mimeType:mime,videoBitsPerSecond:4000000});
      var start=await api("/api/admin/recordings",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({deviceId:state.selected.id,reason:reason})});
      current={id:start.recordingId,recorder:recorder,chunks:[],bytes:0,mime:recorder.mimeType||mime,allowLocalDownload:!!policy.allowDownload&&state.security.current.role==="administrator"};
      state.recording=current;
      recorder.ondataavailable=function(event){if(event.data&&event.data.size){current.chunks.push(event.data);current.bytes+=event.data.size;if(current.bytes>=68*1024*1024&&recorder.state!=="inactive"){toast("Recording reached its upload size limit and is being saved.");recorder.stop()}}};
      recorder.onerror=function(){toast("Browser recording interrupted. RelayDesk will try to save the captured portion.",true);if(recorder.state!=="inactive")recorder.stop()};
      recorder.onstop=function(){return completeRecording(current)};
      recorder.start(2000);
      state.recordingTimer=setTimeout(function(){if(recorder.state!=="inactive")recorder.stop()},Number(start.maxDurationMinutes||30)*60000);
      $("recordingState").textContent="Recording · visible";$("recordingState").className="pill warn";syncRecordingControls();notifyRecordingChanged();
      toast("Recording started. Keep this viewer open until the upload is saved.");
    }catch(error){if(current){state.recording=null;await recordingState(current,"failed","capture");syncRecordingControls();notifyRecordingChanged()}toast(error.message,true)}
  }
  function completeRecording(current){
    current=current||state.recording;if(!current||current.finishing)return state.recordingUploadPromise;
    current.finishing=true;clearTimeout(state.recordingTimer);state.recording=null;
    current.blob=new Blob(current.chunks,{type:current.mime});current.chunks=[];state.pendingRecording=current;syncRecordingControls();
    state.recordingUploadPromise=uploadPendingRecording();return state.recordingUploadPromise;
  }
  async function uploadPendingRecording(){
    var current=state.pendingRecording;if(!current||state.recordingUploadBusy)return;
    state.recordingUploadBusy=true;syncRecordingControls();$("recordingState").className="pill info";$("recordingState").textContent="Preparing upload…";
    try{
      if(!current.blob.size||current.blob.size>75*1024*1024){var sizeError=new Error(current.blob.size?"Recording exceeds 75 MB. Save its local copy if your policy permits.":"No video was captured.");sizeError.code=current.blob.size?"too_large":"empty";throw sizeError}
      await recordingState(current,"uploading");notifyRecordingChanged();
      await new Promise(function(resolve,reject){
        var xhr=new XMLHttpRequest();xhr.open("PUT",typeof scopedSupportUrl==="function"?scopedSupportUrl("/api/admin/recordings/"+encodeURIComponent(current.id)+"/content"):"/api/admin/recordings/"+encodeURIComponent(current.id)+"/content");xhr.timeout=300000;
        xhr.setRequestHeader("content-type",current.mime);xhr.setRequestHeader("x-relaydesk-user-active","1");
        xhr.upload.onprogress=function(event){if(event.lengthComputable)$("recordingState").textContent=event.loaded===event.total?"Upload received · saving…":"Uploading "+Math.round(event.loaded*100/event.total)+"%"};
        xhr.onload=function(){var data={};try{data=JSON.parse(xhr.responseText||"{}")}catch(error){}if(xhr.status>=200&&xhr.status<300)resolve();else{var error=new Error(data.error||"Recording upload failed.");error.code=xhr.status===413?"too_large":xhr.status===401||xhr.status===403?"denied":"network";reject(error)}};
        xhr.onerror=function(){reject(new Error("Network interrupted during recording upload."))};xhr.ontimeout=function(){reject(new Error("Recording upload timed out."))};xhr.onabort=function(){reject(new Error("Recording upload was interrupted."))};xhr.send(current.blob);
      });
      state.pendingRecording=null;$("recordingState").textContent="Saved";$("recordingState").className="pill good";toast("Recording saved to R2 storage.");
    }catch(error){await recordingState(current,"failed",error.code||"network");$("recordingState").textContent="Upload failed · recording kept in this viewer";$("recordingState").className="pill bad";toast(error.message+" Keep the viewer open to retry.",true)}
    finally{state.recordingUploadBusy=false;syncRecordingControls();notifyRecordingChanged()}
  }
  function stopActiveRecording(){
    var current=state.recording;if(!current)return state.recordingUploadPromise||Promise.resolve();
    return new Promise(function(resolve){var stopped=current.recorder.onstop;current.recorder.onstop=function(){Promise.resolve(stopped()).then(resolve)};if(current.recorder.state!=="inactive")current.recorder.stop()});
  }
`;
