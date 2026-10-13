#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFile, spawn } from "node:child_process";
import dgram from "node:dgram";
import readline from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

const AGENT_VERSION = "1.9.0";
const configPath = path.resolve(process.argv[2] || path.join(process.cwd(), "config.json"));
const config = JSON.parse(fs.readFileSync(configPath, "utf8").replace(/^\uFEFF/, ""));
const serverUrl = new URL(config.serverUrl);
const runtimeDirectory = path.dirname(configPath);
const statusPath = path.join(runtimeDirectory, "relaydesk-status.json");
const logPath = path.join(runtimeDirectory, "relaydesk-agent.log");
const pausePath = path.join(runtimeDirectory, "relaydesk-paused");
const realtimeDirectory = path.join(runtimeDirectory, "realtime-agent");
const realtimeStatusPath = path.join(runtimeDirectory, "relaydesk-realtime-status.json");
const setupLogPath = path.join(runtimeDirectory, "relaydesk-setup.log");
const updateStatePath = path.join(runtimeDirectory, "relaydesk-update-state.json");
const electronPath = path.join(runtimeDirectory, "electron", "electron.exe");
const controllerTaskName = "RelayDesk Background Agent";
const realtimeTaskName = "RelayDesk Auto HD Agent";
const pollIntervalMs = bounded(config.pollIntervalMs, 500, 10_000, 900);
const heartbeatIntervalMs = bounded(config.heartbeatIntervalMs, 5_000, 60_000, 10_000);
const completedCommands = new Set();

let running = true;
let monitors = [];
let lastHeartbeatAt = 0;
let nextCommandPollAt = 0;
let nextFrameAt = 0;
let nextRealtimeCheckAt = 0;
let nextRealtimeLaunchAt = 0;
let nextUpdateCheckAt = 0;
let updateLaunching = false;
let privacyProcess = null;
let privacyScriptPath = null;
let inputShieldProcess = null;
let inputShieldScriptPath = null;
let inputShieldReadyPath = null;
let operationsData = { inventory: {}, health: {} };
let nextOperationsCollectionAt = 0;
const stream = { active: false, monitorId: "display-0", maxWidth: 1280, quality: 72, fps: 4 };

function bounded(value, min, max, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

function log(message) {
  const line = `${new Date().toISOString()} ${message}`;
  console.log(line);
  try {
    fs.appendFileSync(logPath, `${line}\n`, "utf8");
  } catch {
    // Console logging remains available when the log file cannot be written.
  }
}

function readJsonFile(filename) {
  try { return JSON.parse(fs.readFileSync(filename, "utf8").replace(/^\uFEFF/, "")); } catch { return null; }
}

function tailLog(filename, lines = 30) {
  try {
    return fs.readFileSync(filename, "utf8").split(/\r?\n/).filter(Boolean).slice(-lines).join("\n").replaceAll(config.secret, "[redacted]").slice(-12_000);
  } catch { return ""; }
}

function collectDiagnostics() {
  const controller = readJsonFile(statusPath);
  const realtime = readJsonFile(realtimeStatusPath);
  const update = readJsonFile(updateStatePath);
  return {
    generatedAt: new Date().toISOString(),
    controller: controller ? { state: controller.state, detail: controller.detail, updatedAt: controller.updatedAt, pid: controller.pid } : { state: "missing", detail: "Controller status file is unavailable." },
    autoHd: realtime ? { state: realtime.state, detail: realtime.detail, updatedAt: realtime.updatedAt, pid: realtime.pid } : { state: "missing", detail: "Auto HD status file is unavailable." },
    update: update ? { status: update.status, version: update.version, updatedAt: update.updatedAt, error: update.error } : null,
    recentControllerLog: tailLog(logPath),
    recentSetupLog: tailLog(setupLogPath, 20),
  };
}

function execFileAsync(file, args, options = {}) {
  return new Promise((resolve, reject) => execFile(file, args, { windowsHide: true, timeout: 20_000, maxBuffer: 1024 * 1024, ...options }, (error, stdout, stderr) => {
    if (error) reject(new Error(String(stderr || error.message).trim()));
    else resolve(String(stdout || "").trim());
  }));
}

function writeRuntimeStatus(state, detail = "") {
  try {
    fs.writeFileSync(
      statusPath,
      `${JSON.stringify({ state, detail: String(detail).slice(0, 500), pid: process.pid, agentId: config.agentId || null, updatedAt: new Date().toISOString() }, null, 2)}\n`,
      "utf8",
    );
  } catch {
    // Runtime status is a local diagnostic aid and must not stop the agent.
  }
}

function processIsAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function realtimeAgentHealthy() {
  try {
    const status = JSON.parse(fs.readFileSync(realtimeStatusPath, "utf8").replace(/^\uFEFF/, ""));
    const updatedAt = Date.parse(status.updatedAt);
    return status.state !== "error" && processIsAlive(status.pid) && Number.isFinite(updatedAt) && Date.now() - updatedAt < 45_000;
  } catch {
    return false;
  }
}

function ensureRealtimeAgent() {
  const now = Date.now();
  if (now < nextRealtimeCheckAt) return;
  nextRealtimeCheckAt = now + 5_000;
  if (fs.existsSync(pausePath) || realtimeAgentHealthy()) return;
  if (now < nextRealtimeLaunchAt || !fs.existsSync(electronPath) || !fs.existsSync(path.join(realtimeDirectory, "main.cjs"))) return;
  nextRealtimeLaunchAt = now + 15_000;
  execFile("schtasks.exe", ["/End", "/TN", realtimeTaskName], { windowsHide: true, timeout: 10_000 }, () => {
    execFile("schtasks.exe", ["/Run", "/TN", realtimeTaskName], { windowsHide: true, timeout: 10_000 }, (error, _stdout, stderr) => {
      if (error) log(`Auto HD restart failed: ${String(stderr || error.message).trim()}`);
      else log("Auto HD engine was offline. Restarted its user-session task.");
    });
  });
}

function psQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function runPowerShell(script, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(
      "powershell.exe",
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script],
      {
        windowsHide: true,
        timeout: options.timeout || 60_000,
        maxBuffer: options.maxBuffer || 20 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        if (error) reject(new Error(String(stderr || error.message).trim()));
        else resolve(String(stdout || "").trim());
      },
    );
  });
}

async function ensureControllerStartupTask() {
  const launcherPath = path.join(runtimeDirectory, "start-control-agent.vbs");
  if (!fs.existsSync(launcherPath)) throw new Error("The background controller launcher is missing. Run the RelayDesk repair installer.");
  const script = String.raw`
$ErrorActionPreference = 'Stop'
$taskName = ${psQuote(controllerTaskName)}
if (-not (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue)) {
  $currentUser = [Security.Principal.WindowsIdentity]::GetCurrent().Name
  $wscriptPath = Join-Path $env:WINDIR 'System32\wscript.exe'
  $launcherPath = ${psQuote(launcherPath)}
  $action = New-ScheduledTaskAction -Execute $wscriptPath -Argument ('"' + $launcherPath + '"') -WorkingDirectory ${psQuote(runtimeDirectory)}
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $currentUser
  $principal = New-ScheduledTaskPrincipal -UserId $currentUser -LogonType Interactive -RunLevel Highest
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
  Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'Start RelayDesk background controller in the signed-in Windows session' -Force | Out-Null
}
`;
  await runPowerShell(script, { timeout: 30_000 });
}

function apiUrl(pathname, params = {}) {
  const url = new URL(pathname, serverUrl);
  url.searchParams.set("agentId", config.agentId);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  return url;
}

