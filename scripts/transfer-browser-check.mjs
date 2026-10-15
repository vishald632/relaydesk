import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {transferClientScript} from '../worker/transfer-client.js';

// Run the production transfer controller against a local HTTP receiver.
// The full worker API suite separately exercises storage, authorization and agent endpoints.
export async function checkFileTransfers(browser,browserName){
 const context=await browser.newContext(),page=await context.newPage();
 const filename='रिपोर्ट 📄 6.57.50\u202fPM.txt',payload='round trip file content';
 let pending=false,uploaded=false,received=false,requestPath='';
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 const server=createServer(async(request,response)=>{
  try{
   const path=new URL(request.url,'http://localhost').pathname;
   if(path==='/__transfer-fixture'){
    response.setHeader('content-type','text/html; charset=utf-8');
    return response.end('<input id="transferFile" type="file"><button id="uploadTransfer">Send file</button><progress id="transferProgress" hidden></progress><input id="remoteFilePath"><button id="requestTransfer">Request file</button><table><tbody id="transferRows"></tbody></table>');
   }
   const chunks=[];for await(const chunk of request)chunks.push(chunk);
   const body=Buffer.concat(chunks);
   const json=(status,data)=>{response.writeHead(status,{'content-type':'application/json; charset=utf-8'});response.end(JSON.stringify(data))};
   if(path.endsWith('/upload')){
    assert.equal(decodeURIComponent(request.headers['x-relaydesk-filename-utf8']),filename);
    assert.equal(body.toString(),payload);uploaded=true;
    return json(202,{message:'Queued'});
   }
   if(path.endsWith('/request')){requestPath=JSON.parse(body).remotePath;pending=true;return json(202,{message:'Approval requested'})}
   if(path.endsWith('/transfers'))return json(200,{transfers:pending?[{id:'received-1',filename,direction:'from_device',status:received?'ready':'awaiting_approval',downloadable:received,sizeBytes:payload.length}]:[]});
   if(path.endsWith('/download')){response.setHeader('content-type','application/octet-stream');return response.end(payload)}
   response.writeHead(404);response.end();
  }catch(error){errors.push(error.message);response.writeHead(500);response.end('Fixture assertion failed')}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
 await page.goto('http://127.0.0.1:'+server.address().port+'/__transfer-fixture');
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
 assert.equal(download.suggestedFilename().replace(/\u202f/g,' '),filename.replace(/\u202f/g,' '));assert.equal(await download.failure(),null);
 const stream=await download.createReadStream(),chunks=[];for await(const chunk of stream)chunks.push(chunk);
 assert.equal(Buffer.concat(chunks).toString(),payload);assert.deepEqual(errors,[]);
 }finally{await context.close();await new Promise(resolve=>server.close(resolve))}
 console.log(browserName+': Unicode file upload, quoted remote path, receive polling and downloaded bytes passed.');
}
