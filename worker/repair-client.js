// Shared by the dashboard controller and the remote viewer. Diagnosis is read-only.
export const repairClientScript=String.raw`
  var repairJobs=new Set(),repairDiagnoses=new Map();
  function repairProgress(deviceId,message){
    if(state.selected&&state.selected.id===deviceId){var el=$("repairStatus");if(el)el.textContent=message}
    window.dispatchEvent(new CustomEvent("relaydesk:repair-status",{detail:{deviceId:deviceId,message:message}}));
  }
  async function diagnoseRepair(){
    var device=state.selected;if(!device)return;
    if(repairJobs.has(device.id))throw new Error("A diagnostic or video reset is already in progress for this device.");
    repairJobs.add(device.id);repairProgress(device.id,"Checking recent health reports…");
    try{
      var health=await api("/api/admin/devices/"+encodeURIComponent(device.id)+"/realtime/state",{signal:AbortSignal.timeout(10000)});
      repairDiagnoses.set(device.id,{at:Date.now(),health:health});
      var findings=[];
      if(!health.controllerOnline)findings.push("Controller offline: open RelayDesk on the Windows computer.");
      if(health.localPaused)findings.push("Remote support is paused locally: resume it from the Windows tray.");
      if(!health.configured)findings.push("Video relay is not configured: check the server settings.");
      if(!health.agentOnline)findings.push("No recent video-engine heartbeat. If the controller is online, Reset video can request a restart.");
      if(health.lastError)findings.push("Video report: "+health.lastError);
      if(!findings.length)findings.push(health.warmStandby?"Video is muted in warm standby.":health.publisherReady?"The publisher reports ready. This does not by itself prove that the viewer receives frames.":"No ready publisher is reported. If a connection is starting, allow it to finish before resetting video.");
      repairProgress(device.id,"Checked "+new Date().toLocaleTimeString()+" · "+findings.join(" ")+" No reset was performed.");
    }catch(error){repairProgress(device.id,"Diagnosis failed: "+error.message);throw error}
    finally{repairJobs.delete(device.id)}
  }
  async function verifyRepairVideo(deviceId){
    // Server readiness alone cannot prove recovery. Require two increasing decoded-frame samples.
    var deadline=Date.now()+25000,lastPc=null,lastFrames=null;
    while(Date.now()<deadline){
      if(!state.selected||state.selected.id!==deviceId||!state.streaming||!state.realtimeContext||state.realtimeContext.deviceId!==deviceId||state.realtimeContext.closed){repairProgress(deviceId,"Video reset completed by the computer. Connect in this window to verify video recovery.");return}
      var health=await api("/api/admin/devices/"+encodeURIComponent(deviceId)+"/realtime/state",{signal:AbortSignal.timeout(10000)});
      if(health.localPaused||!health.desiredActive)throw new Error("Reset completed, but video is paused or stopped. Recovery is not verified.");
      var pc=state.realtimePc,video=$("realtimeScreen"),frames=null;
      if(!pc){await waitRealtime(500);continue}
      try{var stats=await pc.getStats();stats.forEach(function(report){if(report.type==="inbound-rtp"&&(report.kind==="video"||report.mediaType==="video")&&Number.isFinite(report.framesDecoded))frames=report.framesDecoded})}catch(error){}
      if(pc!==lastPc){lastPc=pc;lastFrames=null}
      if(health.publisherReady&&pc===state.realtimePc&&pc.connectionState==="connected"&&video&&video.readyState>=2&&video.videoWidth>0&&frames!==null&&lastFrames!==null&&frames>lastFrames){repairProgress(deviceId,"Recovery verified: the computer completed the reset and this viewer is decoding new video frames.");return}
      lastFrames=frames;await waitRealtime(500);
    }
    throw new Error("The computer completed the reset, but new video frames were not verified within 25 seconds. Download the diagnostic log before trying again.");
  }
  async function resetDeviceVideo(){
    var device=state.selected;if(!device)return;
    if(repairJobs.has(device.id))throw new Error("A diagnostic or video reset is already in progress for this device.");
    var diagnosis=repairDiagnoses.get(device.id);
    if(!diagnosis||Date.now()-diagnosis.at>30000){await diagnoseRepair();diagnosis=repairDiagnoses.get(device.id)}
    var health=diagnosis.health;
    if(!health.controllerOnline)throw new Error("The controller is offline. Open RelayDesk on the Windows computer first.");
    if(health.localPaused)throw new Error("Resume remote support locally before resetting video.");
    if(!health.configured)throw new Error("Configure the video relay first. Resetting video cannot repair missing server settings.");
    if(!window.confirm("Reset video on "+device.name+"? Active viewers will briefly disconnect. This restarts the video publisher; it does not reboot Windows or repair the MSI installation."))return;
    repairJobs.add(device.id);
    try{
      repairProgress(device.id,"Requesting video reset…");
      var queued=await api("/api/admin/devices/"+encodeURIComponent(device.id)+"/repair",{method:"POST",signal:AbortSignal.timeout(10000)});
      if(!queued.commandId)throw new Error("The server did not return a command identifier. Reset outcome is unknown; check the log before retrying.");
      var deadline=Date.now()+60000,completed=false;
      while(Date.now()<deadline){
        var result=await api("/api/admin/commands/"+encodeURIComponent(queued.commandId),{signal:AbortSignal.timeout(10000)});
        if(result.status==="completed"){completed=true;break}
        if(["failed","denied","expired","cancelled"].includes(result.status))throw new Error("Video reset "+result.status+(result.result&&result.result.message?": "+result.result.message:"."));
        repairProgress(device.id,"Video reset · "+(result.status||"pending")+" · waiting for the computer's completion report…");
        await waitRealtime(500);
      }
      if(!completed)throw new Error("The computer did not confirm completion within 60 seconds. The request may still finish; check the diagnostic log before retrying.");
      repairProgress(device.id,"Reset completed by the computer. Checking for new video frames…");
      await verifyRepairVideo(device.id);
    }catch(error){repairProgress(device.id,error.message);throw error}
    finally{repairJobs.delete(device.id);repairDiagnoses.delete(device.id)}
  }
`;
