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
  async function downloadTransfer(transfer,retried){
    try{
      var response=await fetch("/api/admin/transfers/"+encodeURIComponent(transfer.id)+"/download",{headers:{"x-relaydesk-user-active":"1"},signal:AbortSignal.timeout(300000)});
      if(response.status===428&&!retried){await reauthenticateInteractive();return downloadTransfer(transfer,true)}
      if(!response.ok){var problem=await response.json().catch(function(){return {}});throw new Error(problem.error||"Transferred file is unavailable.")}
      var blob=await response.blob(),link=document.createElement("a");
      link.href=URL.createObjectURL(blob);link.download=transfer.filename;
      document.body.appendChild(link);link.click();link.remove();
      setTimeout(function(){URL.revokeObjectURL(link.href)},60000);
      toast("Transferred file downloaded.");
    }catch(error){toast(error.message,true)}
  }
`;
