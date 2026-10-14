import {liveInputAuthority,normalizeLiveInput} from './live-input.js';
// Hosted inside the existing per-device Durable Object; no new binding/migration.
export class LiveInputHub {
  constructor(state,env){this.state=state;this.env=env;this.chain=Promise.resolve();}
  sockets(role){return this.state.getWebSockets().filter(s=>s.deserializeAttachment()?.role===role&&s.readyState!==2&&s.readyState!==3);}
  send(socket,message){socket.send(JSON.stringify(message));}
  identity(socket){return socket.deserializeAttachment();}
  async connect(request){
    const identity=JSON.parse(request.headers.get('x-relaydesk-input-identity')||'{}');
    if(!identity.deviceId||!['input-agent','input-viewer'].includes(identity.role))return new Response('Invalid input identity',{status:403});
    const agent=identity.role==='input-viewer'?this.sockets('input-agent')[0]:null;
    if(identity.role==='input-viewer'&&!agent)return Response.json({available:false},{status:409});
    if(agent)identity.agentSocketId=this.identity(agent).id;
    const pair=new WebSocketPair();identity.id=crypto.randomUUID();identity.sequence=0;identity.connectedAt=Date.now();identity.rateAt=Date.now();identity.rateCount=0;
    this.state.acceptWebSocket(pair[1]);pair[1].serializeAttachment(identity);
    if(identity.role==='input-agent'){
      for(const other of this.sockets('input-agent'))if(other!==pair[1])other.close(1000,'Agent connection replaced');
    }
    this.send(pair[1],{type:'input.ready',serverNow:Date.now(),channelId:identity.id});
    return new Response(null,{status:101,webSocket:pair[0]});
  }
  message(socket,raw){
    const receivedAt=Date.now(),identity=this.identity(socket);
    // Completion messages cannot inject input. Do not put them behind new input's D1 validation.
    if(identity?.role==='input-agent')return this.process(socket,raw,receivedAt);
    if(typeof raw==='string'&&raw.length<=16000){try{if(JSON.parse(raw).type==='input.ping')return this.process(socket,raw,receivedAt);}catch{}}
    const next=this.chain.catch(()=>{}).then(()=>this.process(socket,raw,receivedAt));this.chain=next;return next;
  }
  async process(socket,raw,receivedAt){
    const identity=this.identity(socket);if(!identity?.role?.startsWith('input-'))return false;
    try{
      if(typeof raw!=='string'||raw.length>16000)throw Error('Input message too large');
      const message=JSON.parse(raw),now=Date.now();
      if(identity.role==='input-agent'){
        if(message.type==='input.ping'){this.send(socket,{type:'input.pong',serverNow:now});return true;}
        if(message.type!=='input.result'||typeof message.channelId!=='string'||!Number.isSafeInteger(message.sequence))throw Error('Invalid input result');
        const viewer=this.sockets('input-viewer').find(s=>this.identity(s).id===message.channelId);
        if(viewer){
          const recipient=this.identity(viewer),receipts=recipient.pending||[];
          // Match an acknowledgement to a batch issued to this exact authenticated socket.
          // Revocation still gates every new batch and viewer heartbeat; an old completion grants no access.
          const index=receipts.findIndex(p=>p.sequence===message.sequence&&p.agentSocketId===identity.id);
          if(index<0)return true;
          receipts.splice(index,1);recipient.pending=receipts;viewer.serializeAttachment(recipient);
          this.send(viewer,{type:'input.result',sequence:message.sequence,ok:message.ok===true,executionMs:Math.max(0,Math.min(1000,Number(message.executionMs)||0)),serverNow:now});
        }
        return true;
      }
      const authority=await liveInputAuthority(this.env,identity,now);
      const authorizationMs=Date.now()-now;
      // Completion receipts can be removed while the D1 authorization is awaited.
      const current=this.identity(socket);identity.pending=current.pending||[];identity.auditCount=current.auditCount||0;
      if(message.type==='input.ping'){this.send(socket,{type:'input.pong',serverNow:Date.now()});return true;}
      if(message.type==='input.release'){this.release(identity);return true;}
      if(message.type!=='input.batch'||!Number.isSafeInteger(message.sequence)||message.sequence<=identity.sequence||!Array.isArray(message.events)||message.events.length<1||message.events.length>32)throw Error('Invalid input sequence or batch');
      const events=message.events.map(normalizeLiveInput);
      if(now-identity.rateAt>=1000){identity.rateAt=now;identity.rateCount=0;}identity.rateCount+=events.length;
      if(identity.rateCount>500||Date.now()-receivedAt>500)throw Error('Input fell behind or exceeded the event limit');
      const agent=this.sockets('input-agent').find(s=>this.identity(s).secretHash===authority.secret_hash&&this.identity(s).id===identity.agentSocketId);
      if(!agent)throw Error('Input agent disconnected');
      // A parallel heartbeat may have closed this viewer while authorization was in progress.
      if(socket.readyState===2||socket.readyState===3)throw Error('Input viewer disconnected');
      identity.sequence=message.sequence;
      identity.pending=(identity.pending||[]).filter(p=>now-p.at<2000);
      if(identity.pending.length>=128)throw Error('Input acknowledgements fell behind');
      identity.pending.push({sequence:message.sequence,agentSocketId:this.identity(agent).id,at:now});
      socket.serializeAttachment(identity);
      this.send(agent,{type:'input.batch',channelId:identity.id,sequence:message.sequence,events,deadline:Date.now()+1000,serverNow:Date.now()});
      this.send(socket,{type:'input.accepted',sequence:message.sequence,authorizationMs,serverQueueMs:Math.max(0,now-receivedAt)});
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
      const code=reason.includes('permission expired')?'INPUT_AUTHORITY':reason.includes('fell behind')?'INPUT_BACKLOG':reason.includes('Input agent disconnected')?'INPUT_AGENT_OFFLINE':reason.startsWith('Invalid')||reason.startsWith('Unsupported')?'INPUT_PROTOCOL':'INPUT_SERVER_ERROR';
      console.warn('Live input rejected',{role:identity.role,code});
      this.release(identity);try{this.send(socket,{type:'input.error',code,message:'Live input stopped. Reconnect and acquire control.'});}catch{}socket.close(1008,code);return true;
    }
  }
  release(identity){for(const agent of this.sockets('input-agent'))try{this.send(agent,{type:'input.release',channelId:identity.id});}catch{}}
  async audit(identity){await this.env.DB.prepare('INSERT INTO audit_events(id,actor_type,actor_id,action,target_type,target_id,detail_json,created_at,workspace_id) VALUES(?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),'admin',identity.userId,'live_input.activity','device',identity.deviceId,JSON.stringify({eventCount:identity.auditCount||0}),Date.now(),identity.workspaceId).run();}
  async close(socket){const identity=this.identity(socket);if(identity?.role==='input-viewer'){this.release(identity);if(identity.auditCount)await this.audit(identity).catch(()=>{});}if(identity?.role==='input-agent')for(const viewer of this.sockets('input-viewer'))if(this.identity(viewer).agentSocketId===identity.id)viewer.close(1011,'Input agent disconnected');}
}