async function api(pathname, options = {}, params = {}) {
  const headers = new Headers(options.headers || {});
  headers.set("authorization", `Bearer ${config.secret}`);
  const requestOptions = { ...options, headers };
  if (!requestOptions.signal && typeof AbortSignal?.timeout === "function") requestOptions.signal = AbortSignal.timeout(15_000);
  const response = await fetch(apiUrl(pathname, params), requestOptions);
  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`;
    try {
      const data = await response.json();
      detail = data.error || detail;
    } catch {
      // Keep the HTTP status when the response is not JSON.
    }
    const error = new Error(detail);
    error.status = response.status;
    throw error;
  }
  if (response.status === 204) return null;
  return response.json();
}

async function enumerateMonitors() {
  const script = String.raw`
Add-Type -AssemblyName System.Windows.Forms
$items = @()
$index = 0
foreach ($screen in [System.Windows.Forms.Screen]::AllScreens) {
  $items += [PSCustomObject]@{
    id = "display-$index"
    name = if ($screen.Primary) { "Primary display" } else { "Display $($index + 1)" }
    primary = $screen.Primary
    x = $screen.Bounds.X
    y = $screen.Bounds.Y
    width = $screen.Bounds.Width
    height = $screen.Bounds.Height
    scale = 1
  }
  $index++
}
$items | ConvertTo-Json -Compress
`;
  const output = await runPowerShell(script);
  const parsed = output ? JSON.parse(output) : [];
  monitors = Array.isArray(parsed) ? parsed : [parsed];
  if (monitors.length > 1) {
    const left = Math.min(...monitors.map((monitor) => Number(monitor.x || 0)));
    const top = Math.min(...monitors.map((monitor) => Number(monitor.y || 0)));
    const right = Math.max(...monitors.map((monitor) => Number(monitor.x || 0) + Number(monitor.width || 0)));
    const bottom = Math.max(...monitors.map((monitor) => Number(monitor.y || 0) + Number(monitor.height || 0)));
    monitors.push({ id: "all", name: "All displays", primary: false, combined: true, x: left, y: top, width: right - left, height: bottom - top, scale: 1 });
  }
  if (!monitors.some((monitor) => monitor.id === stream.monitorId)) {
    stream.monitorId = monitors.find((monitor) => monitor.primary)?.id || monitors[0]?.id || "display-0";
  }
  return monitors;
}

async function collectOperationsData() {
  if (Date.now() < nextOperationsCollectionAt && operationsData.inventory?.collectedAt) return operationsData;
  nextOperationsCollectionAt = Date.now() + 5 * 60_000;
  const interfaces = os.networkInterfaces();
  const localIps = Object.values(interfaces).flat().filter((entry) => entry && !entry.internal).map((entry) => entry.address);
  const baseInventory = {
    cpu: os.cpus()[0]?.model || "Unknown CPU", cpuCores: os.cpus().length, memoryTotalBytes: os.totalmem(), memoryFreeBytes: os.freemem(),
    osName: os.type(), osVersion: os.release(), architecture: os.arch(), uptimeSeconds: Math.round(os.uptime()), localIps, disks: [], collectedAt: new Date().toISOString(),
  };
  const baseHealth = {
    overall: realtimeAgentHealthy() ? "healthy" : "warning",
    services: [],
    processes: [
      { name: "RelayDesk Controller", state: "running", detail: `PID ${process.pid}` },
      { name: "RelayDesk Auto HD", state: realtimeAgentHealthy() ? "running" : "warning", detail: realtimeAgentHealthy() ? "Capture engine heartbeat is current." : "Capture engine heartbeat is missing or stale." },
    ],
    collectedAt: new Date().toISOString(),
  };
  const script = String.raw`
$ErrorActionPreference = 'Stop'
$os = Get-CimInstance Win32_OperatingSystem
$disks = @(Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | ForEach-Object { [PSCustomObject]@{ name = $_.DeviceID; filesystem = $_.FileSystem; sizeBytes = [long]$_.Size; freeBytes = [long]$_.FreeSpace } })
$taskDefinitions = @(
  [PSCustomObject]@{ name = 'RelayDesk Control Agent'; aliases = @('RelayDesk Background Agent','RelayDesk Control Agent') },
  [PSCustomObject]@{ name = 'RelayDesk Auto HD Agent'; aliases = @('RelayDesk Auto HD Agent') }
)
$tasks = $taskDefinitions | ForEach-Object {
  $definition = $_
  $task = $null
  foreach ($alias in $definition.aliases) {
    $task = Get-ScheduledTask -TaskName $alias -ErrorAction SilentlyContinue
    if ($task) { break }
  }
  if ($task) { [PSCustomObject]@{ name = $definition.name; state = ([string]$task.State).ToLowerInvariant(); detail = 'Windows scheduled task · ' + $task.TaskName } }
  else { [PSCustomObject]@{ name = $definition.name; state = 'missing'; detail = 'Scheduled task not found' } }
}
[PSCustomObject]@{ osName = $os.Caption; osVersion = $os.Version + ' build ' + $os.BuildNumber; disks = $disks; services = $tasks } | ConvertTo-Json -Depth 5 -Compress
`;
  try {
    const extra = JSON.parse(await runPowerShell(script, { timeout: 30_000 }));
    baseInventory.osName = extra.osName || baseInventory.osName;
    baseInventory.osVersion = extra.osVersion || baseInventory.osVersion;
    baseInventory.disks = Array.isArray(extra.disks) ? extra.disks : extra.disks ? [extra.disks] : [];
    baseHealth.services = Array.isArray(extra.services) ? extra.services : extra.services ? [extra.services] : [];
    if (baseHealth.services.some((entry) => !["ready", "running"].includes(String(entry.state).toLowerCase()))) baseHealth.overall = "warning";
  } catch (error) {
    baseHealth.overall = "warning";
    baseHealth.services = [{ name: "Windows health inventory", state: "warning", detail: error.message }];
  }
  operationsData = { inventory: baseInventory, health: baseHealth };
  return operationsData;
}

async function heartbeat() {
  await enumerateMonitors();
  const operations = await collectOperationsData();
  const response = await api("/api/agent/heartbeat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      hostname: os.hostname(),
      platform: `${os.type()} ${os.release()} ${os.arch()}`,
      agentVersion: AGENT_VERSION,
      monitors,
      diagnostics: collectDiagnostics(),
      inventory: operations.inventory,
      health: operations.health,
    }),
  });
  if (response?.selectedMonitorId && monitors.some((monitor) => monitor.id === response.selectedMonitorId)) {
    stream.monitorId = response.selectedMonitorId;
  }
  lastHeartbeatAt = Date.now();
  writeRuntimeStatus("connected", `Connected to ${serverUrl.origin}`);
}

function writeUpdateState(value) {
  try { fs.writeFileSync(updateStatePath, `${JSON.stringify(value, null, 2)}\n`, "utf8"); } catch {}
}

async function checkForUpdate() {
  const now = Date.now();
  if (updateLaunching || now < nextUpdateCheckAt) return;
  nextUpdateCheckAt = now + 6 * 60 * 60_000;
  try {
    const manifest = await api("/api/agent/update-manifest", {}, { currentVersion: AGENT_VERSION });
    if (!manifest?.available || !manifest.version || !manifest.sha256) return;
    const previous = readJsonFile(updateStatePath);
    if (previous?.version === manifest.version && ["applying", "rolled_back"].includes(previous.status) && now - Date.parse(previous.updatedAt || 0) < 6 * 60 * 60_000) {
      log(`Automatic update ${manifest.version} is cooling down after an earlier attempt.`);
      return;
    }
    updateLaunching = true;
    const response = await fetch(apiUrl("/api/agent/update", { version: manifest.version }), {
      headers: { authorization: `Bearer ${config.secret}` }, signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) throw new Error(`Update download failed (${response.status}).`);
    const bytes = Buffer.from(await response.arrayBuffer());
    const actualHash = createHash("sha256").update(bytes).digest("hex");
    if (actualHash.toLowerCase() !== String(manifest.sha256).toLowerCase()) throw new Error("The automatic update failed integrity verification.");
    const updatePath = path.join(os.tmpdir(), `RelayDesk-Update-${manifest.version.replace(/[^0-9A-Za-z._-]/g, "-")}.ps1`);
    fs.writeFileSync(updatePath, bytes);
    writeUpdateState({ status: "applying", version: manifest.version, previousVersion: AGENT_VERSION, updatedAt: new Date().toISOString() });
    log(`Verified RelayDesk ${manifest.version}. Starting the background update with automatic rollback.`);
    const child = spawn("powershell.exe", ["-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", updatePath, "-Silent"], {
      detached: true, windowsHide: true, stdio: "ignore",
    });
    child.unref();
    setTimeout(() => process.exit(0), 1200).unref();
  } catch (error) {
    updateLaunching = false;
    nextUpdateCheckAt = Date.now() + 60 * 60_000;
    log(`Automatic update check failed: ${error.message}`);
  }
}

async function diagnoseAndRepair() {
  const before = collectDiagnostics();
  let taskDetail = "Controller startup and Auto HD tasks verified.";
  let controllerTaskHealthy = true;
  try { await ensureControllerStartupTask(); }
  catch (error) { controllerTaskHealthy = false; taskDetail = `Controller startup task could not be repaired: ${error.message}`; }
  try { await execFileAsync("schtasks.exe", ["/End", "/TN", realtimeTaskName]); } catch {}
  try { await execFileAsync("schtasks.exe", ["/Run", "/TN", realtimeTaskName]); }
  catch (error) { taskDetail = `${taskDetail} Auto HD task could not restart: ${error.message}`; }
  await delay(5000);
  nextRealtimeCheckAt = 0;
  nextRealtimeLaunchAt = 0;
  ensureRealtimeAgent();
  await delay(1500);
  const after = collectDiagnostics();
  const healthy = controllerTaskHealthy && realtimeAgentHealthy();
  log(`Diagnostics repair completed: ${healthy ? "Controller startup and Auto HD healthy" : taskDetail}`);
  lastHeartbeatAt = 0;
  return { healthy, taskDetail, before: { controller: before.controller, autoHd: before.autoHd }, after: { controller: after.controller, autoHd: after.autoHd } };
}

const captureWorkerScript = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1

while (($line = [Console]::In.ReadLine()) -ne $null) {
  $source = $null
  $target = $null
  $graphics = $null
  $draw = $null
  $parameters = $null
  $memory = $null
  $ownsTarget = $false
  try {
    $request = $line | ConvertFrom-Json
    $screens = [System.Windows.Forms.Screen]::AllScreens
    if ($screens.Length -eq 0) { throw 'Windows did not report an interactive display.' }
    $requestedIndex = [int]$request.index
    if ($requestedIndex -lt 0) { $bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen }
    else { $index = [Math]::Max(0, [Math]::Min($requestedIndex, $screens.Length - 1)); $bounds = $screens[$index].Bounds }
    $source = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height, ([System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
    $graphics = [System.Drawing.Graphics]::FromImage($source)
    $graphics.CopyFromScreen($bounds.Left, $bounds.Top, 0, 0, $bounds.Size, [System.Drawing.CopyPixelOperation]::SourceCopy)
    $graphics.Dispose()
    $graphics = $null

    $maxWidth = [Math]::Max(0, [Math]::Min(3840, [int]$request.maxWidth))
    if ($maxWidth -gt 0 -and $source.Width -gt $maxWidth) {
      $targetHeight = [Math]::Max(1, [int]([double]$source.Height * $maxWidth / $source.Width))
      $target = New-Object System.Drawing.Bitmap $maxWidth, $targetHeight, ([System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
      $ownsTarget = $true
      $draw = [System.Drawing.Graphics]::FromImage($target)
      $draw.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighSpeed
      $draw.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBilinear
      $draw.DrawImage($source, 0, 0, $maxWidth, $targetHeight)
      $draw.Dispose()
      $draw = $null
    } else {
      $target = $source
    }

    $quality = [Math]::Max(35, [Math]::Min(92, [int]$request.quality))
    $parameters = New-Object System.Drawing.Imaging.EncoderParameters 1
    $parameters.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]$quality)
    $memory = New-Object System.IO.MemoryStream
    $target.Save($memory, $codec, $parameters)
    [Console]::Out.WriteLine('OK ' + [Convert]::ToBase64String($memory.ToArray()))
    [Console]::Out.Flush()
  } catch {
    $message = [string]$_.Exception.Message
    [Console]::Out.WriteLine('ERR ' + ($message -replace '[\r\n]+', ' '))
    [Console]::Out.Flush()
  } finally {
    if ($graphics) { $graphics.Dispose() }
    if ($draw) { $draw.Dispose() }
    if ($parameters) { $parameters.Dispose() }
    if ($memory) { $memory.Dispose() }
    if ($ownsTarget -and $target) { $target.Dispose() }
    if ($source) { $source.Dispose() }
  }
}
`;

class PersistentCaptureWorker {
  constructor() {
    this.child = null;
    this.pending = null;
  }

  start() {
    if (this.child && !this.child.killed) return;
    const encoded = Buffer.from(captureWorkerScript, "utf16le").toString("base64");
    const child = spawn(
      "powershell.exe",
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
      { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] },
    );
    this.child = child;
    const lines = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
    lines.on("line", (line) => {
      if (child !== this.child || !this.pending) return;
      if (!line.startsWith("OK ") && !line.startsWith("ERR ")) return;
      const pending = this.pending;
      this.pending = null;
      clearTimeout(pending.timer);
      if (line.startsWith("OK ")) pending.resolve(Buffer.from(line.slice(3), "base64"));
      else pending.reject(new Error(line.slice(4) || "Screen capture failed."));
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr = `${stderr}${chunk}`.slice(-2000);
    });
    const failed = (error) => {
      if (child !== this.child) return;
      this.child = null;
      if (!this.pending) return;
      const pending = this.pending;
      this.pending = null;
      clearTimeout(pending.timer);
      pending.reject(error instanceof Error ? error : new Error(String(error)));
    };
    child.on("error", failed);
    child.on("exit", (code) => failed(new Error(stderr.trim() || `Screen capture worker stopped (${code ?? "unknown"}).`)));
  }

  capture(request) {
    if (this.pending) return Promise.reject(new Error("A screen capture is already in progress."));
    this.start();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (!this.pending) return;
        this.pending = null;
        const child = this.child;
        this.child = null;
        child?.kill();
        reject(new Error("Screen capture timed out."));
      }, 20_000);
      this.pending = { resolve, reject, timer };
      this.child.stdin.write(`${JSON.stringify(request)}\n`, (error) => {
        if (!error || !this.pending) return;
        const pending = this.pending;
        this.pending = null;
        clearTimeout(pending.timer);
        reject(error);
      });
    });
  }

  stop() {
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.reject(new Error("Screen capture worker stopped."));
      this.pending = null;
    }
    const child = this.child;
    this.child = null;
    child?.kill();
  }
}

