import {mkdir,readFile,readdir,rm,writeFile,copyFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';

// Only fingerprinted, browser-consumable Vite artifacts are public. Never
// stage HTML, sourcemaps or anything from the Worker/server directory.
const fingerprint=/^[A-Za-z0-9_-]+-[A-Za-z0-9_-]{8,}\.(?:js|css|svg|png|jpe?g|gif|webp|avif|woff2?|ttf|ico)$/;
const mime={js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',svg:'image/svg+xml',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',avif:'image/avif',woff:'font/woff',woff2:'font/woff2',ttf:'font/ttf',ico:'image/x-icon'};
const headers={
 'cache-control':'public, max-age=31536000, immutable',
 'content-security-policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' wss:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
 'permissions-policy':'camera=(), geolocation=(), microphone=(self), display-capture=(self)',
 'referrer-policy':'no-referrer','x-content-type-options':'nosniff','x-frame-options':'DENY'
};
const publicPath=name=>'/console-assets/assets/'+name;
export async function stageAdminStaticAssets({adminUi,output,publicDir}){
 const entries=await readdir(resolve(adminUi,'assets'),{withFileTypes:true});
 const names=[];
 for(const entry of entries){
   if(entry.isFile()&&entry.name.endsWith('.map'))continue;
   if(!entry.isFile()||!fingerprint.test(entry.name))throw Error('Unexpected public console asset: '+entry.name);
   names.push(entry.name);
 }
 if(!names.some(n=>n.endsWith('.js'))||!names.some(n=>n.endsWith('.css')))throw Error('Console build missing JS or CSS');
 const index=await readFile(resolve(adminUi,'index.html'),'utf8');
 for(const match of index.matchAll(/(?:src|href)="(\/console-assets\/[^"]+)"/g)){
   if(!names.some(n=>publicPath(n)===match[1]))throw Error('HTML refers to an unstaged console asset: '+match[1]);
 }
 await rm(publicDir,{recursive:true,force:true});
 for(const name of names){
   const dest=resolve(publicDir,'console-assets','assets',name);
   await mkdir(dirname(dest),{recursive:true});
   await copyFile(resolve(adminUi,'assets',name),dest);
 }
 await writeFile(resolve(publicDir,'_headers'),'/console-assets/assets/*\n'+Object.entries(headers).map(([key,value])=>'  '+key+': '+value).join('\n')+'\n');
 // Keep only the small HTML shell in the Worker, after its existing auth checks.
 const html={contentType:'text/html; charset=utf-8',body:index};
 await writeFile(resolve(output,'admin-ui-assets.js'),'export const adminUiAssets = '+JSON.stringify({'/console':html,'/console/':html,'/admin':html})+';\n');
 return names;
}
export async function readAdminStaticAssets(publicDir){
 const dir=resolve(publicDir,'console-assets','assets'),entries=await readdir(dir,{withFileTypes:true}),assets={};
 for(const entry of entries){
   if(!entry.isFile()||!fingerprint.test(entry.name))throw Error('Unexpected staged console asset: '+entry.name);
   assets[publicPath(entry.name)]={body:await readFile(resolve(dir,entry.name))};
 }
 return assets;
}
// Local browser fixture only; deployed public files use Cloudflare's binding.
export function fixtureAdminAssetBinding(publicDir){
 return {async fetch(request){
   const path=new URL(request.url).pathname;
   const name=path.slice('/console-assets/assets/'.length);
   if(!['GET','HEAD'].includes(request.method)||!path.startsWith('/console-assets/assets/')||!fingerprint.test(name))return new Response(null,{status:404});
   try{
     const body=await readFile(resolve(publicDir,'console-assets','assets',name));
     return new Response(request.method==='HEAD'?null:body,{headers:{...headers,'content-type':mime[name.split('.').at(-1)]}});
   }catch(error){if(error.code==='ENOENT')return new Response(null,{status:404});throw error;}
 }};
}
