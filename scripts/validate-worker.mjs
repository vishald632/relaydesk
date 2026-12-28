import { readFile, readdir } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { adminPage } from "../dist/server/pages.js";

class D1Statement {
  constructor(database, sql) { this.database = database; this.sql = sql; this.values = []; }
  bind(...values) { this.values = values; return this; }
  async first() { return this.database.prepare(this.sql).get(...this.values) || null; }
  async all() { return { success: true, results: this.database.prepare(this.sql).all(...this.values) }; }
  async run() { const result = this.database.prepare(this.sql).run(...this.values); return { success: true, meta: { changes: Number(result.changes) } }; }
}
class D1Database {
  constructor(database) { this.database = database; }
  prepare(sql) { return new D1Statement(this.database, sql); }
  async batch(statements) { return Promise.all(statements.map((statement) => statement.run())); }
}

const module = await import("../dist/server/index.js");

const sqlite = new DatabaseSync(":memory:");
for (const filename of (await readdir(new URL("../drizzle/",import.meta.url))).filter(name=>name.endsWith(".sql")).sort()) {
  sqlite.exec((await readFile(new URL(`../drizzle/${filename}`, import.meta.url), "utf8")).replaceAll("--> statement-breakpoint", ""));
}
const validationEnv = { AUTH_MODE: "sites", DB: new D1Database(sqlite), ADMIN_USER_IDS: "owner-1", RELAYDESK_SECURITY_KEY: Buffer.alloc(32, 9).toString("base64url") };
const identityHeaders = { "oai-authenticated-user-id": "owner-1", "oai-authenticated-user-email": "owner@example.test" };
const sessionResponse = await module.default.fetch(new Request("https://example.test/api/security/session", { method: "POST", headers: { ...identityHeaders, "content-type": "application/json" }, body: "{}" }), validationEnv);
if (!sessionResponse.ok) throw new Error("Security session bootstrap failed");
const sessionCookie = (sessionResponse.headers.get("set-cookie") || "").split(";")[0];
const protectedHeaders = { ...identityHeaders, cookie: sessionCookie };

if (typeof module.default?.fetch !== "function") {
  throw new Error("Worker must export default.fetch");
}

const root = await module.default.fetch(new Request("https://example.test/"));
if (root.status !== 200 || !(await root.text()).includes('href="/join"')) {
  throw new Error("Root product website must keep customer join links reachable");
}

const manifest = await module.default.fetch(new Request("https://example.test/relaydesk.webmanifest"));
const manifestBody = await manifest.json();
if (!manifest.ok || manifest.headers.get("content-type")?.includes("application/manifest+json") !== true || manifestBody.start_url !== "/admin" || manifestBody.display !== "standalone") {
  throw new Error("Browser viewer application manifest is invalid");
}
const serviceWorker = await module.default.fetch(new Request("https://example.test/relaydesk-sw.js"));
const serviceWorkerSource = await serviceWorker.text();
if (!serviceWorker.ok || !serviceWorkerSource.includes("clients.claim") || serviceWorkerSource.includes('addEventListener("fetch"')) {
  throw new Error("Browser viewer service worker must not intercept authenticated requests");
}

const customer = await module.default.fetch(new Request("https://example.test/join"));
const customerHtml = await customer.text();
if (!customer.ok || !customerHtml.includes("Join a session")) {
  throw new Error("Customer join page did not render");
}

const install = await module.default.fetch(new Request("https://example.test/install?code=AB12CD34"));
const installHtml = await install.text();
if (!install.ok || !installHtml.includes('id="persistentConsent"') || !installHtml.includes('id="installCode" value="AB12CD34"') || !installHtml.includes("Download one-file installer")) {
  throw new Error("Customer unattended-install page did not render");
}

const signedOutAdmin = await module.default.fetch(new Request("https://example.test/admin"));
if (signedOutAdmin.status !== 401 || !(await signedOutAdmin.text()).includes('id="authForm"')) {
  throw new Error("Signed-out admin gate did not render");
}

const consoleRequest = new Request("https://example.test/console", {
  headers: protectedHeaders,
});
const consoleResponse = await module.default.fetch(consoleRequest, validationEnv);
const consoleHtml = await consoleResponse.text();
if (consoleResponse.status !== 302 || consoleResponse.headers.get("location") !== "/admin") {
  throw new Error("Console alias must redirect to the canonical administration dashboard");
}

const adminRedirect = await module.default.fetch(new Request("https://example.test/admin", { headers: protectedHeaders }), validationEnv);
if (!adminRedirect.ok || !(await adminRedirect.text()).includes('id="root"')) {
  throw new Error("Default admin route must render the complete canonical dashboard");
}
const aliasWithView = await module.default.fetch(new Request("https://example.test/console?view=security", { headers: protectedHeaders }), validationEnv);
if (aliasWithView.headers.get("location") !== "/admin?view=security") throw new Error("Console aliases must preserve navigation parameters");

