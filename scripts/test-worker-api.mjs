import './fixed-length-stream-test-shim.mjs';
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import worker from "../dist/server/index.js";

// Compare the API with the Windows project's version independently of the Worker bundle.
const nativeProject = await readFile(new URL('../agent/windows-native/Directory.Build.props', import.meta.url), 'utf8');
const expectedAgentVersion = nativeProject.match(/<Version>(\d+\.\d+\.\d+)<\/Version>/)?.[1];
assert.ok(expectedAgentVersion, 'Missing Windows agent release version');

class D1Statement {
  constructor(database, sql) {
    this.database = database;
    this.sql = sql;
    this.values = [];
  }

  bind(...values) {
    this.values = values;
    return this;
  }

  async first() {
    return this.database.prepare(this.sql).get(...this.values) || null;
  }

  async all() {
    return { success: true, results: this.database.prepare(this.sql).all(...this.values) };
  }

  async run() {
    return this.runSync();
  }

  runSync() {
    const prepared = this.database.prepare(this.sql);
    if (prepared.columns().length) {
      const results = prepared.all(...this.values);
      return {success:true, results, meta:{changes:/^\s*SELECT\b/i.test(this.sql)?0:results.length}};
    }
    const result = prepared.run(...this.values);
    return { success: true, results:[], meta: { changes: Number(result.changes) } };
  }
}

class D1Database {
  constructor(database) {
    this.database = database;
  }

  prepare(sql) {
    return new D1Statement(this.database, sql);
  }

  async batch(statements) {
    this.database.exec('SAVEPOINT fixture_d1_batch');
    try {
      const results=statements.map(statement=>statement.runSync());
      this.database.exec('RELEASE fixture_d1_batch');
      return results;
    } catch(error) { this.database.exec('ROLLBACK TO fixture_d1_batch; RELEASE fixture_d1_batch'); throw error; }
  }
}

class R2Bucket {
  objects = new Map();
  version = 0;

  async put(key, body, options = {}) {
    this.objects.set(key, {
      bytes: new Uint8Array(body instanceof ArrayBuffer ? body : await new Response(body).arrayBuffer()),
      httpMetadata: options.httpMetadata || {},
      customMetadata: options.customMetadata || {},
      httpEtag: `"test-frame-${++this.version}"`,
    });
  }

  async get(key, options) {
    const object = this.objects.get(key);
    if (!object) return null;
    const bytes = options?.range ? object.bytes.slice(options.range.offset, options.range.offset + options.range.length) : object.bytes;
    return { body: bytes, size: object.bytes.byteLength, httpMetadata: object.httpMetadata, customMetadata: object.customMetadata, httpEtag: object.httpEtag };
  }

  async delete(key) {
    this.objects.delete(key);
  }
}

const sqlite = new DatabaseSync(":memory:");
for (const filename of (await readdir(new URL("../drizzle/", import.meta.url))).filter(name => name.endsWith(".sql")).sort()) {
  const migration = await readFile(new URL(`../drizzle/${filename}`, import.meta.url), "utf8");
  sqlite.exec(migration.replaceAll("--> statement-breakpoint", ""));
}
const env = { AUTH_MODE: "sites", DB: new D1Database(sqlite), BUCKET: new R2Bucket(), ADMIN_USER_IDS: "owner-1", RELAYDESK_SECURITY_KEY: Buffer.alloc(32, 7).toString("base64url") };
const adminHeaders = {
  "oai-authenticated-user-id": "owner-1",
  "oai-authenticated-user-email": "owner@example.test",
};

async function request(path, options = {}) {
  const headers = new Headers(options.headers || {});
  if (options.admin) {
    for (const [key, value] of Object.entries(adminHeaders)) headers.set(key, value);
    if (adminCookie) headers.set("cookie", adminCookie);
  }
  const response = await worker.fetch(new Request(`https://example.test${path}`, { ...options, headers }), env);
  return response;
}

const testRealNow=Date.now;let testTotpClock=testRealNow();
function currentTotp(secret) {
  testTotpClock=Math.max(testTotpClock,testRealNow())+31000;Date.now=()=>testTotpClock;
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0; let value = 0; const bytes = [];
  for (const char of secret) { value = (value << 5) | alphabet.indexOf(char); bits += 5; if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  let counter = BigInt(Math.floor(Date.now() / 30_000)); const message = Buffer.alloc(8);
  for (let index = 7; index >= 0; index -= 1) { message[index] = Number(counter & 255n); counter >>= 8n; }
  const digest = createHmac("sha1", Buffer.from(bytes)).update(message).digest(); const offset = digest[digest.length - 1] & 15;
  const number = ((digest[offset] & 127) << 24) | (digest[offset + 1] << 16) | (digest[offset + 2] << 8) | digest[offset + 3];
  return String(number % 1_000_000).padStart(6, "0");
}

let adminCookie = "";
const securitySession = await request("/api/security/session", { admin: true, method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
assert.equal(securitySession.status, 200);
adminCookie = (securitySession.headers.get("set-cookie") || "").split(";")[0];
assert.match(adminCookie, /^rd_session=/);

const enrollmentResponse = await request("/api/admin/agents", {
  admin: true,
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ name: "Test workstation" }),
});
assert.equal(enrollmentResponse.status, 201);
const enrollment = await enrollmentResponse.json();
assert.match(enrollment.agentId, /^agent_/);
assert.ok(enrollment.config.secret);
assert.match(enrollment.downloads.agent, /relaydesk-agent\.mjs$/);
assert.equal(enrollment.config.capabilities.unattendedPrivacyControls, true);
assert.equal(enrollment.config.safety.localApprovalRequired, false);
assert.equal(enrollment.config.safety.preauthorizedAtInstallation, true);

const offlineCommandResponse = await request(`/api/admin/devices/${enrollment.agentId}/commands`, {
  admin: true,
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ type: "stream-config", payload: { active: true, monitorId: "display-0", maxWidth: 1280, quality: 70, fps: 8 } }),
});
assert.equal(offlineCommandResponse.status, 409);
assert.match((await offlineCommandResponse.json()).error, /offline/i);

const heartbeatResponse = await request(`/api/agent/heartbeat?agentId=${enrollment.agentId}`, {
  method: "POST",
  headers: { authorization: `Bearer ${enrollment.config.secret}`, "content-type": "application/json" },
  body: JSON.stringify({ hostname: "TEST-PC", platform: "Windows test", agentVersion: "0.5.0", monitors: [{ id: "display-0", name: "Primary", primary: true, width: 1920, height: 1080 }], diagnostics: { generatedAt: new Date().toISOString(), controller: { state: "connected", detail: "Healthy", updatedAt: new Date().toISOString(), pid: 11 }, autoHd: { state: "ready", detail: "Ready", updatedAt: new Date().toISOString(), pid: 12 }, recentControllerLog: "controller ok", recentSetupLog: "setup ok" } }),
});
assert.equal(heartbeatResponse.status, 200);

const bootstrapPath = `/api/admin/devices/${enrollment.agentId}/viewer-bootstrap`;
assert.equal((await request(bootstrapPath)).status, 401);
const bootstrapped = await (await request(bootstrapPath, { admin: true })).json();
assert.equal(bootstrapped.device.id, enrollment.agentId);
assert.equal(bootstrapped.device.online, true);
assert.equal(bootstrapped.current.role, "administrator");
assert.equal(bootstrapped.device.secret, undefined);
assert.equal(bootstrapped.device.secret_hash, undefined);
assert.equal(bootstrapped.technicians, undefined);
assert.equal(bootstrapped.devices, undefined, "Viewer bootstrap loads one device rather than the entire fleet");
assert.equal((await request('/api/admin/devices/unknown-device/viewer-bootstrap', {admin:true})).status, 404);

