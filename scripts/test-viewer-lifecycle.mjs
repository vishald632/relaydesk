import {DASHBOARD_VERSION} from "../worker/release-metadata.js";
import assert from "node:assert/strict";
import vm from "node:vm";
import { webcrypto } from "node:crypto";
import { readFile } from "node:fs/promises";
import { viewerControlScript } from "../worker/viewer-control.js";
import { viewerLifecycleScript } from "../worker/viewer-lifecycle.js";

let assertions = 0;
function check(condition, message) { assert.ok(condition, message); assertions++; }
function problem(status, message = "temporary failure") { const e = new Error(message); e.status = status; return e; }
function harness() {
  let now = 100_000; let timerId = 0;
  const timers = new Map(), elements = new Map(), requests = [], peers = [];
  const ctx = { deviceId: "device-1", viewerId: "viewer-1", generation: 1, closed: false, subscriberSessionId: "subscriber-1", publisherSessionId: "publisher-1", reconnecting: false, requestedSettings: { fps: 60, maxWidth: 1920 }, lastDecodedAt: now };
  const state = { realtimeContext: ctx, selected: { id: ctx.deviceId }, controlMode: "controller", streaming: true, autoConnect: true, streamAction: 1 };
  const h = { ctx, state, requests, peers, ended: 0, samples: new Map(),
    api: async (path,options) => path.endsWith("/subscribe") && JSON.parse(options?.body||"{}").prepareOnly ? {preparedSessionId:"subscriber-2",dataChannelId:0,sessionDescription:{type:"offer",sdp:"transport-offer"}} : path.endsWith("/subscribe") ? { subscriberSessionId: "subscriber-2", publisherSessionId: "publisher-1", sessionDescription: { type: "offer", sdp: "offer" } } : path.endsWith("/start") ? { generation: 1, viewerId: ctx.viewerId, control: { mode: "controller", isController: true } } : { generation: 1, desiredActive: true, publisherReady: true, publisherSessionId: "publisher-1", control: { mode: "controller", isController: true } },
    advance(ms) { now += ms; for (const [id, timer] of [...timers]) if (timer.at <= now) { timers.delete(id); timer.callback(); } },
    element(id) { if (!elements.has(id)) elements.set(id, { setAttribute(){}, hidden: false, textContent: "unchanged", innerHTML: "", className: "", videoWidth: 1920, videoHeight: 1080, readyState: 4, play: async () => {} }); return elements.get(id); },
    get timerCount() { return timers.size; },
  };
  class FakePeer {
    constructor(config) { this.config=config; this.connectionState = "connected"; this.iceGatheringState = h.peerIceState || "complete"; this.closed = 0; this.listeners=new Map(); peers.push(this); }
    getStats() { return Promise.resolve(h.samples); }
    async setRemoteDescription(value) { this.remoteDescription=value; }
    createDataChannel(label,options) { this.channel={label,...options};return this.channel; }
    async createAnswer() { return { type: "answer", sdp: "answer" }; }
    async setLocalDescription(value) { this.localDescription = value; }
    close() { this.closed++; this.connectionState = "closed"; }
    addEventListener(name, callback) { if(!this.listeners.has(name))this.listeners.set(name,new Set());this.listeners.get(name).add(callback); }
    removeEventListener(name, callback) { this.listeners.get(name)?.delete(callback); }
    emit(name, value) { for(const callback of this.listeners.get(name)||[])callback(value); }
  }
  ctx.pc = new FakePeer();ctx.pc.relaydeskFrameReported=true;
  h.context = vm.createContext({
    state, URL, location:{href:"https://example.test/admin?viewer=device-1"},history:{replaceState(){}},document:{querySelectorAll(){return []}},syncCapabilities(){},confirm(){return false}, liveInput:{deviceId:"",started:false,start(){},stop(){}}, $: h.element, crypto: webcrypto, AbortSignal, RTCPeerConnection: FakePeer, MediaStream: class {}, rtcConfig: {}, Date: class extends Date { static now() { return now; } },
    setTimeout(callback, ms) { const id = ++timerId; timers.set(id, { callback, at: now + ms }); return id; }, clearTimeout(id) { timers.delete(id); }, setInterval() { return ++timerId; }, clearInterval() {},
    api: async (path, options) => { requests.push({ path, body: options?.body ? JSON.parse(options.body) : null }); return h.api(path, options); }, fetch: async () => ({ ok: true }), loadIceConfiguration: async () => {},
    updateControlState(value) { if (value) state.controlMode = value.mode; }, closeRealtimeViewer() { h.ended++; ctx.closed = true; ctx.pc?.close(); },
    releaseViewerWakeLock() {}, requestViewerWakeLock() {}, showViewerFailure() {}, syncViewerActionButtons() {}, updateMonitorPreview() {}, applyViewerScale() {}, toast() {}, stopFrameLoop() {},
  });
  vm.runInContext(viewerLifecycleScript, h.context);
  vm.runInContext(viewerControlScript, h.context);
  return h;
}