const adminRequest = new Request("https://example.test/admin?legacy=1", {
  headers: protectedHeaders,
});
const admin = await module.default.fetch(adminRequest, validationEnv);
const compiledHtml = await admin.text();
if (!admin.ok || !compiledHtml.includes('id="root"') || !compiledHtml.includes("/console-assets/assets/") || compiledHtml.includes("unsafe-eval")) {
  throw new Error("Authorized admin console did not render");
}
// Validate the retained session engine separately from the React page shell.
// The React DOM compatibility harness below verifies its mounted control IDs.
const adminHtml = adminPage();
// The manual account form is React-owned; test-dashboard verifies its actual
// rendered IDs and browser checks exercise review, save and status changes.
if (
  !adminHtml.includes('id="deviceViewerCard"') ||
  !adminHtml.includes('id="viewerToolbar"') ||
  !adminHtml.includes('id="toolbarFullscreen"') ||
  !adminHtml.includes('id="viewerToolsDrawer"') ||
  !adminHtml.includes('id="toggleDisabledDevices"') ||
  !adminHtml.includes('id="disabledDeviceList" hidden') ||
  !adminHtml.includes('id="closeViewerWindow"') ||
  !adminHtml.includes('Double-click a managed computer to connect') ||
  !adminHtml.includes('button.ondblclick=function()') ||
  !adminHtml.includes('id="togglePopupDetails"') ||
  !adminHtml.includes('id="popupDetailsPanel"') ||
  !adminHtml.includes('id="closePopupDetails"') ||
  !adminHtml.includes('function setPopupDetails(open)') ||
  !adminHtml.includes('body.viewer-window.details-open .panel-stack') ||
  !adminHtml.includes('if(!popupMode){$("deviceEmpty").hidden=false;$("deviceWorkspace").hidden=true;return}') ||
  !adminHtml.includes('new URL(location.href).searchParams.get("viewer")') ||
  !adminHtml.includes('var url="/admin?viewer="') ||
  !adminHtml.includes('body.viewer-window') ||
  !adminHtml.includes('function syncViewerActionButtons()') ||
  !adminHtml.includes('function installCleanViewerLayout()') ||
  !adminHtml.includes('Native fallback') ||
  !adminHtml.includes('requestViewerWakeLock') ||
  !adminHtml.includes('function networkProfile(override)') ||
  !adminHtml.includes('function isMobileViewer()') ||
  !adminHtml.includes('async function leaveViewer()') ||
  !adminHtml.includes('Back to devices') ||
  !adminHtml.includes('Privacy screen: Off') ||
  !adminHtml.includes('Local input: Allowed') ||
  !adminHtml.includes('function setPrivacyMode(enabled)') ||
  !adminHtml.includes('function setLocalInputBlocked(enabled)') ||
  !adminHtml.includes('function releaseSafetyControls(options)') ||
  !adminHtml.includes('keepalive:true') ||
  !adminHtml.includes('Both are also cancelled automatically when the remote viewer stops') ||
  !adminHtml.includes('function maybeAutoConnect()') ||
  !adminHtml.includes('id="createInstallCode"') ||
  !adminHtml.includes('id="installCodeResult"') ||
  !adminHtml.includes('id="adaptiveState"') ||
  !adminHtml.includes('id="streamResolution"') ||
  !adminHtml.includes('Best available quality') ||
  adminHtml.includes('8 fps · fallback') ||
  adminHtml.includes('Using 8 fps compatibility mode') ||
  !adminHtml.includes('id="realtimeScreen"') ||
  !adminHtml.includes('streamStarting:false,streamAction:0,realtimeMode:false,snapshotMode:false,snapshotControlTimer:null,realtimeContext:null') ||
  !adminHtml.includes('realtimePost(ctx,"subscribe",') ||
  !adminHtml.includes("waitForRealtimeAgent") ||
  !adminHtml.includes("restartPublisher:true") ||
  !adminHtml.includes("showConnectionJourney(true)") ||
  !adminHtml.includes("hideConnectionJourney()") ||
  !adminHtml.includes('id="secureAttention"') ||
  !adminHtml.includes('requestSecureAttention(false)') ||
  !adminHtml.includes('commandForDevice(device.id,"secure-attention",{},true)') ||
  !adminHtml.includes("startNativeSnapshotStream") ||
  !adminHtml.includes("nativeFallbackAvailable") ||
  !adminHtml.includes("Native adaptive") ||
  !adminHtml.includes('/control/acquire') ||
  !adminHtml.includes('snapshotControlTimer=setInterval') ||
  !adminHtml.includes('headers["if-none-match"]') ||
  !adminHtml.includes("requestFullscreen") ||
  !adminHtml.includes('id="securityView"') ||
  !adminHtml.includes('id="rotateSecret"') ||
  !adminHtml.includes('id="inventoryOs"') ||
  !adminHtml.includes('id="operationHealth"') ||
  !adminHtml.includes('id="uploadTransfer"') ||
  !adminHtml.includes('id="remoteFilePath"') ||
  !adminHtml.includes('id="restartDevice"') ||
  !adminHtml.includes('id="shutdownDevice"')
) {
  throw new Error("Admin viewer is missing full-screen or toolbar controls");
}