const captureWorker = new PersistentCaptureWorker();

async function captureMonitor(monitorId, maxWidth, quality) {
  const index = monitorId === "all" ? -1 : Math.max(0, Number(String(monitorId || "display-0").replace(/\D/g, "")) || 0);
  return captureWorker.capture({
    index,
    maxWidth: Math.round(bounded(maxWidth, 0, 3840, 1280)),
    quality: Math.round(bounded(quality, 35, 92, 72)),
  });
}

async function postFrame(force = false) {
  if (fs.existsSync(pausePath)) return;
  if (!force && !stream.active) return;
  const startedAt = Date.now();
  const jpeg = await captureMonitor(stream.monitorId, stream.maxWidth, stream.quality);
  if (fs.existsSync(pausePath)) return;
  await api(
    "/api/agent/frame",
    {
      method: "POST",
      headers: { "content-type": "image/jpeg", "x-captured-at": String(Date.now()) },
      body: jpeg,
    },
    { monitorId: stream.monitorId },
  );
  const frameInterval = Math.max(100, Math.round(1000 / bounded(stream.fps, 1, 8, 4)));
  nextFrameAt = Math.max(Date.now() + 20, startedAt + frameInterval);
}

function monitorIndex(monitorId) {
  if (monitorId === "all") return -1;
  return Math.max(0, Number(String(monitorId || stream.monitorId).replace(/\D/g, "")) || 0);
}

