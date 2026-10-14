import {liveInputAuthority,normalizeLiveInput} from './live-input.js';
// Hosted inside the existing per-device Durable Object; no new binding/migration.
export class LiveInputHub {
  constructor(state,env){this.state=state;this.env=env;this.chain=Promise.resolve();}
  sockets(role){return this.state.getWebSockets().filter(s=>s.deserializeAttachment()?.role===role);}
  send(socket,message){socket.send(JSON.stringify(message));}
  identity(socket){return socket.deserializeAttachment();}
  async connect(request){
    const identity=JSON.parse(request.headers.get('x-relaydesk-input-identity')||'{}');
    if(!identity.deviceId||!['input-agent','input-viewer'].includes(identity.role))return new Response('Invalid input identity',{status:403});
    if(identity.role==='input-viewer'&&!this.sockets('input-agent').length)return Response.json({available:false},{status:409});
    const pair=new WebSocketPair();identity.id=crypto.randomUUID();identity.sequence=0;identity.connectedAt=Date.now();identity.rateAt=Date.now();identity.rateCount=0;
    this.state.acceptWebSocket(pair[1]);pair[1].serializeAttachment(identity);
    if(identity.role==='input-agent'){
      for(const other of this.sockets('input-agent'))if(other!==pair[1])other.close(1000,'Agent connection replaced');
    }
    this.send(pair[1],{type:'input.ready',serverNow:Date.now(),channelId:identity.id});
    return new Response(null,{status:101,webSocket:pair[0]});
  }
  message(socket,raw){const receivedAt=Date.now();const next=this.chain.catch(()=>{}).then(()=>this.process(socket,raw,receivedAt));this.chain=next;return next;}
  async process(socket,raw,receivedAt){
    const identity=this.identity(socket);if(!identity?.role?.startsWith('input-'))return false;
    try{
      if(typeof raw!=='string'||raw.length>16000)throw Error('Input message too large');
      const message=JSON.parse(raw),now=Date.now();
      if(identity.role==='input-agent'){
        const device=await this.env.DB.prepare('SELECT secret_hash FROM devices WHERE id=? AND workspace_id=? AND revoked_at IS NULL').bind(identity.deviceId,identity.workspaceId).first();
        if(device?.secret_hash!==identity.secretHash)throw Error('Agent credential changed');
        if(message.type==='input.ping'){this.send(socket,{type:'input.pong',serverNow:now});return true;}
        if(message.type!=='input.result'||typeof message.channelId!=='string'||!Number.isSafeInteger(message.sequence))throw Error('Invalid input result');
        const viewer=this.sockets('input-viewer').find(s=>this.identity(s).id===message.channelId);
        if(viewer)this.send(viewer,{type:'input.result',sequence:message.sequence,ok:message.ok===true,executionMs:Math.max(0,Math.min(1000,Number(message.executionMs)||0)),serverNow:now});
        return true;
      }
      const authority=await liveInputAuthority(this.env,identity,now);
      if(message.type==='input.ping'){this.send(socket,{type:'input.pong',serverNow:Date.now()});return true;}
      if(message.type==='input.release'){this.release(identity);return true;}
      if(message.type!=='input.batch'||!Number.isSafeInteger(message.sequence)||message.sequence<=identity.sequence||!Array.isArray(message.events)||message.events.length<1||message.events.length>32)throw Error('Invalid input sequence or batch');
      const events=message.events.map(normalizeLiveInput);
      if(now-identity.rateAt>=1000){identity.rateAt=now;identity.rateCount=0;}identity.rateCount+=events.length;
      if(identity.rateCount>500||Date.now()-receivedAt>500)throw Error('Input fell behind or exceeded the event limit');
      const agent=this.sockets('input-agent').find(s=>this.identity(s).secretHash===authority.secret_hash);
      if(!agent)throw Error('Input agent disconnected');
      identity.sequence=message.sequence;socket.serializeAttachment(identity);
      this.send(agent,{type:'input.batch',channelId:identity.id,sequence:message.sequence,events,deadline:Date.now()+1000,serverNow:Date.now()});
      this.send(socket,{type:'input.accepted',sequence:message.sequence});
      // Audit aggregates contain counts only, never typed text or key values.
      identity.auditCount=(identity.auditCount||0)+events.length;
      if(now-(identity.auditAt||0)>=5000){await this.audit(identity);identity.auditAt=now;identity.auditCount=0;socket.serializeAttachment(identity);}
      return true;
    }catch(error){this.release(identity);this.send(socket,{type:'input.error',message:'Live input stopped. Reconnect and acquire control.'});socket.close(1008,'Input authority or sequence rejected');return true;}
  }
  release(identity){for(const agent of this.sockets('input-agent'))try{this.send(agent,{type:'input.release',channelId:identity.id});}catch{}}
  async audit(identity){await this.env.DB.prepare('INSERT INTO audit_events(id,actor_type,actor_id,action,target_type,target_id,detail_json,created_at,workspace_id) VALUES(?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),'admin',identity.userId,'live_input.activity','device',identity.deviceId,JSON.stringify({eventCount:identity.auditCount||0}),Date.now(),identity.workspaceId).run();}
  async close(socket){const identity=this.identity(socket);if(identity?.role==='input-viewer'){this.release(identity);if(identity.auditCount)await this.audit(identity).catch(()=>{});}if(identity?.role==='input-agent')for(const viewer of this.sockets('input-viewer'))viewer.close(1011,'Input agent disconnected');}
}
