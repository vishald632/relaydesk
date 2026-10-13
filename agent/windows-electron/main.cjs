const { app, BrowserWindow, desktopCapturer, ipcMain, screen, Tray, Menu, nativeImage, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

app.commandLine.appendSwitch("disable-background-timer-throttling");
app.commandLine.appendSwitch("disable-renderer-backgrounding");
// Windows.Graphics.Capture can return E_ACCESSDENIED when RelayDesk runs from
// its elevated unattended-access task. Prefer Chromium's DirectX/GDI desktop
// capturer, which works in that interactive administrator session.
app.commandLine.appendSwitch("disable-features", "AllowWgcDesktopCapturer");
const configArgument = process.argv.find((value) => /\.json$/i.test(value));
const configPath = path.resolve(configArgument || path.join(__dirname, "config.json"));
const directory = path.dirname(configPath);
const config = JSON.parse(fs.readFileSync(configPath, "utf8").replace(/^\uFEFF/, ""));
const serverUrl = new URL(config.serverUrl);
const pausePath = path.join(directory, "relaydesk-paused");
const rendererPath = path.join(__dirname, "renderer.html");
const showStatusOnLaunch = process.argv.includes("--show-status");
const trayIconData = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAA80lEQVR4nO1XsRGDMAyMuYzAKGySIgUMwACMwQAZIE0KZiQVnGJb1guM5SJf2rL+7yXrbNd2/XozxJ3beEzvrETLPETXne9AbmJJyI8ASs4pPgoud1OC3M9JuZpUIAJNyWK5Xdv165ZEQx4jRs9TPvYWoKTcPioGEnDkZqCuXj4HJFeCJiwNVQ9QvJ7h2vjR5zF3oF4Buachlw/ugVjNpRikJ+otwV9AKSSbcJmHfZT6DaUZRKkbZe6AKODsPJDOmzsADSLaCxuQIYO4Z+7A/ixHXzDIQyWVw+cJHJAIJIEIOcWpj4kmnout62t2pRD4c1oaXx7rcl/dtPSuAAAAAElFTkSuQmCC";
let window;
let tray;
let quitting = false;
let recovering = false;
let runtimeState = "Starting in the background";
let runtimeStatusState = "starting";
let runtimeStatusDetail = "Starting in the background";

function paused() { return fs.existsSync(pausePath); }
function writeStatus(state, detail = "") {
  runtimeStatusState = String(state || "ready");
  runtimeStatusDetail = String(detail || "").slice(0, 500);
  try {
    fs.writeFileSync(path.join(directory, "relaydesk-realtime-status.json"), JSON.stringify({ state: runtimeStatusState, detail: runtimeStatusDetail, pid: process.pid, updatedAt: new Date().toISOString() }));
  } catch {}
}
function showStatusWindow() {
  if (!window || window.isDestroyed()) return;
  window.setSkipTaskbar(false);
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}
function updateTray() {
  if (!tray) return;
  const isPaused = paused();
  tray.setToolTip(`RelayDesk Remote Support · ${isPaused ? "Paused" : runtimeState}`.slice(0, 127));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: `Status: ${isPaused ? "Paused" : runtimeState}`, enabled: false },
    { type: "separator" },
    { label: "Open RelayDesk status", click: showStatusWindow },
    { label: isPaused ? "Resume remote support" : "Pause remote support", click: () => setPaused(!isPaused) },
    { label: "Open diagnostics folder", click: () => shell.openPath(directory) },
    { type: "separator" },
    { label: "Exit RelayDesk", click: () => { quitting = true; setPaused(true); app.quit(); } },
  ]));
}
function nodeAgentRunning() {
  try {
    const status = JSON.parse(fs.readFileSync(path.join(directory, "relaydesk-status.json"), "utf8").replace(/^\uFEFF/, ""));
    if (status.state !== "connected" || !Number.isInteger(status.pid)) return false;
    const updatedAt = Date.parse(status.updatedAt);
    // The controller intentionally runs elevated while this desktop capture
    // process runs at normal user integrity. Windows can reject a PID probe
    // across that boundary even when the controller is healthy. Its status
    // heartbeat is refreshed every ten seconds, so freshness is authoritative.
    return Number.isFinite(updatedAt) && Date.now() - updatedAt < 30_000;
  } catch { return false; }
}
function trusted(event) {
  if (!window || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame || event.senderFrame.url !== pathToFileURL(rendererPath).href) throw new Error("Untrusted agent window.");
}
function setPaused(value) {
  if (value) fs.writeFileSync(pausePath, "Paused locally. Resume only from the RelayDesk window.\n");
  else if (paused()) fs.unlinkSync(pausePath);
  if (window && !window.isDestroyed()) window.webContents.send("relaydesk:local-state", { paused: paused(), nodeOnline: nodeAgentRunning() });
  updateTray();
}
function recoverProcess(error) {
  if (recovering || quitting) return;
  recovering = true;
  writeStatus("recovering", `RelayDesk is restarting automatically: ${error?.message || "background process stopped"}`);
  app.relaunch({ args: process.argv.slice(1).filter((value) => value !== "--show-status") });
  app.exit(1);
}
async function api(pathname, body, options = {}) {
  const url = new URL(pathname, serverUrl);
  url.searchParams.set("agentId", config.agentId);
  const retries = Math.max(0, Number(options.retries || 0));
  for (let attempt = 0; ; attempt += 1) {
    try {
      const response = await fetch(url, {
        method: "POST", headers: { authorization: "Bearer " + config.secret, "content-type": "application/json" },
        body: JSON.stringify(body || {}), signal: AbortSignal.timeout(Number(options.timeout || 12_000)),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const error = new Error(data.error || "RelayDesk request failed (" + response.status + ").");
        error.status = response.status;
        throw error;
      }
      return data;
    } catch (error) {
      const transient = !error.status || error.status >= 500;
      if (!transient || attempt >= retries) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
    }
  }
}
ipcMain.handle("relaydesk:state", async (event) => {
  trusted(event);
  const local = { paused: paused(), nodeOnline: nodeAgentRunning() };
  try {
    const state = await api("/api/agent/realtime/state", { paused: local.paused || !local.nodeOnline, runtime: { state: runtimeStatusState, detail: runtimeStatusDetail, version: app.getVersion() } });
    return { ...state, ...local, reachable: true };
  } catch (error) {
    return {
      ...local,
      reachable: false,
      authorizationFailed: error.status === 401 || error.status === 403,
      temporaryError: error.status === 401 || error.status === 403 ? error.message : "RelayDesk is temporarily unreachable.",
    };
  }
});
ipcMain.handle("relaydesk:pause", (event, value) => { trusted(event); setPaused(Boolean(value)); return { paused: paused() }; });
ipcMain.handle("relaydesk:prepare-capture", async (event, settings) => {
  trusted(event);
  if (paused() || !nodeAgentRunning()) throw new Error("Remote support is paused or the control agent is closed.");
  const requested = settings?.monitor;
  if (!requested) throw new Error("The selected monitor is unavailable. Refresh the device.");
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 0, height: 0 }, fetchWindowIcons: false });
  if (requested.id === "all" || requested.combined) {
    const items = displays.map((item) => {
      const physical = screen.dipToScreenRect(null, item.bounds);
      const source = sources.find((entry) => entry.display_id === String(item.id));
      return source ? { sourceId: source.id, x: physical.x, y: physical.y, width: physical.width, height: physical.height } : null;
    }).filter(Boolean);
    if (items.length !== displays.length || !items.length) throw new Error("Windows did not provide every display source for combined-monitor mode.");
    const left = Math.min(...items.map((item) => item.x)); const top = Math.min(...items.map((item) => item.y));
    const right = Math.max(...items.map((item) => item.x + item.width)); const bottom = Math.max(...items.map((item) => item.y + item.height));
    return { combined: true, width: right - left, height: bottom - top, sources: items.map((item) => ({ ...item, x: item.x - left, y: item.y - top })) };
  }
  const display = requested.primary ? displays.find((item) => item.id === primary.id) : displays.find((item) => {
    const physical = screen.dipToScreenRect(null, item.bounds);
    return physical.x === requested.x && physical.y === requested.y && physical.width === requested.width && physical.height === requested.height;
  });
  if (!display) throw new Error("The selected display could not be matched. Choose the primary monitor and refresh display settings.");
  const source = sources.find((item) => item.display_id === String(display.id));
  if (!source) throw new Error("Windows did not provide the selected display source.");
  return { sourceId: source.id };
});
ipcMain.handle("relaydesk:publish", (event, offer) => {
  trusted(event);
  if (paused() || !nodeAgentRunning()) throw new Error("Support is paused.");
  return api("/api/agent/realtime/publish", offer);
});
ipcMain.handle("relaydesk:connected", (event, status) => { trusted(event); return api("/api/agent/realtime/status", status, { retries: 2 }); });
ipcMain.on("relaydesk:report", (event, payload) => {
  trusted(event);
  runtimeState = String(payload?.detail || payload?.state || "Ready").slice(0, 90);
  writeStatus(payload?.state || "ready", payload?.detail || "");
  updateTray();
});