async function pointerAction(payload) {
  const x = bounded(payload.x, 0, 1, 0.5);
  const y = bounded(payload.y, 0, 1, 0.5);
  const index = monitorIndex(stream.monitorId);
  const button = ["left", "right", "middle"].includes(payload.button) ? payload.button : "left";
  const flags = button === "right" ? { down: "0x0008", up: "0x0010" } : button === "middle" ? { down: "0x0020", up: "0x0040" } : { down: "0x0002", up: "0x0004" };
  const action = String(payload.action || "click");
  const events = action === "move" ? "" : action === "down" ? `[RelayDeskPointer]::mouse_event(${flags.down}, 0, 0, 0, [UIntPtr]::Zero)` : action === "up" ? `[RelayDeskPointer]::mouse_event(${flags.up}, 0, 0, 0, [UIntPtr]::Zero)` : action === "double-click" ? `[RelayDeskPointer]::mouse_event(${flags.down}, 0, 0, 0, [UIntPtr]::Zero); [RelayDeskPointer]::mouse_event(${flags.up}, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 80; [RelayDeskPointer]::mouse_event(${flags.down}, 0, 0, 0, [UIntPtr]::Zero); [RelayDeskPointer]::mouse_event(${flags.up}, 0, 0, 0, [UIntPtr]::Zero)` : `[RelayDeskPointer]::mouse_event(${flags.down}, 0, 0, 0, [UIntPtr]::Zero); [RelayDeskPointer]::mouse_event(${flags.up}, 0, 0, 0, [UIntPtr]::Zero)`;
  const boundsScript = index < 0 ? "$screenBounds = [System.Windows.Forms.SystemInformation]::VirtualScreen" : `$screen = $screens[[Math]::Min(${index}, $screens.Length - 1)]; $screenBounds = $screen.Bounds`;
  const script = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class RelayDeskPointer {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(int flags, int dx, int dy, int data, UIntPtr extra);
}
"@
$screens = [System.Windows.Forms.Screen]::AllScreens
${boundsScript}
$x = [int]($screenBounds.Left + (($screenBounds.Width - 1) * ${x}))
$y = [int]($screenBounds.Top + (($screenBounds.Height - 1) * ${y}))
[RelayDeskPointer]::SetCursorPos($x, $y) | Out-Null
${events}
`;
  await runPowerShell(script);
}

async function wheelScroll(deltaX, deltaY) {
  const vertical = Math.round(bounded(deltaY, -2400, 2400, 0));
  const horizontal = Math.round(bounded(deltaX, -2400, 2400, 0));
  await runPowerShell(`Add-Type @"
using System; using System.Runtime.InteropServices;
public static class RelayDeskWheel { [DllImport("user32.dll")] public static extern void mouse_event(int flags, int dx, int dy, int data, UIntPtr extra); }
"@; if (${vertical} -ne 0) { [RelayDeskWheel]::mouse_event(0x0800,0,0,${vertical},[UIntPtr]::Zero) }; if (${horizontal} -ne 0) { [RelayDeskWheel]::mouse_event(0x1000,0,0,${horizontal},[UIntPtr]::Zero) }`);
}

function escapeSendKeys(value) {
  return String(value).replace(/[+^%~(){}\[\]]/g, (character) => `{${character}}`);
}

async function typeText(text) {
  const value = escapeSendKeys(String(text || "").slice(0, 2000));
  await runPowerShell(`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait(${psQuote(value)})`);
}

async function sendKey(key) {
  const map = {
    ENTER: "{ENTER}", TAB: "{TAB}", ESC: "{ESC}", BACKSPACE: "{BACKSPACE}", DELETE: "{DELETE}",
    INSERT: "{INSERT}", HOME: "{HOME}", END: "{END}", PAGEUP: "{PGUP}", PAGEDOWN: "{PGDN}",
    UP: "{UP}", DOWN: "{DOWN}", LEFT: "{LEFT}", RIGHT: "{RIGHT}", SPACE: " ",
    "CTRL+C": "^c", "CTRL+V": "^v", "CTRL+A": "^a", "CTRL+X": "^x", "ALT+TAB": "%{TAB}",
  };
  const normalized = String(key || "").toUpperCase();
  const sequence = map[normalized] || (/^F(?:[1-9]|1[0-2])$/.test(normalized) ? `{${normalized}}` : /^[A-Z0-9]$/.test(normalized) ? normalized : null);
  if (!sequence) throw new Error("Unsupported keyboard command.");
  await runPowerShell(`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait(${psQuote(sequence)})`);
}

async function sendKeyState(key, pressed) {
  const normalized = String(key || "").toUpperCase();
  const virtualKeys = { CTRL: 0x11, ALT: 0x12, SHIFT: 0x10, WIN: 0x5b, ENTER: 0x0d, TAB: 0x09, ESC: 0x1b, BACKSPACE: 0x08, DELETE: 0x2e, INSERT: 0x2d, HOME: 0x24, END: 0x23, PAGEUP: 0x21, PAGEDOWN: 0x22, UP: 0x26, DOWN: 0x28, LEFT: 0x25, RIGHT: 0x27, SPACE: 0x20 };
  let virtualKey = virtualKeys[normalized];
  if (virtualKey == null && /^[A-Z0-9]$/.test(normalized)) virtualKey = normalized.charCodeAt(0);
  if (virtualKey == null && /^F(?:[1-9]|1[0-2])$/.test(normalized)) virtualKey = 0x6f + Number(normalized.slice(1));
  if (virtualKey == null) throw new Error("Unsupported key state command.");
  await runPowerShell(`Add-Type @"
using System; using System.Runtime.InteropServices;
public static class RelayDeskKey { [DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, int flags, UIntPtr extra); }
"@; [RelayDeskKey]::keybd_event(${virtualKey},0,${pressed ? 0 : 2},[UIntPtr]::Zero)`);
}

async function sendSecureAttention() {
  const candidates = [path.join(runtimeDirectory, "RelayDesk.SendSAS.exe"), path.join(process.env.SystemRoot || "C:\\Windows", "System32", "RelayDesk.SendSAS.exe")];
  const helper = candidates.find((candidate) => fs.existsSync(candidate));
  if (!helper) throw new Error("Secure Ctrl+Alt+Delete requires the signed RelayDesk SendSAS helper. Install the native agent package to enable it.");
  await execFileAsync(helper, [], { timeout: 15_000, windowsHide: true });
}

async function promptLocalApproval(title, message, timeoutSeconds = 45) {
  const timeout = Math.round(bounded(timeoutSeconds, 10, 90, 45));
  const script = `$shell = New-Object -ComObject WScript.Shell; $result = $shell.Popup(${psQuote(message)}, ${timeout}, ${psQuote(title)}, 4 + 48); Write-Output $result`;
  const result = await runPowerShell(script, { timeout: (timeout + 10) * 1000 });
  return Number(result.trim()) === 6;
}

