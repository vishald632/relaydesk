import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../worker/pages.js', import.meta.url), 'utf8');
const functions = ['setPrivacyMode', 'setLocalInputBlocked', 'releaseSafetyControls'].map(name => {
  const line = source.split('\n').find(line => line.trimStart().startsWith(`async function ${name}(`));
  assert.ok(line, name);
  return line;
}).join('\n') + '\n' + source.slice(source.indexOf('  function renewSafetyLease('), source.indexOf('  async function setPrivacyMode('));
function harness() {
  const state = { selected: { id: 'device' }, streaming: true, privacyEnabled: false, localInputBlocked: false };
  const commands = [], errors = [], timers = new Map(); let timerId = 0;
  const h = { state, commands, errors, timers, result: { status: 'completed' }, afterCommand: () => {} };
  h.ctx = vm.createContext({ state, syncSafetyControls() {}, clearSafetyTimer(key) { timers.delete(state[key]); state[key] = null; }, setTimeout(fn) { timers.set(++timerId, fn); return timerId; }, safetyExpiry() {}, releaseSafetyKeepalive() {},
    toast(message, error) { if (error) errors.push(message); },
    async commandForDevice(id, type, payload) { commands.push({ id, type, ...payload }); return { commandId: 'command' }; },
    async waitForCommand() { h.afterCommand(); return h.result; },
  });
  vm.runInContext(functions, h.ctx);
  return h;
}
for (const order of [['setPrivacyMode', 'setLocalInputBlocked'], ['setLocalInputBlocked', 'setPrivacyMode']]) {
  const h = harness();
  for (const method of order) await h.ctx[method](true);
  assert.equal(h.state.privacyEnabled, true);
  assert.equal(h.state.localInputBlocked, true);
  assert.equal(h.errors.length, 0);
  await h.ctx[order[0]](false);
  assert.equal(h.state[order[1] === 'setPrivacyMode' ? 'privacyEnabled' : 'localInputBlocked'], true, 'Turning one off preserves the other');
  await h.ctx.releaseSafetyControls();
  assert.deepEqual(h.commands.slice(-2).map(c => [c.type, c.enabled]), [['privacy-screen', false], ['local-input', false]]);
  assert.equal(h.state.privacyEnabled || h.state.localInputBlocked, false);
}
for (const method of ['setPrivacyMode', 'setLocalInputBlocked']) {
  const h = harness();
  h.result = { status: 'failed', result: { message: 'Native failure' } };
  await h.ctx[method](true);
  assert.equal(h.state.privacyEnabled || h.state.localInputBlocked, false, 'Failure cannot claim success');
  assert.deepEqual(h.errors, ['Native failure']);
  const closed = harness();
  closed.afterCommand = () => { closed.state.streaming = false; };
  await closed.ctx[method](true);
  assert.equal(closed.commands.at(-1).enabled, false, 'Close during enable queues a compensating release');
  assert.equal(closed.state.privacyEnabled || closed.state.localInputBlocked, false);
}
console.log('Safety controls: both toggle orders, independent Off, release, failure, and close race passed.');

for (const method of ['setPrivacyMode', 'setLocalInputBlocked']) {
  const h = harness(); await h.ctx[method](true);
  const timer = [...h.timers.values()][0]; h.timers.clear(); await timer();
  assert.equal(h.commands.at(-1).renewOnly, true, 'Renewal must not create a new privacy/input session');
  assert.equal(h.commands.at(-1).durationSec, 30, 'Network failure restores controls within a short lease');
  h.result = {status:'failed'};
  const retry = [...h.timers.values()][0]; h.timers.clear(); await retry();
  assert.equal(h.state.privacyEnabled || h.state.localInputBlocked, false);
  assert.equal(h.commands.at(-1).enabled, false, 'Failed renewal sends a compensating release');
  assert.equal(h.timers.size, 0);
}
console.log('Privacy/input heartbeat renewal, expiry recovery, and failed renewal checks passed.');

for (const method of ['setPrivacyMode','setLocalInputBlocked']) {
 const h=harness();h.result={status:'pending'};await h.ctx[method](true);
 assert.equal(h.state.privacyEnabled||h.state.localInputBlocked,false,'An unconfirmed command cannot claim active safety controls');
}
const failedRestore=harness();failedRestore.result={status:'failed'};await failedRestore.ctx.releaseSafetyControls({notify:true});
assert.equal(failedRestore.state.safetyRestorePending,true,'Failed restoration must remain visible instead of claiming success');
const sync=source.split('\n').find(line=>line.trimStart().startsWith('function syncSafetyControls('));
const elements=new Map();const element=id=>{if(!elements.has(id))elements.set(id,{hidden:true,disabled:false,textContent:'',setAttribute(){},classList:{toggle(){}}});return elements.get(id);};
const restricted={selected:{online:false},streaming:false,controlMode:'available',privacyEnabled:true,localInputBlocked:true,safetyBusy:false,planFeatures:{remoteControl:false,screenBlank:false,localInputBlock:false},planActive:false};
const ctx=vm.createContext({state:restricted,$:element});vm.runInContext(sync+';syncSafetyControls();',ctx);
assert.equal(element('viewerSafetyBanner').hidden,false);
assert.equal(element('restoreLocalControls').disabled,false,'Restore must stay reachable after a downgrade or connection loss');
assert.equal(element('toolbarPrivacy').disabled,false);
assert.equal(element('toolbarInputPause').disabled,false);
console.log('Safety visibility: unconfirmed enable, failed restore and downgrade/offline release remain accurate and reachable.');

const confirmation=source.split('\n').find(line=>line.trimStart().startsWith('async function requestSafetyToggle('));
for(const choice of ['cancel','enable']){
 const h=harness();let closed;
 const dialog={open:false,returnValue:'cancel',addEventListener(name,callback){closed=callback;},showModal(){this.open=true;queueMicrotask(()=>{this.open=false;this.returnValue=choice;closed();});}};
 h.ctx.$=id=>id==='safetyConfirmDialog'?dialog:{textContent:''};h.ctx.document={activeElement:null};
 vm.runInContext(confirmation,h.ctx);await h.ctx.requestSafetyToggle('privacy');
 assert.equal(h.commands.length,choice==='cancel'?0:1,'Cancelled confirmation cannot enable a restriction');
}
console.log('Safety confirmation: cancel performs no remote action; confirm enables only the connected device.');