for (const type of ['srflx', 'relay']) {
  const h=harness(),pc=h.ctx.pc;pc.iceGatheringState='gathering';let done=false;
  const pending=h.context.waitForIce(pc,5000).then(()=>{done=true});
  pc.emit('icecandidate',{candidate:{type}});h.advance(151);await pending;
  check(done&&h.timerCount===0, `${type} candidate ends gathering wait early and cleans timers`);
  check([...pc.listeners.values()].every(list=>list.size===0),'ICE listeners are removed after resolution');
}
{
  const h=harness(),pc=h.ctx.pc;pc.iceGatheringState='gathering';let done=false;
  const pending=h.context.waitForIce(pc,5000).then(()=>{done=true});
  pc.emit('icecandidate',{candidate:{type:'host'}});h.advance(1000);await Promise.resolve();
  check(!done,'Host-only candidates retain the bounded wait for TURN/public candidates');
  h.advance(4000);await pending;check(done,'ICE gathering keeps its timeout fallback');
}
{
  const h=harness();let done=false;
  const pending=h.context.waitRealtimeState(h.ctx,250).then(()=>{done=true});
  h.ctx.wakeWait();await pending;check(done&&h.timerCount===0,'Push notification wakes readiness polling immediately');
  h.ctx.startedAt=100000;h.advance(1250);h.context.startupTiming(h.ctx,'first_frame');
  check(h.element('streamStartup').textContent==='1.25 s','Startup display measures elapsed time rather than showing a target');
}

