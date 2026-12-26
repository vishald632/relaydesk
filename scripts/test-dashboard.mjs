import assert from "node:assert/strict";
import { build } from "vite";
import react from "@vitejs/plugin-react";
import { adminUiDefinition } from "../worker/pages.js";
import { recordingClientScript } from "../worker/recording-client.js";
import { viewerLifecycleScript } from "../worker/viewer-lifecycle.js";

await build({ configFile: false, logLevel: "error", plugins: [react()], build: { ssr: "scripts/dashboard-fixture.tsx", outDir: "dist/dashboard-tests", emptyOutDir: true, rollupOptions: { output: { entryFileNames: "fixture.js" } } } });
const { renderDashboard, renderSelect, renderEventDetails, renderReadiness } = await import("../dist/dashboard-tests/fixture.js");
const snapshot = { devices: [], disabledDevices: [], selectedId: "", currentView: "devices", overview: null, loading: false, error: "", role: "administrator", ready: true };
const main = renderDashboard(snapshot);
const popup = renderDashboard(snapshot, true);
const ids = (markup) => [...markup.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
for (const [name, markup] of [["main", main], ["popup", popup]]) {
  const names = ids(markup);
  assert.equal(names.length, new Set(names).size, `${name} has duplicate control IDs`);
  for (const id of ["closeViewerWindow", "realtimeScreen", "viewerToolbar", "popupDetailsPanel", "technicianForm", "enrollDialog", "toasts", "diagnosticsView", "recordingsView"]) assert.ok(names.includes(id), `${name} is missing ${id}`);
}
const literalControls = [...adminUiDefinition.controller.matchAll(/\$\("([^"]+)"\)/g)].map((match) => match[1]);
const dynamic = [
  ...adminUiDefinition.controller.matchAll(/\bid="([^"]+)"/g),
  ...adminUiDefinition.controller.matchAll(/\.id="([^"]+)"/g),
].map((match) => match[1]);
const available = new Set([...ids(main), ...dynamic]);
const missing = [...new Set(literalControls)].filter((id) => !available.has(id));
assert.deepEqual(missing, [], "Session controller references controls absent from the React page");
const select = renderSelect();
assert.match(select, /<option value="auto" selected="">Automatic quality<\/option>/);
assert.match(select, /<option value="sharp">Sharp text<\/option>/);
const sample = { ...snapshot, devices: [{ id: "test-device", name: '<script>alert("unsafe")</script>', online: true, hostname: "TEST-PC", agentVersion: "2.5.5", groups: [{ id: "grp", name: "Office" }] }] };
const fleet = renderDashboard(sample);
const aggregate = renderDashboard({...sample, overview:{devices:sample.devices,disabledDevices:[],latestAgentVersion:"2.6.21",openSessions:2,actionsToday:8,fleet:{total:30,page:2,pages:2,enrolled:31,online:18,attention:4,groups:[]}},disabledDevices:[{id:"disabled",name:"Disabled PC",online:false}]});
assert.match(aggregate, /aria-label="Fleet health"/);
assert.match(aggregate, /60% of managed devices reporting/);
assert.match(aggregate, /aria-label="Online share of managed devices" value="18" max="30"/);
assert.match(aggregate, /1 shown/);
assert.ok(main.includes("Enroll your first computer"),"Missing first-device action");
assert.ok(!renderDashboard({...snapshot,role:"viewer"}).includes("Enroll your first computer"),"Viewer unexpectedly received an enrollment action");

