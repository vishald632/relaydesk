import {TurnCredentialCoordinator} from "./turn-credentials.js";
import {LiveInputHub} from "./input-hub.js";
export class DeviceSignalHub {
  constructor(state,env) {
    this.input=new LiveInputHub(state,env);
    this.turnCredentials=new TurnCredentialCoordinator(state.storage,env);
    this.state = state;
    this.state.blockConcurrencyWhile(async () => {
      this.sequence = (await this.state.storage.get("sequence")) || 0;
    });
  }

  async fetch(request) {
    const url = new URL(request.url);
    if(url.pathname==="/turn/credentials") {
      if(request.method!=="GET")return new Response("Method not allowed",{status:405});
      try { return Response.json(await this.turnCredentials.get(),{headers:{"cache-control":"no-store"}}); }
      catch { return Response.json({error:"TURN credentials temporarily unavailable."},{status:502,headers:{"cache-control":"no-store"}}); }
    }
    if(url.pathname==="/input/connect")return this.input.connect(request);
    if (request.method === "POST" && url.pathname === "/notify") {
      const message = await request.text();
      this.sequence += 1;
      await this.state.storage.put("sequence", this.sequence);
      for (const socket of this.state.getWebSockets().filter(s=>!s.deserializeAttachment()?.role?.startsWith("input-"))) {
        try { socket.send(JSON.stringify({ sequence: this.sequence, message: JSON.parse(message) })); }
        catch { socket.close(1011, "Signal delivery failed"); }
      }
      return Response.json({ delivered: this.state.getWebSockets().length, sequence: this.sequence });
    }
    if (request.headers.get("upgrade") === "websocket") {
      const pair = new WebSocketPair();
      this.state.acceptWebSocket(pair[1]);
      pair[1].serializeAttachment({ connectedAt: Date.now() });
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    return new Response("Not found", { status: 404 });
  }

  async webSocketMessage(socket, message) {
    if(await this.input.message(socket,message))return;
    if (typeof message !== "string" || message.length > 65_536) return socket.close(1009, "Message too large");
    socket.send(JSON.stringify({ type: "ack", sequence: this.sequence }));
  }

  async webSocketClose(socket) {await this.input.close(socket);}
  async webSocketError(socket) { await this.input.close(socket);socket.close(1011, "Signal channel error"); }
}
