import assert from 'node:assert/strict';
import {transferClientScript} from '../worker/transfer-client.js';

// Run the production transfer controller against intercepted HTTP responses.
// The full worker API suite separately exercises storage, authorization and agent endpoints.
export async function checkFileTransfers(browser,browserName){
 const context=await browser.newContext(),page=await context.newPage();
 const filename='रिपोर्ट 📄 6.57.50\u202fPM.txt',payload='round trip file content';
 let pending=false,uploaded=false,received=false,requestPath='';
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/__transfer-fixture',route=>route.fulfill({contentType:'text/html',body:'<input id="transferFile" type="file"><button id="uploadTransfer">Send file</button><progress id="transferProgress" hidden></progress><input id="remoteFilePath"><button id="requestTransfer">Request file</button><table><tbody id="transferRows"></tbody></table>'}));
 await page.route('**/api/admin/devices/test-pc/files/**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname;
  if(path.endsWith('/upload')){
   assert.equal(decodeURIComponent(request.headers()['x-relaydesk-filename-utf8']),filename);
   assert.equal(request.postDataBuffer().toString(),payload);uploaded=true;
   return route.fulfill({status:202,json:{message:'Queued'}});
  }
  if(path.endsWith('/request')){requestPath=request.postDataJSON().remotePath;pending=true;return route.fulfill({status:202,json:{message:'Approval requested'}})}
  return route.fulfill({json:{transfers:pending?[{id:'received-1',filename,direction:'from_device',status:received?'ready':'awaiting_approval',downloadable:received,sizeBytes:payload.length}]:[]}});
 });
 await page.route('**/api/admin/transfers/received-1/download',route=>route.fulfill({contentType:'application/octet-stream',body:payload}));
 await page.goto('http://127.0.0.1:4178/__transfer-fixture');
 await page.addScriptTag({content:`var state={selected:{id:'test-pc'}},$=id=>document.getElementById(id);function toast(message,error){window.transferMessage={message,error}}function escapeHtml(value){var span=document.createElement('span');span.textContent=String(value||'');return span.innerHTML}function formatBytes(value){return String(value)}function syncCapabilities(){$('uploadTransfer').disabled=false;$('requestTransfer').disabled=false}function applyPlanUi(){}async function reauthenticateInteractive(){throw new Error('Unexpected reauth')}async function api(path,options){var response=await fetch(path,options);if(!response.ok)throw new Error('HTTP '+response.status);return response.json()}`+transferClientScript+`\n$('uploadTransfer').onclick=uploadTransfer;$('requestTransfer').onclick=requestTransfer;`});
 await page.locator('#transferFile').setInputFiles({name:filename,mimeType:'text/plain',buffer:Buffer.from(payload)});
 await page.locator('#uploadTransfer').click();
 await page.waitForFunction(()=>window.transferMessage?.message==='Queued');assert.equal(uploaded,true);
 await page.locator('#remoteFilePath').fill('"C:/Users/Test/'+filename+'"');await page.locator('#requestTransfer').click();
 await page.getByText('awaiting_approval',{exact:false}).waitFor();
 assert.equal(requestPath,'C:\\Users\\Test\\'+filename);
 received=true;
 const button=page.getByRole('button',{name:'Download',exact:true});await button.waitFor({timeout:10000});
 const downloaded=page.waitForEvent('download');await button.click();const download=await downloaded;
 assert.equal(download.suggestedFilename(),filename);assert.equal(await download.failure(),null);
 const stream=await download.createReadStream(),chunks=[];for await(const chunk of stream)chunks.push(chunk);
 assert.equal(Buffer.concat(chunks).toString(),payload);assert.deepEqual(errors,[]);
 await context.close();console.log(browserName+': Unicode file upload, quoted remote path, receive polling and downloaded bytes passed.');
}