assert.ok(fleet.includes("&lt;script&gt;") && !fleet.includes('<script>alert("unsafe")'));
for (const label of ["Managed devices", "Office", "2.5.5", "Connect", "Devices", "Diagnostics", "Recordings", "Automation", "Audit history"]) assert.ok(fleet.includes(label), `Missing dashboard feature: ${label}`);
for (const view of ["devices", "diagnostics", "recordings", "automation", "security", "audit"]) assert.ok(renderDashboard({ ...snapshot, currentView: view }).includes(`aria-current="page"`));
// Retired attended UI must be absent from rendered markup and executable controller.
for (const id of ["sessionsView", "newSessionButton", "createSession", "attendedViewerCard", "remoteVideo"]) {
  assert.ok(!ids(main).includes(id), `Retired attended control remains: ${id}`);
}
assert.ok(!main.includes("Live support") && !main.includes("Support sessions"));
assert.ok(!adminUiDefinition.controller.includes("/api/admin/sessions"));
assert.ok(!adminUiDefinition.controller.includes("sessionPc"));
const attention = renderDashboard({...sample, devices:[
  {...sample.devices[0], id:"healthy"},
  {...sample.devices[0], id:"update", updateAvailable:true},
  {...sample.devices[0], id:"issue", diagnostics:{capture:{state:"failed"}}},
  {...sample.devices[0], id:"both", updateAvailable:true, diagnostics:{capture:{state:"error"}}},
]});
assert.match(attention, /id="metricAttention">3<\/strong>/, "Count each affected device once");
assert.match(attention, /Needs attention/);
assert.ok(!main.includes("Signal Grid"), "The old decorative dashboard shell is still mounted");
// No executable string injection is used to attach the session controller.
assert.ok(!/\beval\s*\(/.test(adminUiDefinition.controller));
for (const script of [adminUiDefinition.controller, recordingClientScript, viewerLifecycleScript]) new Function(script);
console.log(`Dashboard checks passed: both React layouts, ${new Set(literalControls).size} controller references, selects, escaping, and navigation.`);

// Historical connection data survives refreshes and repeat viewer openings.
const incident = { id: "history-1", viewerId: "viewer-1", generation: 1, code: "first_frame", detail: { startupMs: 3000, warmResume: true, startupStages: { security_session: 100, viewer_bootstrap: 150, start_requested: 190, start_accepted: 200, publisher_ready: 1200, first_frame: 3000 } } };
for (let reopen = 0; reopen < 20; reopen++) {
  const rendered = renderEventDetails(incident);
  assert.match(rendered, /First screen/);
  assert.match(rendered, /Security session/);
  assert.match(rendered, /Start requested/);
  assert.match(rendered, /3\.00/);
  assert.match(rendered, /Warm reconnect/);
  assert.match(rendered, /Yes/);
}
const futureDetail = renderEventDetails({ ...incident, detail: { nested: { safe: '<script>alert(1)</script>' }, array: [1, { note: 'value' }], flag: false, empty: null } });
assert.ok(futureDetail.includes('&lt;script&gt;') && !futureDetail.includes('<script>'));
assert.match(futureDetail, /No/);
assert.doesNotThrow(() => renderEventDetails({ ...incident, detail: null }));
console.log('Connection timeline render checks passed: repeated historical timings, booleans, nested details, escaping and missing details.');

assert.match(renderDashboard(sample), /View only/);
assert.match(renderDashboard(sample), /Thumbnails/);
assert.match(renderDashboard({...sample, selectedId:"test-device"}), /Refresh preview/);

const readyDevice = {id:'ready-test',name:'Windows test',online:true,readiness:{serviceOnline:true,desktopOnline:true,desktopState:'ready',privilegedReady:true,videoState:'capturing',videoDetail:'DXGI · H.264',serviceVersion:'2.6.10'},capabilities:{commands:['system-restart','file-upload'],operations:[]}};
const readinessAdmin = renderReadiness(readyDevice,'administrator');
for (const label of ['Device readiness','Service ready','Desktop ready','Unattended device policy','File transfer','Save device policy']) assert.ok(readinessAdmin.includes(label));
assert.ok(!renderReadiness(readyDevice,'viewer').includes('Save device policy'),'View-only users cannot edit unattended policy');
assert.ok(renderReadiness({...readyDevice,readiness:{...readyDevice.readiness,desktopState:'no-user-signed-in'}},'administrator').includes('No user signed in'));
console.log('Readiness and administrator-only policy rendering passed.');

const {renderRepairDrawer}=await import('../dist/dashboard-tests/fixture.js');
const repairDevice={id:'repair-device',name:'Repair test',online:true,permissions:{canView:true,canControl:true},capabilities:{commands:['diagnose-repair']}};
const resetDisabled=markup=>/disabled/.test(markup.match(/<button[^>]*>Reset video…<\/button>/)?.[0]||'missing disabled');
const operationsOnly=renderRepairDrawer(repairDevice,{operations:true,remoteControl:false,remoteView:false});
assert.equal(resetDisabled(operationsOnly),false,'Operations-only plan may reset video with device control permission');
assert.equal(resetDisabled(renderRepairDrawer(repairDevice,{operations:false})),true);
assert.equal(resetDisabled(renderRepairDrawer(repairDevice,{operations:true},'viewer')),true);
assert.equal(resetDisabled(renderRepairDrawer({...repairDevice,permissions:{canView:true,canControl:false}},{operations:true})),true);
assert.equal(resetDisabled(renderRepairDrawer({...repairDevice,online:false},{operations:true})),true);
assert.ok(operationsOnly.includes('Diagnose</button>'));
console.log('Repair controls: operation-specific plan permission, view-only/device denial, offline denial and separate diagnosis passed.');


const expanded = renderDashboard({...sample, selectedId:"test-device"});
assert.match(expanded,/class="fleet-inline-detail"/);
assert.match(expanded,/class="device-inline-panel"/);
assert.match(expanded,/aria-expanded="true"/);
assert.doesNotMatch(expanded,/class="device-drawer"/);
assert.doesNotMatch(fleet,/class="fleet-inline-detail"/);
assert.match(fleet,/aria-label="Fleet analytics"/);
const {renderDeviceAnalytics,renderResourceSummary,renderFleetAnalyticsSummary}=await import("../dist/dashboard-tests/fixture.js");
const reportTime=Date.now();
const report={generatedAt:reportTime,targetVersion:"2.6.21",historyDeviceId:"test",historyDays:7,devices:[{id:"test",name:"Test device",online:true,lastSeenAt:reportTime,agentVersion:"2.6.21",updateStatus:"completed",collectedAt:reportTime,healthAt:reportTime,cpuPercent:0,memoryPercent:78,disks:[{name:"C:",usedPercent:92}],uptimeSeconds:1000,health:"healthy",windowsUpdate:{rebootRequired:false,collectedAt:reportTime,lastSuccessfulInstall:null}}],versions:[{version:"2.6.21",count:1}],updates:{completed:1},history:[{deviceId:"test",name:"Test device",lastContactAt:reportTime-600000,resumedAt:reportTime}],quality:[{deviceId:"test",name:"Test device",at:reportTime,fps:30,latencyMs:42,lossPercent:0},{deviceId:"another",name:"Another device",at:reportTime,fps:118,latencyMs:987}]};
const analytics=renderDeviceAnalytics(report,"test");
for(const label of ["CPU utilization","Memory usage","Storage used","System uptime","Windows Update","Connection quality","42 ms","0%","Offline history (1)","Connection history (1)","No reboot flag reported"])assert.ok(analytics.includes(label),label);
assert.ok(!analytics.includes("987 ms"),"Another device's connection history leaked");
assert.ok(!renderDeviceAnalytics({...report,historyDeviceId:"another"},"test").includes("42 ms"),"Previous device history leaked during selection");
assert.match(renderResourceSummary(report,"test"),/CPU <b>0%<\/b>/);
assert.match(renderResourceSummary({...report,devices:[{...report.devices[0],online:false}]},"test"),/Stale/);
assert.match(renderResourceSummary({...report,devices:[]},"test"),/Performance not reported/);
assert.match(renderFleetAnalyticsSummary(report),/Version distribution/);
console.log("Integrated device view: in-row details, scoped history, genuine zero measurements, stale and unknown states, fleet summary.");

const mediaHealthSource=adminUiDefinition.controller.match(/function relayMediaHealth\(health,frameVerified,nativeSummary\)\{[\s\S]*?\n  \}/)?.[0];
assert.ok(mediaHealthSource,"Missing explicit relay media health classification");
const mediaHealth=new Function(mediaHealthSource+";return relayMediaHealth;")();
assert.equal(mediaHealth({configured:true,publisherReady:true},false,"Capture 0×0").label,"Waiting for video");
assert.equal(mediaHealth({configured:true,publisherReady:true},true,"Capture 1920×1080").label,"Streaming");
assert.equal(mediaHealth({configured:true,publisherReady:true,localPaused:true},true,"Old frame").label,"Paused");
assert.equal(mediaHealth({configured:true,warmStandby:true,publisherReady:true},false,"No active video").label,"Warm standby");
console.log("Relay health labels distinguish connection readiness from an actual displayed frame.");