// Installed service authority and per-device policies: exercise real Worker routes.
const serviceAgentHeaders = { authorization: `Bearer ${enrollment.config.secret}`, 'content-type': 'application/json' };
const policyUrl = `/api/admin/devices/${enrollment.agentId}/access-policy`;
assert.equal((await request(policyUrl, {method:'POST', headers:{'content-type':'application/json'}, body:'{}'})).status,401);
assert.equal((await request(policyUrl, {admin:true,method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({clipboardMode:'anything',fileMode:'approval'})})).status,400);
assert.equal((await request(policyUrl, {admin:true,method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({clipboardMode:'unattended',fileMode:'disabled'})})).status,200);
assert.deepEqual((await (await request(policyUrl,{admin:true})).json()).policy,{clipboardMode:'unattended',fileMode:'disabled'});
assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/files/request`,{admin:true,method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({remotePath:'C:\\report.txt'})})).status,403);
assert.equal((await request(`/api/agent/service/status?agentId=${enrollment.agentId}`,{method:'POST',headers:serviceAgentHeaders,body:JSON.stringify({desktopSession:false,privilegedReady:true,version:'2.6.10'})})).status,200);
const serviceOverview = await (await request('/api/admin/overview',{admin:true})).json();
assert.equal(serviceOverview.devices[0].readiness.serviceOnline,true);
assert.equal(serviceOverview.devices[0].readiness.desktopState,'no-user-signed-in');
assert.equal(serviceOverview.devices[0].readiness.privilegedReady,false,'No desktop broker capability must not be advertised as ready');
sqlite.prepare("INSERT INTO commands(id,device_id,actor_user_id,type,payload_json,status,created_at,attempts) VALUES (?,?,?,'system-restart',?,'pending',?,0)").run('cmd_service_boundary',enrollment.agentId,'owner-1',JSON.stringify({delaySeconds:60}),Date.now());
const authorizeService = (id, headers=serviceAgentHeaders) => request(`/api/agent/service/authorize?agentId=${enrollment.agentId}`,{method:'POST',headers,body:JSON.stringify({commandId:id,payload:{delaySeconds:0}})});
assert.equal((await authorizeService('cmd_service_boundary',{'content-type':'application/json'})).status,401);
const approvedService = await authorizeService('cmd_service_boundary'); assert.equal(approvedService.status,200);
assert.equal((await approvedService.json()).payload.delaySeconds,60,'Desktop cannot override the authorized payload');
sqlite.prepare("UPDATE commands SET created_at=? WHERE id='cmd_service_boundary'").run(Date.now()-600000);
assert.equal((await authorizeService('cmd_service_boundary')).status,409,'Expired command must not run with SYSTEM privileges');
sqlite.prepare("DELETE FROM commands WHERE id='cmd_service_boundary'").run();
await request(policyUrl,{admin:true,method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({clipboardMode:'approval',fileMode:'approval'})});
console.log('Service command authority, readiness and access policy checks passed');

const nativeLaunchResponse = await request(`/api/admin/devices/${enrollment.agentId}/native-launch`, { admin: true, method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
assert.equal(nativeLaunchResponse.status, 200);
const nativeLaunch = await nativeLaunchResponse.json();
assert.match(nativeLaunch.uri, /^relaydesk-native:\/\/connect\?/);
const nativeLaunchUrl = new URL(nativeLaunch.uri);
const nativeTicket = nativeLaunchUrl.searchParams.get("ticket");
assert.ok(nativeTicket);
const hostRedeemResponse = await request("/api/native/launch/redeem", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ticket: nativeTicket }) });
assert.equal(hostRedeemResponse.status, 200);
const hostRedeem = await hostRedeemResponse.json();
assert.equal(hostRedeem.deviceId, enrollment.agentId);
assert.ok(hostRedeem.sessionToken);
assert.equal((await request("/api/native/launch/redeem", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ticket: nativeTicket }) })).status, 401);
const nativeViewerCommand = await request(`/api/admin/devices/${enrollment.agentId}/commands`, { method: "POST", headers: { authorization: `RelayDesk-Launch ${hostRedeem.sessionToken}`, "content-type": "application/json" }, body: JSON.stringify({ type: "stream-config", payload: { active: true, monitorId: "display-0", maxWidth: 1920, quality: 80, fps: 8 } }) });
assert.equal(nativeViewerCommand.status, 202);
// Native credentials are bound to one device, live technician permissions and the parent login.
const nativeHeaders = {authorization:`RelayDesk-Launch ${hostRedeem.sessionToken}`, 'content-type':'application/json'};
assert.equal((await request('/api/admin/security',{headers:nativeHeaders})).status,403);
assert.equal((await request('/api/admin/agents',{method:'POST',headers:nativeHeaders,body:'{}'})).status,403);
assert.equal((await request(`/api/admin/devices/not-this-device/viewer-bootstrap`,{headers:nativeHeaders})).status,403);
assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/native-launch`,{method:'POST',headers:nativeHeaders,body:'{}'})).status,403);
assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/commands`,{method:'POST',headers:nativeHeaders,body:JSON.stringify({type:'rotate-secret',payload:{}})})).status,403);
assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/viewer-bootstrap`,{headers:nativeHeaders})).status,200);
const nativeRow=sqlite.prepare('SELECT * FROM native_launch_sessions WHERE device_id=? ORDER BY created_at DESC LIMIT 1').get(enrollment.agentId);
// Preserve the last-administrator invariant while testing native credential revocation.
sqlite.prepare("INSERT INTO technicians(id,email,name,role,status,created_at,workspace_id) VALUES('native-backup-admin','native-backup@example.test','Backup admin','administrator','active',?,?)").run(Date.now(),sqlite.prepare('SELECT workspace_id FROM technicians WHERE id=?').get(nativeRow.technician_id).workspace_id);
sqlite.prepare("UPDATE technicians SET status='disabled' WHERE id=?").run(nativeRow.technician_id);
assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/viewer-bootstrap`,{headers:nativeHeaders})).status,401);
sqlite.prepare("UPDATE technicians SET status='active' WHERE id=?").run(nativeRow.technician_id);
sqlite.prepare('UPDATE security_sessions SET revoked_at=? WHERE id=?').run(Date.now(),nativeRow.parent_session_id);
assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/viewer-bootstrap`,{headers:nativeHeaders})).status,401);
sqlite.prepare('UPDATE security_sessions SET revoked_at=NULL WHERE id=?').run(nativeRow.parent_session_id);
const readOnlyLaunch=await (await request(`/api/admin/devices/${enrollment.agentId}/native-launch`,{admin:true,method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({viewOnly:true})})).json();
const readOnlyRedeem=await (await request('/api/native/launch/redeem',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ticket:new URL(readOnlyLaunch.uri).searchParams.get('ticket')})})).json();
assert.equal(readOnlyRedeem.viewOnly,true);
const readOnlyHeaders={authorization:`RelayDesk-Launch ${readOnlyRedeem.sessionToken}`,'content-type':'application/json'};
assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/control/acquire`,{method:'POST',headers:readOnlyHeaders,body:JSON.stringify({force:true})})).status,403);
assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/commands`,{method:'POST',headers:readOnlyHeaders,body:JSON.stringify({type:'input',payload:{action:'click',x:.5,y:.5}})})).status,403);
assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/viewer-bootstrap`,{headers:readOnlyHeaders})).status,200);
assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/files/transfers`,{headers:readOnlyHeaders})).status,403);
assert.equal((await request('/api/admin/commands/some-command',{headers:readOnlyHeaders})).status,403);
assert.equal((await request('/api/native/session/close',{method:'POST',headers:readOnlyHeaders,body:'{}'})).status,200);
assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/viewer-bootstrap`,{headers:readOnlyHeaders})).status,401);
console.log('Native viewer checks passed: single use, device scope, read-only enforcement, disabled technician, parent revocation and close.');


const healthOverview = await request("/api/admin/overview", { admin: true });
const overviewBody = await healthOverview.json();
assert.equal(overviewBody.latestAgentVersion, expectedAgentVersion);
assert.equal(overviewBody.devices[0].updateAvailable, true);
assert.equal(overviewBody.devices[0].diagnostics.controller.state, "connected");
assert.equal(overviewBody.architecture.turnRelay.state, "setup");

const connectionReport = { viewerId: "incident-test-001", generation: 1, code: "first_frame", detail: { width: 1920, height: 1080, fps: 60, startupMs: 1250, startupStages: { start_accepted: 200, first_frame: 1250, secret: "never-store-this", subscribed: -1 }, warmResume: true, secret: "never-store-this", path: "TURN/TLS" }, source: "agent", message: "untrusted message" };
const postEvent = (body, deviceId = enrollment.agentId, headers = {}) => request(`/api/admin/devices/${deviceId}/connection-events`, { admin: !headers.cookie, method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
assert.equal((await postEvent(connectionReport)).status, 200);
assert.equal((await postEvent(connectionReport)).status, 200);
assert.equal((await postEvent({ ...connectionReport, code: "publisher_connected" })).status, 400);
assert.equal((await postEvent({ ...connectionReport, code: "__proto__" })).status, 400);
assert.equal((await postEvent({ ...connectionReport, viewerId: "../bad" })).status, 400);
const connectionHistory = await (await request(`/api/admin/connection-events?deviceId=${enrollment.agentId}`, { admin: true })).json();
assert.equal(connectionHistory.events.length, 1, "Repeated callbacks should coalesce");
assert.equal(connectionHistory.events[0].source, "browser", "Browser cannot forge an agent report");
assert.match(connectionHistory.events[0].message, /first playing video frame/);
assert.deepEqual(connectionHistory.events[0].detail, { width: 1920, height: 1080, fps: 60, startupMs: 1250, startupStages: { start_accepted: 200, first_frame: 1250 }, warmResume: true, path: "TURN/TLS" });
assert.equal((await request("/api/admin/connection-events")).status, 401);

const iceResponse = await request("/api/admin/realtime/ice", { admin: true });
const iceConfig = await iceResponse.json();
assert.equal(iceResponse.status, 200);
assert.equal(iceConfig.configured, false);
assert.match(String(iceConfig.iceServers[0].urls[0]), /^stun:/);

const beforeTurnFetch = globalThis.fetch;
env.REALTIME_TURN_KEY_ID = 'startup-test-key';
env.REALTIME_TURN_API_TOKEN = 'startup-test-token';
let credentialCalls = 0, releaseCredentialRequest, markCredentialStarted;
const credentialStarted = new Promise(resolve => {markCredentialStarted=resolve;});
globalThis.fetch = async input => {
  assert.match(String(input), /generate-ice-servers$/);
  credentialCalls++;markCredentialStarted();
  await new Promise(resolve => { releaseCredentialRequest = resolve; });
  return Response.json({ iceServers: [{ urls: ['turn:example.test:3478'], username: 'temporary', credential: 'temporary' }] });
};
const concurrentIce = [request('/api/admin/realtime/ice', { admin: true }), request('/api/admin/realtime/ice', { admin: true })];
let credentialDeadline;
try {await Promise.race([credentialStarted,new Promise((_,reject)=>{credentialDeadline=setTimeout(()=>reject(new Error("TURN credential request did not start")),5000);})]);}
finally {clearTimeout(credentialDeadline);}
for (let i=0;i<25;i++) await new Promise(resolve=>setImmediate(resolve));
assert.equal(credentialCalls, 1, 'Concurrent cold requests share one TURN credential issuance');
releaseCredentialRequest();
assert.ok((await Promise.all(concurrentIce)).every(response=>response.status===200));
globalThis.fetch = beforeTurnFetch;
delete env.REALTIME_TURN_KEY_ID;
delete env.REALTIME_TURN_API_TOKEN;

const operationListResponse = await request(`/api/admin/devices/${enrollment.agentId}/operations`, { admin: true });
const operationList = await operationListResponse.json();
assert.equal(operationListResponse.status, 200);
assert.ok(operationList.approvedOperations.some((operation) => operation.id === "disk-health"));

// Test the real authentication boundary; emulate only the Durable Object transport.
const signalConnections = [];
env.SIGNAL_HUB = {
  idFromName: id => id,
  get: id => ({ fetch: async input => { signalConnections.push({ id, role: input.headers.get('x-relaydesk-role'), secret: input.headers.get('authorization') }); return new Response('signal-connected'); } })
};
const signalHeaders = { upgrade: 'websocket' };
assert.equal((await request(`/api/agent/signal?agentId=${enrollment.agentId}`, { headers: signalHeaders })).status, 401);
assert.equal((await request(`/api/agent/signal?agentId=${enrollment.agentId}`, { headers: { ...signalHeaders, authorization: `Bearer ${enrollment.config.secret}` } })).status, 200);
assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/realtime/signal`, { headers: signalHeaders })).status, 401);
assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/realtime/signal`, { admin: true, headers: { ...signalHeaders, origin: 'https://wrong.example' } })).status, 403);
assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/realtime/signal`, { admin: true, headers: { ...signalHeaders, origin: 'https://example.test' } })).status, 200);
assert.deepEqual(signalConnections.map(x=>x.role), ['agent','viewer']);
assert.ok(signalConnections.every(x=>x.id===enrollment.agentId&&x.secret===null));
delete env.SIGNAL_HUB;

const recordingPolicyResponse = await request("/api/admin/recording-policy", { admin: true });
const recordingPolicy = await recordingPolicyResponse.json();
assert.equal(recordingPolicyResponse.status, 200);
assert.equal(recordingPolicy.enabled, false);
const disabledRecording = await request("/api/admin/recordings", { admin: true, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ deviceId: enrollment.agentId, reason: "test" }) });
assert.equal(disabledRecording.status, 409);

assert.equal((await request(`/api/agent/update-manifest?agentId=${enrollment.agentId}&currentVersion=0.5.0`)).status, 401);
const updateManifestResponse = await request(`/api/agent/update-manifest?agentId=${enrollment.agentId}&currentVersion=0.5.0`, { headers: { authorization: `Bearer ${enrollment.config.secret}` } });
assert.equal(updateManifestResponse.status, 200);
const updateManifest = await updateManifestResponse.json();
assert.equal(updateManifest.available, true);
assert.equal(updateManifest.version, "1.9.0");
const updateScriptResponse = await request(`/api/agent/update?agentId=${enrollment.agentId}&version=1.9.0`, { headers: { authorization: `Bearer ${enrollment.config.secret}` } });
assert.equal(updateScriptResponse.status, 200);
const updateScript = await updateScriptResponse.text();
assert.equal(createHash("sha256").update(updateScript).digest("hex"), updateManifest.sha256);
assert.match(updateScript, /status = "rolled_back"/);
assert.match(updateScript, /preauthorizedAtInstallation/);
assert.match(updateScript, /unattendedPrivacyControls/);
assert.doesNotMatch(updateScript.match(/function Write-HiddenLauncher[\s\S]*?\n\}/)?.[0] || "", /\$content \+=/, "Repair updates must emit each VBS watchdog as one complete script");
assert.match(updateScript, /Do[\s\S]*If Not fso\.FileExists[\s\S]*If Not IsRunning[\s\S]*shell\.Run[\s\S]*End If[\s\S]*End If[\s\S]*WScript\.Sleep 8000[\s\S]*Loop/, "Repair updates must generate a balanced watchdog loop");
const currentManifest = await request(`/api/agent/update-manifest?agentId=${enrollment.agentId}&currentVersion=1.9.0`, { headers: { authorization: `Bearer ${enrollment.config.secret}` } });
assert.equal((await currentManifest.json()).available, false);

const repairResponse = await request(`/api/admin/devices/${enrollment.agentId}/repair`, { admin: true, method: "POST" });
assert.equal(repairResponse.status, 202);
const repairCommandId = (await repairResponse.json()).commandId;
const repairCommandsResponse = await request(`/api/agent/commands?agentId=${enrollment.agentId}`, { headers: { authorization: `Bearer ${enrollment.config.secret}` } });
const repairCommands = await repairCommandsResponse.json();
assert.equal(repairCommands.commands.find((command) => command.id === repairCommandId)?.type, "diagnose-repair");
assert.equal((await request(`/api/agent/results?agentId=${enrollment.agentId}`, { method: "POST", headers: { authorization: `Bearer ${enrollment.config.secret}`, "content-type": "application/json" }, body: JSON.stringify({ commandId: repairCommandId, status: "completed", message: "Healthy", data: { healthy: true } }) })).status, 200);
const diagnosticsResponse = await request(`/api/admin/devices/${enrollment.agentId}/diagnostics`, { admin: true });
assert.equal(diagnosticsResponse.status, 200);
assert.match(diagnosticsResponse.headers.get("content-disposition") || "", /RelayDesk-Diagnostics/);
const diagnosticsText = await diagnosticsResponse.text();
assert.match(diagnosticsText, /Controller status/);
assert.match(diagnosticsText, /controller ok/);
assert.match(diagnosticsText, /Connection timeline/);
assert.match(diagnosticsText, /first_frame/);

assert.equal((await request(`/api/agent/native-update?agentId=${enrollment.agentId}&currentVersion=1.2.0`)).status, 401);
const noNativeUpdate = await request(`/api/agent/native-update?agentId=${enrollment.agentId}&currentVersion=1.2.0`, {
  headers: { authorization: `Bearer ${enrollment.config.secret}` },
});
assert.equal(noNativeUpdate.status, 200);
assert.equal((await noNativeUpdate.json()).available, false);
const nativeUpdateBytes = new Uint8Array([77, 90, 3, 9, 8, 1]);
const nativeUpdateSha = createHash("sha256").update(nativeUpdateBytes).digest("hex");
const nativeRelease = { version: "1.3.0", sha256: nativeUpdateSha, publisherThumbprint: "B".repeat(40), publishedAt: Date.now(), size: nativeUpdateBytes.length, signingProfile: "development", keys: ["native-installers/chunks/update-1"] };
await env.BUCKET.put(nativeRelease.keys[0], nativeUpdateBytes);
await env.BUCKET.put("native-installers/active.json", JSON.stringify(nativeRelease));
await env.BUCKET.put(`native-installers/releases/${nativeRelease.version}.json`, JSON.stringify(nativeRelease));
sqlite.prepare("INSERT INTO agent_update_releases (version, sha256, publisher_thumbprint, size_bytes, published_at, active) VALUES (?, ?, ?, ?, ?, 1)").run(nativeRelease.version, nativeRelease.sha256, nativeRelease.publisherThumbprint, nativeRelease.size, nativeRelease.publishedAt);
const canaryResponse = await request(`/api/admin/devices/${enrollment.agentId}/update-ring`, {admin:true,method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({ring:"canary"})});
assert.equal(canaryResponse.status, 200);
const rolloutResponse = await request("/api/admin/update-rollout", {admin:true,method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({enabled:true,rolloutPercent:0,autoPauseFailures:1})});
assert.equal(rolloutResponse.status, 200);
const missingRecovery = await request(`/api/agent/native-update?agentId=${enrollment.agentId}&currentVersion=1.2.0`, {
  headers: {authorization: `Bearer ${enrollment.config.secret}`},
});
assert.equal((await missingRecovery.json()).available, false);
const recoveryBytes = new Uint8Array([77,90,1,2,0]);
const recoveryRelease = {...nativeRelease, version:"1.2.0", size:recoveryBytes.length, sha256:createHash("sha256").update(recoveryBytes).digest("hex"), keys:["native-installers/chunks/recovery-1"]};
await env.BUCKET.put(recoveryRelease.keys[0], recoveryBytes);
await env.BUCKET.put("native-installers/releases/1.2.0.json", JSON.stringify(recoveryRelease));
const nativeUpdate = await request(`/api/agent/native-update?agentId=${enrollment.agentId}&currentVersion=1.2.0`, {
  headers: { authorization: `Bearer ${enrollment.config.secret}` },
});
assert.equal(nativeUpdate.status, 200);
const nativeUpdateBody = await nativeUpdate.json();
assert.equal(nativeUpdateBody.available, true);
assert.equal(nativeUpdateBody.currentVersion, "1.2.0");
assert.equal(nativeUpdateBody.version, "1.3.0");
assert.match(nativeUpdateBody.downloadUrl, /^https:\/\/example\.test\/api\/agent\/native-update\/download\?/);
assert.equal(nativeUpdateBody.sha256, nativeRelease.sha256);
assert.equal(nativeUpdateBody.publisherThumbprint, nativeRelease.publisherThumbprint);
assert.equal(nativeUpdateBody.automatic, true);
assert.equal(nativeUpdateBody.rollbackVersion, recoveryRelease.version);
const recoveryUrl = new URL(nativeUpdateBody.rollbackDownloadUrl);
const recoveryDownload = await request(recoveryUrl.pathname + recoveryUrl.search);
assert.equal(recoveryDownload.status,200);
assert.deepEqual(new Uint8Array(await recoveryDownload.arrayBuffer()),recoveryBytes);
assert.match(nativeUpdateBody.attemptId, /^upd_/);
assert.ok(Number.isFinite(nativeUpdateBody.publishedAt));
const updateUrl = new URL(nativeUpdateBody.downloadUrl);
const automaticDownload = await request(updateUrl.pathname + updateUrl.search);
assert.equal(automaticDownload.status, 200);
assert.deepEqual(new Uint8Array(await automaticDownload.arrayBuffer()), nativeUpdateBytes);
const failedUpdate = await request(`/api/agent/native-update/state?agentId=${enrollment.agentId}`, {method:"POST",headers:{authorization:`Bearer ${enrollment.config.secret}`,"content-type":"application/json"},body:JSON.stringify({attemptId:nativeUpdateBody.attemptId,status:"failed",message:"simulated canary failure"})});
assert.equal(failedUpdate.status, 200);
assert.equal(sqlite.prepare("SELECT enabled FROM agent_update_policy WHERE id = 'global'").get().enabled, 0, "Canary failure threshold must pause rollout");
await env.BUCKET.delete("native-installers/active.json");