function privacyOverlayScript(durationSeconds) {
  return `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class RelayDeskWindowAffinity {
  [DllImport("user32.dll")] public static extern bool SetWindowDisplayAffinity(IntPtr hWnd, uint affinity);
}
"@
[System.Windows.Forms.Application]::EnableVisualStyles()
$forms = New-Object System.Collections.Generic.List[System.Windows.Forms.Form]
foreach ($screen in [System.Windows.Forms.Screen]::AllScreens) {
  $form = New-Object System.Windows.Forms.Form
  $form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
  $form.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
  $form.Bounds = $screen.Bounds
  $form.TopMost = $true
  $form.ShowInTaskbar = $true
  $form.Text = 'RelayDesk Privacy Shield'
  $form.BackColor = [System.Drawing.Color]::Black
  $form.KeyPreview = $true
  $indicator = New-Object System.Windows.Forms.Panel
  $indicator.Size = New-Object System.Drawing.Size(10, 10)
  $indicator.Location = New-Object System.Drawing.Point(($form.ClientSize.Width - 18), ($form.ClientSize.Height - 18))
  $indicator.Anchor = [System.Windows.Forms.AnchorStyles]::Bottom -bor [System.Windows.Forms.AnchorStyles]::Right
  $indicator.BackColor = [System.Drawing.Color]::FromArgb(88, 224, 181)
  $form.Controls.Add($indicator)
  $form.Add_Shown({ [RelayDeskWindowAffinity]::SetWindowDisplayAffinity($this.Handle, 0x00000011) | Out-Null })
  $form.Add_KeyDown({ if ($_.KeyCode -eq [System.Windows.Forms.Keys]::Escape) { [System.Windows.Forms.Application]::Exit() } })
  $forms.Add($form)
  $form.Show()
}
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = ${Math.round(bounded(durationSeconds, 10, 300, 300)) * 1000}
$timer.Add_Tick({ $timer.Stop(); [System.Windows.Forms.Application]::Exit() })
$timer.Start()
[System.Windows.Forms.Application]::Run()
`;
}

async function stopPrivacyScreen() {
  if (privacyProcess && !privacyProcess.killed) privacyProcess.kill();
  privacyProcess = null;
  if (privacyScriptPath) await fs.promises.unlink(privacyScriptPath).catch(() => {});
  privacyScriptPath = null;
}

async function enablePrivacyScreen(durationSeconds) {
  const preauthorized = config.capabilities?.unattendedPrivacyControls === true && config.safety?.preauthorizedAtInstallation === true;
  if (!config.capabilities?.privacyScreenWithLocalApproval && !preauthorized) throw new Error("Privacy screen is disabled in this agent configuration.");
  if (privacyProcess && !privacyProcess.killed) return;
  if (!preauthorized) {
    const approved = await promptLocalApproval(
      "RelayDesk privacy request",
      `Your support technician requests a privacy screen for up to ${Math.ceil(durationSeconds / 60)} minutes.\n\nPress Esc at any time to restore your display.\n\nAllow this request?`,
    );
    if (!approved) {
      const error = new Error("The remote user declined or did not answer the privacy-screen request.");
      error.denied = true;
      throw error;
    }
  }
  privacyScriptPath = path.join(os.tmpdir(), `relaydesk-privacy-${process.pid}.ps1`);
  await fs.promises.writeFile(privacyScriptPath, privacyOverlayScript(durationSeconds), "utf8");
  privacyProcess = spawn("powershell.exe", ["-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", privacyScriptPath], {
    windowsHide: true,
    stdio: "ignore",
  });
  privacyProcess.once("exit", () => {
    privacyProcess = null;
    if (privacyScriptPath) fs.promises.unlink(privacyScriptPath).catch(() => {});
    privacyScriptPath = null;
  });
}

function inputShieldScript(durationSeconds, readyPath) {
  return `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @"
using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;

public static class RelayDeskInputFilter {
  private const int WH_KEYBOARD_LL = 13;
  private const int WH_MOUSE_LL = 14;
  private const uint LLKHF_INJECTED = 0x10;
  private const uint LLMHF_INJECTED = 0x01;
  private delegate IntPtr HookProc(int code, IntPtr message, IntPtr data);
  private static readonly HookProc KeyboardProc = KeyboardHook;
  private static readonly HookProc MouseProc = MouseHook;
  private static IntPtr keyboardHook = IntPtr.Zero;
  private static IntPtr mouseHook = IntPtr.Zero;

  [StructLayout(LayoutKind.Sequential)] private struct Point { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)] private struct KeyboardData { public uint vkCode; public uint scanCode; public uint flags; public uint time; public UIntPtr extraInfo; }
  [StructLayout(LayoutKind.Sequential)] private struct MouseData { public Point point; public uint mouseData; public uint flags; public uint time; public UIntPtr extraInfo; }

  [DllImport("user32.dll", SetLastError = true)] private static extern IntPtr SetWindowsHookEx(int hookId, HookProc callback, IntPtr module, uint threadId);
  [DllImport("user32.dll", SetLastError = true)] private static extern bool UnhookWindowsHookEx(IntPtr hook);
  [DllImport("user32.dll")] private static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr message, IntPtr data);
  [DllImport("kernel32.dll", CharSet = CharSet.Auto)] private static extern IntPtr GetModuleHandle(string moduleName);

  private static IntPtr KeyboardHook(int code, IntPtr message, IntPtr data) {
    if (code >= 0) {
      KeyboardData item = (KeyboardData)Marshal.PtrToStructure(data, typeof(KeyboardData));
      if ((item.flags & LLKHF_INJECTED) == 0) return (IntPtr)1;
    }
    return CallNextHookEx(keyboardHook, code, message, data);
  }

  private static IntPtr MouseHook(int code, IntPtr message, IntPtr data) {
    if (code >= 0) {
      MouseData item = (MouseData)Marshal.PtrToStructure(data, typeof(MouseData));
      if ((item.flags & LLMHF_INJECTED) == 0) return (IntPtr)1;
    }
    return CallNextHookEx(mouseHook, code, message, data);
  }

  public static void Run(int seconds, string readyPath) {
    try {
      using (Process process = Process.GetCurrentProcess())
      using (ProcessModule module = process.MainModule) {
        IntPtr handle = GetModuleHandle(module.ModuleName);
        keyboardHook = SetWindowsHookEx(WH_KEYBOARD_LL, KeyboardProc, handle, 0);
        mouseHook = SetWindowsHookEx(WH_MOUSE_LL, MouseProc, handle, 0);
      }
      if (keyboardHook == IntPtr.Zero || mouseHook == IntPtr.Zero) throw new Win32Exception(Marshal.GetLastWin32Error(), "Windows could not start the RelayDesk local-input filter.");
      File.WriteAllText(readyPath, "ready");
      Timer timer = new Timer();
      timer.Interval = Math.Max(1000, seconds * 1000);
      timer.Tick += delegate { timer.Stop(); Application.ExitThread(); };
      timer.Start();
      Application.Run();
    } finally {
      if (keyboardHook != IntPtr.Zero) UnhookWindowsHookEx(keyboardHook);
      if (mouseHook != IntPtr.Zero) UnhookWindowsHookEx(mouseHook);
    }
  }
}
"@ -ReferencedAssemblies System.Windows.Forms
[RelayDeskInputFilter]::Run(${Math.round(bounded(durationSeconds, 5, 30, 30))}, ${psQuote(readyPath)})
`;
}

async function stopLocalInputPause() {
  if (inputShieldProcess && !inputShieldProcess.killed) inputShieldProcess.kill();
  inputShieldProcess = null;
  await Promise.all([inputShieldScriptPath, inputShieldReadyPath].filter(Boolean).map((item) => fs.promises.unlink(item).catch(() => {})));
  inputShieldScriptPath = null;
  inputShieldReadyPath = null;
}

