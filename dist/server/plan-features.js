export const featureDefinitions = {
  remoteView: 'Remote viewing', remoteControl: 'Remote control', screenBlank: 'Screen blanking',
  localInputBlock: 'Block local keyboard and mouse', clipboard: 'Clipboard', fileTransfer: 'File transfer',
  recording: 'Session recording', recordingDownload: 'Recording downloads', automation: 'Automation',
  operations: 'Remote operations', wakeOnLan: 'Wake-on-LAN', enrollment: 'Device enrollment', nativeViewer: 'Native Windows viewer',
};
export function planFeatures(json) {
  const overrides = typeof json === 'string' ? JSON.parse(json || '{}') : json || {};
  return Object.fromEntries(Object.keys(featureDefinitions).map(key => [key, overrides[key] !== false]));
}
export function commandFeature(type, payload = {}) {
  if (['privacy-screen','local-input'].includes(type) && payload.enabled === false) return null;
  if (type === 'stream-config' && payload.active === false) return null;
  return ({input:'remoteControl','privacy-screen':'screenBlank','local-input':'localInputBlock','clipboard-set':'clipboard',
    'screenshot-request':'remoteView','stream-config':'remoteView','secure-attention':'remoteControl',
    'wake-on-lan':'wakeOnLan','file-upload':'fileTransfer','file-download':'fileTransfer','file-transfer':'fileTransfer','file-request':'fileTransfer','file-send':'fileTransfer',
    'file-receive':'fileTransfer','operation-run':payload.automationJobId ? 'automation' : 'operations'})[type] || 'operations';
}