const realtimeUnavailable = await request(`/api/admin/devices/${enrollment.agentId}/realtime/start`, {
  admin: true,
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ monitorId: "display-0", maxWidth: 1920, fps: 60 }),
});
assert.equal(realtimeUnavailable.status, 503);

env.REALTIME_SFU_APP_ID = "test-app";
env.REALTIME_SFU_BEARER_TOKEN = "test-secret";
const originalFetch = globalThis.fetch;
let sfuSessionCounter = 0;
let sfuCalls = 0;
let rejectCleanup = false;
let absentCleanup = false;
let expiredCleanup = false;
let expiredSubscribe = false;
let answerFailure = null;
let transportFailure = null;
let closedChannels = 0;
const sfuOperations = [];
globalThis.fetch = async (input, options = {}) => {
  const url = new URL(typeof input === "string" ? input : input.url);
  if (url.hostname !== "rtc.live.cloudflare.com") return originalFetch(input, options);
  sfuCalls += 1;
  sfuOperations.push(url.pathname);
  assert.equal(options.headers.authorization, "Bearer test-secret");
  if (url.pathname.endsWith("/sessions/new")) {
    sfuSessionCounter += 1;
    return Response.json({ sessionId: `session-${sfuSessionCounter}` });
  }
  if (url.pathname.endsWith("/datachannels/establish")) {
    assert.deepEqual(JSON.parse(options.body), {dataChannel:{location:"remote",dataChannelName:"server-events"}});
    return Response.json(transportFailure || {dataChannel:{id:7,dataChannelName:"server-events"},sessionDescription:{type:"offer",sdp:"transport-offer"}});
  }
  if (url.pathname.endsWith("/datachannels/close")) {
    assert.equal(options.method,"PUT");closedChannels++;
    return Response.json({dataChannels:JSON.parse(options.body).dataChannels});
  }
  if (url.pathname.endsWith("/tracks/new")) {
    if (expiredSubscribe) { expiredSubscribe=false; return Response.json({errorCode:"session_error"},{status:410}); }
    const publisher = JSON.parse(options.body).tracks[0].location === "local";
    return Response.json({
      sessionDescription: { type: publisher ? "answer" : "offer", sdp: publisher ? "test-answer-sdp" : "test-offer-sdp" },
      tracks: [{ mid: "0", trackName: "screen", location: publisher ? "local" : "remote" }],
    });
  }
  if (url.pathname.endsWith("/renegotiate")) {
    if (answerFailure?.network) throw new TypeError("secret-network-description");
    if (answerFailure) return Response.json(answerFailure.body, { status: answerFailure.status });
    return Response.json({ ok: true });
  }
  if (url.pathname.endsWith("/tracks/close")) {
    if (rejectCleanup) return Response.json({ errorCode: "temporary" }, { status: 503 });
    if (expiredCleanup) return Response.json({ errorCode: "session_error" }, { status: 410 });
    return Response.json({ tracks: [{ mid: "0", ...(absentCleanup ? { errorCode: "close_track_error" } : {}) }] });
  }
  return Response.json({ errorDescription: "Unexpected test SFU request" }, { status: 500 });
};

const agentHeaders = { authorization: `Bearer ${enrollment.config.secret}`, "content-type": "application/json" };
const realtimeBase = `/api/admin/devices/${enrollment.agentId}/realtime/`;
let currentViewerId;
const realtimeRequest = (action, body = {}) => request(realtimeBase + action, { admin: true, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ viewerId: currentViewerId, ...body }) });
assert.equal((await request(`/api/agent/realtime/state?agentId=${enrollment.agentId}`, { headers: agentHeaders })).status, 200);
assert.equal((await request(realtimeBase + "start", { method: "POST" })).status, 401);
assert.equal((await request(realtimeBase + "start", { admin: true, method: "POST", headers: { origin: "https://attacker.test" } })).status, 403);

const launchStartOptions = {
  admin: true, method: "POST", headers: { "content-type": "application/json" },
  body: JSON.stringify({ viewerId: "launch-shared-viewer", monitorId: "display-0", maxWidth: 1920, fps: 60 }),
};
const [realtimeStart, concurrentPopupStart] = await Promise.all([
  request(realtimeBase + "start", launchStartOptions), request(realtimeBase + "start", launchStartOptions),
]);
assert.equal(concurrentPopupStart.status, 202, "Concurrent popup and launch preparation both attach successfully");
const concurrentPopup = await concurrentPopupStart.json();
assert.equal(realtimeStart.status, 202);
const realtimeStartBody = await realtimeStart.json();
currentViewerId = realtimeStartBody.viewerId;
assert.equal(concurrentPopup.generation, realtimeStartBody.generation);
assert.equal(concurrentPopup.viewerId, realtimeStartBody.viewerId);
assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM realtime_viewer_leases WHERE device_id = ?").get(enrollment.agentId).n, 1, "Launch and popup share one viewer lease");
assert.ok(currentViewerId);
assert.equal(realtimeStartBody.targetFps, 60);
const repeatedStart = await (await realtimeRequest("start", { fps: 30 })).json();
assert.equal(repeatedStart.generation, realtimeStartBody.generation, "Duplicate Start attaches without restarting the publisher");
assert.equal(repeatedStart.targetFps, 60, "Attach does not silently alter an existing stream's quality");
assert.equal(repeatedStart.viewerId, currentViewerId);

const agentRealtimeState = await request(`/api/agent/realtime/state?agentId=${enrollment.agentId}`, {
  headers: { authorization: `Bearer ${enrollment.config.secret}` },
});
assert.equal(agentRealtimeState.status, 200);
const realtimeStateBody = await agentRealtimeState.json();
assert.equal(realtimeStateBody.desiredActive, true);
assert.equal(realtimeStateBody.targetFps, 60);

// Cold receiver transport is authorized and answered before any publisher exists.
const transportPrepared = await (await realtimeRequest("subscribe", {prepareOnly:true,transport:true})).json();
assert.equal(transportPrepared.dataChannelId,7);
assert.equal(transportPrepared.sessionDescription.type,"offer");
assert.equal((await realtimeRequest("answer",{subscriberSessionId:transportPrepared.preparedSessionId,sessionDescription:{type:"answer",sdp:"answer"}})).status,409,"Empty transport cannot be answered as a media subscription");
assert.equal((await realtimeRequest("subscribe",{preparedSessionId:transportPrepared.preparedSessionId})).status,409,"Preparation never bypasses publisher readiness");
const transportAnswer = {subscriberSessionId:transportPrepared.preparedSessionId,transportOnly:true,sessionDescription:{type:"answer",sdp:"transport-answer"}};
assert.equal((await realtimeRequest("answer",{...transportAnswer,viewerId:"foreign-viewer"})).status,409);
assert.equal((await realtimeRequest("answer",transportAnswer)).status,200);
const callsBeforeDuplicateTransportAnswer=sfuCalls;
assert.equal((await realtimeRequest("answer",transportAnswer)).status,409);
assert.equal(sfuCalls,callsBeforeDuplicateTransportAnswer,"Duplicate negotiation is rejected before SFU mutation");
assert.equal(sqlite.prepare("SELECT transport_state FROM realtime_tracks WHERE session_id=?").get(transportPrepared.preparedSessionId).transport_state,2);

const publishRealtime = await request(`/api/agent/realtime/publish?agentId=${enrollment.agentId}`, {
  method: "POST",
  headers: { authorization: `Bearer ${enrollment.config.secret}`, "content-type": "application/json" },
  body: JSON.stringify({
    generation: realtimeStartBody.generation,
    monitorId: "display-0",
    mid: "0",
    sessionDescription: { type: "offer", sdp: "test-publisher-offer" },
  }),
});
assert.equal(publishRealtime.status, 200);
const publisher = await publishRealtime.json();
assert.equal(publisher.sessionDescription.type, "answer");
assert.equal((await (await request(realtimeBase + "state", { admin: true })).json()).publisherReady, false, "SDP alone does not mark the publisher connected");
assert.equal((await request(`/api/agent/realtime/status?agentId=${enrollment.agentId}`, {
  method: "POST", headers: agentHeaders,
  body: JSON.stringify({
    generation: realtimeStartBody.generation,
    sessionId: publisher.sessionId,
    connected: true,
    telemetry: { framesPerSecond: 60, width: 1920, height: 1080, bitrateKbps: 12000, qualityProfile: "ultra", transportPath: "Cloudflare SFU" },
  }),
})).status, 200);

const adminRealtimeStateResponse = await request(`/api/admin/devices/${enrollment.agentId}/realtime/state`, { admin: true });
assert.equal(adminRealtimeStateResponse.status, 200);
const adminRealtimeState = await adminRealtimeStateResponse.json();
assert.equal(adminRealtimeState.publisherReady, true);
assert.deepEqual(adminRealtimeState.nativeTelemetry, {
  fps: 60, width: 1920, height: 1080, bitrateKbps: 12000, qualityProfile: "ultra", transportPath: "Cloudflare SFU", updatedAt: adminRealtimeState.nativeTelemetry.updatedAt,
});

const sessionsBeforeParallelAttach=sfuSessionCounter;
const parallelSubscribe=await realtimeRequest("subscribe",{preparedSessionId:transportPrepared.preparedSessionId});
assert.equal(parallelSubscribe.status,200,await parallelSubscribe.clone().text());
assert.equal(sfuSessionCounter,sessionsBeforeParallelAttach,"Attaching video reuses the already negotiated browser transport");
assert.equal((await realtimeRequest("subscribe",{preparedSessionId:transportPrepared.preparedSessionId})).status,409,"A second attach cannot overlap the pending media answer");
assert.equal((await realtimeRequest("answer",{...transportAnswer,transportOnly:false})).status,200);
assert.equal((await realtimeRequest("close",{subscriberSessionId:transportPrepared.preparedSessionId})).status,200);
assert.equal(closedChannels,1,"Closing a parallel viewer closes its reserved SFU channel too");
assert.equal(sqlite.prepare("SELECT * FROM realtime_tracks WHERE session_id=?").get(transportPrepared.preparedSessionId),undefined);
// Per-channel errors must fail preparation and clean up, never appear connected.
transportFailure={dataChannel:{id:8,errorCode:"temporary"},sessionDescription:{type:"offer",sdp:"bad"}};
assert.equal((await realtimeRequest("subscribe",{prepareOnly:true,transport:true})).status,502);
transportFailure=null;
assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM realtime_tracks WHERE role='viewer'").get().n,0);

const preparedResponse = await realtimeRequest("subscribe", {prepareOnly: true});
assert.equal(preparedResponse.status, 200);
assert.match(preparedResponse.headers.get("server-timing"), /sfu_session_create;dur=/);
const prepared = await preparedResponse.json();
const beforePreparedSubscribe = sfuSessionCounter;
assert.equal((await realtimeRequest("subscribe", {preparedSessionId: "foreign-session"})).status, 403);
const subscribeRealtimeResponse = await realtimeRequest("subscribe", {preparedSessionId: prepared.preparedSessionId});
assert.equal(sfuSessionCounter, beforePreparedSubscribe, "Prepared subscriber is reused without another session allocation");
assert.equal(subscribeRealtimeResponse.status, 200);
const subscription = await subscribeRealtimeResponse.json();
assert.equal(subscription.sessionDescription.type, "offer");

const answerRealtimeResponse = await request(`/api/admin/devices/${enrollment.agentId}/realtime/answer`, {
  admin: true,
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ viewerId: currentViewerId, subscriberSessionId: subscription.subscriberSessionId, sessionDescription: { type: "answer", sdp: "test-subscriber-answer" } }),
});
assert.equal(answerRealtimeResponse.status, 200);

