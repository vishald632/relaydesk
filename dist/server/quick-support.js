export const quickSupportMarkup = `
<main class="quick-support">
  <header><a href="/app/devices">← Devices</a><h1>Quick support</h1></header>
  <p>Share a one-time code to view a screen your customer chooses.</p>
  <button class="button primary" id="newSession" type="button">Create support code</button>
  <p id="supportStatus" role="status" aria-live="polite"></p>
  <section id="activeSession" hidden>
    <div class="session-actions">
      <div><label for="joinLink">Customer link</label><input readonly id="joinLink"></div>
      <div><span>Support code</span><strong id="sessionCode"></strong></div>
      <button class="button" id="copyLink" type="button">Copy link</button>
      <button class="button danger" id="endSupport" type="button">End session</button>
    </div>
    <div class="support-layout">
      <div class="support-screen">
        <p id="screenStatus">Waiting for your customer to share a screen.</p>
        <video id="sharedScreen" autoplay playsinline muted hidden></video>
      </div>
      <section class="support-chat"><h2>Chat</h2>
        <div id="supportMessages" class="support-messages" role="log"></div>
        <form id="supportChat"><input id="supportMessage" aria-label="Message" maxlength="1000" autocomplete="off">
          <button class="button" id="supportSend" type="submit" disabled>Send</button></form>
      </section>
    </div>
  </section>
</main>`;

export const quickSupportStyle = `
.quick-support{max-width:1200px;margin:0 auto;padding:clamp(1rem,3vw,2rem)}
.quick-support h1{margin:.8rem 0 .25rem}.quick-support h2{font-size:1rem;margin:0}
.session-actions,.support-layout,#supportChat{display:flex;gap:.75rem;flex-wrap:wrap}
.session-actions{align-items:end;margin-bottom:1rem}
.session-actions label,.session-actions strong{display:block}.session-actions input{min-width:min(21rem,70vw)}
.support-screen,.support-chat{border:1px solid var(--line);border-radius:.75rem;padding:1rem;background:var(--panel)}
.support-screen{flex:3 1 28rem;min-width:0}.support-screen video{width:100%;background:#101722;max-height:72vh}
.support-chat{flex:1 1 17rem}.support-messages{max-height:21rem;min-height:7rem;overflow:auto;overflow-wrap:anywhere}
#supportMessage{flex:1;min-width:7rem}
`;