if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(async () => {
  if (process.platform !== "win32") throw new Error("RelayDesk Realtime Agent supports Windows only.");
  if (!config.agentId || !config.secret || serverUrl.protocol !== "https:") throw new Error("A valid HTTPS RelayDesk configuration is required.");
  window = new BrowserWindow({
    title: "RelayDesk Remote Support", show: false, width: 520, height: 350, autoHideMenuBar: true, skipTaskbar: true,
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.webContents.on("render-process-gone", (_event, details) => recoverProcess(new Error(`Video process stopped (${details.reason || "unknown"}).`)));
  window.on("minimize", (event) => { event.preventDefault(); window.hide(); window.setSkipTaskbar(true); });
  window.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    window.hide();
    window.setSkipTaskbar(true);
  });
  await window.loadFile(rendererPath);
  tray = new Tray(nativeImage.createFromDataURL(trayIconData).resize({ width: 16, height: 16 }));
  tray.on("double-click", showStatusWindow);
  runtimeState = "Ready in the background";
  updateTray();
  // The realtime engine always starts quietly. The status window is only shown
  // when the user explicitly opens it from the tray or the Start menu.
  if (showStatusOnLaunch) showStatusWindow();
  writeStatus("ready", "Realtime agent is ready in the background. Use the RelayDesk tray icon to pause or open status.");
  setInterval(() => { if (window && !window.isDestroyed()) window.webContents.send("relaydesk:local-state", { paused: paused(), nodeOnline: nodeAgentRunning() }); }, 1000);
  setInterval(() => writeStatus(runtimeStatusState, runtimeStatusDetail), 10_000);
}).catch((error) => { writeStatus("error", error.message); app.quit(); });
app.on("second-instance", (_event, commandLine) => { if (commandLine.includes("--show-status")) showStatusWindow(); });
app.on("before-quit", () => { quitting = true; });
app.on("window-all-closed", () => {});
process.on("uncaughtException", recoverProcess);
process.on("unhandledRejection", (error) => recoverProcess(error instanceof Error ? error : new Error(String(error))));