for (const status of [500, 502, 503, undefined]) {
  const h = harness(), pc = h.ctx.pc; h.api = async () => { throw problem(status); };
  await h.context.renewRealtimeLease(h.ctx);
  check(h.ctx.pc === pc && pc.closed === 0 && !h.ctx.reconnecting, `HTTP ${status ?? "network error"} must preserve the media peer`);
}
{
  const h = harness(), pc = h.ctx.pc; h.ctx.hadControl = true;
  h.api = async path => { if (path.includes("/control/")) throw problem(503); return { publisherSessionId: "publisher-1", control: { mode: "available" } }; };
  await h.context.renewRealtimeLease(h.ctx);
  check(h.ctx.pc === pc && pc.closed === 0, "Control-acquisition failure is independent of video health");
}
{
  const h = harness(); h.api = async () => ({ publisherSessionId: null, control: { mode: "controller" } });
  await h.context.renewRealtimeLease(h.ctx);
  check(h.ctx.pc.closed === 0, "Transient null publisher status must not clear a working peer");
}
{
  const h = harness(); h.api = async path => { if (path.endsWith("/keepalive")) throw problem(409); return { generation: 2, desiredActive: true }; };
  await h.context.renewRealtimeLease(h.ctx);
  check(h.ctx.generation === 2 && h.ctx.reconnecting, "Recovery follows the new generation rather than retrying the old one forever");
}
{
  const h = harness(); h.api = async path => { if (path.endsWith("/keepalive")) throw problem(409); return { desiredActive: false }; };
  await h.context.renewRealtimeLease(h.ctx);
  check(h.ended === 1 && h.state.autoConnect === false, "A deliberately ended stream must not be silently restarted");
}
{
  const h = harness(); h.api = async () => { throw problem(401, "Session revoked"); };
  await h.context.renewRealtimeLease(h.ctx);
  check(h.ended === 1 && !h.state.streaming, "Revoked authentication disconnects rather than recreating a security session");
}
{
  const h = harness();
  h.samples = new Map([["video", { type: "inbound-rtp", kind: "video", timestamp: 1000, framesDecoded: 10, framesPerSecond: 0, bytesReceived: 1000, packetsLost: 0, packetsReceived: 50, frameWidth: 1920, frameHeight: 1080 }]]);
  await h.context.updateRealtimeStats(h.ctx); h.advance(60_000); h.samples.get("video").timestamp += 60_000; await h.context.updateRealtimeStats(h.ctx);
  check(h.ctx.pc.closed === 0 && !h.ctx.reconnecting, "Static desktop stays connected even when RTP/frame counters do not advance");
  check(h.element("adaptiveState").textContent === "Stable", "Static content has a stable status, not a false freeze error");
}
{
  const h = harness(), reports=[];
  h.context.reportViewerConnection=(ctx,code,detail)=>{if(code==="quality_sample")reports.push(detail)};
  const video={id:"inbound-video",type:"inbound-rtp",kind:"video",timestamp:1000,framesDecoded:10,framesPerSecond:30,bytesReceived:1000,packetsLost:2,packetsReceived:50,frameWidth:1920,frameHeight:1080};
  h.samples=new Map([["video",video],["pair",{type:"candidate-pair",state:"succeeded",nominated:true,currentRoundTripTime:.045}]]);
  await h.context.updateRealtimeStats(h.ctx);
  check(h.element("streamPacketLoss").textContent==="—"&&reports.length===0,"First RTP sample cannot establish interval packet loss");
  h.advance(2000);video.timestamp+=2000;video.packetsReceived+=98;video.packetsLost+=2;video.framesDecoded+=60;video.bytesReceived+=5000;
  await h.context.updateRealtimeStats(h.ctx);
  check(reports.length===1&&reports[0].fps===30&&reports[0].latencyMs===45&&reports[0].lossPercent===2,"Reports measured FPS, transport RTT, interval packet loss");
  h.advance(2000);video.timestamp+=2000;video.packetsReceived+=100;video.framesDecoded+=60;video.bytesReceived+=5000;
  await h.context.updateRealtimeStats(h.ctx);
  check(reports.length===1&&h.element("streamPacketLoss").textContent==="0.00%","Actual zero loss remains measured and reporting is throttled");
  h.advance(60000);video.timestamp+=60000;delete video.packetsLost;video.framesDecoded+=60;
  await h.context.updateRealtimeStats(h.ctx);
  check(reports.length===2&&!Object.hasOwn(reports[1],"lossPercent")&&h.element("streamPacketLoss").textContent==="—","Missing browser packet counters remain unavailable");
}
{
  const h = harness(); h.ctx.pc.relaydeskFrameReported=false; h.element("realtimeScreen").videoWidth = 0; h.element("realtimeScreen").readyState = 0;
  await h.context.updateRealtimeStats(h.ctx); h.advance(16_000); await h.context.updateRealtimeStats(h.ctx);
  check(h.ctx.reconnecting && h.ctx.subscriberRecoveryCount === 1, "No first video frame triggers bounded subscriber recovery");
}
{
  const h = harness(), pc = h.ctx.pc; let resolveStats;
  pc.getStats = () => new Promise(resolve => { resolveStats = resolve; });
  const pending = h.context.updateRealtimeStats(h.ctx); h.ctx.pc = { connectionState: "connected" };
  resolveStats(new Map([["old", { type: "inbound-rtp", kind: "video", framesDecoded: 999 }]])); await pending;
  check(h.element("streamFps").textContent === "unchanged", "Late statistics from a retired peer cannot overwrite the new viewer");
}
{
  const h = harness(); for (let i = 0; i < 3; i++) await h.context.adaptRealtimeQuality(h.ctx, .3, 900);
  const mutation = h.requests.find(r => r.path.endsWith("keepalive"));
  check(mutation?.body.fps === 30 && mutation.body.maxWidth === 1920 && h.ctx.pc.closed === 0, "Loss first reduces FPS in place while retaining HD");
  check(mutation.body.viewerId === h.ctx.viewerId, "Quality feedback is scoped to the authenticated viewer");
  h.ctx.requestedSettings = { fps: 30, maxWidth: 960 };
  check(h.context.adaptiveSettings(h.ctx, 3).maxWidth === 960, "Adaptation never increases width beyond the requested cap");
}
{
  const h = harness(); h.state.controlMode = "view-only";
  for (let i = 0; i < 5; i++) await h.context.adaptRealtimeQuality(h.ctx, .8, 2000);
  check(h.requests.length === 0, "View-only technicians cannot change publisher quality");
}
{
  const h = harness(); await h.context.connectRealtime(h.ctx); const pc = h.ctx.pc;
  pc.connectionState = "disconnected"; pc.onconnectionstatechange();
  check(pc.closed === 0 && !h.ctx.reconnecting, "A brief ICE disconnection gets grace rather than immediate teardown");
  h.advance(5_000); pc.connectionState = "connected"; pc.onconnectionstatechange(); h.advance(20_000);
  check(pc.closed === 0, "Recovery cancels the pending disconnect timer");
  pc.connectionState = "disconnected"; pc.onconnectionstatechange(); h.advance(16_000);
  check(pc.closed === 1 && h.ctx.reconnecting, "Persistent disconnection triggers one serialized reconnect");
  const timers = h.timerCount; h.context.reconnectRealtime(h.ctx);
  check(h.timerCount === timers, "Duplicate events cannot create overlapping reconnect loops");
}
{
  const h = harness(); await h.context.restartRealtimePublisher(h.ctx, "confirmed failure");
  const start = h.requests.find(r => r.path.endsWith("/start"));
  check(start?.body.restartPublisher === true && start.body.viewerId === h.ctx.viewerId, "Publisher replacement is explicit; ordinary Start only attaches");
}
const pageSource = await readFile(new URL("../worker/pages.js", import.meta.url), "utf8");
function dashboardFunction(name) {
  const line = pageSource.split("\n").find(line => line.startsWith(`  function ${name}(`));
  assert.ok(line, `Missing dashboard function ${name}`);
  return line;
}
{
  const h = harness(); h.context.setHealth = () => {};
  h.context.updateControlState = control => { h.state.controlMode = control?.mode || "available"; };
  vm.runInContext(dashboardFunction("renderHealth"), h.context);
  h.context.renderHealth({ controllerOnline: true, agentOnline: true, configured: true, updateAvailable: false });
  check(h.state.controlMode === "controller", "Partial overview health cannot reset authoritative control ownership");
  vm.runInContext(dashboardFunction("selectDevice"), h.context);
  const streamAction = h.state.streamAction; h.context.selectDevice(h.ctx.deviceId);
  check(h.state.streamAction === streamAction && h.ctx.pc.closed === 0, "Selecting the same device does not reset its active viewer");
}
{
  const h = harness(); let pushes = 0, replacements = 0;
  Object.assign(h.context, { popupMode: false, URL, location: { href: "https://example.test/admin" }, document: { querySelectorAll: () => [] }, loadSecurity() {}, loadAudit() {}, loadAutomations() {}, publishDashboard() {} });
  h.context.history = { replaceState(_state, _title, url) { replacements++; h.context.location.href = url.href; }, pushState(_state, _title, url) { pushes++; h.context.location.href = url.href; } };
  vm.runInContext(dashboardFunction("setView"), h.context);
  h.context.setView("security");
  check(h.context.location.href === "https://example.test/admin?view=security" && h.state.currentView === "security", "Navigation keeps one canonical interface and records the selected view in its URL");
  h.context.setView("devices");
  check(h.context.location.href === "https://example.test/admin" && h.state.currentView === "devices", "Devices returns to the same dashboard, not another application");
  const before = pushes; h.context.location.href = "https://example.test/admin?view=audit"; h.context.setView("audit", true);
  check(pushes === before && h.state.currentView === "audit", "Back/Forward updates the view without adding another history entry");
  h.context.setView("unknown-view");
  check(h.state.currentView === "devices", "Unknown view identifiers cannot leave every dashboard panel hidden");
  for (const fromHistory of [false, true]) {
    const beforeRetired = pushes;
    h.context.location.href = "https://example.test/admin?view=sessions";
    h.context.setView("sessions", fromHistory);
    check(h.state.currentView === "devices" && h.context.location.href === "https://example.test/admin" && pushes === beforeRetired, "Retired attended bookmarks and history entries replace the URL with Devices");
  }
  check(replacements === 3, "Unknown and retired views each replace their obsolete URL");
  for (const view of ["recordings", "diagnostics"]) { h.context.setView(view); check(h.state.currentView === view && h.context.location.href.endsWith("?view=" + view), "New workspace navigation stays on the canonical dashboard"); }
}
{
  const h = harness(), calls = [];
  Object.assign(h.context, { popupMode: true, popupDeviceId: 'device-1', URL, location: { href: 'https://example.test/admin?viewer=device-1' }, navigator: {},
    syncMobileViewport() {}, installBrowserViewerControls() {}, installClipboardSync() {}, publishDashboard() {}, toast() {}, markPopupStartup() {},
    openSecuritySession: async () => { calls.push('authenticate'); }, loadIceConfiguration() {},
    loadViewerDevice: async () => { calls.push('device'); h.state.devices=[{id:'device-1',online:true}];h.state.selected=h.state.devices[0]; },
    loadOverview: async () => { calls.push('fleet'); }, loadSecurity: async () => { calls.push('security-management'); },
    selectDevice() {}, startStream: async () => { calls.push('start'); }, refreshDeviceHealth() {},
  });
  const bootLine=pageSource.split('\n').find(line=>line.startsWith('  async function boot()'));
  vm.runInContext(bootLine.replace(/boot\(\);$/, ''), h.context);
  await h.context.boot();
  check(calls.join(',')==='device,start','Popup starts using scoped device data without waiting for fleet/security management');
}
{
  const h=harness();let launched='',prepared=null;
  h.state.devices=[{id:'device-1',online:true,selectedMonitorId:'display-0'}];
  Object.assign(h.context,{ navigator:{userAgent:"Windows NT 10.0",platform:"Win32",maxTouchPoints:0},screen:{availWidth:1440,availHeight:900},localStorage:{getItem:()=>null},networkProfile:()=>({fps:30,maxWidth:960}),isMobileViewer:()=>false,location:{},
    window:{open(url){launched=url;return {focus(){}}}},api:async(path,options)=>{prepared={path,body:JSON.parse(options.body)};return {ok:true}},toast(){},encodeURIComponent });
  const start=pageSource.indexOf('  function openViewerWindow('),end=pageSource.indexOf('\n${viewerLifecycleScript}',start);
  vm.runInContext(pageSource.slice(start,end),h.context);h.context.openViewerWindow('device-1');
  const launch=new URL(launched,'https://example.test');
  check(prepared.body.viewerId===launch.searchParams.get('launchViewer'),'Launch request and popup share the same viewer identifier');
  check(!!h.context.window.relaydeskLaunches[launch.searchParams.get('launchViewer')],'Popup can reuse the pending launch result');
  check(prepared.body.fps===30&&prepared.body.maxWidth===960,'Early preparation respects the network quality profile');
  prepared=null;h.context.navigator.userAgent="Android";h.context.isMobileViewer=()=>true;h.context.location.assign=url=>{check(prepared!==null,'Mobile starts preparation before navigating');launched=url};
  h.context.openViewerWindow('device-1',true);
  check(prepared.body.viewerId===new URL(launched,'https://example.test').searchParams.get('launchViewer')&&prepared.body.viewOnly===true,'Mobile retry uses the same viewer lease and view-only intent');
  check(!new URL(launched,'https://example.test').searchParams.has('acquireAfterVideo'),'Explicit View only never requests automatic control');
  h.context.openViewerWindow('device-1',false);
  const directMobile=new URL(launched,'https://example.test');
  check(prepared.body.viewOnly===true&&directMobile.searchParams.get('access')==='view'&&directMobile.searchParams.get('acquireAfterVideo')==='1','Mobile direct Connect starts video read-only with separate post-video control intent');
  h.state.security={current:{role:'viewer'}};h.context.openViewerWindow('device-1',false);
  check(!new URL(launched,'https://example.test').searchParams.has('acquireAfterVideo'),'Viewer role cannot create post-video control intent');
  h.state.security=null;h.context.navigator.userAgent="Windows NT 10.0";h.context.isMobileViewer=()=>false;
  prepared=null;h.state.devices[0].online=false;h.context.openViewerWindow('device-1');
  check(prepared===null,'Opening an offline device cannot create a background publisher');
}
{
  const h=harness();h.ctx.startedAt=100000;h.advance(5000);h.context.startupProgress(h.ctx,'SFU subscription');
  check(h.element('viewerMode').textContent.includes('5.0 s · SFU subscription'),'Startup shows real elapsed time and the pending stage');
  h.context.startupTiming(h.ctx,'first_frame');const measured=h.element('streamStartup').textContent;h.advance(1000);h.context.startupProgress(h.ctx,'Waiting for video');
  check(h.element('streamStartup').textContent===measured,'A later progress tick cannot overwrite the completed first-frame measurement');
}
{
  const h=harness();h.state.viewerReadOnly=true;h.state.launchStart=Promise.resolve({generation:1,viewerId:'viewer-launch',control:{mode:'view-only',isController:false}});
  await h.context.startRealtimeStream('device-1',{fps:60,maxWidth:1920},1);
  check(!h.requests.some(r=>r.path.endsWith('/start')),'A successful dashboard launch is adopted without a duplicate Start');
  check(h.state.realtimeContext.viewerId==='viewer-launch','Adopted launch retains its exact viewer lease');
}
{
  const h=harness();h.state.viewerReadOnly=true;
  await h.context.startRealtimeStream('device-1',{fps:60,maxWidth:1920},1);
  check(h.requests.find(r=>r.path.endsWith('/start')).body.viewOnly===true,'View-only intent reaches the server on standalone/mobile starts');
}
for (const warmResume of [false,true]) {
  const h=harness();h.ctx.warmResume=warmResume;let resolveReady;
  h.api=async(path,options)=>{
    if(path.includes('/state'))return new Promise(resolve=>{resolveReady=resolve});
    if(path.endsWith('/subscribe')&&JSON.parse(options.body).prepareOnly)return {preparedSessionId:'prepared-one',dataChannelId:0,sessionDescription:{type:'offer',sdp:'transport-offer'}};
    return {subscriberSessionId:'prepared-one',publisherSessionId:'publisher-1',sessionDescription:{type:'offer',sdp:'offer'}};
  };
  const pending=h.context.connectRealtime(h.ctx);
  for(let i=0;i<100;i++)await Promise.resolve();
  check(h.requests.some(r=>r.body?.prepareOnly),'Receiver preparation starts before publisher readiness finishes');
  if(!warmResume)check(h.requests.some(r=>r.body?.transportOnly),'Browser answers transport offer while publisher readiness is still pending');
  resolveReady({generation:1,desiredActive:true,publisherReady:true,control:{mode:'controller'}});
  await pending;
  check(h.requests.some(r=>r.body?.preparedSessionId==='prepared-one'),'The subscription consumes the prepared receiving session');
  check((h.ctx.startupTimes.browser_transport_ready!==undefined)!==warmResume,'Only cold starts use the parallel transport; warm reconnect keeps its shorter media path');
}
// Warm readiness is a performance hint only. The real subscribe request is
// always made, and only a confirmed pre-allocation 409 can trigger a retry.
{
  const h=harness();h.ctx.warmResume=true;
  h.context.notePublisherSignal(h.ctx,{type:"publisher.changed",generation:1,ready:true});
  await h.context.connectRealtime(h.ctx);
  check(!h.requests.some(r=>r.path.includes("/state")),"Fresh generation-matched warm notice skips the extra readiness poll");
  check(h.requests.some(r=>r.path.endsWith("/subscribe")&&!r.body.prepareOnly)&&h.requests.some(r=>r.path.endsWith("/answer")),"A readiness notice never replaces authorized media subscription or negotiation");
  check(Number.isFinite(h.ctx.startupTimes.publisher_ready_hint)&&Number.isFinite(h.ctx.startupTimes.subscriber_session_prepared),"Warm startup measures notification and receiver preparation separately");
}
for(const reason of ["wrong-generation","stale","not-ready","cold","already-viewed"]){
  const h=harness();h.ctx.warmResume=reason!=="cold";
  h.context.notePublisherSignal(h.ctx,{type:"publisher.changed",generation:reason==="wrong-generation"?2:1,ready:true});
  if(reason==="stale")h.advance(2001);
  if(reason==="not-ready")h.context.notePublisherSignal(h.ctx,{type:"publisher.changed",generation:1,ready:false});
  if(reason==="already-viewed")h.ctx.startupTimes={first_frame:10};
  await h.context.connectRealtime(h.ctx);
  check(h.requests.some(r=>r.path.includes("/state")),"Readiness poll retained for "+reason);
  check(h.ctx.startupTimes.publisher_ready_hint===undefined,"No fast-path timing reported for "+reason);
}
for(const fallback of ["ready","paused","denied","other-conflict"]){
  const h=harness();h.ctx.warmResume=true;
  h.context.notePublisherSignal(h.ctx,{type:"publisher.changed",generation:1,ready:true});
  let attempts=0;const standard=h.api;
  h.api=async(path,options)=>{
    if(path.includes("/state")&&fallback==="paused")return {generation:1,localPaused:true,desiredActive:false};
    if(path.endsWith("/subscribe")&&!JSON.parse(options.body).prepareOnly&&++attempts===1){
      if(fallback==="denied")throw problem(403,"Forbidden");
      if(fallback==="other-conflict")throw problem(409,"The viewer expired");
      throw problem(409,"The realtime agent is still preparing the screen stream.");
    }
    return standard(path,options);
  };
  if(fallback==="ready"){
    await h.context.connectRealtime(h.ctx);
    check(attempts===2&&h.requests.some(r=>r.path.includes("/state")),"A false positive uses fresh readiness polling, then retries once");
    const subs=h.requests.filter(r=>r.path.endsWith("/subscribe")&&!r.body.prepareOnly);
    check(subs.every(r=>r.body.preparedSessionId==="subscriber-2"),"Safe retry reuses the same prepared session rather than creating an extra one");
  }else{
    await assert.rejects(h.context.connectRealtime(h.ctx));
    check(attempts===1,"No media retry after "+fallback);
    check(!h.requests.some(r=>r.path.endsWith("/answer")),"No negotiation after "+fallback);
  }
}
// Deterministic network timing fixture: compare identical 6s publisher and 3s
// browser candidate waits. This verifies overlap, not production speed.
const flush=async()=>{for(let i=0;i<100;i++)await Promise.resolve()};
{
  const h=harness(),pc=h.context.createRealtimePeer(h.ctx),track={muted:true},stream={native:true};
  pc.ontrack({track,streams:[stream]});
  check(!h.element('realtimeScreen').srcObject,'Muted incoming tracks wait for media before attaching playback');
  track.muted=false;track.onunmute();
  check(h.element('realtimeScreen').srcObject===stream,'Incoming native stream identity is preserved at playback');
  h.context.releaseRealtimePeer(h.ctx);track.onunmute();
  check(h.element('realtimeScreen').srcObject===null,'Late unmute cannot restore a closed viewer');
}
{
  const h=harness(),pc=h.context.createRealtimePeer(h.ctx);
  pc.ontrack({track:{muted:false},streams:[]});
  check(!!h.element('realtimeScreen').srcObject,'Streamless SFU tracks retain the MediaStream fallback');
}
for(const displayedFrame of [false,true]){
  const h=harness();h.ctx.transportChannel={id:7};h.ctx.pc.relaydeskFrameReported=displayedFrame;
  h.context.releaseRealtimePeer(h.ctx);
  check(!!h.ctx.transportDisabled===!displayedFrame,'Connected transport without a first frame switches recovery to media-only; successful playback keeps parallel support');
}
// Reproduce decoded-but-undisplayed media, a policy rejection, and a real
// gesture callback without involving remote input or forced control takeover.
{
  const h=harness(),pc=h.context.createRealtimePeer(h.ctx),video=h.element('realtimeScreen');
  video.play=()=>Promise.reject(Object.assign(new Error('gesture required'),{name:'NotAllowedError'}));
  pc.ontrack({track:{muted:false},streams:[{}]});await flush();
  check(h.ctx.playbackBlocked&&!h.element('resumeVideo').hidden,'Autoplay denial exposes a working resume button');
  h.samples=new Map([['video',{type:'inbound-rtp',kind:'video',framesDecoded:80,bytesReceived:2000}]]);
  await h.context.updateRealtimeStats(h.ctx);h.advance(30000);await h.context.updateRealtimeStats(h.ctx);
  check(h.ctx.pc===pc&&!pc.closed&&!h.ctx.reconnecting,'Policy-blocked playback preserves its connected peer instead of a reconnect loop');
  let stopped=0;video.play=async()=>{};
  h.element('resumeVideo').onclick({preventDefault(){},stopPropagation(){stopped++}});await flush();video.onplaying();
  check(stopped===1&&h.element('resumeVideo').hidden&&pc.relaydeskFrameReported&&!h.ctx.playbackBlocked,'Resume gesture starts video, hides prompt and records first display without forwarding a remote click');
  check(video.muted&&video.defaultMuted&&video.playsInline,'Playback reasserts silent inline properties');
  h.context.releaseRealtimePeer(h.ctx);
  check(h.element('resumeVideo').onclick===null&&video.onpause===null&&video.onloadeddata===null,'Peer cleanup removes playback actions and media handlers');
}
{
  const h=harness(),pc=h.context.createRealtimePeer(h.ctx);h.ctx.transportChannel={id:7};
  h.samples=new Map([['video',{type:'inbound-rtp',kind:'video',framesDecoded:80,bytesReceived:2000}]]);
  await h.context.updateRealtimeStats(h.ctx);h.advance(16000);await h.context.updateRealtimeStats(h.ctx);
  check(pc.closed===1&&h.ctx.transportDisabled&&h.ctx.reconnecting,'Decoded frames with no presentation trigger media-only recovery after the bounded wait');
}
for(const mode of ['connect','view','denied','viewer','closed']){
  const h=harness(),pc=h.context.createRealtimePeer(h.ctx);h.state.viewerReadOnly=true;h.state.acquireAfterVideo=mode!=='view';
  if(mode==='viewer')h.state.security={current:{role:'viewer'}};
  h.api=async()=>({mode:mode==='denied'?'view-only':'controller',isController:mode!=='denied'});
  pc.ontrack({track:{muted:false},streams:[{}]});await flush();
  check(h.requests.length===0,mode+': input control is never requested before video playback');
  if(mode==='closed')h.ctx.closed=true;
  h.element('realtimeScreen').onplaying();await flush();
  const control=h.requests.filter(r=>r.path.endsWith('/control/acquire'));
  check(control.length===(['connect','denied'].includes(mode)?1:0),mode+': only explicit mobile Connect requests post-display control');
  if(control.length)check(control[0].body.force===false,mode+': automatic acquisition cannot force takeover');
  check(h.state.viewerReadOnly===(mode!=='connect'),mode+': denied, viewer-only and closed sessions retain read-only intent');
}
{
  const h=harness(),pc=h.context.createRealtimePeer(h.ctx);h.state.acquireAfterVideo=true;h.state.viewerReadOnly=true;let resolve;
  h.api=()=>new Promise(done=>{resolve=done});pc.ontrack({track:{muted:false},streams:[{}]});h.element('realtimeScreen').onplaying();
  h.ctx.closed=true;h.api=async()=>({});resolve({isController:true,mode:'controller'});await flush();
  check(h.state.viewerReadOnly,'Late acquisition response cannot activate a closed viewer');
}
{
  const h=harness();h.context.window={innerWidth:390,innerHeight:844};h.context.navigator={userAgent:'fixture mobile',platform:'fixture'};
  h.context.videoPlaybackDiagnostics(h.ctx,{bytesReceived:50,framesDecoded:2,secret:'not exported',candidateUrl:'not exported'});
  const report=h.context.window.relaydeskVideoDiagnostics;
  check(report.dashboardVersion===DASHBOARD_VERSION&&report.viewport.width===390&&report.inbound.framesDecoded===2,'Download diagnostics include current dashboard version, viewport and decoder evidence');
  check(report.connectionPipeline==='warm-signal-v1'&&report.reportedAgentVersion===null,'Download identifies the pipeline; unknown agent version is not guessed');
  check(!JSON.stringify(report).includes('not exported'),'Playback diagnostics use an allowlist of safe counters');
}
{
  const h=harness(),pc=h.context.createRealtimePeer(h.ctx),video=h.element('realtimeScreen');h.state.acquireAfterVideo=true;h.state.viewerReadOnly=true;video.paused=true;
  h.api=async()=>({isController:true,mode:'controller'});pc.ontrack({track:{muted:false},streams:[{}]});video.onplaying();await flush();
  check(!pc.relaydeskFrameReported&&h.requests.length===0,'A stale playing event on paused video cannot report a first frame or acquire control');
  video.paused=false;video.onplaying();await flush();check(pc.relaydeskFrameReported&&h.requests.length===1,'Actual resumed playback records first display and only then requests control');
}
const startupFixture=[];
for(const parallel of [false,true]){
  const h=harness();h.ctx.startedAt=100000;h.ctx.transportDisabled=!parallel;h.peerIceState="gathering";
  let publisherReady;
  h.api=async(path,options)=>{
    if(path.includes("/state"))return new Promise(resolve=>{publisherReady=resolve});
    const body=JSON.parse(options?.body||"{}");
    if(body.prepareOnly)return {preparedSessionId:"prepared-timing",dataChannelId:7,sessionDescription:{type:"offer",sdp:"transport"}};
    return {subscriberSessionId:"prepared-timing",publisherSessionId:"publisher-1",sessionDescription:{type:"offer",sdp:"video"}};
  };
  const pending=h.context.connectRealtime(h.ctx);await flush();
  if(parallel){h.advance(3000);const pc=h.peers.at(-1);pc.iceGatheringState="complete";pc.emit("icegatheringstatechange");await flush();h.advance(3000)}else h.advance(6000);
  publisherReady({generation:1,desiredActive:true,publisherReady:true,control:{mode:"controller"}});await flush();
  if(!parallel){h.advance(3000);const pc=h.peers.at(-1);pc.iceGatheringState="complete";pc.emit("icegatheringstatechange");await flush()}
  await pending;startupFixture.push(h.ctx.startupTimes.answer_accepted);
}
check(startupFixture[0]===9000&&startupFixture[1]===6000,"Identical simulated waits overlap: 9s serial negotiation becomes 6s parallel negotiation");
console.log("Controlled startup timing fixture: serial 9000ms; parallel 6000ms (simulated network delays, not a production measurement).");
for(const status of [502,403]){
  const h=harness();const baseline=h.api;
  h.api=async(path,options)=>{if(path.endsWith("/subscribe")&&JSON.parse(options?.body||"{}").transport)throw problem(status,"Preparation unavailable");return baseline(path,options)};
  if(status===403){await assert.rejects(h.context.connectRealtime(h.ctx),error=>error.status===403);check(!h.requests.some(r=>r.path.endsWith("/subscribe")&&!r.body.prepareOnly),"Preparation denial cannot fall through to a screen subscription")}
  else {await h.context.connectRealtime(h.ctx);check(h.ctx.transportDisabled&&h.peers.at(-2).closed===1&&h.peers.at(-1).closed===0,"Failed transport closes its peer and falls back once to a fresh media connection")}
}
{
  const h=harness();h.ctx.pc.connectionState="connecting";const pending=h.context.waitForPreparedTransport(h.ctx,h.ctx.pc);h.advance(10000);
  await assert.rejects(pending,/timed out/);check(h.timerCount===0,"Preparation timeout removes timers and event listeners");
}
{
  const h=harness();h.context.popupMode=true;h.element('viewerToolbar').dataset={controlsInstalled:'1'};
  vm.runInContext(dashboardFunction('installBrowserViewerControls'),h.context);
  h.context.installBrowserViewerControls();
  check(h.element('viewerToolbar').dataset.controlsInstalled==='1','Repeated viewer control initialization stops before creating duplicate nodes');
}

