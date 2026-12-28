import {liveInputAuthority,normalizeLiveInput} from './live-input.js';
// Hosted inside the existing per-device Durable Object; no new binding/migration.
export class LiveInputHub {
  constructor(state,env){this.state=state;this.env=env;this.chain=Promise.resolve();}
  sockets(role){return this.state.getWebSockets().filter(s=>s.deserializeAttachment()?.role===role&&s.readyState!==2&&s.readyState!==3);}
  send(socket,message){socket.send(JSON.stringify(message));}
  identity(socket){return socket.deserializeAttachment();}
  responsive(agent){
    const channel=this.identity(agent);
    return Date.now()-(channel.lastPulse||channel.connectedAt||Date.now())<=6500;
  }
  linkedAgent(identity,authority){
    const agent=this.sockets('input-agent').find(s=>this.identity(s).id===identity.agentSocketId);
    const current=agent&&this.identity(agent);
    if(!current||current.secretHash!==authority.secret_hash||
       !this.responsive(agent))throw Error('Input agent disconnected');
    return agent;
  }
  async connect(request){
    const identity=JSON.parse(request.headers.get('x-relaydesk-input-identity')||'{}');
    if(!identity.deviceId||!['input-agent','input-viewer'].includes(identity.role))return new Response('Invalid input identity',{status:403});
    const agent=identity.role==='input-viewer'?this.sockets('input-agent').find(s=>this.responsive(s)):null;
    if(identity.role==='input-viewer'&&!agent)return Response.json({available:false},{status:409});
    if(agent)identity.agentSocketId=this.identity(agent).id;
    const pair=new WebSocketPair();identity.id=crypto.randomUUID();identity.sequence=0;identity.connectedAt=Date.now();identity.rateAt=Date.now();identity.rateCount=0;
    this.state.acceptWebSocket(pair[1]);pair[1].serializeAttachment(identity);
    if(identity.role==='input-agent'){
      for(const other of this.sockets('input-agent'))if(other!==pair[1])other.close(1000,'Agent connection replaced');
    }
    this.send(pair[1],{type:'input.ready',serverNow:Date.now(),channelId:identity.id,clipboardSupported:Boolean(agent&&this.clipboardCapable(this.identity(agent)))});
    return new Response(null,{status:101,webSocket:pair[0]});
  }
  message(socket,raw){
    const receivedAt=Date.now(),identity=this.identity(socket);
    // Completion messages cannot inject input. Do not put them behind new input's D1 validation.
    if(identity?.role==='input-agent')return this.process(socket,raw,receivedAt);
    if(typeof raw==='string'&&raw.length<=65536){try{if(JSON.parse(raw).type==='input.ping')return this.process(socket,raw,receivedAt);}catch{}}
    const next=this.chain.catch(()=>{}).then(()=>this.process(socket,raw,receivedAt));this.chain=next;return next;
  }
  async process(socket,raw,receivedAt){
    const identity=this.identity(socket);if(!identity?.role?.startsWith('input-'))return false;
    try{
      if(typeof raw!=='string'||raw.length>65536)throw Error('Input message too large');
      const message=JSON.parse(raw),now=Date.now();
      if(identity.role==='input-agent'){
        if(message.type==='input.ping'){
          identity.lastPulse=now;socket.serializeAttachment(identity);
          this.send(socket,{type:'input.pong',serverNow:now});return true;
        }
        if(message.type?.startsWith('clipboard.'))return this.agentClipboard(socket,identity,message);
        if(message.type!=='input.result'||typeof message.channelId!=='string'||!Number.isSafeInteger(message.sequence))throw Error('Invalid input result');
        const viewer=this.sockets('input-viewer').find(s=>this.identity(s).id===message.channelId);
        if(viewer){
          const recipient=this.identity(viewer),receipts=recipient.pending||[];
          // Match an acknowledgement to a batch issued to this exact authenticated socket.
          // Revocation still gates every new batch and viewer heartbeat; an old completion grants no access.
          const index=receipts.findIndex(p=>p.sequence===message.sequence&&p.agentSocketId===identity.id);
          if(index<0)return true;
          receipts.splice(index,1);recipient.pending=receipts;viewer.serializeAttachment(recipient);
          const code=['INPUT_LOCAL_PAUSED','INPUT_DESKTOP_NOT_READY','INPUT_CONSENT_PENDING','INPUT_OS_BLOCKED','INPUT_ACTION_FAILED','INPUT_EXECUTION_FAILED','INPUT_EXECUTION_BUDGET'].includes(message.code)?message.code:undefined;
          this.send(viewer,{type:'input.result',sequence:message.sequence,ok:message.ok===true,code,executionMs:Math.max(0,Math.min(1000,Number(message.executionMs)||0)),serverNow:now});
        }
        return true;
      }
      const authority=await liveInputAuthority(this.env,identity,now);
      const authorizationMs=Date.now()-now;
      // Completion receipts can be removed while the D1 authorization is awaited.
      const current=this.identity(socket);identity.pending=current.pending||[];identity.auditCount=current.auditCount||0;for(const key of Object.keys(current))if(key.startsWith("clipboard"))identity[key]=current[key];
      if(message.type?.startsWith('clipboard.'))return this.viewerClipboard(socket,identity,message,authority);
      if(message.type==='input.ping'){
        // A viewer heartbeat must reach the same live desktop channel we paired with.
        this.linkedAgent(identity,authority);
        this.send(socket,{type:'input.pong',serverNow:Date.now()});return true;
      }
      if(message.type==='input.release'){this.release(identity);return true;}
      if(message.type!=='input.batch'||!Number.isSafeInteger(message.sequence)||message.sequence<=identity.sequence||!Array.isArray(message.events)||message.events.length<1||message.events.length>32)throw Error('Invalid input sequence or batch');
      let events=message.events.map(normalizeLiveInput);
      if(now-identity.rateAt>=1000){identity.rateAt=now;identity.rateCount=0;}identity.rateCount+=events.length;
      if(identity.rateCount>500)throw Error('Input event rate exceeded');
      const elapsed=Date.now()-receivedAt;
      // Database authorization time is not the same as a congested input queue.
      // Obsolete motion is disposable; reliable input keeps its ordered delivery bound.
      if(elapsed>500)events=events.filter(event=>event.action!=='move');
      if(elapsed>2000&&events.length)throw Error('Input fell behind');
      const agent=this.linkedAgent(identity,authority);
      // A parallel heartbeat may have closed this viewer while authorization was in progress.
      if(socket.readyState===2||socket.readyState===3)throw Error('Input viewer disconnected');
      identity.sequence=message.sequence;
      // Receipt bookkeeping must outlive the browser's 4 s acknowledgement timeout.
      // This does not extend the agent's 1 s execution deadline or replay input.
      identity.pending=(identity.pending||[]).filter(p=>Date.now()-p.at<10000);
      if(identity.pending.length>=128)throw Error('Input acknowledgements fell behind');
      identity.pending.push({sequence:message.sequence,agentSocketId:this.identity(agent).id,at:now});
      socket.serializeAttachment(identity);
      if(events.length)this.send(agent,{type:'input.batch',channelId:identity.id,sequence:message.sequence,events,deadline:Date.now()+1000,serverNow:Date.now()});
      else{identity.pending=identity.pending.filter(p=>p.sequence!==message.sequence);socket.serializeAttachment(identity);}
      this.send(socket,{type:'input.accepted',sequence:message.sequence,authorizationMs,serverQueueMs:Math.max(0,now-receivedAt)});
      if(!events.length)this.send(socket,{type:'input.result',sequence:message.sequence,ok:true,executionMs:0,discarded:true});
      // Audit aggregates contain counts only, never typed text or key values.
      identity.auditCount=(identity.auditCount||0)+events.length;
      if(now-(identity.auditAt||0)>=5000){
        const snapshot={...identity};identity.auditAt=now;identity.auditCount=0;socket.serializeAttachment(identity);
        const audit=this.audit(snapshot).catch(()=>{try{const latest=this.identity(socket);latest.auditCount=(latest.auditCount||0)+snapshot.auditCount;socket.serializeAttachment(latest);}catch{}});
        this.state.waitUntil?.(audit);
      }
      return true;
    }catch(error){
      const reason=String(error?.message||'');
      const code=reason.includes('permission expired')?'INPUT_AUTHORITY':reason.includes('event rate')?'INPUT_RATE_LIMIT':reason.includes('fell behind')?'INPUT_BACKLOG':reason.includes('Input agent disconnected')?'INPUT_AGENT_OFFLINE':reason.startsWith('Invalid')||reason.startsWith('Unsupported')?'INPUT_PROTOCOL':'INPUT_SERVER_ERROR';
      console.warn('Live input rejected',{role:identity.role,code});
      this.release(identity);try{this.send(socket,{type:'input.error',code,message:'Live input stopped. Reconnect and acquire control.'});}catch{}socket.close(1008,code);return true;
    }
  }
  clipboardCapable(identity){const v=String(identity?.agentVersion||'0').split('.').map(Number);return v[0]>2||v[0]===2&&(v[1]>6||v[1]===6&&v[2]>=13);}
  clipboardAllowed(row){return JSON.parse(row.features_json||'{}').clipboard!==false&&JSON.parse(row.access_policy_json||'{}').clipboardMode!=='disabled';}
  stopClipboard(viewer,identity,message='Clipboard sync stopped.'){
    identity=this.identity(viewer);const syncId=identity.clipboardSyncId;identity.clipboardRequested=false;identity.clipboardEnabled=false;viewer.serializeAttachment(identity);
    const agent=this.sockets('input-agent').find(s=>this.identity(s).id===identity.agentSocketId);
    if(agent&&syncId)this.send(agent,{type:'clipboard.stop',channelId:identity.id,syncId});
    this.send(viewer,{type:'clipboard.state',syncId,detail:{enabled:false,message}});
  }
  viewerClipboard(socket,identity,message,authority){
    // Clipboard denial never tears down otherwise valid mouse/keyboard input.
    const latest=this.identity(socket);identity.clipboardRequested=latest.clipboardRequested;identity.clipboardEnabled=latest.clipboardEnabled;identity.clipboardSyncId=latest.clipboardSyncId;
    if(message.type==='clipboard.stop'){this.stopClipboard(socket,identity);return true;}
    try{
      if(!this.clipboardAllowed(authority))throw Error('Clipboard sharing is disabled by your plan or device policy.');
      const agent=this.sockets('input-agent').find(s=>this.identity(s).id===identity.agentSocketId&&this.identity(s).secretHash===authority.secret_hash);
      if(!agent||!this.clipboardCapable(this.identity(agent)))throw Error('Upgrade this computer to agent 2.6.13 for clipboard sync.');
      const now=Date.now();if(now-(identity.clipboardRateAt||0)>=1000){identity.clipboardRateAt=now;identity.clipboardRateCount=0;}
      if((identity.clipboardRateCount=(identity.clipboardRateCount||0)+1)>20)throw Error('Clipboard update rate exceeded.');
      if(message.type==='clipboard.start'){
        if(typeof message.syncId!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(message.syncId))throw Error('Invalid clipboard session.');
        identity.clipboardSyncId=message.syncId;identity.clipboardRequested=true;identity.clipboardEnabled=false;socket.serializeAttachment(identity);
        this.send(agent,{type:'clipboard.start',channelId:identity.id,syncId:message.syncId});
      }else if(message.type==='clipboard.write'){
        if(!identity.clipboardRequested||!identity.clipboardEnabled||message.syncId!==identity.clipboardSyncId)throw Error('Enable clipboard sync and wait for remote approval.');
        if(typeof message.text!=='string'||message.text.length>10000||typeof message.requestId!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(message.requestId))throw Error('Clipboard sharing supports text up to 10000 characters.');
        socket.serializeAttachment(identity);
        this.send(agent,{type:'clipboard.write',channelId:identity.id,syncId:identity.clipboardSyncId,text:message.text,requestId:message.requestId});
      }else throw Error('Invalid clipboard request.');
    }catch(error){this.stopClipboard(socket,identity,String(error.message||'Clipboard sharing unavailable.'));}
    return true;
  }
  async agentClipboard(socket,agent,message){
    const viewer=this.sockets('input-viewer').find(s=>this.identity(s).id===message.channelId);
    if(!viewer)return true;
    let identity=this.identity(viewer);
    if(identity.agentSocketId!==agent.id||!identity.clipboardRequested||identity.clipboardSyncId!==message.syncId)return true;
    try{
      const authority=await liveInputAuthority(this.env,identity);
      if(!this.clipboardAllowed(authority)||authority.secret_hash!==agent.secretHash)throw Error('Clipboard permission changed.');
      identity=this.identity(viewer);
      if(!identity.clipboardRequested||identity.clipboardSyncId!==message.syncId||identity.agentSocketId!==agent.id)return true;
      const detail=message.detail||{};
      if(message.type==='clipboard.state'){
        identity.clipboardEnabled=detail.enabled===true;if(!identity.clipboardEnabled)identity.clipboardRequested=false;viewer.serializeAttachment(identity);
        this.send(viewer,{type:message.type,syncId:message.syncId,detail:{enabled:identity.clipboardEnabled,message:String(detail.message||'').slice(0,180)}});
      }else if(identity.clipboardEnabled&&message.type==='clipboard.update'&&typeof detail.text==='string'&&detail.text.length<=10000){
        this.send(viewer,{type:message.type,syncId:message.syncId,detail:{text:detail.text,initial:detail.initial===true}});
      }else if(identity.clipboardEnabled&&message.type==='clipboard.written'&&typeof detail.requestId==='string'){
        this.send(viewer,{type:message.type,syncId:message.syncId,detail:{requestId:detail.requestId.slice(0,64)}});
      }else if(message.type==='clipboard.error'){
        this.send(viewer,{type:message.type,syncId:message.syncId,detail:{message:'The remote clipboard is busy. Try again.'}});
      }
    }catch{this.stopClipboard(viewer,identity,'Clipboard sync stopped because permission or control changed.');}
    return true;
  }
  release(identity,closed=false){for(const agent of this.sockets('input-agent'))if(this.identity(agent).id===identity.agentSocketId)try{this.send(agent,{type:'input.release',channelId:identity.id,...(closed?{closed:true}:{})});}catch{}}
  async audit(identity){await this.env.DB.prepare('INSERT INTO audit_events(id,actor_type,actor_id,action,target_type,target_id,detail_json,created_at,workspace_id) VALUES(?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),'admin',identity.userId,'live_input.activity','device',identity.deviceId,JSON.stringify({eventCount:identity.auditCount||0}),Date.now(),identity.workspaceId).run();}
  async close(socket){const identity=this.identity(socket);if(identity?.role==='input-viewer'){this.release(identity,true);if(identity.auditCount)await this.audit(identity).catch(()=>{});}if(identity?.role==='input-agent')for(const viewer of this.sockets('input-viewer'))if(this.identity(viewer).agentSocketId===identity.id)viewer.close(1011,'Input agent disconnected');}
}
