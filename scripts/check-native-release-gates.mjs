import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const gates = JSON.parse(await readFile(resolve(root, "agent/windows-native/release-gates.json"), "utf8"));
const prerequisites = [
  "windowsGraphicsCapture",
  "hardwareH264Encoding",
  "signedMsi",
  "windows10Vm",
  "windows11Vm",
  "durableObjectBinding",
  "nativeRealtimeTransport",
];
for (const name of [...prerequisites, "electronRemovalApproved"])
  assert.equal(typeof gates[name], "boolean", `Release gate ${name} must be boolean`);

const prerequisitesPassed = prerequisites.every((name) => gates[name]);
if (gates.electronRemovalApproved) assert.ok(prerequisitesPassed, "Electron removal cannot be approved before every native release gate passes");
if (!gates.electronRemovalApproved) {
  await access(resolve(root, "agent/windows-electron/main.cjs"));
  console.log(`Electron retained: ${prerequisites.filter((name) => !gates[name]).join(", ")}`);
} else {
  console.log("Native release gates passed; Electron removal is approved.");
}