export const quickSupportScript = String.raw`
  const byId=id=>document.getElementById(id);
  const status=byId("supportStatus"),sendButton=byId("supportSend"),editor=byId("supportMessage"),video=byId("sharedScreen");
  let active=null;

  async function request(path,body,signal,keepalive=false){
    const response=await fetch(path,{method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify(body),signal,keepalive});
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw Object.assign(new Error(result.error||"RelayDesk could not complete the request."),{status:response.status});
    return result;
  }
  function signal(session,action,message){
    return request("/api/signal/"+action,{sessionId:session.sessionId,role:"admin",token:session.token,...message},session.abort.signal);
  }
  function displayMessage(text,mine){
    const item=document.createElement("p");
    item.textContent=(mine?"You: ":"Customer: ")+text;
    byId("supportMessages").append(item);
    item.scrollIntoView({block:"nearest"});
  }
  function disconnect(session,message){
    if(active!==session)return;
    active=null;
    session.abort.abort();
    session.peer?.close();
    video.srcObject=null;video.hidden=true;
    byId("activeSession").hidden=true;
    byId("newSession").disabled=false;
    sendButton.disabled=true;
    editor.value="";
    status.textContent=message;
  }
  function peerFor(session){
    if(session.peer)return session.peer;
    const peer=new RTCPeerConnection(session.ice);
    session.peer=peer;
    peer.onicecandidate=event=>{
      if(event.candidate&&active===session)signal(session,"send",{message:{type:"candidate",candidate:event.candidate}}).catch(()=>{});
    };
    peer.ontrack=event=>{
      if(active!==session||event.track.kind!=="video")return;
      video.srcObject=new MediaStream([event.track]);
      video.hidden=false;
      byId("screenStatus").textContent="Customer screen";
    };
    peer.onconnectionstatechange=()=>{
      if(active!==session)return;
      if(peer.connectionState==="failed"||peer.connectionState==="disconnected")byId("screenStatus").textContent="Video interrupted. Ask the customer to share again.";
    };
    return peer;
  }
  async function handle(session,message){
    if(message.type==="peer-ready"){
      await signal(session,"send",{message:{type:"peer-ready"}});
      session.chatReady=true;
      sendButton.disabled=session.sending;
      status.textContent="Customer joined.";
    }else if(message.type==="chat"){
      displayMessage(message.text,false);
    }else if(message.type==="offer"){
      const peer=peerFor(session);
      await peer.setRemoteDescription(message.description);
      for(const candidate of session.candidates.splice(0))await peer.addIceCandidate(candidate).catch(()=>{});
      await peer.setLocalDescription(await peer.createAnswer());
      await signal(session,"send",{message:{type:"answer",description:peer.localDescription}});
    }else if(message.type==="candidate"&&message.candidate){
      const peer=peerFor(session);
      if(peer.remoteDescription)await peer.addIceCandidate(message.candidate).catch(()=>{});
      else if(session.candidates.length<128)session.candidates.push(message.candidate);
    }
  }
  async function poll(session){
    while(active===session){
      let delay=700;
      try{
        const update=await signal(session,"poll",{after:session.after});
        for(const entry of update.messages||[]){
          if(active!==session)return;
          await handle(session,entry.message);
          session.after=entry.id;
        }
      }catch(error){
        if(active!==session)return;
        if([401,403,404,410].includes(error.status)){disconnect(session,"The support session ended or expired.");return}
        status.textContent="Session connection interrupted. Retrying…";
        delay=1800;
      }
      await new Promise(resolve=>setTimeout(resolve,delay));
    }
  }

  byId("newSession").onclick=async()=>{
    byId("newSession").disabled=true;
    try{
      const issued=await request("/api/admin/sessions",{});
      const session={...issued,abort:new AbortController(),after:0,candidates:[],ice:{}};
      active=session;
      byId("activeSession").hidden=false;
      byId("sessionCode").textContent=issued.code;
      byId("joinLink").value=issued.customerUrl;
      byId("supportMessages").replaceChildren();
      byId("screenStatus").textContent="Waiting for your customer to share a screen.";
      status.textContent="Waiting for your customer to join.";
      try{const config=await signal(session,"ice",{});session.ice={iceServers:config.iceServers||[]}}
      catch{}
      if(active===session)void poll(session);
    }catch(error){status.textContent=error.message;byId("newSession").disabled=false}
  };
  byId("copyLink").onclick=async()=>{
    try{await navigator.clipboard.writeText(byId("joinLink").value);status.textContent="Link copied."}
    catch{byId("joinLink").select();status.textContent="Copy the selected link."}
  };
  byId("endSupport").onclick=async()=>{
    const session=active;
    if(!session||session.ending)return;
    session.ending=true;
    try{await request("/api/admin/sessions/"+encodeURIComponent(session.sessionId)+"/end",{});disconnect(session,"Support session ended.")}
    catch(error){session.ending=false;status.textContent=error.message}
  };
  byId("supportChat").onsubmit=async event=>{
    event.preventDefault();
    const session=active,text=editor.value.trim();
    if(!session?.chatReady||!text||session.sending)return;
    session.sending=true;sendButton.disabled=true;
    try{
      await signal(session,"send",{message:{type:"chat",text}});
      if(active!==session)return;
      displayMessage(text,true);
      if(editor.value.trim()===text)editor.value="";
    }catch{if(active===session)status.textContent="Could not send. Your message is still here."}
    finally{session.sending=false;if(active===session)sendButton.disabled=false}
  };
  window.addEventListener("pagehide",()=>{
    const session=active;
    if(!session)return;
    request("/api/admin/sessions/"+encodeURIComponent(session.sessionId)+"/end",{},undefined,true).catch(()=>{});
    disconnect(session,"Support session closed.");
  });
`;
