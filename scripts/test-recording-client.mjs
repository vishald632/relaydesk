import assert from "node:assert/strict";
import vm from "node:vm";
import { recordingClientScript } from "../worker/recording-client.js";

function harness() {
  const elements = new Map(), requests = [], uploads = [];
  const state = { selected: { id: "device-1" }, realtimeMode: true, security: { current: { role: "administrator" } } };
  const h = { policy: { enabled: true, requireReason: true, allowDownload: true }, failUpload: false, requests, uploads, state };
  const $ = (id) => { if (!elements.has(id)) elements.set(id, { textContent: "", hidden: false, value: "Support test", srcObject: {}, classList: { toggle() {} } }); return elements.get(id); };
  class Recorder {
    static isTypeSupported(type) { return type === "video/mp4"; }
    constructor(stream, options) { this.state = "inactive"; this.mimeType = options.mimeType; this.stream = stream; }
    start() { this.state = "recording"; }
    stop() { this.state = "inactive"; this.ondataavailable({ data: new Blob(["recorded bytes"]) }); this.onstop(); }
  }
  class Upload {
    constructor() { this.upload = {}; }
    open(method, url) { this.method = method; this.url = url; }
    setRequestHeader() {}
    send(blob) { uploads.push(blob); this.upload.onprogress({ lengthComputable: true, loaded: 5, total: 10 }); if (h.failUpload) this.onerror(); else { this.status = 200; this.responseText = '{"ok":true}'; this.onload(); } }
  }
  const context = vm.createContext({
    state, $, Blob, MediaRecorder: Recorder, XMLHttpRequest: Upload, AbortSignal, setTimeout() { return 1; }, clearTimeout() {}, toast() {}, confirm() { return true; },
    api: async (path, options) => { const body = options?.body ? JSON.parse(options.body) : null; requests.push({ path, body }); if (path.endsWith("recording-policy")) return h.policy; if (path === "/api/admin/recordings") return { recordingId: "record-1", maxDurationMinutes: 1 }; return { ok: true }; },
  });
  vm.runInContext(recordingClientScript, context); h.context = context; h.$ = $; return h;
}
{
  const h = harness(); h.context.MediaRecorder = undefined; await h.context.toggleRecording();
  assert.equal(h.requests.length, 0, "Unsupported browsers must not create abandoned recording entries");
}
{
  const h = harness(); h.policy.enabled = false; await h.context.toggleRecording();
  assert.equal(h.requests.length, 1, "Viewer must respect the configured recording policy");
  assert.equal(h.state.recording, undefined);
}
{
  const h = harness(); h.failUpload = true; await h.context.toggleRecording();
  assert.equal(h.state.recording.mime, "video/mp4", "Select a recording codec supported by the browser");
  assert.equal(h.$("recordSession").textContent, "Stop recording");
  await h.context.stopActiveRecording();
  assert.equal(h.state.recording, null);
  assert.ok(h.state.pendingRecording?.blob.size, "Failed upload retains the captured bytes");
  assert.equal(h.$("recordSession").textContent, "Retry upload");
  assert.equal(h.$("saveUnsavedRecording").hidden, false);
  assert.ok(h.requests.some((request) => request.body?.status === "failed"));
  const retained = h.state.pendingRecording.blob; h.failUpload = false; await h.context.toggleRecording();
  assert.equal(h.uploads[1], retained, "Retry reuses the original recording bytes");
  assert.equal(h.state.pendingRecording, null);
  assert.equal(h.$("recordingState").textContent, "Saved");
  assert.equal(h.requests.filter((request) => request.path === "/api/admin/recordings").length, 1, "Retry must not create another recording entry");
}
{
  const h = harness(); h.failUpload = true; h.policy.allowDownload = false; await h.context.toggleRecording(); await h.context.stopActiveRecording();
  assert.equal(h.$("saveUnsavedRecording").hidden, true, "Local-copy controls must respect the download policy");
}
console.log("Recording client checks passed: codec support, policy, failed upload retention, retry, and completion.");
