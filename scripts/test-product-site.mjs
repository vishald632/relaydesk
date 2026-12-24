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
assert.match(pricing,/active accounts including the administrator/);
assert.match(pricing,/On-demand fleet jobs/);
assert.doesNotMatch(pricing,/Scheduled automation/);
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