async function pauseLocalInput(durationSeconds) {
  const preauthorized = config.capabilities?.unattendedPrivacyControls === true && config.safety?.preauthorizedAtInstallation === true;
  if (!config.capabilities?.localInputPauseWithLocalApproval && !preauthorized) throw new Error("Local input pause is disabled in this agent configuration.");
  if (privacyProcess && !privacyProcess.killed) throw new Error("Local input cannot be paused while the privacy screen is active.");
  const duration = Math.round(bounded(durationSeconds, 5, 30, 30));
  if (!preauthorized) {
    const approved = await promptLocalApproval(
      "RelayDesk input request",
      `Your support technician requests pausing this computer's local mouse and keyboard for ${duration} seconds.\n\nInput restores automatically. Press Ctrl+Alt+Delete for emergency recovery.\n\nAllow this request?`,
    );
    if (!approved) {
      const error = new Error("The remote user declined or did not answer the local-input request.");
      error.denied = true;
      throw error;
    }
  }
  await stopLocalInputPause();
  const nonce = `${process.pid}-${Date.now()}`;
  const scriptPath = path.join(os.tmpdir(), `relaydesk-input-${nonce}.ps1`);
  const readyPath = path.join(os.tmpdir(), `relaydesk-input-${nonce}.ready`);
  inputShieldScriptPath = scriptPath;
  inputShieldReadyPath = readyPath;
  await fs.promises.writeFile(scriptPath, inputShieldScript(duration, readyPath), "utf8");
  const child = spawn("powershell.exe", ["-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", scriptPath], { windowsHide: true, stdio: "ignore" });
  inputShieldProcess = child;
  child.once("exit", () => {
    if (inputShieldProcess === child) {
      inputShieldProcess = null;
      if (inputShieldScriptPath === scriptPath) inputShieldScriptPath = null;
      if (inputShieldReadyPath === readyPath) inputShieldReadyPath = null;
    }
    [scriptPath, readyPath].forEach((item) => fs.promises.unlink(item).catch(() => {}));
  });
  const deadline = Date.now() + 5000;
  while (!fs.existsSync(readyPath) && Date.now() < deadline && child.exitCode == null) await delay(100);
  if (!fs.existsSync(readyPath)) {
    child.kill();
    throw new Error("Windows could not start the RelayDesk local-input filter.");
  }
  log(`Local physical input paused for ${duration} seconds; injected RelayDesk input remains enabled.`);
  return { durationSeconds: duration, emergencyRecovery: "Ctrl+Alt+Delete" };
}

async function setClipboard(text) {
  const approved = await promptLocalApproval(
    "RelayDesk clipboard request",
    "Your support technician wants to place text on this computer's clipboard. Allow this request?",
  );
  if (!approved) {
    const error = new Error("The remote user declined or did not answer the clipboard request.");
    error.denied = true;
    throw error;
  }
  await runPowerShell(`Set-Clipboard -Value ${psQuote(String(text || "").slice(0, 10_000))}`);
}