// Rejected answers must carry actionable, bounded metadata without echoing SDP,
// provider descriptions or identifiers. Failed requests need server timing too.
const answerBody = { subscriberSessionId: subscription.subscriberSessionId, sessionDescription: { type: "answer", sdp: "test-subscriber-answer" } };
for (const fixture of [
  { status: 400, code: "invalid_session_description", retryable: false },
  { status: 503, code: "retryable_transient_error", retryable: true },
  { status: 410, code: "session_error", retryable: true },
  { status: 403, code: "http_error", retryable: false },
]) {
  answerFailure = { status: fixture.status, body: { errorCode: fixture.code, errorDescription: "secret-provider-description ice-pwd:do-not-export" } };
  const response = await realtimeRequest("answer", answerBody);
  assert.equal(response.status, 502);
  assert.match(response.headers.get("server-timing"), /sfu_answer;dur=/);
  const problem = await response.json();
  assert.deepEqual(problem.sfu, { operation: "renegotiate", status: fixture.status, code: fixture.code, retryable: fixture.retryable });
  assert.doesNotMatch(JSON.stringify(problem), /secret-provider|ice-pwd|retry automatically/);
}
answerFailure = { status: 400, body: { errorCode: "secret-unknown-code", errorDescription: "secret-description" } };
const unknownProblem = await (await realtimeRequest("answer", answerBody)).json();
assert.equal(unknownProblem.sfu.code, "http_error");
assert.doesNotMatch(JSON.stringify(unknownProblem), /secret-/);
answerFailure = { status: 200, body: { tracks: [{ errorCode: "invalid_session_description", errorDescription: "secret-track-description" }] } };
assert.equal((await (await realtimeRequest("answer", answerBody)).json()).sfu.code, "invalid_session_description");
answerFailure = { network: true };
const networkProblem = await (await realtimeRequest("answer", answerBody)).json();
assert.equal(networkProblem.sfu.code, "network_error");
assert.equal(networkProblem.sfu.retryable, true);
assert.doesNotMatch(JSON.stringify(networkProblem), /secret-network/);
answerFailure = null;
const beforeOversizedAnswer = sfuCalls;
assert.equal((await realtimeRequest("answer", { ...answerBody, sessionDescription: { type: "answer", sdp: "x".repeat(60001) } })).status, 413);
assert.equal((await realtimeRequest("answer", { ...answerBody, sessionDescription: { type: "answer", sdp: { invalid: true } } })).status, 400);
assert.equal(sfuCalls, beforeOversizedAnswer, "Invalid/oversized SDP must be rejected before reaching Cloudflare, never truncated");

const beforeForeignAnswer = sfuCalls;
assert.equal((await realtimeRequest("answer", { subscriberSessionId: "unknown-session", sessionDescription: { type: "answer", sdp: "sdp" } })).status, 403);
assert.equal(sfuCalls, beforeForeignAnswer, "Unknown sessions must never reach Cloudflare");
const track = sqlite.prepare("SELECT * FROM realtime_tracks WHERE session_id = ?").get(subscription.subscriberSessionId);
sqlite.prepare("UPDATE realtime_tracks SET owner_user_id = 'other-owner' WHERE session_id = ?").run(track.session_id);
assert.equal((await realtimeRequest("answer", { subscriberSessionId: track.session_id, sessionDescription: { type: "answer", sdp: "sdp" } })).status, 403);
sqlite.prepare("UPDATE realtime_tracks SET owner_user_id = ? WHERE session_id = ?").run(track.owner_user_id, track.session_id);
assert.equal((await realtimeRequest("keepalive", { generation: realtimeStartBody.generation })).status, 200);
const attachedTab = await (await realtimeRequest("start", { viewerId: "test-second-tab", fps: 60 })).json();
assert.equal(attachedTab.generation, realtimeStartBody.generation, "Another tab must not interrupt a working publisher");
const secondTabStop = await (await realtimeRequest("stop", { viewerId: attachedTab.viewerId, generation: attachedTab.generation })).json();
assert.equal(secondTabStop.streamStopped, false);
assert.equal(secondTabStop.safetyReleased, false, "Closing one same-owner tab cannot release the surviving controller's controls");
assert.equal((await (await request(realtimeBase + "state", { admin: true })).json()).publisherReady, true);
const adaptive = await realtimeRequest("keepalive", { generation: realtimeStartBody.generation, fps: 30, maxWidth: 1600 });
assert.equal(adaptive.status, 200);
const adaptedState = await adaptive.json();
assert.equal(adaptedState.generation, realtimeStartBody.generation);
assert.equal(adaptedState.publisherSessionId, publisher.sessionId);
assert.equal(adaptedState.targetFps, 30, "Quality adapts without recreating the publisher");
assert.equal(adaptedState.maxWidth, 1600);

// A genuinely view-only principal may attach and close their own viewer, but
// cannot stop or modify the shared publication owned by a controller.
const readOnlyTechResponse = await request("/api/admin/security/technicians", { admin: true, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Lifecycle observer", email: "observer@example.test", role: "viewer" }) });
const readOnlyTech = await readOnlyTechResponse.json();
assert.equal((await request("/api/admin/security/permissions", { admin: true, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ technicianId: readOnlyTech.technicianId, deviceIds: [enrollment.agentId], canControl: false }) })).status, 200);
const observerIdentity = { "oai-authenticated-user-id": "observer-1", "oai-authenticated-user-email": "observer@example.test" };
const observerAuth = await request("/api/security/session", { method: "POST", headers: { ...observerIdentity, "content-type": "application/json" }, body: "{}" });
const observerCookie = observerAuth.headers.get("set-cookie").split(";")[0];
const observerRequest = (action, body = {}) => request(realtimeBase + action, { method: "POST", headers: { ...observerIdentity, cookie: observerCookie, "content-type": "application/json" }, body: JSON.stringify(body) });
const observerBootstrap = await request(bootstrapPath, { headers: { ...observerIdentity, cookie: observerCookie } });
assert.equal(observerBootstrap.status, 200);
assert.equal((await observerBootstrap.json()).current.role, "viewer");
const bootPermission = sqlite.prepare("SELECT * FROM device_permissions WHERE device_id = ? AND technician_id = ?").get(enrollment.agentId, readOnlyTech.technicianId);
sqlite.prepare("UPDATE device_permissions SET can_view = 0 WHERE device_id = ? AND technician_id = ?").run(enrollment.agentId, readOnlyTech.technicianId);
assert.equal((await request(bootstrapPath, {headers:{...observerIdentity,cookie:observerCookie}})).status, 403);
sqlite.prepare("UPDATE device_permissions SET can_view = ? WHERE device_id = ? AND technician_id = ?").run(bootPermission.can_view, enrollment.agentId, readOnlyTech.technicianId);
const observedStart = await observerRequest("start", { viewerId: "observer-viewer" });
assert.equal(observedStart.status, 202);
const observed = await observedStart.json();
assert.equal(observed.control.mode, "view-only");
assert.equal(observed.generation, realtimeStartBody.generation);
assert.equal((await observerRequest("keepalive", { viewerId: observed.viewerId, generation: observed.generation, fps: 30, maxWidth: 1280 })).status, 403);
assert.equal((await observerRequest("stop", { viewerId: currentViewerId, generation: observed.generation })).status, 200);
assert.ok(sqlite.prepare("SELECT * FROM realtime_viewer_leases WHERE id = ?").get(currentViewerId), "A foreign viewer ID cannot close the controller's viewer");
sqlite.exec("SAVEPOINT cold_view_test");
sqlite.prepare("DELETE FROM realtime_viewer_leases WHERE device_id = ?").run(enrollment.agentId);
sqlite.prepare("DELETE FROM device_control_leases WHERE device_id = ?").run(enrollment.agentId);
sqlite.prepare("UPDATE realtime_streams SET desired_active = 0, publisher_session_id = NULL, publisher_connected_at = NULL WHERE device_id = ?").run(enrollment.agentId);
const coldObserver = await observerRequest("start", {viewerId:"cold-observer"});
assert.equal(coldObserver.status,202,"A permitted observer can start a cold live view");
assert.equal((await coldObserver.json()).control.isController,false);
assert.equal(sqlite.prepare("SELECT * FROM device_control_leases WHERE device_id = ?").get(enrollment.agentId),undefined,"Cold viewing never acquires a control lease");
sqlite.exec("ROLLBACK TO cold_view_test; RELEASE cold_view_test");
await realtimeRequest("start", {viewerId:"expiry-view",viewOnly:true});
const expiring = await (await realtimeRequest("subscribe", {viewerId:"expiry-view",prepareOnly:true})).json();
expiredSubscribe=true;
const replacement = await realtimeRequest("subscribe", {viewerId:"expiry-view",preparedSessionId:expiring.preparedSessionId});
assert.equal(replacement.status,200,"A confirmed expired prepared SFU session is replaced");
assert.notEqual((await replacement.json()).subscriberSessionId,expiring.preparedSessionId);
await realtimeRequest("stop", {viewerId:"expiry-view",generation:observed.generation});
const explicitView = await realtimeRequest("start", {viewerId: "explicit-view", viewOnly: true});
assert.equal(explicitView.status, 202);
assert.equal((await explicitView.json()).control.isController, false);
assert.equal((await realtimeRequest("start", {viewerId: "explicit-view", viewOnly: true, restartPublisher: true})).status, 403);
assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/commands`, {admin: true, method: "POST", headers: {"content-type":"application/json", "x-relaydesk-view-only":"1"}, body: JSON.stringify({type:"input",payload:{action:"key",key:"Enter"}})})).status, 403);
await realtimeRequest("stop", {viewerId: "explicit-view", generation: observed.generation});
const previewUrl = `/api/admin/devices/${enrollment.agentId}/preview`;
assert.equal((await request(previewUrl, {method:"POST"})).status, 401);
const previewResponse = await request(previewUrl,{admin:true,method:"POST"});
assert.equal(previewResponse.status, 202);
const preview = await previewResponse.json();
assert.equal(sqlite.prepare("SELECT type FROM commands WHERE id = ?").get(preview.commandId).type, "screenshot-request");
assert.equal((await (await request(previewUrl,{admin:true,method:"POST"})).json()).commandId, preview.commandId, "Repeated refresh coalesces pending screenshots");
sqlite.prepare("UPDATE realtime_streams SET local_paused = 1 WHERE device_id = ?").run(enrollment.agentId);
assert.equal((await request(previewUrl,{admin:true,method:"POST"})).status,409);
sqlite.prepare("UPDATE realtime_streams SET local_paused = 0 WHERE device_id = ?").run(enrollment.agentId);
const observerStop = await (await observerRequest("stop", { viewerId: observed.viewerId, generation: observed.generation })).json();
assert.equal(observerStop.streamStopped, false);
assert.equal((await observerRequest("stop", { generation: observed.generation })).status, 409);
assert.equal((await (await request(realtimeBase + "state", { admin: true })).json()).publisherReady, true);

rejectCleanup = true;
const stopRealtimeResponse = await realtimeRequest("stop", { generation: realtimeStartBody.generation });
assert.equal(stopRealtimeResponse.status, 200);
assert.equal((await stopRealtimeResponse.json()).safetyReleased, true);
const viewerStopReleases = sqlite.prepare("SELECT type, payload_json FROM commands WHERE device_id = ? AND type IN ('privacy-screen','local-input') AND status = 'pending' ORDER BY type").all(enrollment.agentId);
assert.deepEqual(viewerStopReleases.map((row) => row.type), ["local-input", "privacy-screen"]);
assert.ok(viewerStopReleases.every((row) => JSON.parse(row.payload_json).enabled === false), "Closing a viewer always queues both safety controls Off");
assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM realtime_tracks WHERE close_pending = 1").get().n, 2, "Failed cleanup remains retryable");
const deferredCleanup = [];
const nonblockingState = await worker.fetch(new Request(`https://example.test/api/agent/realtime/state?agentId=${enrollment.agentId}`, { headers: agentHeaders }), env, {
  waitUntil(promise) { deferredCleanup.push(promise); },
});
assert.equal(nonblockingState.status, 200);
assert.equal(deferredCleanup.length, 1, "Agent state defers stale SFU cleanup instead of blocking the handshake");
await Promise.allSettled(deferredCleanup);
rejectCleanup = false;
const callsBeforeBackoff = sfuCalls;
await request(`/api/agent/realtime/state?agentId=${enrollment.agentId}`, { headers: agentHeaders });
assert.equal(sfuCalls, callsBeforeBackoff, "Failed cleanup must wait for its retry deadline, not hammer SFU on every state poll");
sqlite.prepare("UPDATE realtime_tracks SET updated_at = 0 WHERE close_pending = 1").run();
await request(`/api/agent/realtime/state?agentId=${enrollment.agentId}`, { headers: agentHeaders });
assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM realtime_tracks").get().n, 0);
for (const mode of ["absent", "expired"]) {
  sqlite.prepare("INSERT INTO realtime_tracks (session_id, device_id, owner_user_id, generation, role, mid, close_pending, updated_at) VALUES (?, ?, ?, ?, 'viewer', '0', 1, 0)").run(`retired-${mode}`, enrollment.agentId, "owner-1", realtimeStartBody.generation);
  absentCleanup = mode === "absent"; expiredCleanup = mode === "expired";
  await request(`/api/agent/realtime/state?agentId=${enrollment.agentId}`, { headers: agentHeaders });
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM realtime_tracks WHERE session_id = ?").get(`retired-${mode}`).n, 0, "Explicitly absent/expired SFU resources finish cleanup instead of being retried forever");
}
absentCleanup = false; expiredCleanup = false;
assert.equal((await realtimeRequest("answer", { subscriberSessionId: subscription.subscriberSessionId, sessionDescription: { type: "answer", sdp: "sdp" } })).status, 409);

