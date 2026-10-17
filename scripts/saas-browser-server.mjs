import {createServer} from 'node:http';
import {env,owner,b,sqlite,request as fixtureRequest} from './test-saas.mjs';
import worker from '../dist/server/index.js';
const server=createServer(async(req,res)=>{
 try{
  if(req.url.startsWith('/__test/login')){const workspace=new URL(req.url,'http://127.0.0.1:4178').searchParams.get('workspace');res.writeHead(302,{'set-cookie':'rd_test_workspace='+ (workspace==='bravo'?'bravo':'owner')+'; Path=/; HttpOnly; SameSite=Strict',location:'/admin?view=billing'});res.end();return;}
  if(req.url==='/__test/mfa-login'){
   if(!sqlite.prepare("SELECT id FROM technicians WHERE email='mfa-browser@example.test'").get()){
    const response=await fixtureRequest('/api/admin/saas/workspaces',{cookie:owner,method:'POST',body:{name:'MFA browser fixture',adminEmail:'mfa-browser@example.test',planId:'starter'}});if(response.status!==201)throw Error('MFA fixture company failed');const data=await response.json();const token=new URL(data.setupUrl).hash.slice(7);
    const reset=await fixtureRequest('/api/auth/reset',{method:'POST',body:{token,password:'Browser MFA password 2026!'}});if(!reset.ok)throw Error('MFA fixture password failed');
   }
   res.writeHead(302,{'set-cookie':'rd_test_auth=real; Path=/; HttpOnly; SameSite=Strict',location:'/login'});res.end();return;
  }
  if(req.url==='/__test/mfa-stale'){
   sqlite.prepare("UPDATE security_sessions SET reauth_until=0 WHERE user_id IN (SELECT user_id FROM technicians WHERE email='mfa-browser@example.test')").run();res.writeHead(200,{'content-type':'application/json'});res.end('{}');return;
  }
  const buffers=[];for await(const chunk of req)buffers.push(chunk);
  const headers=new Headers();for(const [key,value] of Object.entries(req.headers))if(value)headers.set(key,Array.isArray(value)?value.join(','):value);
  if(!/rd_test_auth=real/.test(req.headers.cookie||''))headers.set('cookie', /rd_test_workspace=bravo/.test(req.headers.cookie||'') ? b.cookie : owner);
  const response=await worker.fetch(new Request('http://127.0.0.1:4178'+req.url,{method:req.method,headers,...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(buffers)})}),env);
  // HTTP-only local fixture adapter; production Secure cookie flags are checked in workerd tests.
  const responseHeaders=Object.fromEntries(response.headers),setCookies=response.headers.getSetCookie().map(cookie=>cookie.replace(/; Secure(?=;|$)/g,''));if(setCookies.length)responseHeaders['set-cookie']=setCookies;res.writeHead(response.status,responseHeaders);res.end(Buffer.from(await response.arrayBuffer()));
 }catch(error){res.writeHead(500);res.end(error.message);}
});server.listen(4178,'127.0.0.1',()=>console.log('Subscription browser test server on 4178'));