{
  const h=harness();h.ctx.startedAt=100000;
  const pending=h.context.finishTransportPreparation(h.ctx,new Promise(()=>{}));
  h.advance(750);assert.equal(await pending,null);
  check(h.ctx.pc===null&&h.ctx.transportDisabled,'A stalled optional transport releases its peer after 750ms, allowing media-only negotiation');
  check(h.ctx.startupTimes.transport_fallback===750,'Fallback records its actual elapsed time');
}
{
  const h=harness(),pc=h.ctx.pc,prepared={connected:true,pc};
  const result=await h.context.finishTransportPreparation(h.ctx,Promise.resolve(prepared));
  check(result===prepared&&h.ctx.pc===pc&&!pc.closed&&h.timerCount===0,'An already prepared transport is reused without a timer leak');
}

{
  const h=harness();h.state.wantsControl=true;h.state.viewerReadOnly=true;
  let attempts=0;h.api=async path=>path.endsWith('/acquire')?(++attempts===1?Promise.reject(problem(503)):{mode:'controller',isController:true}):{publisherSessionId:'publisher-1',control:{mode:'available'}};
  await h.context.acquireControlAfterVideo(h.ctx);h.advance(5000);await h.context.renewRealtimeLease(h.ctx);
  check(attempts===2&&!h.state.viewerReadOnly,'A transient post-video control error retries without reconnecting video');
}
{
  const h=harness();let reply;h.api=()=>new Promise(resolve=>{reply=resolve});
  const pending=h.context.prepareRealtimeTransport(h.ctx,Promise.resolve());await flush();const old=h.ctx.pc;
  const bounded=h.context.finishTransportPreparation(h.ctx,pending);h.advance(750);await bounded;
  const current=h.context.createRealtimePeer(h.ctx);reply({preparedSessionId:'late-session',dataChannelId:7,sessionDescription:{type:'offer',sdp:'late'}});await pending;
  check(old.closed===1&&h.ctx.pc===current&&!current.closed,'Late preparation cannot close or replace the media fallback peer');
}