function transferFilename(value) {
  const leaf = path.basename(String(value || "RelayDesk-file")).replace(/[<>:"|?*\u0000-\u001f]/g, "-").replace(/[. ]+$/g, "").slice(0, 180);
  return leaf || "RelayDesk-file";
}

async function downloadTransferToDevice(payload) {
  const transferId = String(payload.transferId || "");
  if (!/^transfer_[a-f0-9]+$/i.test(transferId)) throw new Error("The file transfer identifier is invalid.");
  const response = await fetch(apiUrl("/api/agent/files/download", { transferId }), { headers: { authorization: `Bearer ${config.secret}` }, signal: AbortSignal.timeout(60_000) });
  if (!response.ok) { const problem = await response.json().catch(() => ({})); throw new Error(problem.error || `File download failed (${response.status}).`); }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > 50 * 1024 * 1024) throw new Error("The transferred file is empty or exceeds the 50 MB limit.");
  const actualHash = createHash("sha256").update(bytes).digest("hex");
  if (payload.sha256 && actualHash.toLowerCase() !== String(payload.sha256).toLowerCase()) throw new Error("The transferred file failed integrity verification.");
  const destinationDirectory = path.join(os.homedir(), "Downloads", "RelayDesk Transfers");
  await fs.promises.mkdir(destinationDirectory, { recursive: true });
  const filename = transferFilename(payload.filename);
  let destination = path.join(destinationDirectory, filename);
  if (fs.existsSync(destination)) destination = path.join(destinationDirectory, `${path.parse(filename).name}-${Date.now()}${path.extname(filename)}`);
  const temporary = `${destination}.relaydesk-part`;
  await fs.promises.writeFile(temporary, bytes, { mode: 0o600 });
  await fs.promises.rename(temporary, destination);
  log(`Secure file received: ${destination}`);
  return { destination, sizeBytes: bytes.length, sha256: actualHash };
}

async function uploadTransferFromDevice(payload) {
  const transferId = String(payload.transferId || ""); const remotePath = path.resolve(String(payload.remotePath || ""));
  if (!/^transfer_[a-f0-9]+$/i.test(transferId)) throw new Error("The file transfer identifier is invalid.");
  const protectedDirectory = path.resolve(runtimeDirectory).toLowerCase(); const normalized = remotePath.toLowerCase();
  if (normalized === configPath.toLowerCase() || normalized === protectedDirectory || normalized.startsWith(`${protectedDirectory}${path.sep}`)) throw new Error("RelayDesk installation files and credentials cannot be transferred.");
  const stat = await fs.promises.stat(remotePath);
  if (!stat.isFile()) throw new Error("The requested path is not a file.");
  if (!stat.size || stat.size > 50 * 1024 * 1024) throw new Error("The requested file is empty or exceeds the 50 MB limit.");
  const approved = await promptLocalApproval("RelayDesk file transfer", `Your technician requested ${path.basename(remotePath)} (${(stat.size / 1024 / 1024).toFixed(1)} MB). Allow this file to be uploaded?`, 60);
  if (!approved) { const error = new Error("The remote user declined or did not answer the file transfer request."); error.denied = true; throw error; }
  const bytes = await fs.promises.readFile(remotePath);
  const response = await fetch(apiUrl("/api/agent/files/upload"), { method: "POST", headers: { authorization: `Bearer ${config.secret}`, "content-type": "application/octet-stream", "content-length": String(bytes.length), "x-relaydesk-transfer-id": transferId }, body: bytes, signal: AbortSignal.timeout(60_000) });
  if (!response.ok) { const problem = await response.json().catch(() => ({})); throw new Error(problem.error || `File upload failed (${response.status}).`); }
  log(`Secure file uploaded with local approval: ${path.basename(remotePath)}`);
  return { sizeBytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}

async function schedulePowerAction(action, delaySeconds) {
  const delayValue = Math.round(bounded(delaySeconds, 30, 300, 60));
  const restart = action === "restart";
  await execFileAsync("shutdown.exe", [restart ? "/r" : "/s", "/t", String(delayValue), "/d", "p:4:1", "/c", `RelayDesk technician scheduled this ${restart ? "restart" : "shutdown"}. You can cancel from the RelayDesk notice.`]);
  const promptSeconds = Math.max(10, delayValue - 5);
  const script = `$shell = New-Object -ComObject WScript.Shell; $result = $shell.Popup(${psQuote(`RelayDesk scheduled this computer to ${restart ? "restart" : "shut down"} in ${delayValue} seconds. Select Yes to cancel.`)}, ${promptSeconds}, 'RelayDesk power action', 4 + 48); if ($result -eq 6) { & shutdown.exe /a | Out-Null }`;
  const child = spawn("powershell.exe", ["-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-Command", script], { detached: true, windowsHide: true, stdio: "ignore" });
  child.unref();
  log(`System ${action} scheduled in ${delayValue} seconds with a local cancellation window.`);
  return { action, delaySeconds: delayValue, localCancelAvailable: true };
}

const approvedOperationScripts = {
  "inventory-refresh": `$ProgressPreference='SilentlyContinue'; Get-ComputerInfo | Select-Object WindowsProductName,WindowsVersion,OsArchitecture,CsName,CsTotalPhysicalMemory | ConvertTo-Json -Compress`,
  "process-list": `$ProgressPreference='SilentlyContinue'; Get-Process | Sort-Object CPU -Descending | Select-Object -First 100 Id,ProcessName,CPU,WorkingSet64,StartTime -ErrorAction SilentlyContinue | ConvertTo-Json -Compress`,
  "service-list": `$ProgressPreference='SilentlyContinue'; Get-Service | Sort-Object Status,DisplayName | Select-Object -First 250 Name,DisplayName,Status,StartType | ConvertTo-Json -Compress`,
  "installed-apps": `$ProgressPreference='SilentlyContinue'; Get-ItemProperty HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*,HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\* -ErrorAction SilentlyContinue | Where-Object DisplayName | Sort-Object DisplayName | Select-Object -First 500 DisplayName,DisplayVersion,Publisher,InstallDate | ConvertTo-Json -Compress`,
  "event-log-summary": `$ProgressPreference='SilentlyContinue'; Get-WinEvent -FilterHashtable @{LogName='System';Level=1,2,3;StartTime=(Get-Date).AddHours(-24)} -MaxEvents 40 -ErrorAction SilentlyContinue | Select-Object TimeCreated,Id,ProviderName,LevelDisplayName,Message | ConvertTo-Json -Depth 3 -Compress`,
  "windows-update-scan": `$ProgressPreference='SilentlyContinue'; $s=New-Object -ComObject Microsoft.Update.Session; $r=$s.CreateUpdateSearcher().Search("IsInstalled=0 and Type='Software'"); [pscustomobject]@{Pending=$r.Updates.Count;Titles=@($r.Updates|Select-Object -First 25 -ExpandProperty Title)} | ConvertTo-Json -Depth 3 -Compress`,
  "device-manager-warnings": `$ProgressPreference='SilentlyContinue'; Get-CimInstance Win32_PnPEntity | Where-Object ConfigManagerErrorCode -ne 0 | Select-Object Name,PNPDeviceID,ConfigManagerErrorCode | ConvertTo-Json -Compress`,
  "network-diagnostics": `$ProgressPreference='SilentlyContinue'; Get-NetAdapter -ErrorAction SilentlyContinue | Select-Object Name,InterfaceDescription,Status,LinkSpeed,MacAddress | ConvertTo-Json -Compress`,
  "disk-health": `$ProgressPreference='SilentlyContinue'; Get-PhysicalDisk -ErrorAction SilentlyContinue | Select-Object FriendlyName,MediaType,HealthStatus,OperationalStatus,Size | ConvertTo-Json -Compress`,
  "flush-dns": `Clear-DnsClientCache; [pscustomobject]@{Cleared=$true;At=(Get-Date).ToUniversalTime().ToString('o')} | ConvertTo-Json -Compress`,
  "repair-relaydesk": `$ProgressPreference='SilentlyContinue'; $tasks=@('RelayDesk Background Agent','RelayDesk Auto HD Agent'); foreach($task in $tasks){ & schtasks.exe /Run /TN $task | Out-Null }; [pscustomobject]@{Tasks=$tasks;RestartRequested=$true} | ConvertTo-Json -Compress`,
};

async function runApprovedOperation(operationType, timeoutSeconds) {
  const script = approvedOperationScripts[operationType];
  if (!script) throw new Error("This operation is not approved by the RelayDesk policy.");
  const output = await runPowerShell(script, { timeout: Math.round(bounded(timeoutSeconds, 5, 120, 60)) * 1000 });
  let parsed;
  try { parsed = JSON.parse(output.trim() || "null"); } catch { parsed = { output: output.trim().slice(0, 12_000) }; }
  const serialized = JSON.stringify(parsed);
  if (serialized.length > 40_000) parsed = { truncated: true, output: serialized.slice(0, 40_000) };
  return { operationType, completedAt: new Date().toISOString(), result: parsed };
}

async function sendWakeOnLan(payload) {
  const mac = String(payload.macAddress || "").replace(/[^0-9a-f]/gi, "");
  if (mac.length !== 12) throw new Error("The Wake-on-LAN MAC address is invalid.");
  const macBytes = Buffer.from(mac, "hex");
  const packet = Buffer.concat([Buffer.alloc(6, 0xff), ...Array.from({ length: 16 }, () => macBytes)]);
  const address = String(payload.broadcastAddress || "255.255.255.255");
  const retries = Math.round(bounded(payload.retries, 1, 5, 3));
  const socket = dgram.createSocket("udp4");
  await new Promise((resolve, reject) => {
    socket.once("error", reject);
    socket.bind(() => { socket.setBroadcast(true); resolve(); });
  });
  try {
    for (let attempt = 0; attempt < retries; attempt += 1) {
      await new Promise((resolve, reject) => socket.send(packet, 9, address, (error) => error ? reject(error) : resolve()));
      if (attempt + 1 < retries) await delay(350);
    }
  } finally { socket.close(); }
  return { macAddress: payload.macAddress, broadcastAddress: address, attempts: retries, sentAt: new Date().toISOString() };
}

async function result(commandId, status, message, data) {
  await api("/api/agent/results", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ commandId, status, message, data }),
  });
}

