const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("relaydesk", {
  state: () => ipcRenderer.invoke("relaydesk:state"),
  prepareCapture: (settings) => ipcRenderer.invoke("relaydesk:prepare-capture", settings),
  publish: (offer) => ipcRenderer.invoke("relaydesk:publish", offer),
  connected: (status) => ipcRenderer.invoke("relaydesk:connected", status),
  pause: (value) => ipcRenderer.invoke("relaydesk:pause", value),
  onLocalState: (callback) => ipcRenderer.on("relaydesk:local-state", (_event, state) => callback(state)),
  report: (state, detail) => ipcRenderer.send("relaydesk:report", { state, detail }),
});
