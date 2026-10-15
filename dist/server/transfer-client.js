// Authenticated viewer file transfers. Filenames cross HTTP headers as UTF-8 escapes.
export const transferClientScript = String.raw`
  async function loadTransfers(){
    clearTimeout(state.transferPollTimer);
    var device=state.selected;if(!device)return;
    var sequence=state.transferLoadSequence=(state.transferLoadSequence||0)+1;
    try{
      var data=await api("/api/admin/devices/"+encodeURIComponent(device.id)+"/files/transfers");
      if(!state.selected||state.selected.id!==device.id||sequence!==state.transferLoadSequence)return;
      var rows=$("transferRows");rows.innerHTML="";
      (data.transfers||[]).forEach(function(transfer){
        var tr=document.createElement("tr");
        tr.innerHTML="<td><strong>"+escapeHtml(transfer.filename)+"</strong><br><span class=\"muted\">"+escapeHtml(transfer.direction==="to_device"?"To device":"From device")+" · "+escapeHtml(transfer.status)+" · "+formatBytes(transfer.sizeBytes)+(transfer.error?" · "+escapeHtml(transfer.error):"")+"</span></td><td></td>";
        if(transfer.downloadable){var button=document.createElement("button");button.className="button small";button.textContent="Download";button.onclick=function(){downloadTransfer(transfer)};tr.lastElementChild.appendChild(button)}
        if(transfer.destinationPath||transfer.sourcePath){var location=document.createElement("p");location.className="field-help transfer-location";location.textContent=(transfer.destinationPath?"Saved on remote PC: ":"Requested from remote PC: ")+(transfer.destinationPath||transfer.sourcePath);tr.firstElementChild.appendChild(location);var copy=document.createElement("button");copy.className="button small";copy.textContent="Copy path";copy.onclick=function(){navigator.clipboard.writeText(transfer.destinationPath||transfer.sourcePath).then(function(){toast("Remote path copied.")}).catch(function(){toast("Copy the path shown in the transfer details.",true)})};tr.lastElementChild.appendChild(copy)}
        if(transfer.downloadable&&typeof window.showSaveFilePicker==="function"&&window.isSecureContext){var save=document.createElement("button");save.className="button small";save.textContent="Save as…";save.onclick=function(){saveReceivedTransfer(transfer)};tr.lastElementChild.appendChild(save)}
        rows.appendChild(tr);
      });
      if(!rows.children.length)rows.innerHTML='<tr><td class="muted">No transfers yet.</td></tr>';
      if((data.transfers||[]).some(function(t){return ["queued","awaiting_approval","transferring"].includes(t.status)})){
        state.transferPollTimer=setTimeout(function(){if(state.selected&&state.selected.id===device.id)loadTransfers()},2500);
      }
    }catch(error){if(sequence===state.transferLoadSequence&&error.status!==403)toast(error.message,true)}
  }
  async function sendTransferUpload(deviceId,file,progress,retried){
    try{
      return await new Promise(function(resolve,reject){
        var xhr=new XMLHttpRequest();
        xhr.open("POST","/api/admin/devices/"+encodeURIComponent(deviceId)+"/files/upload");
        xhr.timeout=300000;
        xhr.setRequestHeader("content-type","application/octet-stream");
        xhr.setRequestHeader("x-relaydesk-filename-utf8",encodeURIComponent(file.name));
        xhr.setRequestHeader("x-relaydesk-user-active","1");
        xhr.upload.onprogress=function(event){if(event.lengthComputable)progress.value=Math.round(event.loaded*100/event.total)};
        xhr.onload=function(){var data={};try{data=JSON.parse(xhr.responseText||"{}")}catch(error){}if(xhr.status>=200&&xhr.status<300)resolve(data);else{var problem=new Error(data.error||"File transfer failed.");problem.status=xhr.status;reject(problem)}};
        xhr.onerror=function(){reject(new Error("Network interrupted during file upload. Choose Send file to retry."))};
        xhr.ontimeout=function(){reject(new Error("File upload timed out. Check the connection and retry."))};
        xhr.onabort=function(){reject(new Error("File upload cancelled."))};
        xhr.send(file);
      });
    }catch(error){
      if(error.status===428&&!retried){await reauthenticateInteractive();return sendTransferUpload(deviceId,file,progress,true)}
      throw error;
    }
  }
  async function uploadTransfer(){
    if(!state.selected||state.transferUploading)return;
    var deviceId=state.selected.id,file=$("transferFile").files[0];
    if(!file)return toast("Choose a file first.",true);
    if(!file.size||file.size>50*1024*1024)return toast("Choose a non-empty file up to 50 MB.",true);
    var button=$("uploadTransfer"),progress=$("transferProgress");
    state.transferUploading=true;button.disabled=true;progress.hidden=false;progress.value=0;
    try{
      var data=await sendTransferUpload(deviceId,file,progress,false);
      toast(data.message||"File queued for delivery.");
      if(state.selected&&state.selected.id===deviceId){$("transferFile").value="";await loadTransfers()}
    }catch(error){toast(error.message,true)}finally{
      state.transferUploading=false;syncCapabilities();applyPlanUi();
      progress.hidden=true;
    }
  }
  async function requestTransfer(){
    if(!state.selected||state.transferRequesting)return;
    var deviceId=state.selected.id,remotePath=$("remoteFilePath").value.trim();
    if(remotePath.startsWith('"')&&remotePath.endsWith('"'))remotePath=remotePath.slice(1,-1).trim();
    remotePath=remotePath.replace(/\//g,"\\");
    if(!remotePath)return toast("Enter the complete file path on the remote computer.",true);
    state.transferRequesting=true;$("requestTransfer").disabled=true;
    try{
      var data=await api("/api/admin/devices/"+encodeURIComponent(deviceId)+"/files/request",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({remotePath:remotePath})});
      toast(data.message);
      if(state.selected&&state.selected.id===deviceId){$("remoteFilePath").value="";await loadTransfers()}
    }catch(error){toast(error.message,true)}finally{state.transferRequesting=false;syncCapabilities();applyPlanUi()}
  }
  async function openRemoteExplorer(){
    try{
      if(!state.selected||state.viewerReadOnly||state.controlMode!=="controller")throw new Error("Acquire control to open File Explorer on the remote PC.");
      if(typeof liveInput!=="undefined"&&!liveInput.compatibility&&!liveInput.ready)throw new Error("Wait for live input to connect, then open File Explorer.");
      // One ordered chord opens Explorer without running a typed shell command.
      for(var event of [{key:"WIN",pressed:true},{key:"E",pressed:true},{key:"E",pressed:false},{key:"WIN",pressed:false}])await command("input",Object.assign({action:"key-state"},event),true);
      toast("File Explorer requested on the remote PC. Browse there and use Copy as path for Request file.");
    }catch(error){toast(error.message,true)}
  }
  async function saveReceivedTransfer(transfer){
    try{var handle=await window.showSaveFilePicker({suggestedName:transfer.filename});await downloadTransfer(transfer,false,handle)}catch(error){if(error.name!=="AbortError")toast(error.message,true)}
  }
  async function downloadTransfer(transfer,retried,saveHandle){
    try{
      var response=await fetch("/api/admin/transfers/"+encodeURIComponent(transfer.id)+"/download",{headers:{"x-relaydesk-user-active":"1"},signal:AbortSignal.timeout(300000)});
      if(response.status===428&&!retried){await reauthenticateInteractive();return downloadTransfer(transfer,true,saveHandle)}
      if(!response.ok){var problem=await response.json().catch(function(){return {}});throw new Error(problem.error||"Transferred file is unavailable.")}
      var blob=await response.blob();
      if(saveHandle){var writable=await saveHandle.createWritable();try{await writable.write(blob);await writable.close()}catch(error){await writable.abort().catch(function(){});throw error}toast("Saved on this computer as "+saveHandle.name+".");return}
      var link=document.createElement("a");
      link.href=URL.createObjectURL(blob);link.download=transfer.filename;
      document.body.appendChild(link);link.click();link.remove();
      setTimeout(function(){URL.revokeObjectURL(link.href)},60000);
      toast("Downloaded to this computer using your browser download settings. Open browser Downloads and choose Show in folder to locate it.");
    }catch(error){toast(error.message,true)}
  }
`;