{
  const h=harness();h.context.rtcConfig={iceServers:[{urls:['stun:stun.example.test','turns:turn.example.test:443?transport=tcp'],username:'temporary',credential:'temporary'}],bundlePolicy:'max-bundle'};
  const original=h.context.rtcConfig;const pc=h.context.createRealtimePeer(h.ctx);pc.connectionState='failed';
  h.context.realtimeFailure(h.ctx,new Error('Video connection interrupted.'));
  check(h.ctx.relayOnly===true&&h.ctx.transportDisabled===true,'A confirmed failed peer selects relay-only recovery');
  const recovered=h.context.createRealtimePeer(h.ctx);
  check(recovered.config.iceTransportPolicy==='relay'&&recovered.config.iceServers===original.iceServers,'Recovery retains authorized short-lived TURN credentials');
  check(original.iceTransportPolicy===undefined,'A failed viewer does not change the shared ICE configuration for other viewers');
}
{
  const h=harness();h.context.rtcConfig={iceServers:[{urls:'stun:stun.example.test'}]};const pc=h.context.createRealtimePeer(h.ctx);pc.connectionState='failed';
  h.context.realtimeFailure(h.ctx,new Error('Video connection interrupted.'));
  check(!h.ctx.relayOnly,'STUN-only deployments do not select an unusable relay-only policy');
}
{
  const h=harness();h.context.rtcConfig={iceServers:[{urls:'turn:turn.example.test'}]};const pc=h.context.createRealtimePeer(h.ctx);
  h.context.realtimeFailure(h.ctx,problem(403,'Permission denied'));
  check(h.ended===1&&!h.ctx.relayOnly,'Authorization denial terminates instead of trying another transport');
}

{
  const h=harness();h.peerIceState='gathering';h.context.rtcConfig={iceServers:[{urls:'turns:turn.example.test:443?transport=tcp'}]};h.ctx.relayOnly=true;
  const pc=h.context.createRealtimePeer(h.ctx);let finished=false;const pending=h.context.waitForIce(pc,5000).then(()=>{finished=true});
  pc.emit('icecandidate',{candidate:{type:'relay'}});h.advance(200);await flush();
  check(!finished,'Relay recovery keeps gathering so slower TCP/TLS candidates are not cut off after 150 ms');
  pc.iceGatheringState='complete';pc.emit('icegatheringstatechange');await pending;
  check(finished,'Relay recovery continues immediately when candidate gathering completes');
}

console.log("Viewer/dashboard lifecycle: " + assertions + " behavioral regression assertions passed");