const pausedResponse = await request(`/api/agent/realtime/state?agentId=${enrollment.agentId}`, { method: "POST", headers: agentHeaders, body: JSON.stringify({ paused: true }) });
assert.equal((await pausedResponse.json()).desiredActive, false);
assert.equal((await realtimeRequest("start", { fps: 60 })).status, 409);
await request(`/api/agent/realtime/state?agentId=${enrollment.agentId}`, { method: "POST", headers: agentHeaders, body: JSON.stringify({ paused: false }) });
const restarted = await (await realtimeRequest("start", { fps: 60 })).json();
currentViewerId = restarted.viewerId;
const peerBeforeRepair = await (await realtimeRequest("start", { viewerId: "repair-observer" })).json();
const repaired = await (await realtimeRequest("start", { restartPublisher: true })).json();
assert.notEqual(repaired.generation, restarted.generation, "An explicit publisher repair creates a new generation");
assert.equal(sqlite.prepare("SELECT generation FROM realtime_viewer_leases WHERE id = ?").get(peerBeforeRepair.viewerId).generation, repaired.generation, "Other viewers follow a repair without losing their viewer leases");
await realtimeRequest("stop", { viewerId: peerBeforeRepair.viewerId, generation: repaired.generation });
restarted.generation = repaired.generation;
assert.equal((await realtimeRequest("stop", { generation: realtimeStartBody.generation })).status, 200);
assert.equal((await (await request(realtimeBase + "state", { admin: true })).json()).desiredActive, true, "A stale viewer cannot stop a newer generation");
assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM device_control_leases WHERE device_id = ?").get(enrollment.agentId).n, 1, "A stale Stop must not delete the new generation's control lease");
assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM commands WHERE device_id = ? AND type IN ('privacy-screen','local-input') AND status = 'pending'").get(enrollment.agentId).n, 2, "A stale viewer cannot release controls belonging to the newer generation");
sqlite.prepare("UPDATE realtime_streams SET lease_until = 1 WHERE device_id = ?").run(enrollment.agentId);
assert.equal((await realtimeRequest("keepalive", { generation: restarted.generation })).status, 409);
assert.equal((await (await request(`/api/agent/realtime/state?agentId=${enrollment.agentId}`, { headers: agentHeaders })).json()).desiredActive, false);
const leaseSafety = sqlite.prepare("SELECT type, payload_json FROM commands WHERE device_id = ? AND type IN ('privacy-screen','local-input') AND status = 'pending' ORDER BY type").all(enrollment.agentId);
assert.deepEqual(leaseSafety.map((row) => row.type), ["local-input", "privacy-screen"], "Viewer lease expiry reasserts both safety controls Off");
// Warm standby is restricted to agents that implement the idle-muting protocol.
const oldAgentVersion = sqlite.prepare("SELECT agent_version FROM devices WHERE id = ?").get(enrollment.agentId).agent_version;
sqlite.prepare("UPDATE devices SET agent_version = '2.6.9' WHERE id = ?").run(enrollment.agentId);
await request(`/api/agent/realtime/state?agentId=${enrollment.agentId}`, { headers: agentHeaders });
const warmStarted = await (await realtimeRequest("start", { viewerId: "warm-viewer" })).json();
assert.ok(warmStarted.viewerId);
sqlite.prepare("UPDATE realtime_streams SET publisher_session_id = 'warm-publisher', publisher_mid = '0', publisher_connected_at = ?, last_error = NULL WHERE device_id = ?").run(Date.now(), enrollment.agentId);
const warmClosed = await (await realtimeRequest("stop", { viewerId: warmStarted.viewerId, generation: warmStarted.generation })).json();
assert.equal(warmClosed.warmStandby, true);
assert.equal(warmClosed.streamStopped, false);
assert.equal(warmClosed.safetyReleased, true, "Standby must still release both safety controls");
assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM device_control_leases WHERE device_id = ?").get(enrollment.agentId).n, 0);
const warmState = await (await request(`/api/agent/realtime/state?agentId=${enrollment.agentId}`, { headers: agentHeaders })).json();
assert.equal(warmState.idle, true, "Agent must mute desktop video when no viewer is present");
assert.equal(warmState.desiredActive, true);
assert.ok(warmState.leaseUntil > Date.now() && warmState.leaseUntil <= Date.now() + 60_000);
assert.equal((await (await request(realtimeBase + "state", { admin: true })).json()).warmStandby, true);
sqlite.prepare("UPDATE realtime_streams SET quality_profile = 'standby' WHERE device_id = ?").run(enrollment.agentId);
assert.equal((await (await request(realtimeBase + "state", { admin: true })).json()).publisherReady, false, "Black standby frames cannot count as a ready screen");
const callsBeforeWarmResume = sfuCalls;
const warmAttached = await (await realtimeRequest("start", { viewerId: "warm-reopened" })).json();
assert.equal(warmAttached.warmResume, true);
assert.equal(warmAttached.generation, warmStarted.generation);
assert.equal(sfuCalls, callsBeforeWarmResume, "Warm attach does not recreate an SFU publisher");
const resumedState = await (await request(`/api/agent/realtime/state?agentId=${enrollment.agentId}`, { headers: agentHeaders })).json();
assert.equal(resumedState.idle, false, "Authorized viewer restores desktop video");
assert.equal(resumedState.generation, warmStarted.generation);
assert.equal((await realtimeRequest("subscribe", { viewerId: warmAttached.viewerId })).status, 409, "Subscribe waits until the agent confirms desktop video resumed");
const previousSignalHub = env.SIGNAL_HUB;
const resumeSignals = [];
env.SIGNAL_HUB = { idFromName: id => id, get: () => ({ fetch: async (_url, options) => { resumeSignals.push(JSON.parse(options.body)); return new Response('{}', {status:200}); } }) };
assert.equal((await request(`/api/agent/realtime/status?agentId=${enrollment.agentId}`, {method:"POST",headers:agentHeaders,body:JSON.stringify({generation:warmStarted.generation,sessionId:"warm-publisher",connected:true,telemetry:{qualityProfile:"high"}})})).status, 200);
assert.ok(resumeSignals.some(message => message.type === "publisher.changed" && message.ready === true), "Resuming a muted track notifies waiting viewers even though transport stayed connected");
env.SIGNAL_HUB = previousSignalHub;

assert.equal((await (await request(realtimeBase + "state", { admin: true })).json()).publisherReady, true);
await realtimeRequest("stop", { viewerId: warmAttached.viewerId, generation: warmAttached.generation });
sqlite.prepare("UPDATE realtime_streams SET lease_until = 1 WHERE device_id = ?").run(enrollment.agentId);
assert.equal((await (await request(`/api/agent/realtime/state?agentId=${enrollment.agentId}`, {headers:agentHeaders})).json()).desiredActive, false, "Idle lease expiry closes the retained publisher");
// Local pause overrides warm readiness immediately.
const warmPaused = await (await request(`/api/agent/realtime/state?agentId=${enrollment.agentId}`, { method: "POST", headers: agentHeaders, body: JSON.stringify({ paused: true }) })).json();
assert.equal(warmPaused.desiredActive, false);
assert.equal(warmPaused.idle, false);
await request(`/api/agent/realtime/state?agentId=${enrollment.agentId}`, { method: "POST", headers: agentHeaders, body: JSON.stringify({ paused: false }) });
const disableWarm = await (await realtimeRequest("start", { viewerId: "no-warm-viewer" })).json();
sqlite.prepare("UPDATE realtime_streams SET publisher_session_id = 'warm-publisher', publisher_connected_at = ?, last_error = NULL WHERE device_id = ?").run(Date.now(), enrollment.agentId);
env.REALTIME_WARM_IDLE_SECONDS = "0";
const disabledWarmStop = await (await realtimeRequest("stop", { viewerId: disableWarm.viewerId, generation: disableWarm.generation })).json();
assert.equal(disabledWarmStop.warmStandby, false);
assert.equal(disabledWarmStop.streamStopped, true);
delete env.REALTIME_WARM_IDLE_SECONDS;
sqlite.prepare("UPDATE devices SET agent_version = ? WHERE id = ?").run(oldAgentVersion, enrollment.agentId);
// Clear the internally queued compatibility-stop commands before the existing command tests.
sqlite.prepare("DELETE FROM commands WHERE device_id = ?").run(enrollment.agentId);
sqlite.prepare("UPDATE security_sessions SET reauth_until = 0 WHERE user_id = 'owner-1'").run();
sqlite.prepare("UPDATE devices SET last_seen_at = 0 WHERE id = ?").run(enrollment.agentId);
const offlineSafetyRelease = await request(`/api/admin/devices/${enrollment.agentId}/commands`, {
  admin: true,
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ type: "local-input", payload: { enabled: false } }),
});
assert.equal(offlineSafetyRelease.status, 202, "Turning a safety control Off never requires re-authentication or an online device");
assert.equal(JSON.parse(sqlite.prepare("SELECT payload_json FROM commands WHERE device_id = ? AND type = 'local-input' AND status = 'pending'").get(enrollment.agentId).payload_json).enabled, false);
sqlite.prepare("DELETE FROM commands WHERE device_id = ?").run(enrollment.agentId);
sqlite.prepare("UPDATE security_sessions SET reauth_until = ? WHERE user_id = 'owner-1'").run(Date.now() + 300_000);
sqlite.prepare("UPDATE devices SET last_seen_at = ? WHERE id = ?").run(Date.now(), enrollment.agentId);
globalThis.fetch = originalFetch;

const overviewResponse = await request("/api/admin/overview", { admin: true });
assert.equal(overviewResponse.status, 200);
const overview = await overviewResponse.json();
assert.equal(overview.devices.length, 1);
assert.equal(overview.devices[0].online, true);
assert.equal(overview.devices[0].monitors[0].width, 1920);

const commandResponse = await request(`/api/admin/devices/${enrollment.agentId}/commands`, {
  admin: true,
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ type: "stream-config", payload: { active: true, monitorId: "display-0", maxWidth: 1280, quality: 70, fps: 8 } }),
});
assert.equal(commandResponse.status, 202);
const queued = await commandResponse.json();

const commandsResponse = await request(`/api/agent/commands?agentId=${enrollment.agentId}`, {
  headers: { authorization: `Bearer ${enrollment.config.secret}` },
});
assert.equal(commandsResponse.status, 200);
const commands = await commandsResponse.json();
assert.equal(commands.commands.length, 1);
assert.equal(commands.commands[0].type, "stream-config");
assert.equal(commands.commands[0].payload.fps, 8);

const resultResponse = await request(`/api/agent/results?agentId=${enrollment.agentId}`, {
  method: "POST",
  headers: { authorization: `Bearer ${enrollment.config.secret}`, "content-type": "application/json" },
  body: JSON.stringify({ commandId: queued.commandId, status: "completed", message: "Screen viewing started." }),
});
assert.equal(resultResponse.status, 200);

assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/control/acquire`, { admin: true, method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status, 200);
for (const payload of [
  { action: "move", x: 0.1, y: 0.2, button: "left" },
  { action: "move", x: 0.8, y: 0.9, button: "left" },
  { action: "wheel", deltaX: 0, deltaY: 25 },
  { action: "wheel", deltaX: 0, deltaY: 80 },
]) {
  const response = await request(`/api/admin/devices/${enrollment.agentId}/commands`, {
    admin: true,
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type: "input", payload }),
  });
  assert.equal(response.status, 202);
}
const continuousInput = sqlite.prepare("SELECT payload_json FROM commands WHERE device_id = ? AND type = 'input' AND status = 'pending' ORDER BY created_at").all(enrollment.agentId).map((row) => JSON.parse(row.payload_json));
assert.equal(continuousInput.length, 2, "Only the newest pending pointer move and wheel command are retained");
assert.equal(continuousInput.find((payload) => payload.action === "move")?.y, 0.9);
assert.equal(continuousInput.find((payload) => payload.action === "wheel")?.deltaY, 80);
sqlite.prepare("DELETE FROM commands WHERE device_id = ? AND type = 'input'").run(enrollment.agentId);

const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
const frameResponse = await request(`/api/agent/frame?agentId=${enrollment.agentId}&monitorId=display-0`, {
  method: "POST",
  headers: { authorization: `Bearer ${enrollment.config.secret}`, "content-type": "image/jpeg" },
  body: fakeJpeg,
});
assert.equal(frameResponse.status, 204);

const adminFrame = await request(`/api/admin/devices/${enrollment.agentId}/frame`, { admin: true });
assert.equal(adminFrame.status, 200);
const frameEtag = adminFrame.headers.get("etag");
assert.ok(frameEtag);
assert.deepEqual(new Uint8Array(await adminFrame.arrayBuffer()), fakeJpeg);

const unchangedFrame = await request(`/api/admin/devices/${enrollment.agentId}/frame`, {
  admin: true,
  headers: { "if-none-match": frameEtag },
});
assert.equal(unchangedFrame.status, 304);

const sessionResponse = await request("/api/admin/sessions", { admin: true, method: "POST" });
assert.equal(sessionResponse.status, 201);
const session = await sessionResponse.json();
assert.match(session.code, /^\d{6}$/);

const adminReadyResponse = await request("/api/signal/send", {
  admin: true,
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ sessionId: session.sessionId, role: "admin", token: session.token, message: { type: "peer-ready" } }),
});
assert.equal(adminReadyResponse.status, 202);

const joinResponse = await request("/api/join", {
  method: "POST",
  headers: { "content-type": "application/json", "cf-connecting-ip": "192.0.2.20" },
  body: JSON.stringify({ code: session.code, name: "Customer", consent: { screenShare: true, chat: true } }),
});
assert.equal(joinResponse.status, 200);
const joined = await joinResponse.json();
assert.equal(joined.sessionId, session.sessionId);

const customerPollResponse = await request("/api/signal/poll", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ sessionId: session.sessionId, role: "customer", token: joined.token, after: 0 }),
});
assert.equal(customerPollResponse.status, 200);
const customerSignals = await customerPollResponse.json();
assert.equal(customerSignals.messages.length, 1);
assert.equal(customerSignals.messages[0].senderRole, "admin");
assert.equal(customerSignals.messages[0].message.type, "peer-ready");

const customerOfferResponse = await request("/api/signal/send", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ sessionId: session.sessionId, role: "customer", token: joined.token, message: { type: "offer", description: { type: "offer", sdp: "test-sdp" } } }),
});
assert.equal(customerOfferResponse.status, 202);

const adminPollResponse = await request("/api/signal/poll", {
  admin: true,
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ sessionId: session.sessionId, role: "admin", token: session.token, after: 0 }),
});
assert.equal(adminPollResponse.status, 200);
const adminSignals = await adminPollResponse.json();
assert.equal(adminSignals.messages.length, 1);
assert.equal(adminSignals.messages[0].senderRole, "customer");
assert.equal(adminSignals.messages[0].message.type, "offer");

const installPageResponse = await request("/install");
assert.equal(installPageResponse.status, 200);
assert.match(await installPageResponse.text(), /persistent unattended support/i);

const inviteResponse = await request("/api/admin/install-invites", {
  admin: true,
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ name: "One-file workstation" }),
});
assert.equal(inviteResponse.status, 201);
const invite = await inviteResponse.json();
assert.match(invite.code, /^[A-HJ-NP-Z2-9]{8}$/);
assert.equal(invite.deviceName, "One-file workstation");
assert.equal(invite.customerUrl, `https://example.test/install?code=${invite.code}`);

