import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const html = await readFile(new URL("../agent/windows-electron/renderer.html", import.meta.url), "utf8");
const main = await readFile(new URL("../agent/windows-electron/main.cjs", import.meta.url), "utf8");
const installer = await readFile(new URL("../agent/windows-node/install-relaydesk.ps1", import.meta.url), "utf8");
const controlAgent = await readFile(new URL("../agent/windows-node/relaydesk-agent.js", import.meta.url), "utf8");
assert.match(main, /show: false/);
assert.match(main, /new Tray/);
assert.match(main, /--show-status/);
assert.match(main, /reachable: false/);
assert.match(main, /authorizationFailed/);
assert.match(main, /app\.relaunch/);
assert.match(main, /unhandledRejection/);
assert.match(main, /disable-features", "AllowWgcDesktopCapturer/);
assert.match(main, /pid: process\.pid/);
assert.match(main, /writeStatus\(runtimeStatusState, runtimeStatusDetail\)/);
const nodeAgentRunningBody = main.match(/function nodeAgentRunning\(\) \{([\s\S]*?)\n\}/)?.[1];
assert.ok(nodeAgentRunningBody);
assert.match(nodeAgentRunningBody, /Date\.parse\(status\.updatedAt\)/);
assert.doesNotMatch(nodeAgentRunningBody, /process\.kill/, "A normal-integrity capture agent cannot probe the elevated controller PID");
assert.match(installer, /CreateNoWindow = \$true/);
assert.match(installer, /WScript\.Shell/);
assert.match(installer, /InstancesOf\("Win32_Process"\)/);
const hiddenLauncher = installer.match(/function Write-HiddenLauncher[\s\S]*?\n\}/)?.[0];
assert.ok(hiddenLauncher);
assert.doesNotMatch(hiddenLauncher, /\$content \+=/, "The VBS loop must be emitted as one complete script");
assert.match(hiddenLauncher, /Do[\s\S]*If Not fso\.FileExists[\s\S]*If Not IsRunning[\s\S]*shell\.Run[\s\S]*End If[\s\S]*End If[\s\S]*WScript\.Sleep 8000[\s\S]*Loop/, "The generated watchdog must close both If blocks before Loop");
assert.match(installer, /RelayDesk Auto HD Agent/);
assert.match(installer, /\$realtimeLauncherPath = Join-Path \$installDirectory "start-video-agent\.vbs"/);
assert.match(installer, /\$legacyRealtimeLauncherPath = Join-Path \$installDirectory "start-realtime-agent\.vbs"/);
const realtimeLauncherName = installer.match(/\$realtimeLauncherPath = Join-Path \$installDirectory "([^"]+)"/)?.[1];
const realtimeProcessFragment = installer.match(/Write-HiddenLauncher \$realtimeLauncherPath \$electronPath \$realtimeArguments "([^"]+)"/)?.[1];
assert.ok(realtimeLauncherName && realtimeProcessFragment);
assert.ok(!realtimeLauncherName.toLowerCase().includes(realtimeProcessFragment.toLowerCase()), "The realtime watchdog must not identify its own launcher as Electron");
assert.match(installer, /Register-RelayDeskStartup \$startupTaskName \$controlLauncherPath "Highest"/);
assert.match(installer, /Register-RelayDeskStartup \$realtimeTaskName \$realtimeLauncherPath "Limited"/);
assert.match(installer, /Start-ScheduledTask/);
assert.match(installer, /--background/);
assert.match(installer, /--show-status/);
assert.match(installer, /Register-ScheduledTask/);
assert.match(installer, /CurrentVersion\\Run/);
assert.match(installer, /Unregister-ScheduledTask/);
assert.match(installer, /DisplayVersion" -Value "1\.9\.0"/);
assert.match(main, /requested\.id === "all"/);
assert.match(html, /async function combinedMedia/);
assert.match(installer, /exit 0\s*$/);
assert.match(controlAgent, /function ensureRealtimeAgent\(\)/);
assert.match(controlAgent, /async function ensureControllerStartupTask\(\)/);
assert.match(controlAgent, /RelayDesk Background Agent/);
assert.match(controlAgent, /replace\(\/\^\\uFEFF\//);
assert.doesNotMatch(controlAgent, /Agent credential rotated\. Restarting/);
assert.match(controlAgent, /async function checkForUpdate\(\)/);
assert.match(controlAgent, /async function diagnoseAndRepair\(\)/);
assert.match(controlAgent, /createHash\("sha256"\)/);
assert.match(controlAgent, /"-Silent"/);
assert.match(controlAgent, /realtimeAgentHealthy\(\)/);
assert.match(controlAgent, /RelayDesk Auto HD Agent/);
assert.match(controlAgent, /class RelayDeskInputFilter/);
assert.match(controlAgent, /LLKHF_INJECTED/);
assert.match(controlAgent, /LLMHF_INJECTED/);
assert.match(controlAgent, /preauthorizedAtInstallation/);
assert.match(controlAgent, /requestedSafetyRelease/);
assert.match(controlAgent, /Promise\.allSettled\(\[stopPrivacyScreen\(\), stopLocalInputPause\(\)\]\)/);
assert.doesNotMatch(controlAgent, /RelayDesk privacy screen is active/);
assert.doesNotMatch(controlAgent, /BlockInput/);
assert.match(controlAgent, /execFile\("schtasks\.exe"/);
assert.doesNotMatch(controlAgent, /spawn\(electronPath/);
assert.match(controlAgent, /ensureRealtimeAgent\(\);/);
assert.match(html, /Video froze\. RelayDesk is rebuilding the stream automatically/);
assert.match(html, /Network quality became unstable/);
assert.match(html, /replaceTrack/);
assert.match(controlAgent, /async function sendWakeOnLan/);
assert.match(controlAgent, /async function runApprovedOperation/);
assert.match(controlAgent, /RelayDesk\.SendSAS\.exe/);
const code = html.match(/<script>([\s\S]*?)<\/script>/)[1];
let clock = 1000;
let nextTimer = 0;
const timers = new Map();
const captures = [];
const peers = [];
const reports = [];
const publications = [];
let localHandler;
let failAuthorization = false;
let paused = false;
let state = { configured: true, desiredActive: true, generation: 1, targetFps: 60, maxWidth: 1920, monitor: { primary: true } };
const elements = Object.fromEntries(["status", "pause"].map((id) => [id, { dataset: {}, textContent: "" }]));
class FakePeer {
  constructor() { this.connectionState = "new"; this.iceGatheringState = "complete"; peers.push(this); }
  addTransceiver(track) { return { mid: "0", setCodecPreferences() {}, sender: { getParameters: () => ({ encodings: [{}] }), setParameters: async (value) => { this.parameters = value; } } }; }
  async createOffer() { return { type: "offer", sdp: "v=0\r\na=mid:0\r\n" }; }
  async setLocalDescription(value) { this.localDescription = value; }
  async setRemoteDescription() { this.connectionState = "connected"; this.onconnectionstatechange?.(); }
  close() { this.connectionState = "closed"; }
}
const context = vm.createContext({
  console,
  Date: class extends Date { static now() { return clock; } },
  setTimeout(callback, delay) { const id = ++nextTimer; timers.set(id, { callback, at: clock + delay }); return id; },
  clearTimeout(id) { timers.delete(id); },
  setInterval() { return ++nextTimer; },
  clearInterval() {},
  document: { getElementById: (id) => elements[id] },
  RTCPeerConnection: FakePeer,
  RTCRtpSender: { getCapabilities: () => ({ codecs: [{ mimeType: "video/H264" }] }) },
  navigator: { mediaDevices: { getUserMedia: async (constraints) => {
    const track = { stopped: false, applyConstraints: async () => {}, stop() { this.stopped = true; } };
    const capture = { constraints, track, getTracks: () => [track], getVideoTracks: () => [track] };
    captures.push(capture);
    return capture;
  } } },
  window: {
    addEventListener() {},
    relaydesk: {
      state: async () => { if (failAuthorization) throw new Error("Credentials revoked"); return { ...state, paused, nodeOnline: true }; },
      prepareCapture: async () => ({ sourceId: "screen:1:0" }),
      publish: async (offer) => { publications.push(offer); return { sessionId: "publisher-" + state.generation, sessionDescription: { type: "answer", sdp: "mock answer" } }; },
      connected: async () => ({}),
      pause: async (value) => { paused = value; localHandler({ paused, nodeOnline: true }); return { paused }; },
      onLocalState: (callback) => { localHandler = callback; },
      report: (status, detail) => reports.push({ status, detail }),
    },
  },
});
async function settle() { for (let i = 0; i < 12; i++) await new Promise(setImmediate); }
async function advance(ms) {
  clock += ms;
  for (const [id, timer] of [...timers]) if (timer.at <= clock) { timers.delete(id); timer.callback(); }
  await settle();
}

vm.runInContext(code, context);
await settle();
assert.equal(captures.length, 1);
assert.equal(captures[0].constraints.video.mandatory.maxFrameRate, 60);
assert.equal(peers[0].parameters.encodings[0].maxFramerate, 60);
assert.equal(peers[0].parameters.encodings[0].scaleResolutionDownBy, 1);
assert.equal(peers[0].parameters.degradationPreference, "maintain-resolution");
assert.deepEqual(JSON.parse(JSON.stringify(publications[0])), { generation: 1, mid: "0", sessionDescription: { type: "offer", sdp: "v=0\r\na=mid:0\r\n" } });
assert.ok(reports.some((entry) => entry.status === "streaming"));

state = { ...state, reachable: false };
await advance(1500);
assert.equal(captures[0].track.stopped, false, "A short state timeout must not drop an authorized stream");
state = { ...state, reachable: true };
await advance(3000);

await elements.pause.onclick();
assert.equal(captures[0].track.stopped, true, "Local pause must stop capture immediately");
assert.equal(peers[0].connectionState, "closed");
await advance(1500);
assert.equal(captures.length, 1, "Admin intent cannot override a local pause");

state = { ...state, desiredActive: false, generation: 2 };
await elements.pause.onclick();
await advance(1500);
assert.equal(captures.length, 1, "Resume alone must not reopen an expired admin view");
state.desiredActive = true;
await advance(1500);
assert.equal(captures.length, 2);
captures[1].track.onended();
await settle();
assert.equal(paused, false, "An ordinary capture interruption must not create a persistent local pause");
await advance(1500);
assert.equal(captures.length, 3, "Capture restarts automatically after Windows ends the track");

state.generation = 3;
await advance(1500);
assert.equal(captures.length, 4);
failAuthorization = true;
await advance(1500);
assert.equal(captures[3].track.stopped, true, "Authorization failure must stop an existing publication");
assert.equal(peers[3].connectionState, "closed");
await advance(5000);
assert.equal(captures.length, 4);
console.log("Realtime capture lifecycle checks passed (simulated media)");
