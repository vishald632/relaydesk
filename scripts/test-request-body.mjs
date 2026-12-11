import assert from 'node:assert/strict';
import {readBoundedBody,readBoundedJson} from '../worker/request-body.js';
class HttpError extends Error {constructor(status,message){super(message);this.status=status;}}
const bytes=new TextEncoder();
function streamed(parts,headers={}) {
 let pulls=0,cancelled=false;
 const body=new ReadableStream({pull(controller){const value=parts[pulls++];if(value)controller.enqueue(bytes.encode(value));else controller.close();},cancel(){cancelled=true;}},{highWaterMark:0});
 return {request:{headers:new Headers(headers),body},get pulls(){return pulls;},get cancelled(){return cancelled;}};
}
for(const headers of [{},{'content-length':'1'}]) {
 const input=streamed(['abcd','efgh','never read'],headers);
 await assert.rejects(readBoundedBody(input.request,5,()=>new HttpError(413,'large')),e=>e.status===413);
 assert.equal(input.pulls,2);assert.equal(input.cancelled,true);assert.equal(input.request.body.locked,false);
}
const announced=streamed(['never read'],{'content-length':'6'});
await assert.rejects(readBoundedBody(announced.request,5,()=>new HttpError(413,'large')),e=>e.status===413);assert.equal(announced.pulls,0);
assert.deepEqual(await readBoundedJson(streamed(['{"a":','"é"}']).request,10,HttpError),{a:'é'});
await assert.rejects(readBoundedJson(streamed(['{"a":"é"}']).request,9,HttpError),e=>e.status===413);
assert.deepEqual(await readBoundedJson(new Request('https://example.test'),10,HttpError),{});
await assert.rejects(readBoundedJson(streamed(['{']).request,10,HttpError),e=>e.status===400);
assert.equal(new TextDecoder().decode(await readBoundedBody(streamed(['abc']).request,4*1024*1024,()=>new Error())), 'abc');
console.log('Bounded body tests passed: streamed overflow cancellation, dishonest/missing length, UTF-8, JSON and large-buffer path.');

const large=streamed(['a'.repeat(700000),'b'.repeat(700000)]);
const buffered=await readBoundedBody(large.request,16*1024*1024,()=>new Error());
assert.equal(buffered.byteLength,1400000);assert.equal(buffered[699999],97);assert.equal(buffered[700000],98);