const storedInvite = sqlite.prepare("SELECT code_hash FROM install_invites WHERE device_name = ?").get("One-file workstation");
assert.ok(storedInvite);
assert.notEqual(storedInvite.code_hash, invite.code);
assert.match(storedInvite.code_hash, /^[a-f0-9]{64}$/);

const missingConsentResponse = await request("/api/install/redeem", {
  method: "POST",
  headers: { "content-type": "application/json", "cf-connecting-ip": "192.0.2.30" },
  body: JSON.stringify({ code: invite.code, consent: { persistentAccess: false } }),
});
assert.equal(missingConsentResponse.status, 400);
assert.match((await missingConsentResponse.json()).error, /consent/i);

const installerResponse = await request("/api/install/redeem", {
  method: "POST",
  headers: { "content-type": "application/json", "cf-connecting-ip": "192.0.2.30" },
  body: JSON.stringify({ code: invite.code.toLowerCase(), consent: { persistentAccess: true } }),
});
assert.equal(installerResponse.status, 200);
assert.equal(installerResponse.headers.get("content-disposition"), 'attachment; filename="RelayDesk-Setup.ps1"');
const oneFileInstaller = await installerResponse.text();
assert.match(oneFileInstaller, /RelayDesk unattended support setup/);
assert.match(oneFileInstaller, /OpenJS\.NodeJS\.LTS/);
assert.match(oneFileInstaller, /install-relaydesk\.ps1/);
assert.match(oneFileInstaller, /persistent access installation/i);
assert.match(oneFileInstaller, /background support agent with a notification-area icon/i);
assert.match(oneFileInstaller, /one administrator-approved installation authorizes/i);

const reusedInviteResponse = await request("/api/install/redeem", {
  method: "POST",
  headers: { "content-type": "application/json", "cf-connecting-ip": "192.0.2.31" },
  body: JSON.stringify({ code: invite.code, consent: { persistentAccess: true } }),
});
assert.equal(reusedInviteResponse.status, 404);

const nativeInviteResponse = await request("/api/admin/install-invites", {
  admin: true,
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ name: "Native workstation" }),
});
assert.equal(nativeInviteResponse.status, 201);
const nativeInvite = await nativeInviteResponse.json();
const missingNativePackage = await request("/api/install/native/download", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "192.0.2.44" }, body: JSON.stringify({ code: nativeInvite.code }) });
assert.equal(missingNativePackage.status, 503);
assert.equal(sqlite.prepare("SELECT status FROM install_invites WHERE device_name = ?").get("Native workstation").status, "open");
await env.BUCKET.put("native-installers/test-part", new Uint8Array([77, 90, 1, 2]));
await env.BUCKET.put("native-installers/active.json", JSON.stringify({ version: "2.6.0", size: 4, signingProfile: "development", keys: ["native-installers/test-part"] }));
for (let attempt = 0; attempt < 2; attempt++) {
  const setupDownload = await request("/api/install/native/download?code=" + nativeInvite.code, { headers: { "cf-connecting-ip": "192.0.2.45" } });
  assert.equal(setupDownload.status, 200);
  assert.deepEqual(new Uint8Array(await setupDownload.arrayBuffer()), new Uint8Array([77, 90, 1, 2]));
  assert.equal(sqlite.prepare("SELECT status FROM install_invites WHERE device_name = ?").get("Native workstation").status, "open", "Downloading and retrying must not consume enrollment");
}
// Small launcher metadata and progress are enrollment-scoped; invalid tokens cannot write status.
const progressManifest = await request("/api/install/native/bootstrap", {method:"POST",headers:{"content-type":"application/json","cf-connecting-ip":"192.0.2.46"},body:JSON.stringify({code:nativeInvite.code})});
assert.equal(progressManifest.status,200);
const progressDetails = await progressManifest.json();
assert.ok(progressDetails.progressToken);
const reportProgress = token => request("/api/install/native/progress",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({code:nativeInvite.code,token,stage:"verifying"})});
assert.equal((await reportProgress("wrong")).status,403);
assert.equal((await reportProgress(progressDetails.progressToken)).status,200);
assert.equal((await request("/api/admin/install-progress?code="+nativeInvite.code)).status,401);
const progressRead = await request("/api/admin/install-progress?code="+nativeInvite.code,{admin:true});
assert.equal((await progressRead.json()).stage,"verifying");
const nativeRedeemResponse = await request("/api/install/native/redeem", {
  method: "POST",
  headers: { "content-type": "application/json", "cf-connecting-ip": "192.0.2.41" },
  body: JSON.stringify({ code: nativeInvite.code, consent: { persistentAccess: true } }),
});
assert.equal(nativeRedeemResponse.status, 200);
const nativeEnrollment = await nativeRedeemResponse.json();
assert.equal(nativeEnrollment.deviceName, "Native workstation");
assert.match(nativeEnrollment.agentId, /^agent_/);
assert.equal(nativeEnrollment.config.serverUrl, "https://example.test");
assert.ok(nativeEnrollment.config.secret);
// Uninstall has its own administrator-only, typed-confirmation path; acknowledgment is not completion.
const removalPath = "/api/admin/devices/"+nativeEnrollment.agentId+"/uninstall";
const removalOptions = {admin:true,method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({confirmName:"Native workstation"})};
assert.equal((await request(removalPath,removalOptions)).status,409,"Older agents cannot receive uninstall");
sqlite.prepare("UPDATE devices SET diagnostics_json = ? WHERE id = ?").run(JSON.stringify({capabilities:{commands:["agent-uninstall"]}}),nativeEnrollment.agentId);
assert.equal((await request(removalPath,{...removalOptions,admin:false})).status,401);
assert.equal((await request(removalPath,{...removalOptions,body:JSON.stringify({confirmName:"wrong"})})).status,400);
const removal = await (await request(removalPath,removalOptions)).json();
assert.ok(removal.commandId);
const repeatRemoval = await (await request(removalPath,removalOptions)).json();assert.equal(repeatRemoval.commandId,removal.commandId);
const removalCommand=sqlite.prepare("SELECT * FROM commands WHERE id = ?").get(removal.commandId);
assert.equal(removalCommand.status,"pending");
const receipt = token => request("/api/install/native/uninstall-result",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({commandId:removal.commandId,token,success:true,message:"Service removed"})});
assert.equal((await receipt("wrong")).status,403);
assert.equal((await receipt(JSON.parse(removalCommand.payload_json).receiptToken)).status,200);
assert.equal(sqlite.prepare("SELECT status FROM commands WHERE id = ?").get(removal.commandId).status,"completed");
assert.ok(sqlite.prepare("SELECT revoked_at FROM devices WHERE id = ?").get(nativeEnrollment.agentId).revoked_at);
assert.equal((await receipt(JSON.parse(removalCommand.payload_json).receiptToken)).status,200,"Receipt retry is idempotent");
// Restore fixture visibility for independent enrollment-count assertions below.
sqlite.prepare("UPDATE devices SET revoked_at = NULL, status = 'offline' WHERE id = ?").run(nativeEnrollment.agentId);


const usedNativeDownload = await request("/api/install/native/download?code=" + nativeInvite.code, { headers: { "cf-connecting-ip": "192.0.2.46" } });
assert.equal(usedNativeDownload.status, 404, "An enrolled code cannot be reused for a new download");


const expiredInviteResponse = await request("/api/admin/install-invites", {
  admin: true,
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ name: "Expired workstation" }),
});
assert.equal(expiredInviteResponse.status, 201);
const expiredInvite = await expiredInviteResponse.json();
sqlite.prepare("UPDATE install_invites SET expires_at = ? WHERE device_name = ?").run(Date.now() - 1, "Expired workstation");
const expiredRedeemResponse = await request("/api/install/redeem", {
  method: "POST",
  headers: { "content-type": "application/json", "cf-connecting-ip": "192.0.2.32" },
  body: JSON.stringify({ code: expiredInvite.code, consent: { persistentAccess: true } }),
});
assert.equal(expiredRedeemResponse.status, 404);

const overviewAfterInstallResponse = await request("/api/admin/overview", { admin: true });
assert.equal(overviewAfterInstallResponse.status, 200);
const overviewAfterInstall = await overviewAfterInstallResponse.json();
assert.equal(overviewAfterInstall.devices.length, 3);
assert.ok(overviewAfterInstall.devices.some((device) => device.name === "One-file workstation" && !device.online));
assert.ok(overviewAfterInstall.devices.some((device) => device.name === "Native workstation" && !device.online));

const auditResponse = await request("/api/admin/audit", { admin: true });
assert.equal(auditResponse.status, 200);
const audit = await auditResponse.json();
assert.ok(audit.events.length >= 4, JSON.stringify(audit.events));

const auditCsvResponse = await request("/api/admin/audit.csv?q=device", { admin: true });
assert.equal(auditCsvResponse.status, 200);
assert.match(auditCsvResponse.headers.get("content-type") || "", /text\/csv/);
assert.match(await auditCsvResponse.text(), /"Time","Actor","Action"/);
// The full stored-agent-message -> summary -> CSV route must preserve a safe text cell.
sqlite.prepare("INSERT INTO audit_events(id,actor_type,actor_id,action,target_type,target_id,detail_json,created_at,workspace_id) VALUES(?,?,?,?,?,?,?,?,?)").run('csv-formula-fixture','agent',enrollment.agentId,'review.csv','device',enrollment.agentId,JSON.stringify({message:'=1+1'}),Date.now(),'global');
const formulaCsv=await request('/api/admin/audit.csv?q=review.csv',{admin:true});assert.equal(formulaCsv.status,200);assert.ok((await formulaCsv.text()).includes('"\'=1+1"'));
const formulaJson=await (await request('/api/admin/audit?q=review.csv',{admin:true})).json();assert.equal(formulaJson.events[0].detailSummary,'=1+1','Only CSV serialization changes, not stored audit text');
const readiness=await request('/api/admin/release-readiness',{admin:true});assert.equal(readiness.status,200);const readinessBody=await readiness.json();assert.equal(readinessBody.expectedAgentVersion,expectedAgentVersion);assert.equal(typeof readinessBody.productionEligible,'boolean');assert.ok(['publisher-metadata','unverified'].includes(readinessBody.signatureVerification));


const technicianResponse = await request("/api/admin/security/technicians", { admin: true, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Read Only", email: "viewer@example.test", role: "viewer" }) });
assert.equal(technicianResponse.status, 200);
const technicianId = (await technicianResponse.json()).technicianId;
const groupResponse = await request("/api/admin/security/groups", { admin: true, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Support office", deviceIds: [enrollment.agentId] }) });
assert.equal(groupResponse.status, 200);
const officeGroupId = (await groupResponse.json()).groupId;
assert.equal((await request("/api/admin/security/permissions", { admin: true, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ technicianId, deviceIds: [enrollment.agentId], groupIds: [], canControl: false }) })).status, 200);
const viewerIdentity = { "oai-authenticated-user-id": "viewer-1", "oai-authenticated-user-email": "viewer@example.test" };
const viewerSessionResponse = await request("/api/security/session", { method: "POST", headers: { ...viewerIdentity, "content-type": "application/json" }, body: "{}" });
assert.equal(viewerSessionResponse.status, 200);
const viewerCookie = (viewerSessionResponse.headers.get("set-cookie") || "").split(";")[0];
const viewerHeaders = { ...viewerIdentity, cookie: viewerCookie };
assert.equal((await postEvent({ ...connectionReport, viewerId: "foreign-incident-001" }, nativeEnrollment.agentId)).status, 200);
assert.equal((await postEvent({ ...connectionReport, code: "connecting" }, enrollment.agentId, viewerHeaders)).status, 200);
assert.equal((await postEvent(connectionReport, nativeEnrollment.agentId, viewerHeaders)).status, 403);
assert.equal((await request(`/api/admin/connection-events?deviceId=${nativeEnrollment.agentId}`, { headers: viewerHeaders })).status, 403);
const scopedEvents = await (await request("/api/admin/connection-events", { headers: viewerHeaders })).json();
assert.ok(scopedEvents.events.length && scopedEvents.events.every((event) => event.deviceId === enrollment.agentId));
sqlite.prepare("UPDATE connection_events SET created_at = ? WHERE viewer_id = 'foreign-incident-001'").run(Date.now() - 8 * 86400000);
assert.equal((await postEvent({ ...connectionReport, code: "recovery_started", detail: { attempt: 1 } })).status, 200);
assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM connection_events WHERE viewer_id = 'foreign-incident-001'").get().count, 0, "Old timeline events should be pruned");
const viewerOverviewResponse = await request("/api/admin/overview", { headers: { ...viewerIdentity, cookie: viewerCookie } });
assert.equal(viewerOverviewResponse.status, 200);
const viewerOverview = await viewerOverviewResponse.json();
assert.deepEqual(viewerOverview.devices.map((device) => device.id), [enrollment.agentId]);
assert.deepEqual(viewerOverview.devices[0].groups, [{ id: officeGroupId, name: "Support office" }]);
const viewerControlResponse = await request(`/api/admin/devices/${enrollment.agentId}/commands`, { method: "POST", headers: { ...viewerIdentity, cookie: viewerCookie, "content-type": "application/json" }, body: JSON.stringify({ type: "input", payload: { action: "key", key: "ENTER" } }) });
assert.equal(viewerControlResponse.status, 403);

// Recording uploads survive a network failure, retain their identity on retry,
// and never expose content outside the administrator download policy.
const saveRecordingPolicy = (allowDownload) => request("/api/admin/recording-policy", { admin: true, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: true, retentionDays: 7, requireReason: true, maxDurationMinutes: 30, allowDownload }) });
assert.equal((await saveRecordingPolicy(false)).status, 200);
const recordStart = await request("/api/admin/recordings", { admin: true, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ deviceId: enrollment.agentId, reason: "Playback and retry test" }) });
assert.equal(recordStart.status, 201);
const recordId = (await recordStart.json()).recordingId;
const recordPath = `/api/admin/recordings/${recordId}`;
const uploadState = (status, errorCode) => request(recordPath + "/state", { admin: true, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ status, errorCode }) });
assert.equal((await uploadState("failed", "network")).status, 200);
const failedRecord = (await (await request("/api/admin/recordings", { admin: true })).json()).recordings.find((row) => row.id === recordId);
assert.equal(failedRecord.status, "failed");
assert.match(failedRecord.errorMessage, /Retry from the original viewer/);
assert.equal((await uploadState("completed")).status, 400, "Browser cannot declare a recording saved");
assert.equal((await request(recordPath + "/state", { method: "POST", headers: { ...viewerHeaders, "content-type": "application/json" }, body: '{"status":"failed"}' })).status, 403);
assert.equal((await uploadState("uploading")).status, 200);
const recordingBytes = Buffer.from("test-recording-storage");
const uploadRecord = () => request(recordPath + "/content", { admin: true, method: "PUT", headers: { "content-type": "video/mp4", "content-length": String(recordingBytes.length) }, body: recordingBytes });
assert.equal((await uploadRecord()).status, 200);
assert.equal((await uploadRecord()).status, 200, "A retried successful upload is idempotent");
assert.equal((await uploadState("failed", "network")).status, 200);
const savedRecord = (await (await request("/api/admin/recordings", { admin: true })).json()).recordings.find((row) => row.id === recordId);
assert.equal(savedRecord.status, "completed", "Late failure cannot overwrite Saved");
assert.equal(savedRecord.errorMessage, null);
assert.equal(savedRecord.sizeBytes, recordingBytes.length);
assert.equal((await request(recordPath + "/content?playback=1", { admin: true })).status, 403);
assert.equal((await saveRecordingPolicy(true)).status, 200);
assert.equal((await request(recordPath + "/content?playback=1", { headers: viewerHeaders })).status, 403);
const playback = await request(recordPath + "/content?playback=1", { admin: true });
assert.equal(playback.status, 200);
assert.match(playback.headers.get("content-disposition"), /^inline.*\.mp4/);
assert.deepEqual(Buffer.from(await playback.arrayBuffer()), recordingBytes);
const rangedPlayback = await request(recordPath + "/content?playback=1", { admin: true, headers: { range: "bytes=2-6" } });
assert.equal(rangedPlayback.status, 206);
assert.equal(rangedPlayback.headers.get("content-range"), `bytes 2-6/${recordingBytes.length}`);
assert.deepEqual(Buffer.from(await rangedPlayback.arrayBuffer()), recordingBytes.subarray(2, 7));
assert.equal((await request(recordPath + "/content", { admin: true, headers: { range: "bytes=9000-9001" } })).status, 416);
const invalidRecordStart = await request("/api/admin/recordings", { method: "POST", headers: { ...viewerHeaders, "content-type": "application/json" }, body: JSON.stringify({ deviceId: enrollment.agentId, reason: "Not allowed" }) });
assert.equal(invalidRecordStart.status, 403);