async function executeCommand(command) {
  const requestedSafetyRelease = ["privacy-screen", "local-input"].includes(command.type) && command.payload?.enabled === false;
  if (fs.existsSync(pausePath) && command.type !== "rotate-secret" && !requestedSafetyRelease) {
    stream.active = false;
    await result(command.id, "denied", "Remote support is paused locally.");
    return;
  }
  if (completedCommands.has(command.id)) {
    await result(command.id, "completed", "Command was already completed by this agent.");
    return;
  }
  const payload = command.payload || {};
  let status = "completed";
  let message = "Command completed.";
  let data;
  let postResultAction = null;
  try {
    if (command.type === "stream-config") {
      stream.active = Boolean(payload.active);
      stream.monitorId = String(payload.monitorId || stream.monitorId);
      stream.maxWidth = bounded(payload.maxWidth, 0, 3840, 1280);
      stream.quality = bounded(payload.quality, 35, 92, 72);
      stream.fps = bounded(payload.fps, 1, 8, 4);
      nextFrameAt = 0;
      message = stream.active ? "Screen viewing started." : "Screen viewing stopped.";
    } else if (command.type === "screenshot-request") {
      await postFrame(true);
      message = "Screenshot captured.";
    } else if (command.type === "input" && ["click", "move", "down", "up", "double-click"].includes(payload.action)) {
      await pointerAction(payload);
      message = `Pointer ${payload.action} completed.`;
    } else if (command.type === "input" && payload.action === "wheel") {
      await wheelScroll(payload.deltaX, payload.deltaY);
      message = "Wheel scroll completed.";
    } else if (command.type === "input" && payload.action === "type") {
      await typeText(payload.text);
      message = `Typed ${String(payload.text || "").length} characters.`;
    } else if (command.type === "input" && payload.action === "key") {
      await sendKey(payload.key);
      message = `Key ${payload.key} sent.`;
    } else if (command.type === "input" && payload.action === "key-state") {
      await sendKeyState(payload.key, payload.pressed);
      message = `Key ${payload.key} ${payload.pressed ? "pressed" : "released"}.`;
    } else if (command.type === "secure-attention") {
      await sendSecureAttention();
      message = "Secure Ctrl+Alt+Delete sent.";
    } else if (command.type === "privacy-screen") {
      if (payload.enabled) {
        await enablePrivacyScreen(bounded(payload.durationSec, 10, 300, 300));
        status = "approved";
        message = "Privacy shield enabled under the computer's one-time administrator authorization.";
      } else {
        await stopPrivacyScreen();
        message = "Privacy screen disabled.";
      }
    } else if (command.type === "local-input") {
      if (payload.enabled) {
        data = await pauseLocalInput(bounded(payload.durationSec, 5, 30, 30));
        status = "approved";
        message = "Local physical input paused under the computer's one-time administrator authorization.";
      } else {
        await stopLocalInputPause();
        message = "Local input restored.";
      }
    } else if (command.type === "clipboard-set") {
      await setClipboard(payload.text);
      status = "approved";
      message = "The remote user approved the clipboard update.";
    } else if (command.type === "file-download") {
      data = await downloadTransferToDevice(payload);
      message = `File saved to ${data.destination}.`;
    } else if (command.type === "file-upload") {
      data = await uploadTransferFromDevice(payload);
      status = "approved";
      message = "The remote user approved the secure file upload.";
    } else if (command.type === "system-restart" || command.type === "system-shutdown") {
      const action = command.type === "system-restart" ? "restart" : "shutdown";
      data = await schedulePowerAction(action, payload.delaySeconds);
      message = `System ${action} scheduled in ${data.delaySeconds} seconds. The local user can cancel from the RelayDesk notice.`;
    } else if (command.type === "diagnose-repair") {
      data = await diagnoseAndRepair();
      status = data.healthy ? "completed" : "failed";
      message = data.healthy ? "Controller and Auto HD checks passed after automatic repair." : data.taskDetail;
    } else if (command.type === "operation-run") {
      data = await runApprovedOperation(payload.operationType, payload.timeoutSeconds);
      message = `Approved operation ${payload.operationType} completed.`;
    } else if (command.type === "wake-on-lan") {
      data = await sendWakeOnLan(payload);
      message = `Wake-on-LAN packet sent ${data.attempts} times to ${data.broadcastAddress}.`;
    } else if (command.type === "rotate-secret") {
      const nextSecret = String(payload.secret || "");
      if (!/^secret_[a-f0-9]{48}$/i.test(nextSecret)) throw new Error("The replacement agent credential was invalid.");
      message = "Agent credential rotated successfully.";
      postResultAction = async () => {
        const temporaryPath = `${configPath}.new`;
        const nextConfig = { ...config, secret: nextSecret };
        fs.writeFileSync(temporaryPath, `${JSON.stringify(nextConfig, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
        fs.renameSync(temporaryPath, configPath);
        config.secret = nextSecret;
        log("Agent credential rotated without restarting the controller.");
      };
    } else {
      throw new Error("Unsupported command type.");
    }
    completedCommands.add(command.id);
    if (completedCommands.size > 500) completedCommands.delete(completedCommands.values().next().value);
  } catch (error) {
    status = error.denied ? "denied" : "failed";
    message = error.message;
  }
  await result(command.id, status, message, data);
  if (status === "completed" && postResultAction) await postResultAction();
  if (stream.active && ["input", "privacy-screen"].includes(command.type)) nextFrameAt = 0;
}

async function pollCommands() {
  const response = await api("/api/agent/commands");
  for (const command of response.commands || []) await executeCommand(command);
}

function showConnectedNotice() {
  const script = String.raw`
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$notice = New-Object System.Windows.Forms.NotifyIcon
$notice.Icon = [System.Drawing.SystemIcons]::Information
$notice.Visible = $true
$notice.ShowBalloonTip(5000, 'RelayDesk support agent', 'This computer is available to your authorized RelayDesk administrators. Remote actions are logged.', [System.Windows.Forms.ToolTipIcon]::Info)
Start-Sleep -Seconds 6
$notice.Dispose()
`;
  runPowerShell(script, { timeout: 12_000 }).catch(() => {});
}

async function main() {
  if (process.platform !== "win32") throw new Error("RelayDesk Agent currently supports Windows only.");
  if (!config.serverUrl || !config.agentId || !config.secret) throw new Error("Config must include serverUrl, agentId, and secret.");
  if (serverUrl.protocol !== "https:" && serverUrl.hostname !== "localhost" && serverUrl.hostname !== "127.0.0.1") {
    throw new Error("RelayDesk Agent requires an HTTPS server URL except for local development.");
  }
  process.title = `RelayDesk Support Agent · ${config.agentId}`;
  writeRuntimeStatus("starting", `Connecting to ${serverUrl.origin}`);
  log(`RelayDesk Agent ${AGENT_VERSION} starting for ${config.agentId}.`);
  await ensureControllerStartupTask().catch((error) => log(`Controller startup self-repair could not complete: ${error.message}`));
  const updateState = readJsonFile(updateStatePath);
  if (updateState?.status === "applying" && updateState.version === AGENT_VERSION) {
    writeUpdateState({ ...updateState, status: "installed", updatedAt: new Date().toISOString() });
  }
  await heartbeat();
  ensureRealtimeAgent();
  checkForUpdate();
  showConnectedNotice();
  log(`Connected to ${serverUrl.origin}. The agent remains visible; privacy controls use the installation authorization and retain local recovery.`);

  let failures = 0;
  while (running) {
    try {
      var now = Date.now();
      if (now - lastHeartbeatAt >= heartbeatIntervalMs) await heartbeat();
      ensureRealtimeAgent();
      await checkForUpdate();
      if (fs.existsSync(pausePath)) {
        stream.active = false;
        captureWorker.stop();
        await stopPrivacyScreen();
        await stopLocalInputPause();
      }
      if (Date.now() >= nextCommandPollAt) {
        await pollCommands();
        nextCommandPollAt = Date.now() + pollIntervalMs;
      }
      if (stream.active && Date.now() >= nextFrameAt) await postFrame();
      failures = 0;
      const deadlines = [nextCommandPollAt, lastHeartbeatAt + heartbeatIntervalMs];
      if (stream.active) deadlines.push(nextFrameAt || Date.now());
      const wait = Math.max(20, Math.min(1000, Math.min(...deadlines) - Date.now()));
      await delay(wait);
    } catch (error) {
      failures += 1;
      writeRuntimeStatus("retrying", error.message);
      if (error.status === 401) {
        stream.active = false;
        captureWorker.stop();
        await Promise.allSettled([stopPrivacyScreen(), stopLocalInputPause()]);
        log(`Agent authorization failed: ${error.message}. The device may have been revoked.`);
        await delay(30_000);
      } else {
        const wait = Math.min(30_000, 1000 * 2 ** Math.min(failures, 5));
        log(`Connection problem: ${error.message}. Retrying in ${Math.round(wait / 1000)} seconds.`);
        await delay(wait);
      }
    }
  }
}

async function shutdown() {
  if (!running) return;
  running = false;
  writeRuntimeStatus("stopped", "The RelayDesk Agent was stopped.");
  log("Stopping RelayDesk Agent and restoring local state.");
  captureWorker.stop();
  await Promise.allSettled([stopPrivacyScreen(), stopLocalInputPause()]);
}

process.on("SIGINT", () => shutdown().finally(() => process.exit(0)));
process.on("SIGTERM", () => shutdown().finally(() => process.exit(0)));
process.on("uncaughtException", (error) => {
  writeRuntimeStatus("error", error.message);
  log(`Fatal error: ${error.stack || error.message}`);
  shutdown().finally(() => process.exit(1));
});

main().catch((error) => {
  writeRuntimeStatus("error", error.message);
  log(`Startup failed: ${error.stack || error.message}`);
  process.exitCode = 1;
});
