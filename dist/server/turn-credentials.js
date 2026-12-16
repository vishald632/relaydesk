// Only short-lived TURN responses are cached. Provider API tokens are never
// written to storage, sent to browsers, or included in errors.
const TTL_MS = 60 * 60 * 1000;
const REFRESH_MS = 5 * 60 * 1000;
const MIN_VALID_MS = 90 * 1000;
const STORAGE_KEY = "turn-credentials-v1";
const failure = () => new Error("TURN credentials are temporarily unavailable.");
export function turnCredentialsValid(value, now = Date.now(), margin = MIN_VALID_MS) {
  return value?.configured === true && Number.isFinite(value.expiresAt) &&
    value.expiresAt > now + margin && value.expiresAt <= now + TTL_MS &&
    Array.isArray(value.iceServers) && value.iceServers.length > 0 && value.iceServers.length <= 16 &&
    value.iceServers.every(server => {
      const urls = typeof server.urls === "string" ? [server.urls] : server.urls;
      return Array.isArray(urls) && urls.length > 0 && urls.length <= 16 &&
        urls.every(url => typeof url === "string" && /^(stun|stuns|turn|turns):[^\s]+$/.test(url)) &&
        (server.username == null || typeof server.username === "string") &&
        (server.credential == null || typeof server.credential === "string");
    });
}
function configFor(env) {
  return {keyId: String(env.REALTIME_TURN_KEY_ID || "").trim().slice(0,200), token:String(env.REALTIME_TURN_API_TOKEN || "").trim()};
}
export async function turnCredentialScope(config) {
  const bytes = new TextEncoder().encode(config.keyId + "\n" + config.token);
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),byte=>byte.toString(16).padStart(2,"0")).join("");
}
export async function issueTurnCredentials(config, fetcher = fetch, now = Date.now) {
  const started = now();
  const response = await fetcher(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(config.keyId)}/credentials/generate-ice-servers`, {
    method:"POST", redirect:"manual", headers:{authorization:"Bearer " + config.token,"content-type":"application/json"},
    body:JSON.stringify({ttl:TTL_MS / 1000}), signal:AbortSignal.timeout(12_000)
  });
  if (!response.ok) throw failure();
  const body = await response.json();
  const value = {iceServers:body.iceServers,configured:true,expiresAt:started + TTL_MS};
  if (!turnCredentialsValid(value,now())) throw failure();
  return value;
}

// One reserved Durable Object per configuration fingerprint coordinates cold
// Worker instances. Its persisted response survives eviction. The fingerprint
// changes when either the key or API token changes, invalidating the old cache.
export class TurnCredentialCoordinator {
  constructor(storage, env, {fetcher = fetch, now = Date.now} = {}) {
    this.storage=storage; this.config=configFor(env); this.fetcher=fetcher; this.now=now;
    this.pending=null; this.loaded=null; this.value=null; this.retryAt=0;
  }
  async load() {
    if (!this.loaded) this.loaded=(async()=>{
      this.scope=await turnCredentialScope(this.config);
      try {
        const record=await this.storage.get(STORAGE_KEY);
        if(record?.scope===this.scope && turnCredentialsValid(record.value,this.now())) this.value=record.value;
      } catch { /* Storage failure can still use a freshly issued in-memory value. */ }
    })();
    await this.loaded;
  }
  refresh() {
    if (this.pending) return this.pending;
    this.pending=(async()=>{
      const value=await issueTurnCredentials(this.config,this.fetcher,this.now);
      try { await this.storage.put(STORAGE_KEY,{scope:this.scope,value}); }
      catch { console.warn("TURN cache persistence unavailable; using temporary memory cache."); }
      this.value=value; this.retryAt=0; return value;
    })().catch(()=>{this.retryAt=this.now()+30_000;throw failure();}).finally(()=>{this.pending=null;});
    return this.pending;
  }
  async get() {
    if(!this.config.keyId || !this.config.token) throw failure();
    await this.load();
    if (turnCredentialsValid(this.value,this.now())) {
      if(this.value.expiresAt<=this.now()+REFRESH_MS && this.now()>=this.retryAt)
        void this.refresh().catch(()=>{});
      return this.value;
    }
    if(this.now()<this.retryAt) throw failure();
    return this.refresh();
  }
}

// Keep an isolate-local fast path as well. Missing/old DO bindings retain the
// previous provider path; an actual upstream failure is not issued twice.
export function createTurnIceLoader({fetcher = (...args)=>fetch(...args), now = Date.now} = {}) {
  const cache=new Map(),pending=new Map();
  return async function load(env) {
    const config=configFor(env);
    if(!config.keyId || !config.token) return {iceServers:[{urls:["stun:stun.cloudflare.com:3478"]}],configured:false,expiresAt:null};
    const scope=await turnCredentialScope(config);
    if(turnCredentialsValid(cache.get(scope),now(),REFRESH_MS)) return cache.get(scope);
    if(pending.has(scope)) return pending.get(scope);
    const request=(async()=>{
      let value;
      if(env.SIGNAL_HUB?.idFromName) {
        let response;
        try {
          response=await env.SIGNAL_HUB.get(env.SIGNAL_HUB.idFromName("turn-ice:"+scope)).fetch("https://signal.internal/turn/credentials",{method:"GET",signal:AbortSignal.timeout(13_000)});
        } catch(error) {
          // Do not stack another provider timeout after a coordinator timeout.
          if(["AbortError","TimeoutError"].includes(error?.name))throw failure();
          /* Old/unavailable coordinator: retain the direct provider path. */
        }
        if(response?.status===502) throw failure();
        if(response?.ok) {
          try { const candidate=await response.json();if(turnCredentialsValid(candidate,now()))value=candidate; }
          catch { /* Incompatible coordinator response: retain the direct path. */ }
        }
      }
      if(!value) value=await issueTurnCredentials(config,fetcher,now);
      cache.set(scope,value);
      // Bound retained configuration fingerprints during repeated secret rotation.
      if(cache.size>8)cache.delete(cache.keys().next().value);
      return value;
    })();
    pending.set(scope,request);
    try { return await request; } finally { if(pending.get(scope)===request)pending.delete(scope); }
  };
}