assert.equal((await request(`/api/agent/heartbeat?agentId=${enrollment.agentId}`, { method: "POST", headers: { authorization: `Bearer ${enrollment.config.secret}`, "content-type": "application/json" }, body: JSON.stringify({ hostname: "TEST-PC", platform: "Windows test", agentVersion: "1.7.3", monitors: [{ id: "display-0", name: "Primary", primary: true, width: 1920, height: 1080 }, { id: "all", name: "All displays", primary: false, combined: true, width: 3200, height: 1080 }], inventory: { cpu: "Test CPU", cpuCores: 8, memoryTotalBytes: 17179869184, memoryFreeBytes: 8589934592, os: "Windows 11 Pro", osVersion: "10.0.26100", architecture: "x64", uptimeSeconds: 3600, disks: [{ name: "C:", sizeBytes: 500000000000, freeBytes: 250000000000 }], network: [{ name: "Ethernet", address: "192.0.2.10" }], collectedAt: new Date().toISOString() }, health: { overall: "healthy", services: [{ name: "RelayDesk Control Agent", state: "Running", healthy: true }], processes: [{ name: "RelayDesk controller", state: "Running", healthy: true, pid: 11 }], collectedAt: new Date().toISOString() } }) })).status, 200);

const operationsOverview = await (await request("/api/admin/overview", { admin: true })).json();
const operationsDevice = operationsOverview.devices.find((device) => device.id === enrollment.agentId);
assert.equal(operationsDevice.inventory.cpu, "Test CPU");
assert.equal(operationsDevice.health.overall, "healthy");
assert.equal(operationsDevice.monitors.find((monitor) => monitor.id === "all")?.combined, true);

const outboundBytes = Buffer.from("secure transfer to device");
const outboundResponse = await request(`/api/admin/devices/${enrollment.agentId}/files/upload`, {
  admin: true,
  method: "POST",
  headers: { "content-type": "application/octet-stream", "content-length": String(outboundBytes.byteLength), "x-relaydesk-filename-utf8": encodeURIComponent("निर्देश 📄 instructions.txt") },
  body: outboundBytes,
});
assert.equal(outboundResponse.status, 202);
const outbound = await outboundResponse.json();
const outboundCommands = await (await request(`/api/agent/commands?agentId=${enrollment.agentId}`, { headers: { authorization: `Bearer ${enrollment.config.secret}` } })).json();
const outboundCommand = outboundCommands.commands.find((command) => command.id === outbound.commandId);
assert.equal(outboundCommand.type, "file-download");
assert.equal(outboundCommand.payload.filename, "निर्देश 📄 instructions.txt");
const outboundDownload = await request(`/api/agent/files/download?agentId=${enrollment.agentId}&transferId=${outbound.transfer.id}`, { headers: { authorization: `Bearer ${enrollment.config.secret}` } });
assert.equal(outboundDownload.status, 200);
assert.equal(decodeURIComponent(outboundDownload.headers.get("x-relaydesk-filename-utf8")), "निर्देश 📄 instructions.txt");
assert.match(outboundDownload.headers.get("x-relaydesk-filename"), /^[\x20-\x7e]+$/);
assert.equal(await outboundDownload.text(), outboundBytes.toString());
assert.equal((await request(`/api/agent/results?agentId=${enrollment.agentId}`, { method: "POST", headers: { authorization: `Bearer ${enrollment.config.secret}`, "content-type": "application/json" }, body: JSON.stringify({ commandId: outbound.commandId, status: "completed", message: "Saved", data: {savedPath:"C:\\Users\\Test\\Downloads\\RelayDesk\\"+outbound.transfer.id+"\\"+outbound.transfer.filename} }) })).status, 200);

const inboundRequest = await request(`/api/admin/devices/${enrollment.agentId}/files/request`, {
  admin: true,
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ remotePath: '"C:/Users/Test/Documents/रिपोर्ट 📄.txt"' }),
});
assert.equal(inboundRequest.status, 202);
const inbound = await inboundRequest.json();
const inboundCommands = await (await request(`/api/agent/commands?agentId=${enrollment.agentId}`, { headers: { authorization: `Bearer ${enrollment.config.secret}` } })).json();
const inboundCommand = inboundCommands.commands.find((command) => command.id === inbound.commandId);
assert.equal(inboundCommand.type, "file-upload");
assert.equal(inboundCommand.payload.remotePath, "C:\\Users\\Test\\Documents\\रिपोर्ट 📄.txt");
assert.equal(inboundCommand.payload.localApprovalRequired, true);
const inboundBytes = Buffer.from("remote report contents");
assert.equal((await request(`/api/agent/files/upload?agentId=${enrollment.agentId}`, { method: "POST", headers: { authorization: `Bearer ${enrollment.config.secret}`, "content-type": "application/octet-stream", "content-length": String(inboundBytes.byteLength), "x-relaydesk-transfer-id": inbound.transfer.id }, body: inboundBytes })).status, 200);
assert.equal((await request(`/api/agent/results?agentId=${enrollment.agentId}`, { method: "POST", headers: { authorization: `Bearer ${enrollment.config.secret}`, "content-type": "application/json" }, body: JSON.stringify({ commandId: inbound.commandId, status: "approved", message: "Approved locally" }) })).status, 200);
const transferList = await (await request(`/api/admin/devices/${enrollment.agentId}/files/transfers`, { admin: true })).json();
assert.equal(transferList.transfers.find((transfer) => transfer.id === outbound.transfer.id)?.status, "completed");
assert.ok(transferList.transfers.find(t=>t.id===outbound.transfer.id).destinationPath.endsWith(outbound.transfer.filename));
assert.equal(transferList.transfers.find(t=>t.id===inbound.transfer.id).sourcePath,inboundCommand.payload.remotePath);
assert.equal(transferList.transfers.find((transfer) => transfer.id === inbound.transfer.id)?.downloadable, true);
const inboundDownload = await request(`/api/admin/transfers/${inbound.transfer.id}/download`, { admin: true });
assert.equal(inboundDownload.status, 200);
assert.ok(inboundDownload.headers.get("content-disposition").includes("filename*=UTF-8''"));
assert.ok(inboundDownload.headers.get("content-disposition").endsWith(encodeURIComponent("रिपोर्ट 📄.txt")));
for (const remotePath of ["\\\\server\\share\\file.txt", "C:\\test.txt:secret", "relative.txt", "C:\\bad\nname.txt"]) {
  assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/files/request`, {admin:true,method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({remotePath})})).status,400);
}
assert.equal(await inboundDownload.text(), inboundBytes.toString());

const restartResponse = await request(`/api/admin/devices/${enrollment.agentId}/commands`, {
  admin: true,
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ type: "system-restart", payload: { delaySeconds: 60 } }),
});
assert.equal(restartResponse.status, 202);
const restart = await restartResponse.json();
const powerCommands = await (await request(`/api/agent/commands?agentId=${enrollment.agentId}`, { headers: { authorization: `Bearer ${enrollment.config.secret}` } })).json();
const restartCommand = powerCommands.commands.find((command) => command.id === restart.commandId);
assert.equal(restartCommand.payload.delaySeconds, 60);
assert.equal(restartCommand.payload.localCancelAvailable, true);
assert.equal((await request(`/api/agent/results?agentId=${enrollment.agentId}`, { method: "POST", headers: { authorization: `Bearer ${enrollment.config.secret}`, "content-type": "application/json" }, body: JSON.stringify({ commandId: restart.commandId, status: "completed", message: "Restart scheduled" }) })).status, 200);

// Native capability contract: unsupported actions never become queued jobs.
const nativeCaps = { commands: ["input", "operation-run", "wake-on-lan", "diagnose-repair"], operations: ["inventory-refresh"], networkAdapters: [{name:"Ethernet",address:"10.0.0.10",mask:"255.255.255.0",broadcast:"10.0.0.255",macAddress:"001122334455"}] };
const nativeHeartbeat = async (version, capabilities) => request(`/api/agent/heartbeat?agentId=${enrollment.agentId}`, {method:"POST", headers:{authorization:`Bearer ${enrollment.config.secret}`,"content-type":"application/json"}, body:JSON.stringify({hostname:"TEST-PC",platform:"Windows",agentVersion:version,monitors:[],diagnostics:{capabilities}})});
await nativeHeartbeat("2.5.9", undefined);
assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/operations`,{admin:true,method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({operationType:"inventory-refresh"})})).status,409);
await nativeHeartbeat("2.6.0", nativeCaps);
const supportedOperations=await (await request(`/api/admin/devices/${enrollment.agentId}/operations`,{admin:true})).json();
assert.equal(supportedOperations.approvedOperations.find(x=>x.id==="inventory-refresh").supported,true);
assert.equal(supportedOperations.approvedOperations.find(x=>x.id==="flush-dns").supported,false);
const nativeJob=await request(`/api/admin/devices/${enrollment.agentId}/operations`,{admin:true,method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({operationType:"inventory-refresh"})});
assert.equal(nativeJob.status,202);
const nativeJobBody=await nativeJob.json();
assert.equal((await request(`/api/agent/results?agentId=${enrollment.agentId}`,{method:"POST",headers:{authorization:`Bearer ${enrollment.config.secret}`,"content-type":"application/json"},body:JSON.stringify({commandId:nativeJobBody.commandId,status:"completed",message:"Inventory refreshed",data:{output:"test result"}})})).status,200);
const nativeJobs=await (await request(`/api/admin/devices/${enrollment.agentId}/operations`,{admin:true})).json();
assert.equal(nativeJobs.jobs.find(x=>x.id===nativeJobBody.operationId).result.data.output,"test result");
const exactReport = await (await request(`/api/admin/devices/${enrollment.agentId}/operations?report=${nativeJobBody.operationId}`, { admin: true })).json();
assert.equal(exactReport.jobs.length, 1);
assert.equal(exactReport.jobs[0].deviceId, enrollment.agentId);
assert.ok(exactReport.jobs[0].actor);
assert.ok(exactReport.jobs[0].completedAt);
const missingReport = await (await request(`/api/admin/devices/${enrollment.agentId}/operations?report=missing`, { admin: true })).json();
assert.equal(missingReport.jobs.length, 0);
assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/operations?report=${nativeJobBody.operationId}`)).status, 401);

assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/commands`,{admin:true,method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({type:"operation-run",payload:{operationType:"flush-dns",operationId:"forged"}})})).status,400);
assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/rotate-secret`,{admin:true,method:"POST"})).status,409);
assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/wake`,{admin:true})).status,200);
const wakeTargetSecret="wake-target-secret";
sqlite.prepare("INSERT INTO devices (id,owner_user_id,name,secret_hash,created_at,wol_mac,wol_broadcast) VALUES (?,?,?,?,?,?,?)").run("wake-target","owner-1","Wake target",createHash("sha256").update(wakeTargetSecret).digest("hex"),Date.now(),"00:11:22:33:44:66","192.168.1.255");
assert.equal((await request("/api/admin/devices/wake-target/wake",{admin:true,method:"POST"})).status,409,"Must not relay to an unrelated network");
sqlite.prepare("UPDATE devices SET wol_broadcast = ? WHERE id = ?").run("10.0.0.255","wake-target");
const wakeQueued=await request("/api/admin/devices/wake-target/wake",{admin:true,method:"POST"});assert.equal(wakeQueued.status,202);
const wakeInfo=await wakeQueued.json();assert.equal(wakeInfo.relayDevice.id,enrollment.agentId);
const wakeCmd=sqlite.prepare("SELECT id FROM commands WHERE device_id = ? AND type = 'wake-on-lan' ORDER BY created_at DESC LIMIT 1").get(enrollment.agentId);
await request(`/api/agent/results?agentId=${enrollment.agentId}`,{method:"POST",headers:{authorization:`Bearer ${enrollment.config.secret}`,"content-type":"application/json"},body:JSON.stringify({commandId:wakeCmd.id,status:"completed",message:"Packet sent"})});
let wakeHistory=await (await request("/api/admin/devices/wake-target/wake",{admin:true})).json();assert.equal(wakeHistory.attempts[0].status,"sent","Packet sent is not online confirmation");
const woke=await request("/api/agent/heartbeat?agentId=wake-target",{method:"POST",headers:{authorization:`Bearer ${wakeTargetSecret}`,"content-type":"application/json"},body:JSON.stringify({hostname:"WOKEN",agentVersion:"2.6.0",monitors:[]})});assert.equal(woke.status,200);
wakeHistory=await (await request("/api/admin/devices/wake-target/wake",{admin:true})).json();assert.equal(wakeHistory.attempts[0].status,"online");
// Late relay acknowledgements must never undo confirmed online status.
await request(`/api/agent/results?agentId=${enrollment.agentId}`,{method:"POST",headers:{authorization:`Bearer ${enrollment.config.secret}`,"content-type":"application/json"},body:JSON.stringify({commandId:wakeCmd.id,status:"completed",message:"Packet sent"})});
wakeHistory=await (await request("/api/admin/devices/wake-target/wake",{admin:true})).json();assert.equal(wakeHistory.attempts[0].status,"online");
await nativeHeartbeat("1.7.3", undefined);

