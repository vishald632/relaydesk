import { policyPaths, policyMeta } from '../worker/policy-site.js';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
import { productPage, productPaths, productScript } from '../worker/product-site.js';
import { env, sqlite } from './test-saas.mjs';

const request=(path,method='GET',environment=env)=>worker.fetch(new Request('https://relaydesk.example'+path,{method}),environment);
for(const path of productPaths){
 const response=await request(path);assert.equal(response.status,200,path);
 assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/);
 const page=await response.text();assert.match(page,/<main id="main">/);assert.match(page,/aria-label="Theme"/);
 assert.ok(page.includes('https://relaydesk.example'+(path==='/'?'/':path)));
 assert.ok(!page.includes('owner@example.test')&&!page.includes('Company Bravo'),'Customer data leaked to public pages');
 assert.ok(!page.includes('vishaldubey.in'),'External contact domain remains');
 const ids=[...page.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(ids.length,new Set(ids).size,path+' duplicate element IDs');
 for(const script of [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)])new Function(script[1]);
 const head=await request(path,'HEAD');assert.equal(head.status,200);assert.equal(await head.text(),'');
}
sqlite.prepare("UPDATE subscription_plans SET name=?,price_minor=0,currency='INR',features_json=? WHERE id='mini'").run('<script>alert("catalog")</script>',JSON.stringify({remoteControl:false}));
sqlite.prepare("UPDATE subscription_plans SET price_minor=12345,currency='INR',billing_interval='year' WHERE id='team'").run();
const pricing=await(await request('/pricing')).text();assert.ok(pricing.includes('&lt;script&gt;alert(&quot;catalog&quot;)&lt;/script&gt;'));assert.ok(!pricing.includes('<script>alert("catalog")</script>'));
assert.match(pricing,/₹0/);assert.match(pricing,/₹123\.45/);assert.match(pricing,/\/ year/);assert.match(pricing,/Not included/);assert.ok(!pricing.includes('Owner access'),'Private owner plan leaked');
const offline=await request('/pricing','GET',{DB:{prepare(){throw Error('Database offline')}}});assert.equal(offline.status,200);assert.match(await offline.text(),/Request pricing/);
for(const path of ['/join','/support']){const response=await request(path);assert.equal(response.status,200);assert.match(await response.text(),/id="joinForm"/);}
assert.equal((await request('/admin')).status,401,'Public marketing bypassed dashboard authentication');
assert.equal((await request('/api/admin/subscription')).status,401);
const sitemap=await(await request('/sitemap.xml')).text();assert.match(sitemap,/https:\/\/relaydesk.example\/features/);assert.ok(!sitemap.includes('/admin')&&!sitemap.includes('/join'));
const robots=await(await request('/robots.txt')).text();assert.match(robots,/Disallow: \/api\//);assert.match(robots,/Sitemap: https:\/\/relaydesk.example\/sitemap.xml/);
new Function(productScript);
const home=productPage();assert.match(home,/role="tablist"/);assert.match(home,/PRODUCT ILLUSTRATION/);assert.match(home,/Request pricing/);
console.log('Public product site passed: anonymous pages, authenticated console, public-only catalog, XSS escaping, zero/year pricing, outage fallback, HEAD, support routes and SEO.');

// Changes in the plan editor must reach all public surfaces without exposing
// native-client permissions or advertising a disabled protection.
const catalog=[[true,true],[false,true],[true,false]].map(([screenBlank,localInputBlock],i)=>({
 id:'public-'+i,name:'Plan '+i,devices:(i+1)*10,technicians:3,price:59900,currency:'INR',interval:'month',
 features:{remoteView:true,remoteControl:true,screenBlank,localInputBlock,clipboard:true,nativeViewer:true}
}));
for(const path of ['/','/pricing']){
 const page=productPage(path,catalog);
 const cards=Array.from(page.matchAll(/<article (?:class="plan[^"]*"|id="tier-.*?")[^>]*>([\s\S]*?)<\/article>/g),m=>m[1]);
 assert.equal(cards.length,3,path);
 for(const [i,card] of cards.entries()){
   assert.equal(card.includes('Privacy screen'),catalog[i].features.screenBlank);
   assert.equal(card.includes('Local input protection'),catalog[i].features.localInputBlock);
   assert.doesNotMatch(card,/Windows viewer/i);
 }
 if(path==='/pricing'){
   assert.doesNotMatch(page,/Windows viewer/i);
   for(const [label,feature] of [['Privacy screen','screenBlank'],['Local input protection','localInputBlock']]){
     const row=page.split('<th scope="row">'+label+'</th>')[1].split('</tr>')[0];
     assert.deepEqual([...row.matchAll(/data-included="(true|false)"/g)].map(m=>m[1]==='true'),catalog.map(p=>p.features[feature]));
   }
 }
}

const published=['Starter','Team','Business'].map((name,i)=>({
 name,id:name.toLowerCase(),devices:[10,100,1000][i],technicians:[2,10,50][i],
 currency:'INR',price:[59900,149900,599900][i],interval:'month',
 features:{remoteView:true,remoteControl:true,screenBlank:true,localInputBlock:true,recording:i>0,recordingDownload:true,operations:i===2}
}));
const offer={autoPay:true,planIds:published.map(p=>p.id),plans:published.map(p=>({planId:p.id,interval:p.interval,cycles:12}))};
for(const path of productPaths.filter(path=>!policyPaths.includes(path))){
 const html=productPage(path,published,undefined,offer);
 assert.doesNotMatch(html,/free trial|start a trial|controlled rollout|Windows viewer/i);
 const main=html.split('<main id="main">')[1].split('</main>')[0];
 assert.match(main,/unattended/i,path);
 assert.match(html,/<meta name="description" content="[^"]*unattended/i,path);
 if(path==='/'){
  assert.match(main,/<h1>Unattended <em>remote support[.]<\/em><\/h1>/);
  assert.match(main,/href="#unattended"/);
  assert.match(main,/id="unattended"/);
  assert.ok(main.indexOf('Eight characters · Windows device')<main.indexOf('Six digits · Browser session'));
  assert.match(main,/signed-in session/);
  assert.match(main,/pause support/);
  assert.match(main,/approve installation and ongoing access separately/);
 }
 if(!['/','/pricing'].includes(path))continue;
 for(const p of published)assert.ok(html.includes('href="/signup?plan='+p.id+'"'));
 for(const price of ['₹599','₹1,499','₹5,999'])assert.ok(html.includes(price));
 assert.doesNotMatch(html,/nativeViewer/);
 if(path==='/'){
  assert.match(html,/Subscriptions open/i);
  assert.match(html,/Six digits · Browser session/);
  assert.match(html,/Eight characters · Windows device/);
  assert.match(html,/Plans from <strong>₹599/);
 }
 if(path==='/pricing'){
  assert.match(html,/12 monthly payments/);
  assert.match(html,/Cancel renewal/);
  const options=html.split('id="needs"')[1].split('<\/fieldset>')[0];
  assert.match(options,/value="recording"/);
  assert.match(options,/value="operations"/);
  assert.doesNotMatch(options,/value="remoteView"/);
  const cards=[...html.matchAll(/data-tools="([^"]*)"/g)].map(m=>m[1].split(' '));
  assert.deepEqual(cards.map(c=>c.includes('recordingDownload')),[false,true,true]);
  assert.deepEqual(cards.map(c=>c.includes('operations')),[false,false,true]);
 }
}
const restricted=productPage('/pricing',published,undefined,{...offer,planIds:['team']});
assert.doesNotMatch(restricted,/signup\?plan=(starter|business)/);
assert.match(restricted,/contact\?plan=starter/);
assert.doesNotMatch(productPage('/pricing',published,undefined,{...offer,plans:[{interval:'year',cycles:3}]}),/12 monthly payments/);
assert.doesNotMatch(productPage('/',published),/Subscriptions open|Plans from/i);
console.log('Public pricing, subscription eligibility, payment terms, feature selection and invitations passed.');

// Exercise the finder embedded in the customer page, including simultaneous
// capacity and feature constraints, a no-match result and invalid inputs.
const vm=await import('node:vm');
const finder=productPage('/pricing',published,undefined,offer).split(';(function setupFinder(){')[1].split('</script>')[0];
const counts=[1,1].map(valueAsNumber=>({valueAsNumber,validity:{valid:true}}));
let selected=[],message='',events={};
const targets={needs:{addEventListener:(e,f)=>{events[e]=f}},fit:{set textContent(v){message=v},append(...items){message+=items.map(i=>i.textContent||i).join('')}},
 differences:{parentElement:{}},same:{}};
const cards=published.map((p,i)=>({id:'tier-'+i,dataset:{devices:p.devices,accounts:p.technicians,tools:Object.keys(p.features).filter(k=>p.features[k]).join(' ')},
 querySelector:q=>({textContent:q==='h2'?p.name:String(p.price)}),classList:{toggle(_,value){cards[i].matched=value}}}));
const controls={querySelectorAll:()=>counts,addEventListener:(e,f)=>{events[e]=f}};
vm.runInNewContext('(function setupFinder(){'+finder,{document:{querySelector:()=>controls,getElementById:k=>targets[k],createElement:()=>({}),
 querySelectorAll:q=>q==='.tiers article'?cards:q==='#needs input:checked'?selected:[]}});
assert.match(message,/Starter/);
counts[0].valueAsNumber=11;events.input();assert.match(message,/Team/);
counts[0].valueAsNumber=1;counts[1].valueAsNumber=3;events.input();assert.match(message,/Team/);
selected=[{value:'operations'}];events.change();assert.match(message,/Business/);
counts[0].valueAsNumber=1001;events.input();assert.match(message,/No listed plan/);
assert.ok(cards.every(c=>!c.matched));
counts[0].validity.valid=false;events.input();assert.match(message,/whole numbers/);
console.log('Plan finder passed device, account, tool and out-of-range checks.');

const branded=(host,path,method='GET')=>worker.fetch(new Request('https://'+host+path,{method}),env);
const page=await branded('nexasremote.com','/pricing');assert.equal(page.status,200);assert.match(await page.text(),/Nexas Remote/);
for(const [host,path,target] of [
 ['www.nexasremote.com','/pricing','https://nexasremote.com/pricing'],
 ['help.nexasremote.com','/','https://nexasremote.com/help'],
 ['nexasremote.com','/signup?plan=starter','https://app.nexasremote.com/signup?plan=starter'],
 ['app.nexasremote.com','/','https://app.nexasremote.com/admin'],
 ['app.nexasremote.com','/pricing','https://nexasremote.com/pricing'],
 ['nexasremote.com','//evil.example/path','https://app.nexasremote.com//evil.example/path']
]){const result=await branded(host,path);assert.equal(result.status,302);assert.equal(result.headers.get('location'),target);}
assert.equal((await branded('nexasremote.com','/api/admin/billing/razorpay','POST')).status,404);
assert.equal((await branded('app.nexasremote.com','/api/admin/subscription')).status,401);

for(const path of policyPaths){
 const response=await request(path);assert.equal(response.status,200,path);
 const html=await response.text();assert.ok(html.includes(policyMeta[path][0]));assert.match(html,/<h1>/);assert.match(html,/support@nexasremote.com/);assert.match(html,/aria-current="page"/);assert.ok(sitemap.includes('https://relaydesk.example'+path));assert.doesNotMatch(html,/vishald632@gmail.com|Godson Homecity|PrintNexas/i);
 for(const target of policyPaths)assert.ok(html.includes('href="'+target+'"'),target);
}
assert.match(productPage('/refund-policy'),/case-by-case/);assert.match(productPage('/refund-policy'),/no automatic refund/);assert.match(productPage('/terms'),/does not require AutoPay/);
console.log('Company and policy pages passed');
