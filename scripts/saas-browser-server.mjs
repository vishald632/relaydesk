import {createServer} from 'node:http';
import {env,owner} from './test-saas.mjs';
import worker from '../dist/server/index.js';
const server=createServer(async(req,res)=>{
 try{
  const buffers=[];for await(const chunk of req)buffers.push(chunk);
  const headers=new Headers();for(const [key,value] of Object.entries(req.headers))if(value)headers.set(key,Array.isArray(value)?value.join(','):value);
  headers.set('cookie',owner);
  const response=await worker.fetch(new Request('http://127.0.0.1:4178'+req.url,{method:req.method,headers,...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(buffers)})}),env);
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch(error){res.writeHead(500);res.end(error.message);}
});server.listen(4178,'127.0.0.1',()=>console.log('Beta browser test server on 4178'));