const rotateResponse = await request(`/api/admin/devices/${enrollment.agentId}/rotate-secret`, { admin: true, method: "POST" });
assert.equal(rotateResponse.status, 202);
const rotationCommandsResponse = await request(`/api/agent/commands?agentId=${enrollment.agentId}`, { headers: { authorization: `Bearer ${enrollment.config.secret}` } });
const rotationCommand = (await rotationCommandsResponse.json()).commands.find((command) => command.type === "rotate-secret");
assert.match(rotationCommand.payload.secret, /^secret_[a-f0-9]{48}$/);
assert.equal((await request(`/api/agent/results?agentId=${enrollment.agentId}`, { method: "POST", headers: { authorization: `Bearer ${enrollment.config.secret}`, "content-type": "application/json" }, body: JSON.stringify({ commandId: rotationCommand.id, status: "completed", message: "Rotated" }) })).status, 200);
assert.equal((await request(`/api/agent/heartbeat?agentId=${enrollment.agentId}`, { method: "POST", headers: { authorization: `Bearer ${rotationCommand.payload.secret}`, "content-type": "application/json" }, body: JSON.stringify({ hostname: "TEST-PC", platform: "Windows test", agentVersion: "1.7.3", monitors: [{ id: "display-0", name: "Primary", primary: true, width: 1920, height: 1080 }] }) })).status, 200);
assert.equal((await request(`/api/agent/heartbeat?agentId=${enrollment.agentId}`, { method: "POST", headers: { authorization: `Bearer ${enrollment.config.secret}`, "content-type": "application/json" }, body: "{}" })).status, 401);

const totpSetupResponse = await request("/api/admin/security/totp/setup", { admin: true, method: "POST" });
assert.equal(totpSetupResponse.status, 200);
const totpSetup = await totpSetupResponse.json();
const totpCode = currentTotp(totpSetup.secret);
assert.equal((await request("/api/admin/security/totp/confirm", { admin: true, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: totpCode }) })).status, 200);
const securityOverviewResponse = await request("/api/admin/security", { admin: true });
const securityOverview = await securityOverviewResponse.json();
assert.equal(securityOverview.current.twoFactorEnabled, true);
assert.ok(securityOverview.sessions.length >= 2);
assert.equal((await request(`/api/admin/security/sessions/${securityOverview.current.sessionId}/revoke`, { admin: true, method: "POST" })).status, 200);
assert.equal((await request("/api/security/session", { admin: true, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: "000000" }) })).status, 428);
const renewedSession = await request("/api/security/session", { admin: true, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: currentTotp(totpSetup.secret) }) });
assert.equal(renewedSession.status, 200);
adminCookie = (renewedSession.headers.get("set-cookie") || "").split(";")[0];

assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/revoke`, { admin: true, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirmName: "wrong device" }) })).status, 400);
assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/revoke`, { admin: true, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirmName: "Test workstation" }) })).status, 200);
const disabledOverview = await (await request("/api/admin/overview", { admin: true })).json();
assert.equal(disabledOverview.devices.some((device) => device.id === enrollment.agentId), false);
assert.equal(disabledOverview.disabledDevices.some((device) => device.id === enrollment.agentId && device.revoked), true);
assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/restore`, { admin: true, method: "POST" })).status, 200);
const restoredOverview = await (await request("/api/admin/overview", { admin: true })).json();
assert.equal(restoredOverview.devices.some((device) => device.id === enrollment.agentId && !device.revoked), true);
assert.equal((await request(`/api/agent/heartbeat?agentId=${enrollment.agentId}`, { method: "POST", headers: { authorization: `Bearer ${rotationCommand.payload.secret}`, "content-type": "application/json" }, body: JSON.stringify({ hostname: "TEST-PC", platform: "Windows test", agentVersion: "1.7.3", monitors: [] }) })).status, 200);
assert.equal((await request(`/api/admin/devices/${enrollment.agentId}/revoke`, { admin: true, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirmName: "Test workstation" }) })).status, 200);
assert.equal((await request(`/api/agent/realtime/state?agentId=${enrollment.agentId}`, { headers: agentHeaders })).status, 401);
assert.equal((await request(realtimeBase + "state", { admin: true })).status, 404);

assert.equal(oneFileInstaller.includes(env.REALTIME_SFU_BEARER_TOKEN), false, "The SFU token must never be in an installer");

// Password migration preserves ownership and removes the old identity bypass.
const pass='A test passphrase with 5 words';
const postAuth=(path,body,cookie='',extra={})=>request(path,{method:'POST',headers:{'content-type':'application/json',cookie,...extra},body:JSON.stringify(body)});
const setup=await request('/api/admin/security/password',{admin:true,method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password:pass,code:currentTotp(totpSetup.secret)})});
assert.equal(setup.status,200,await setup.text());
assert.equal((await request('/api/admin/overview',{admin:true})).status,401,'Old identity/session cannot bypass the new password');
assert.equal((await postAuth('/api/auth/login',{email:'owner@example.test',password:pass})).status,202,'Password alone must return only an MFA challenge');
const login=await postAuth('/api/auth/login',{email:'OWNER@example.test',password:pass,code:currentTotp(totpSetup.secret)});
assert.equal(login.status,200,await login.text());
assert.match(login.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Strict/);
const passwordCookie=login.headers.get('set-cookie').split(';')[0];
const passwordOverview=await request('/api/admin/overview',{headers:{cookie:passwordCookie}});
assert.equal(passwordOverview.status,200);
assert.ok((await passwordOverview.json()).devices.some(d=>d.id==='wake-target'),'Existing devices remain attached without platform headers');
assert.equal((await postAuth('/api/auth/logout',{},passwordCookie,{origin:'https://evil.test'})).status,403);
const ownerTech=sqlite.prepare("SELECT id FROM technicians WHERE user_id='owner-1'").get();
const linkResponse=await postAuth('/api/admin/security/password-link',{technicianId:ownerTech.id,currentPassword:pass,code:currentTotp(totpSetup.secret)},passwordCookie);
assert.equal(linkResponse.status,200,linkResponse.status===200?'':await linkResponse.text());
const link=await linkResponse.json();const token=new URLSearchParams(new URL(link.url).hash.slice(1)).get('token');
assert.ok(token);assert.equal(sqlite.prepare('SELECT token_hash FROM password_tokens WHERE technician_id=? AND used_by IS NULL').get(ownerTech.id).token_hash.includes(token),false);
assert.equal((await postAuth('/api/auth/reset',{token,password:'Another long test passphrase'})).status,403,'Reset does not bypass MFA');
assert.equal((await postAuth('/api/auth/reset',{token,password:'Another long test passphrase',code:currentTotp(totpSetup.secret)})).status,200);
assert.equal((await postAuth('/api/auth/reset',{token,password:pass,code:currentTotp(totpSetup.secret)})).status,400,'Reset links are one-use');
assert.equal((await request('/api/admin/overview',{headers:{cookie:passwordCookie}})).status,401,'Reset revokes existing sessions');
const nextLogin=await postAuth('/api/auth/login',{email:'owner@example.test',password:'Another long test passphrase',code:currentTotp(totpSetup.secret)});
assert.equal(nextLogin.status,200);const nextCookie=nextLogin.headers.get('set-cookie').split(';')[0];
assert.equal((await postAuth('/api/auth/logout',{},nextCookie)).status,200);
assert.equal((await request('/api/admin/overview',{headers:{cookie:nextCookie}})).status,401);
// Role checks, disabled accounts and expiry remain authoritative for password sessions.
const storedHash=sqlite.prepare("SELECT password_hash FROM technicians WHERE user_id='owner-1'").get().password_hash;
sqlite.prepare("INSERT INTO technicians(id,user_id,email,name,role,status,password_hash,created_at) VALUES (?,?,?,?,?,?,?,?)").run('password-viewer','password-viewer-user','password-viewer@example.test','Viewer','viewer','active',storedHash,Date.now());
const viewerLogin=await postAuth('/api/auth/login',{email:'password-viewer@example.test',password:'Another long test passphrase'});
assert.equal(viewerLogin.status,200);const viewerPasswordCookie=viewerLogin.headers.get('set-cookie').split(';')[0];
assert.equal((await postAuth('/api/admin/security/password-link',{technicianId:ownerTech.id,currentPassword:'Another long test passphrase'},viewerPasswordCookie)).status,403);
sqlite.prepare("UPDATE security_sessions SET expires_at=0 WHERE user_id='password-viewer-user'").run();
assert.equal((await request('/api/admin/overview',{headers:{cookie:viewerPasswordCookie}})).status,401);
sqlite.prepare("UPDATE technicians SET status='disabled' WHERE id='password-viewer'").run();
assert.equal((await postAuth('/api/auth/login',{email:'password-viewer@example.test',password:'Another long test passphrase'})).status,401);
for(let i=0;i<10;i++)assert.equal((await postAuth('/api/auth/login',{email:'unknown@example.test',password:'invalid'})).status,401);
assert.equal((await postAuth('/api/auth/login',{email:'unknown@example.test',password:'invalid'})).status,429);
console.log('Email/password integration checks passed: migration, ownership, MFA, CSRF, reset, session revocation, logout and rate limiting.');

const freshSqlite=new DatabaseSync(':memory:');
for(const filename of (await readdir(new URL('../drizzle/',import.meta.url))).filter(x=>x.endsWith('.sql')).sort())freshSqlite.exec((await readFile(new URL('../drizzle/'+filename,import.meta.url),'utf8')).replaceAll('--> statement-breakpoint',''));
const standaloneEnv={DB:new D1Database(freshSqlite),BUCKET:new R2Bucket(),BOOTSTRAP_TOKEN:'a'.repeat(64),ADMIN_EMAILS:'owner@example.test'};
const standalone=(path,body,headers={},overrides={})=>worker.fetch(new Request('https://example.test'+path,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})}),{...standaloneEnv,...overrides});
assert.equal((await standalone('/api/security/session',{},adminHeaders)).status,401,'Default mode must ignore forged platform headers');
assert.equal(freshSqlite.prepare('SELECT COUNT(*) AS n FROM technicians').get().n,0);
assert.equal((await standalone('/account/password',undefined,adminHeaders)).headers.get('location'),'/login');
assert.equal((await standalone('/setup',undefined,{}, {BOOTSTRAP_TOKEN:undefined})).status,404);
assert.equal((await standalone('/api/auth/bootstrap',{token:'wrong',email:'owner@example.test',password:pass})).status,403);
assert.equal((await standalone('/api/auth/bootstrap',{token:standaloneEnv.BOOTSTRAP_TOKEN,email:'owner@example.test',password:pass},{origin:'https://evil.test'})).status,403);
const results=await Promise.all([standalone('/api/auth/bootstrap',{token:standaloneEnv.BOOTSTRAP_TOKEN,email:'owner@example.test',password:pass}),standalone('/api/auth/bootstrap',{token:standaloneEnv.BOOTSTRAP_TOKEN,email:'other@example.test',password:pass})]);
assert.deepEqual(results.map(x=>x.status).sort(),[200,409]);
assert.equal(freshSqlite.prepare('SELECT COUNT(*) AS n FROM technicians').get().n,1);
assert.equal((await standalone('/setup')).status,409);
assert.equal((await standalone('/api/auth/bootstrap',{token:standaloneEnv.BOOTSTRAP_TOKEN,email:'third@example.test',password:pass})).status,409);
const initialAdmin=freshSqlite.prepare('SELECT * FROM technicians').get();assert.equal(initialAdmin.role,'administrator');
const initialLogin=await standalone('/api/auth/login',{email:initialAdmin.email,password:pass});assert.equal(initialLogin.status,200);
const initialCookie=initialLogin.headers.get('set-cookie').split(';')[0];
assert.equal((await standalone('/api/admin/security/password',undefined,{cookie:initialCookie})).status,200);
assert.equal((await standalone('/api/admin/security/password',undefined,adminHeaders)).status,401);
console.log('Standalone checks passed: header spoofing denied, missing/wrong token denied, CSRF denied, first-admin race protected, setup closed, password login works.');

console.log("Worker API integration checks passed");
