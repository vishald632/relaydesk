import {createServer} from 'node:http';
import {env,owner,b} from './test-saas.mjs';
import worker from '../dist/server/index.js';
const server=createServer(async(req,res)=>{
 try{
  if(req.url.startsWith('/__test/login')){const workspace=new URL(req.url,'http://127.0.0.1:4178').searchParams.get('workspace');res.writeHead(302,{'set-cookie':'rd_test_workspace='+ (workspace==='bravo'?'bravo':'owner')+'; Path=/; HttpOnly; SameSite=Strict',location:'/admin?view=billing'});res.end();return;}
  const buffers=[];for await(const chunk of req)buffers.push(chunk);
  const headers=new Headers();for(const [key,value] of Object.entries(req.headers))if(value)headers.set(key,Array.isArray(value)?value.join(','):value);
  headers.set('cookie', /rd_test_workspace=bravo/.test(req.headers.cookie||'') ? b.cookie : owner);
  const response=await worker.fetch(new Request('http://127.0.0.1:4178'+req.url,{method:req.method,headers,...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(buffers)})}),env);
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch(error){res.writeHead(500);res.end(error.message);}
});server.listen(4178,'127.0.0.1',()=>console.log('Subscription browser test server on 4178'));
