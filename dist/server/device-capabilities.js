// Reported capabilities take precedence over version guesses.
export function capabilitiesFor(device) {
  let diagnostics = {}; try { diagnostics = JSON.parse(device.diagnostics_json || '{}'); } catch {}
  const reported = diagnostics.capabilities;
  if (reported && Array.isArray(reported.commands)) return reported;
  const native = Number(String(device.agent_version || '').split('.')[0]) >= 2;
  return native ? { commands: ['input','stream-config','screenshot-request','privacy-screen','local-input','clipboard-set'], operations: [], networkAdapters: [], reported: false }
    : { commands: null, operations: null, networkAdapters: [], reported: false };
}
export function supportsCommand(device, command) {
  const caps = capabilitiesFor(device); return caps.commands === null || caps.commands.includes(command);
}
export function supportsOperation(device, operation) {
  const caps = capabilitiesFor(device); return caps.operations === null || caps.operations.includes(operation);
}
export function matchingWakeAdapter(device, broadcast) {
  // A missing report is not evidence that a relay shares the target network.
  return (capabilitiesFor(device).networkAdapters || []).find(adapter => adapter.broadcast === broadcast && adapter.address !== broadcast);
}
