import assert from 'node:assert/strict';
import vm from 'node:vm';
import { parseOperationOutput, operationReportsScript } from '../worker/operation-reports.js';

function element(tag) {
  return { tag, children: [], style: {}, textContent: '', appendChild(child) { this.children.push(child); }, replaceChildren() { this.children = []; } };
}
const context = vm.createContext({ document: { createElement: element }, fmtTime: n => new Date(n).toISOString() });
vm.runInContext(operationReportsScript, context);
const hostile = '<img src=x onerror=alert(1)>';
const job = { id: 'op-test', deviceName: 'PC', actor: 'Technician', operationType: 'disk-health', status: 'completed', createdAt: 1000, startedAt: 1000, completedAt: 2500, result: { data: { output: JSON.stringify([{ FriendlyName: hostile, Size: 1073741824 }]) } } };
assert.equal(parseOperationOutput(job).rows[0].FriendlyName, hostile);
const host = element('div');
context.renderOperationReports(host, [job]);
function all(node) { return [node, ...node.children.flatMap(all)]; }
assert.ok(all(host).some(n => n.tag === 'td' && n.textContent === hostile));
assert.ok(all(host).some(n => n.textContent === '1.00 GiB'));
assert.ok(all(host).some(n => n.textContent === 'Duration: 1.5 seconds'));
assert.ok(all(host).some(n => n.tag === 'details'));
assert.equal(all(host).some(n => n.tag === 'img'), false);
context.renderOperationReports(host, [{ ...job, result: { data: { output: '{incomplete', truncated: true } } }]);
assert.ok(all(host).some(n => String(n.textContent).includes('may be incomplete')));
assert.equal(context.reportValue('/Date(1000)/', 'TimeCreated'), new Date(1000).toISOString());
context.renderOperationReports(host, []);
assert.equal(host.children.length, 0);
assert.equal(host.textContent, 'Choose an operation. Results appear here.');
console.log('Operation reports: tables, dates, units, duration, truncation, raw details and safe text passed.');