if (
  !adminHtml.includes("restartRealtimePublisher") ||
  !adminHtml.includes("recoverRealtimeVideo") ||
  !adminHtml.includes("No video frames reached the viewer") ||
  !adminHtml.includes("harmlessVideoPlayError") ||
  !adminHtml.includes("restartPublisher:true") ||
  !adminHtml.includes("renewRealtimeLease") ||
  !adminHtml.includes("adaptRealtimeQuality") ||
  !adminHtml.includes("Waiting for the native health report")
) {
  throw new Error("Admin viewer is missing zero-frame publisher recovery or native health reporting");
}

if (
  !adminHtml.includes('id="mobileInputMode"') ||
  !adminHtml.includes('id="mobileKeyboardDrawer"') ||
  !adminHtml.includes('id="mobileViewSettingsDrawer"') ||
  !adminHtml.includes('id="mobileQuality"') ||
  !adminHtml.includes('id="mobileScaling"') ||
  !adminHtml.includes('id="mobileStats"') ||
  !adminHtml.includes('id="mobileOrientation"') ||
  !adminHtml.includes('id="touchCursor"') ||
  !adminHtml.includes('function surfacePoint(') ||
  !adminHtml.includes('state.inputMode==="trackpad"') ||
  !adminHtml.includes('relaydesk-input-mode-v2') ||
  !adminHtml.includes('navigator.vibrate') ||
  !adminHtml.includes('window.visualViewport') ||
  !adminHtml.includes('function syncMobileViewport()') ||
  !adminHtml.includes('function queueWheel(') ||
  !adminHtml.includes('body.mobile-viewer .viewer-toolbar') ||
  !adminHtml.includes('grid-template-columns:repeat(4,minmax(0,1fr))') ||
  !adminHtml.includes('env(safe-area-inset-bottom)') ||
  !adminHtml.includes('var(--viewer-height,100dvh)') ||
  !adminHtml.includes('viewport-fit=cover')
) {
  throw new Error("Admin viewer is missing the Mobile Viewer 2.0 controls or gesture engine");
}

for (const [name, page] of [["customer", customerHtml], ["install", installHtml], ["admin", adminHtml]]) {
  const script = page.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  if (!script) throw new Error(`${name} page is missing its application script`);
  try {
    new Function(script);
  } catch (error) {
    throw new Error(`${name} page script is invalid: ${error.message}`);
  }
}

const agentRequest = new Request("https://example.test/downloads/relaydesk-agent.mjs", {
  headers: protectedHeaders,
});
const agent = await module.default.fetch(agentRequest, validationEnv);
const agentText = await agent.text();
if (!agent.ok || !agentText.includes('AGENT_VERSION = "1.9.0"') || !agentText.includes("PersistentCaptureWorker") || !agentText.includes("bounded(stream.fps, 1, 8, 4)") || !agentText.includes("function ensureRealtimeAgent()") || !agentText.includes("async function ensureControllerStartupTask()") || !agentText.includes("async function checkForUpdate()") || !agentText.includes("async function diagnoseAndRepair()") || !agentText.includes("async function collectOperationsData()") || !agentText.includes("async function downloadTransferToDevice") || !agentText.includes("async function uploadTransferFromDevice") || !agentText.includes("async function schedulePowerAction") || !agentText.includes("class RelayDeskInputFilter") || !agentText.includes("LLKHF_INJECTED") || !agentText.includes("LLMHF_INJECTED") || !agentText.includes("unattendedPrivacyControls") || !agentText.includes('execFile("schtasks.exe"') || agentText.includes("spawn(electronPath")) {
  throw new Error("Protected Windows agent download did not render");
}

const installerRequest = new Request("https://example.test/downloads/install-relaydesk.ps1", {
  headers: protectedHeaders,
});
const installer = await module.default.fetch(installerRequest, validationEnv);
const installerText = await installer.text();
if (
  !installer.ok ||
  !installerText.includes("relaydesk-agent.mjs") ||
  installerText.includes("$shell.Run($realtimeCommand, 0, $false)") ||
  !installerText.includes("up-to-60-FPS realtime engine") ||
  !installerText.includes("installedInstallerPath") ||
  !installerText.includes("electron-v$electronVersion-win32-x64.zip") ||
  !installerText.includes("Invoke-RelayDeskDownload") ||
  !installerText.includes("RelayDesk Agent is online in compatibility mode") ||
  !installerText.includes("Test-Path $installedConfigPath") ||
  !installerText.includes("Register-ScheduledTask") ||
  !installerText.includes("Start-ScheduledTask") ||
  !installerText.includes('Register-RelayDeskStartup $startupTaskName $controlLauncherPath "Highest"') ||
  !installerText.includes('Register-RelayDeskStartup $realtimeTaskName $realtimeLauncherPath "Limited"') ||
  !installerText.includes("RelayDesk Auto HD Agent") ||
  !installerText.includes('$realtimeLauncherPath = Join-Path $installDirectory "start-video-agent.vbs"') ||
  !installerText.includes('$legacyRealtimeLauncherPath = Join-Path $installDirectory "start-realtime-agent.vbs"') ||
  !installerText.includes('InstancesOf("Win32_Process")') ||
  !installerText.includes("CurrentVersion\\Run") ||
  !installerText.includes('DisplayVersion" -Value "1.9.0') ||
  installerText.includes("Get-AuthenticodeSignature") ||
  installerText.indexOf('Start-Process -FilePath $node.Source') > installerText.indexOf('Downloading the realtime video runtime')
) {
  throw new Error("Windows installer is missing startup verification");
}

const repairRequest = new Request("https://example.test/downloads/repair-relaydesk-realtime.ps1", {
  headers: protectedHeaders,
});
const repair = await module.default.fetch(repairRequest, validationEnv);
const repairText = await repair.text();
const repairLauncherName = repairText.match(/\$realtimeLauncherPath = Join-Path \$installDirectory "([^"]+)"/)?.[1];
const repairProcessFragment = repairText.match(/Write-HiddenLauncher \$realtimeLauncherPath \$electronPath \$startupArguments "([^"]+)"/)?.[1];
if (!repair.ok || !repairText.includes("RelayDesk realtime component repaired and ready") || !repairText.includes("renderer.html") || !repairText.includes("Write-EmbeddedFile $agentPath") || repairText.includes("$shell.Run($realtimeCommand, 0, $false)") || !repairText.includes(' + " --show-status"') || !repairText.includes("Register-ScheduledTask") || !repairText.includes("Start-ScheduledTask") || !repairText.includes('Register-RelayDeskStartup $startupTaskName $controlLauncherPath "Highest"') || !repairText.includes('Register-RelayDeskStartup $realtimeTaskName $realtimeLauncherPath "Limited"') || !repairText.includes("RelayDesk Auto HD Agent") || repairLauncherName !== "start-video-agent.vbs" || !repairText.includes('$legacyRealtimeLauncherPath = Join-Path $installDirectory "start-realtime-agent.vbs"') || !repairLauncherName || !repairProcessFragment || repairLauncherName.toLowerCase().includes(repairProcessFragment.toLowerCase()) || !repairText.includes('InstancesOf("Win32_Process")') || !repairText.includes('Write-HiddenLauncher $realtimeLauncherPath $electronPath $startupArguments "realtime-agent"') || !repairText.includes('"System32\\wscript.exe"') || repairText.includes('"System32wscript.exe"') || !repairText.includes("CurrentVersion\\Run") || !repairText.includes('param([switch]$Silent)') || !repairText.includes('status = "rolled_back"') || !repairText.includes("update-rollback") || !repairText.includes("exit 0")) {
  throw new Error("Realtime repair installer did not render");
}

if (!adminHtml.includes('href="/downloads/repair-relaydesk-realtime.ps1"') || !adminHtml.includes("Install operations update") || !adminHtml.includes('id="pointerMode"') || !adminHtml.includes('id="diagnoseRepair"') || !adminHtml.includes('id="downloadDiagnostics"') || !adminHtml.includes('id="streamPacketLoss"') || !adminHtml.includes("Controller") || !adminHtml.includes("Auto HD") || !adminHtml.includes("Relay")) {
  throw new Error("Admin dashboard is missing the existing-device Auto HD updater");
}

const durableConfig = await readFile(new URL("../cloudflare/wrangler.production.toml.example", import.meta.url), "utf8");
if (!durableConfig.includes('name = "SIGNAL_HUB"') || !durableConfig.includes('class_name = "DeviceSignalHub"') || !durableConfig.includes('new_sqlite_classes = ["DeviceSignalHub"]')) {
  throw new Error("The production Durable Object binding and migration template is incomplete");
}

console.log("Worker artifact is valid");
