import { policyPaths, policyMeta, policyPage, policyFooter, policyCss } from './policy-site.js';
import {comparisonPaths,comparisonMeta,comparisonSection,solutionPage,comparisonCss} from './competitor-site.js';
import {catalogSql,launchOfferAvailable,concurrentLimit,isNewPlan,isLaunch} from './launch-catalog.js';
import {horizon} from './welcome.js';
import { themeScript } from './theme.js';
import { featureDefinitions, planFeatures } from './plan-features.js';

export const productPaths = ['/', '/features', '/pricing', '/requirements', '/help', '/contact', ...comparisonPaths, ...policyPaths];
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const arrow = '<span aria-hidden="true">↗</span>';
const icons = {
 screen:'<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
 shield:'<path d="m12 3 8 4v5c0 5-8 9-8 9s-8-4-8-9V7z"/><path d="m8 12 3 3 5-6"/>',
 cursor:'<path d="m5 3 14 10-7 1-3 7z"/>',
 fleet:'<rect x="2" y="3" width="8" height="7" rx="1"/><rect x="14" y="3" width="8" height="7" rx="1"/><path d="M6 10v4h12v-4M12 14v5M8 21h8"/>',
 files:'<path d="M4 6V4h6l2 3h8v13H4zM8 13h8m-3-3 3 3-3 3"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 key:'<circle cx="8" cy="9" r="5"/><path d="m12 13 8 8 2-2-2-2 1-1-2-2-1 1"/>',
 globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c-6 6-6 12 0 18 6-6 6-12 0-18"/>',
 sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/>',
 mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 6 9 7 9-7"/>',
 check:'<path d="m5 12 4 4 10-10"/>',
 windows:'<path d="m3 5 8-1v7H3zm10-1 8-1v8h-8zM3 13h8v7l-8-1zm10 0h8v8l-8-1z"/>',
 bolt:'<path d="m13 2-9 12h7l-1 8 10-13h-8z"/>',
};
function icon(name){return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(icons[name]||icons.screen)+'</svg>';}
const button = (label,href,secondary=false) => '<a class="btn'+(secondary?' secondary':'')+'" href="'+escape(href)+'">'+label+arrow+'</a>';
const labels={remoteView:'Remote viewing',remoteControl:'Mouse & keyboard control',screenBlank:'Privacy screen',localInputBlock:'Local input protection',clipboard:'Clipboard sharing',fileTransfer:'File transfer',recording:'Session recording',recordingDownload:'Recording downloads',automation:'On-demand fleet jobs',operations:'Remote operations',wakeOnLan:'Wake-on-LAN',enrollment:'Device enrollment'};
// Public highlights and the comparison table share the same catalog. Private
// permissions (including the native client) stay under the owner's control.
const publicFeatures=Object.keys(labels).filter(k=>Object.hasOwn(featureDefinitions,k));
function includesFeature(plan,key){
 return plan.features?.[key]===true && (key!=='recordingDownload'||plan.features.recording===true);
}
function highlights(plan,plans,brief){
 const enabled=publicFeatures.filter(k=>includesFeature(plan,k));
 const extra=enabled.filter(k=>plans.some(other=>!includesFeature(other,k)));
 const order=brief?['remoteView','remoteControl','screenBlank','localInputBlock',...extra,...enabled]:[...extra,...enabled];
 return [...new Set(order)].filter(k=>enabled.includes(k)).slice(0,brief?6:enabled.length);
}
function planAction(p,offer,secondary=false){
 if(offer?.freeTrial)return button('Start free trial','/signup',secondary);
 const included=offer?.autoPay?offer.planIds?.includes(p.id):offer?.planId===p.id;
 if(!included)return button('Contact sales','/contact?plan='+encodeURIComponent(p.id),true);
 return button(offer.autoPay?'Subscribe to '+escape(p.name):'Create account',offer.autoPay?'/signup?plan='+encodeURIComponent(p.id):'/signup',secondary);
}
function startingPrice(plans,offer){
 const options=plans.filter(p=>(offer?.freeTrial&&p.interval==='month'||offer?.autoPay&&offer.planIds?.includes(p.id))&&Number.isSafeInteger(p.price)&&p.price>0);
 if(!options.length||options.some(p=>p.currency!==options[0].currency||p.interval!==options[0].interval))return '';
 const first=options.reduce((a,b)=>a.price<=b.price?a:b);
 return '<a class="start-price" href="/pricing">Plans from <strong>'+priceText(first)+'</strong> per workspace</a>';
}
function limits(p){
 return '<div class="capacity"><div><b>'+escape(p.devices.toLocaleString('en-IN'))+'</b> devices</div><div><b>'+escape(p.technicians.toLocaleString('en-IN'))+'</b> accounts</div></div>';
}
function billingSummary(offer){
 if(offer?.freeTrial)return '<p class="pricing-note">Try Nexas Remote for seven days on up to five devices, with one account and one concurrent session. No card or AutoPay is required. Choose a paid plan in Billing when ready. Launch monthly prices apply for up to three payments; launch annual prices apply for one year. '+(offer?.linkedPlanIds?.length?'Eligible offers renew at the regular rate after the introductory cycles when authorized; other launch terms require separate approval.':'A new regular-price term requires your approval.')+'</p>';
 if(!offer?.autoPay)return '<p class="pricing-note">Access starts after payment is confirmed. <a href="/contact?topic=pricing">Ask about payment options</a></p>';
 const monthly=offer.plans?.length&&offer.plans.every(p=>p.interval==='month'&&p.cycles===12);
 return `<section class="pay-guide" aria-label="How billing works">
 <article>${icon('key')}<h3>Pay at signup</h3><p>Verify your email and pay for the first ${monthly?'month':'billing period'} through Razorpay. Your workspace activates after payment confirmation.</p></article>
 <article>${icon('clock')}<h3>Manage renewals</h3><p>${monthly?'With your approval, Razorpay AutoPay covers up to 12 monthly payments, including the first.':'Razorpay shows the payment schedule before you approve AutoPay.'} Cancel renewal to keep access through the paid period.</p></article>
 <article>${icon('fleet')}<h3>Change your plan</h3><p>In Company &amp; billing, review invoices and compare plans. When eligible, choose a different plan for the next term and approve its payment.</p></article>
 </section>`;
}

// Only published catalog fields are exposed. No workspace, customer, usage,
// billing reference, credential or subscription records enter the public page.
export async function publicProductPlans(env){
 try {
  const result=await env.DB.prepare('SELECT id,name,device_limit,technician_limit,price_minor,currency,billing_interval,features_json FROM subscription_plans WHERE '+catalogSql(env,await launchOfferAvailable(env))+' ORDER BY device_limit,id LIMIT 12').all();
  return (result.results||[]).map(row=>{
   let features={};try{features=planFeatures(row.features_json)}catch{}
   return {id:row.id,name:row.name,devices:Number(row.device_limit),technicians:Number(row.technician_limit),price:row.price_minor==null?null:Number(row.price_minor),currency:row.currency,interval:row.billing_interval,features,...(isNewPlan(row.id)?{concurrent:concurrentLimit(row.id)}:{})};
  });
 } catch {return [];}
}

const css=String.raw`
:root{color-scheme:light;--bg:#f5f7fb;--surface:#ffffff;--panel:#eef2f8;--ink:#141827;--muted:#546176;--line:#d8dfea;--accent:#087e8b;--soft:#e1f1f2;--primary:#141827;--on-primary:#fff;--glass:#ffffffdf;--shadow:0 24px 70px #24344a15;--grid:#29394d09}
html[data-theme=dark]{color-scheme:dark;--bg:#0b101b;--surface:#121a29;--panel:#172235;--ink:#f0f3fa;--muted:#a7b3c8;--line:#2b384d;--accent:#6cddd4;--soft:#153a40;--primary:#84e4dc;--on-primary:#081d23;--glass:#101724e8;--shadow:0 24px 70px #0005;--grid:#baccee07}
*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:110px}body{margin:0;background:var(--bg);color:var(--ink);font-family:Arial,Helvetica,sans-serif;line-height:1.6}button,input,select,textarea{font:inherit}a{color:inherit;text-decoration:none}button{cursor:pointer}svg{width:22px;height:22px;flex-shrink:0}p{color:var(--muted);margin:0 0 1rem}h1,h2,h3,h4{line-height:1.08;letter-spacing:-.045em;margin:0}h1{font-size:clamp(3.2rem,6.2vw,5.7rem);font-weight:800}h2{font-size:clamp(2.3rem,4vw,3.8rem)}h3{font-size:1.35rem}em{font-family:Georgia,'Times New Roman',serif;font-weight:400;color:var(--accent)}[hidden]{display:none!important}::selection{background:var(--soft);color:var(--accent)}:focus-visible{outline:3px solid var(--accent);outline-offset:5px}.skip{position:fixed;left:20px;top:-100px;z-index:100;background:var(--surface);padding:12px}.skip:focus{top:12px}
.wrap{width:min(1240px,calc(100% - 64px));margin-inline:auto}.site-header{position:sticky;top:18px;z-index:30;margin:18px 22px 0;border:1px solid var(--line);border-radius:18px;background:var(--glass);backdrop-filter:blur(20px);box-shadow:0 8px 40px #17203508}.nav-shell{min-height:74px;display:flex;align-items:center;gap:28px;padding:12px 20px}.brand{display:flex;align-items:center;gap:11px;flex-shrink:0}.brand-mark{display:grid;place-items:center;width:42px;height:42px;background:linear-gradient(135deg,#09929b,#5263ce);border-radius:12px;color:#fff}.brand-mark svg{width:25px;height:25px}.brand strong{display:block;font-size:19px;letter-spacing:-.6px;line-height:1.3}.brand small{font-size:9px;color:var(--muted);letter-spacing:1.8px}.nav-links{display:flex;gap:24px;align-items:center;margin-left:auto;font-size:13px;font-weight:600}.nav-links a{color:var(--muted)}.nav-links a:hover,.nav-links a[aria-current=page]{color:var(--accent)}.nav-actions{display:flex;gap:12px;align-items:center;font-size:13px}.nav-actions .btn{padding:11px 15px;min-height:42px}.theme-control{display:flex;align-items:center;gap:7px;padding:4px 9px;border:1px solid var(--line);border-radius:11px;background:var(--panel);color:var(--muted)}.theme-control svg{width:17px}.theme-control select{border:0;background:transparent;color:var(--ink);font-size:11px;font-weight:700;padding:7px 2px;max-width:70px}.theme-control option{background:var(--surface);color:var(--ink)}.menu-toggle{display:none;background:var(--panel);color:var(--ink);border:1px solid var(--line);border-radius:10px;padding:10px 12px}.btn{display:inline-flex;justify-content:center;align-items:center;gap:23px;background:var(--primary);color:var(--on-primary);padding:16px 22px;border:1px solid transparent;border-radius:10px;font-size:13px;font-weight:700;min-height:52px;transition:transform .2s,box-shadow .2s}.btn span{font-size:18px}.btn:hover{transform:translateY(-2px);box-shadow:0 6px 18px #12182c18}.btn.secondary{background:transparent;color:var(--ink);border-color:var(--line)}.text-link{display:inline-flex;align-items:center;gap:14px;color:var(--accent);font-size:13px;font-weight:700}.eyebrow{text-transform:uppercase;font-size:10px;letter-spacing:1.8px;font-weight:700;color:var(--accent);display:flex;align-items:center;gap:9px;margin-bottom:22px}.dot{width:7px;height:7px;border-radius:50%;background:#169c7a;display:inline-block;box-shadow:0 0 12px #169c7a50}.hero{position:relative;padding:96px 0 76px;overflow:hidden;isolation:isolate}.hero:before{content:'';position:absolute;inset:-120px 0 0;z-index:-1;background:radial-gradient(ellipse at 12% 20%,#8e79d820,transparent 50%),radial-gradient(ellipse at 82% 28%,#43b8bb18,transparent 45%),linear-gradient(var(--grid) 1px,transparent 1px),linear-gradient(90deg,var(--grid) 1px,transparent 1px);background-size:auto,auto,64px 64px,64px 64px;mask-image:linear-gradient(#000 72%,transparent)}.hero-grid{display:grid;grid-template-columns:1fr 1.12fr;gap:55px;align-items:center}.hero h1 em{display:block;font-size:.93em;letter-spacing:-.055em;line-height:1.1;margin-top:12px}.hero-copy>p{font-size:16px;line-height:1.8;max-width:470px;margin:28px 0}.actions{display:flex;gap:12px;flex-wrap:wrap}.hero-note{display:flex;gap:19px;flex-wrap:wrap;font-size:10px;color:var(--muted);margin-top:27px}.hero-note span{display:flex;gap:7px;align-items:center}.hero-note svg{width:14px;height:14px}.scroll-cue{display:block;text-align:center;font-size:9px;letter-spacing:2px;color:var(--muted);margin-top:64px}.product-demo{padding:10px;background:var(--glass);border:1px solid var(--line);border-radius:22px;box-shadow:var(--shadow)}.demo-tabs{display:flex;gap:6px;margin-bottom:10px}.demo-tabs button{flex:1;border:1px solid var(--line);border-radius:10px;background:var(--surface);color:var(--muted);font-size:10px;min-height:44px;display:flex;gap:7px;align-items:center;justify-content:center;font-weight:700}.demo-tabs svg{width:16px}.demo-tabs button[aria-selected=true]{color:var(--accent);background:var(--soft);border-color:var(--accent)}.demo-window{border:1px solid var(--line);border-radius:13px;overflow:hidden;background:var(--surface)}.window-bar{padding:13px 16px;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:12px;font-size:9px;letter-spacing:1px;color:var(--muted)}.window-dots{display:flex;gap:4px}.window-dots i{width:5px;height:5px;border-radius:50%;background:#99a2b1}.window-dots i:first-child{background:#dd816d}.window-bar>span:last-child{margin-left:auto;color:var(--accent);font-size:8px}.demo-canvas{min-height:295px;padding:24px;background:linear-gradient(var(--grid) 1px,transparent 1px),linear-gradient(90deg,var(--grid) 1px,transparent 1px);background-size:28px 28px;display:flex;flex-direction:column;justify-content:center;position:relative}.screen-illustration{padding:14px;background:var(--panel);border:1px solid var(--line);border-radius:11px;box-shadow:0 14px 30px #15213b12;transform:perspective(900px) rotateY(-3deg)}.screen-top{display:flex;justify-content:space-between;align-items:center;font-size:9px;color:var(--muted);margin-bottom:12px}.screen-desktop{display:grid;grid-template-columns:50px 1fr;min-height:178px;gap:13px;background:linear-gradient(135deg,#315189,#73939e);border-radius:6px;padding:16px;position:relative}.desktop-icons{display:grid;gap:16px;align-content:start;color:#ffffffde}.desktop-icons svg{width:23px;height:23px}.sample-window{border-radius:7px;background:#f7f9fc;color:#1d2e42;align-self:center;padding:13px;max-width:245px;box-shadow:0 10px 30px #0c162b30;font-size:9px}.sample-toolbar{display:flex;gap:5px;align-items:center;padding-bottom:9px;border-bottom:1px solid #dae1ec;color:#546176}.sample-toolbar span:last-child{margin-left:auto}.sample-files{display:grid;grid-template-columns:repeat(3,1fr);gap:11px;padding-top:15px;text-align:center}.sample-files svg{width:24px;height:24px;color:#4875af;margin:auto;display:block;margin-bottom:4px}.cursor-shape{position:absolute;right:35%;bottom:40px;color:#fff;filter:drop-shadow(1px 2px 2px #0008);transform:rotate(-12deg);width:27px;height:27px}.cursor-label{position:absolute;right:15%;bottom:20px;background:#243d5c;color:#fff;font-size:8px;padding:4px 9px;border-radius:4px}.demo-toolbar{display:flex;gap:15px;font-size:9px;color:var(--muted);padding-top:13px}.demo-toolbar span{display:flex;align-items:center;gap:4px}.demo-toolbar svg{width:13px;height:13px}.demo-caption{padding:22px 18px;display:grid;grid-template-columns:1fr 1fr;gap:14px;align-items:center;border-top:1px solid var(--line)}.demo-caption small{display:block;font-size:8px;letter-spacing:1.2px;color:var(--accent);margin-bottom:8px}.demo-caption h3{font-size:17px}.demo-caption p{font-size:11px;margin:0;line-height:1.7}.device-demo-list{display:grid;gap:10px}.device-demo{display:flex;gap:12px;align-items:center;background:var(--surface);padding:14px;border:1px solid var(--line);border-radius:9px}.device-demo>svg{color:var(--accent);width:27px;height:27px}.device-demo strong{font-size:12px;display:block}.device-demo small{font-size:9px;color:var(--muted)}.device-demo .badge{margin-left:auto}.badge{font-size:8px;color:var(--accent);background:var(--soft);border:1px solid var(--line);padding:3px 7px;border-radius:20px}.consent-card{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:22px;max-width:360px;margin:auto;box-shadow:var(--shadow)}.consent-card>svg{color:var(--accent);width:30px;height:30px;margin-bottom:14px}.consent-card h3{font-size:18px;margin-bottom:12px}.consent-card p{font-size:11px}.consent-options{display:flex;gap:8px;font-size:10px;font-weight:700}.consent-options span{flex:1;text-align:center;padding:9px;border-radius:6px;background:var(--soft);color:var(--accent)}.consent-options span:first-child{background:var(--panel);color:var(--muted)}
.audience{border-block:1px solid var(--line);padding:24px 0}.audience .wrap{display:flex;justify-content:space-between;align-items:center;gap:28px;flex-wrap:wrap}.audience small{font-size:9px;letter-spacing:1.3px;color:var(--muted)}.audience span{font-size:12px;font-weight:700;display:flex;gap:8px;align-items:center}.audience svg{width:17px;color:var(--accent)}.section{padding:94px 0}.section-head{display:flex;justify-content:space-between;gap:40px;align-items:flex-end;margin-bottom:40px}.section-head h2{max-width:640px}.section-head>p{max-width:350px;font-size:14px;margin:0}.section-head .eyebrow{margin-bottom:18px}.feature-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:18px}.feature-card{padding:28px;border:1px solid var(--line);border-radius:15px;background:var(--surface);transition:transform .2s,border-color .2s}.feature-card:hover{transform:translateY(-4px);border-color:var(--accent)}.feature-card .feature-icon{display:grid;place-items:center;width:46px;height:46px;border:1px solid var(--line);background:var(--soft);border-radius:12px;color:var(--accent);margin-bottom:28px}.feature-card>small{font-size:9px;letter-spacing:1.5px;color:var(--muted)}.feature-card h3{margin:12px 0 14px}.feature-card p{font-size:13px;margin:0;line-height:1.8}.features-link{display:flex;justify-content:space-between;align-items:center;gap:20px;margin-top:28px;font-size:11px;color:var(--muted)}.flow-section{background:var(--panel);border-block:1px solid var(--line)}.flow-grid{display:grid;grid-template-columns:1fr 1.3fr;gap:75px;align-items:center}.flow-copy p{font-size:14px;margin:24px 0}.step-list{display:grid;gap:0}.step{display:grid;grid-template-columns:48px 1fr;gap:24px;align-items:start;padding:25px 0;border-bottom:1px solid var(--line)}.step:first-child{padding-top:0}.step:last-child{border:0;padding-bottom:0}.step-number{width:46px;height:46px;display:grid;place-items:center;border:1px solid var(--line);border-radius:50%;background:var(--surface);font-size:12px;color:var(--accent)}.step h3{font-size:21px;margin-bottom:9px}.step p{font-size:13px;margin:0;max-width:460px}.wide-panel{display:grid;grid-template-columns:1fr 1fr;gap:65px;align-items:center}.control-art{padding:32px;background:var(--surface);border:1px solid var(--line);border-radius:19px;box-shadow:var(--shadow)}.control-art header{display:flex;align-items:center;justify-content:space-between;font-size:10px;color:var(--muted);letter-spacing:1.2px;padding-bottom:22px;border-bottom:1px solid var(--line)}.control-art header svg{color:var(--accent)}.control-row{display:flex;gap:12px;align-items:center;padding:20px 0;border-bottom:1px solid var(--line)}.control-row>svg{color:var(--accent)}.control-row strong{font-size:12px;display:block}.control-row small{font-size:10px;color:var(--muted)}.control-row .badge{margin-left:auto}.control-art>p{font-size:10px;margin:18px 0 0}.bullet-list{list-style:none;padding:0;margin:25px 0;display:grid;gap:13px}.bullet-list li{display:flex;gap:10px;align-items:flex-start;font-size:13px;color:var(--muted)}.bullet-list svg{width:16px;height:19px;color:var(--accent)}
.pricing-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,270px),1fr));gap:18px}.plan{background:var(--surface);padding:30px;border:1px solid var(--line);border-radius:16px;display:flex;flex-direction:column;position:relative;overflow:hidden}.plan.featured{border-color:var(--accent)}.plan-label{font-size:9px;letter-spacing:1.4px;color:var(--accent);text-transform:uppercase;margin-bottom:20px}.plan h3{font-size:25px;overflow-wrap:anywhere}.plan-price{font-size:28px;letter-spacing:-1px;color:var(--ink);font-weight:700;margin:25px 0 6px}.plan-price small{font-size:12px;letter-spacing:0;font-weight:400;color:var(--muted)}.plan .plan-sub{font-size:11px}.plan .bullet-list{padding-top:22px;border-top:1px solid var(--line);margin:22px 0 28px}.plan .btn{margin-top:auto}.pricing-note{font-size:11px;color:var(--muted);margin-top:24px}.notice{padding:18px 22px;border:1px solid var(--line);border-radius:12px;background:var(--soft);color:var(--muted);font-size:12px;margin:24px 0}.notice strong{color:var(--ink)}.requirements-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:18px}.requirements-card{border-top:2px solid var(--accent);padding:25px 22px;background:var(--surface);border-radius:0 0 12px 12px}.requirements-card>svg{width:30px;height:30px;color:var(--accent);margin-bottom:24px}.requirements-card h3{font-size:20px;margin-bottom:14px}.requirements-card p{font-size:13px;margin-bottom:15px}.requirements-card small{font-size:11px;color:var(--muted)}.faq-grid{display:grid;grid-template-columns:.75fr 1.25fr;gap:80px}.faq-grid p{font-size:13px;margin-top:22px}.faq-list details{border-bottom:1px solid var(--line)}.faq-list summary{list-style:none;cursor:pointer;padding:21px 28px 21px 0;font-size:14px;font-weight:600;position:relative}.faq-list summary::-webkit-details-marker{display:none}.faq-list summary:after{content:'+';position:absolute;right:0;font-size:20px;font-weight:400;color:var(--accent);top:15px}.faq-list details[open] summary:after{content:'−'}.faq-list p{font-size:13px;line-height:1.8;padding-right:25px;margin:0 0 22px}.closing{padding:65px;background:radial-gradient(ellipse at 85% 80%,#43b8bb20,transparent 65%),var(--panel);border:1px solid var(--line);border-radius:20px;display:flex;align-items:center;justify-content:space-between;gap:40px}.closing h2{max-width:650px}.closing p{font-size:14px;margin:18px 0 0}.closing .actions{flex-shrink:0;flex-direction:column}.footer{padding:55px 0 28px;border-top:1px solid var(--line);margin-top:90px}.footer-main{display:grid;grid-template-columns:2fr repeat(3,1fr);gap:35px;padding-bottom:44px}.footer-main p{font-size:12px;max-width:285px;margin:20px 0}.footer-column strong{font-size:10px;letter-spacing:1.3px;display:block;margin-bottom:17px;color:var(--muted);text-transform:uppercase}.footer-column a{display:block;font-size:12px;margin:8px 0}.footer-column a:hover{color:var(--accent)}.footer-bottom{border-top:1px solid var(--line);padding-top:22px;display:flex;justify-content:space-between;gap:20px;color:var(--muted);font-size:10px}
.page-intro{padding:75px 0 45px;max-width:850px}.page-intro h1{font-size:clamp(3rem,5.3vw,5rem)}.page-intro>p{font-size:16px;line-height:1.8;max-width:660px;margin:28px 0 0}.page-intro .eyebrow{margin-bottom:25px}.page-section{padding:20px 0 70px}.table-wrap{overflow:auto;border:1px solid var(--line);border-radius:13px;margin-top:30px}.comparison{border-collapse:collapse;width:100%;font-size:12px;min-width:500px;background:var(--surface)}.comparison th,.comparison td{padding:16px 20px;text-align:left;border-bottom:1px solid var(--line)}.comparison th{background:var(--panel);font-size:11px}.comparison tr:last-child td{border:0}.comparison td:first-child{color:var(--muted)}.support-grid{display:grid;grid-template-columns:1fr 1fr;gap:22px}.support-card{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:34px}.support-card>svg{color:var(--accent);width:34px;height:34px;margin-bottom:25px}.support-card h2{font-size:28px;margin-bottom:17px}.support-card p{font-size:13px;margin-bottom:24px}.contact-grid{display:grid;grid-template-columns:.8fr 1.2fr;gap:65px;align-items:start}.contact-aside h2{font-size:31px}.contact-aside>p{margin:20px 0;font-size:14px}.contact-aside .text-link{overflow-wrap:anywhere}.enquiry-trap{position:absolute!important;left:-10000px!important;width:1px!important;height:1px!important;overflow:hidden!important}.enquiry{padding:32px;background:var(--surface);border:1px solid var(--line);border-radius:16px}.form-head{display:flex;justify-content:space-between;gap:15px;align-items:center;font-size:10px;letter-spacing:1.5px;color:var(--muted);margin-bottom:28px}.form-grid{display:grid;grid-template-columns:1fr 1fr;gap:20px}.enquiry label{display:grid;gap:7px;font-size:10px;font-weight:700;color:var(--muted);letter-spacing:.5px}.enquiry input,.enquiry select,.enquiry textarea{border:1px solid var(--line);border-radius:8px;padding:12px;background:var(--bg);color:var(--ink);font-size:13px;min-height:46px;width:100%;letter-spacing:0}.enquiry textarea{min-height:110px;resize:vertical}.full{grid-column:1/-1}.enquiry .actions{margin-top:24px}.enquiry .btn{cursor:pointer}.form-note{font-size:10px;margin:18px 0 0}.form-result{font-size:12px;margin-top:16px;color:var(--accent)}.process-note{display:grid;gap:20px;margin-top:34px}.process-note>div{display:flex;gap:15px;font-size:12px;color:var(--muted)}.process-note b{font-size:10px;color:var(--accent);padding-top:2px}.section-copy{font-size:14px;margin:24px 0}.feature-detail{display:grid;grid-template-columns:1fr 1fr;gap:50px;padding:42px 0;border-bottom:1px solid var(--line)}.feature-detail:last-child{border:0}.feature-detail h2{font-size:30px}.feature-detail h2 svg{display:inline-block;color:var(--accent);margin-right:15px;width:28px;height:28px}.feature-detail p{font-size:14px;margin:18px 0 0}.feature-detail .bullet-list{margin:0}.status-note{font-size:10px;color:var(--muted);margin-top:24px}.illustration-label{font-size:8px;color:var(--muted);display:block;text-align:right;padding:8px 7px 0;letter-spacing:1px}
@media(min-width:1600px){.hero{padding-top:120px}.hero-grid{gap:80px}}
@media(max-width:1120px){.nav-shell{gap:15px}.nav-links{gap:15px}.nav-actions .signin{display:none}.hero-grid{gap:30px}.hero h1{font-size:4.1rem}.demo-canvas{padding:18px}.nav-links{font-size:12px}.section-head{gap:25px}.flow-grid{gap:45px}}
@media(max-width:900px){.wrap{width:calc(100% - 40px)}.menu-toggle{display:block;margin-left:auto}.nav-links{display:none;position:absolute;top:100%;left:0;right:0;background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:22px;box-shadow:var(--shadow);flex-wrap:wrap;font-size:14px;gap:20px}.nav-links.open{display:flex}.nav-actions{margin-left:0}.hero{padding-top:65px}.hero-grid{grid-template-columns:1fr;gap:45px}.hero-copy{max-width:680px}.hero h1{font-size:clamp(3.4rem,8vw,5rem)}.hero-copy>p{max-width:580px}.product-demo{max-width:640px;width:100%;margin:auto}.demo-canvas{min-height:315px;padding:28px}.screen-desktop{min-height:185px}.sample-window{max-width:300px}.section{padding:70px 0}.section-head{display:block}.section-head>p{max-width:620px;margin-top:22px}.feature-grid{grid-template-columns:1fr 1fr}.flow-grid,.wide-panel,.faq-grid,.contact-grid{grid-template-columns:1fr;gap:40px}.control-art{max-width:640px}.closing{padding:38px;display:block}.closing .actions{flex-direction:row;margin-top:28px}.requirements-grid{grid-template-columns:1fr}.requirements-card{display:block}.footer-main{grid-template-columns:2fr 1fr 1fr}.footer-main>div:first-child{grid-column:1/-1}.page-intro{padding-top:65px}.contact-aside{max-width:580px}}
@media(max-width:560px){.site-header{margin:10px 10px 0;top:10px;border-radius:14px}.nav-shell{min-height:65px;padding:10px;gap:9px}.brand-mark{width:34px;height:34px;border-radius:10px}.brand strong{font-size:16px}.brand small{font-size:7px;letter-spacing:1px}.theme-control{padding:3px 5px;gap:3px}.theme-control svg{display:none}.theme-control select{font-size:10px;max-width:62px}.nav-actions .btn{display:none}.menu-toggle{font-size:11px;padding:9px;min-height:38px}.hero{padding:48px 0 40px}.wrap{width:calc(100% - 36px)}.hero h1{font-size:clamp(2.9rem,11vw,4rem)}.hero-copy>p{font-size:14px}.eyebrow{font-size:8px;letter-spacing:1.25px}.hero-note{gap:13px;font-size:9px}.btn{font-size:12px;padding:14px 17px;gap:15px}.demo-tabs button{font-size:8px;gap:3px;padding:6px 3px}.demo-tabs svg{width:12px}.product-demo{padding:7px;border-radius:16px}.demo-canvas{min-height:250px;padding:13px}.screen-illustration{padding:10px}.screen-desktop{min-height:160px;padding:12px;grid-template-columns:30px 1fr;gap:8px}.sample-window{padding:10px;font-size:8px}.sample-files{gap:5px}.sample-files svg{width:18px;height:18px}.demo-caption{padding:17px 12px;gap:10px}.demo-caption h3{font-size:15px}.demo-caption p{font-size:10px}.demo-toolbar{gap:10px;font-size:8px}.window-bar{font-size:7px;padding:12px 10px;gap:8px}.cursor-label{right:9%}.scroll-cue{margin-top:36px}.audience .wrap{gap:18px;justify-content:flex-start}.audience small{flex-basis:100%}.audience span{font-size:10px}.feature-grid,.support-grid{grid-template-columns:1fr}.section{padding:55px 0}.feature-card{padding:24px}.feature-card .feature-icon{margin-bottom:22px}.section-head{margin-bottom:28px}.features-link{align-items:flex-start;flex-direction:column}.flow-grid{gap:25px}.step{gap:18px}.step h3{font-size:19px}.step-number{width:38px;height:38px}.step{grid-template-columns:38px 1fr}.control-art{padding:22px}.faq-grid{gap:22px}.faq-list summary{font-size:13px}.closing{padding:28px}.closing h2{font-size:2.25rem}.closing .actions{flex-direction:column}.footer{margin-top:55px;padding-top:36px}.footer-main{grid-template-columns:1fr 1fr;gap:26px}.footer-bottom{flex-direction:column;gap:7px}.page-intro{padding:50px 0 34px}.page-intro h1{font-size:3.1rem}.page-intro>p{font-size:14px;margin-top:20px}.feature-detail{grid-template-columns:1fr;gap:22px;padding:32px 0}.feature-detail h2{font-size:26px}.enquiry{padding:23px}.form-grid{grid-template-columns:1fr}.full{grid-column:auto}.plan{padding:26px}.contact-grid{gap:32px}.support-card{padding:27px}.table-wrap{margin-top:24px}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}*,*:before,*:after{transition:none!important;animation:none!important}.screen-illustration{transform:none}}
`;

const features=[
 ['screen','01 · CONNECT','Switch monitors','Choose a display and adjust video quality when the connection slows down.'],
 ['cursor','02 · RESOLVE','Share control','Start in view-only mode or use the mouse and keyboard on an approved Windows device. One technician controls the session at a time.'],
 ['fleet','03 · ORGANIZE','Check device health','Group computers by location. Check CPU, memory, disk usage and agent versions before you connect.'],
 ['shield','04 · PROTECT','Set access limits','Choose who can connect. Privacy screen and local input protection are temporary controls on supported devices.'],
 ['files','05 · TRANSFER','Transfer files','Move a file or share clipboard text during a session when the plan and device policy allow it.'],
 ['clock','06 · REVIEW','Review past work','See who connected and review the actions they took. Session recording depends on your plan and recording policy.'],
];
function featureCards(){return '<div class="feature-grid">'+features.map(([i,n,h,p])=>'<article class="feature-card"><div class="feature-icon">'+icon(i)+'</div><small>'+n+'</small><h3>'+h+'</h3><p>'+p+'</p></article>').join('')+'</div>';}
function brand(){return '<a class="brand" href="/" aria-label="Nexas Remote home"><span class="brand-mark">'+icon('screen')+'</span><span><strong>Nexas Remote</strong><small>REMOTE SUPPORT</small></span></a>';}
function nav(path,offer){return '<a class="skip" href="#main">Skip to content</a><header class="site-header"><div class="nav-shell">'+brand()+'<button class="menu-toggle" aria-label="Open navigation" aria-expanded="false" aria-controls="product-nav">Menu</button><nav class="nav-links" id="product-nav" aria-label="Main navigation">'+[['Features','/features'],['Pricing','/pricing'],['Compare','/compare'],['Requirements','/requirements'],['Support','/help'],['Sign in','/admin']].map(([n,p])=>'<a href="'+p+'"'+(p===path?' aria-current="page"':'')+'>'+n+'</a>').join('')+'</nav><div class="nav-actions"><a class="signin" href="/admin">Sign in</a><label class="theme-control">'+icon('sun')+'<select aria-label="Theme" data-theme-picker><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>'+button(offer?.freeTrial?'Start free trial':offer?.autoPay?'Subscribe now':offer?'Create account':'Contact sales',offer?'/signup':'/contact')+'</div></div></header>';}
function footer(contactEmail){return '<footer class="footer"><div class="wrap"><div class="footer-main"><div>'+brand()+'<p>Nexas Remote provides unattended remote support for Windows PCs and one-time screen sharing in a browser.</p></div><div class="footer-column"><strong>Product</strong><a href="/features">Features</a><a href="/pricing">Pricing</a><a href="/compare">Compare alternatives</a><a href="/solutions/it-service-providers">IT service providers</a><a href="/solutions/printer-support">Printer support</a><a href="/solutions/small-business">Small businesses</a><a href="/requirements">Requirements</a></div><div class="footer-column"><strong>Get connected</strong><a href="/join">Join a support session</a><a href="/admin">Technician sign in</a><a href="/install">Enroll your device</a></div><div class="footer-column"><strong>Talk to us</strong><a href="/help">Support & FAQ</a><a href="/contact">Request a demo</a><a href="/contact">Contact the team</a>'+(contactEmail?'<a href="mailto:'+escape(contactEmail)+'">'+escape(contactEmail)+'</a>':'')+'<a href="/about">About Nexas Remote '+arrow+'</a></div></div>'+policyFooter()+'<div class="footer-bottom"><span>© '+new Date().getUTCFullYear()+' Nexas Remote. All rights reserved.</span><span>Windows remote control · Browser screen sharing</span></div></div></footer>';}
function intro(kicker,title,text){return '<div class="wrap"><section class="page-intro"><div class="eyebrow">'+kicker+'</div><h1>'+title+'</h1><p>'+text+'</p></section></div>';}
function closing(){return '<div class="wrap"><section class="closing"><div><div class="eyebrow">TALK TO THE TEAM</div><h2>Need help choosing?</h2><p>Ask about plans, device compatibility or a demonstration.</p></div><div class="actions">'+button('Request a demo','/contact')+button('Contact support','/contact?topic=support',true)+'</div></section></div>';}

function demo(){return '<div class="product-demo"><div class="demo-tabs" role="tablist" aria-label="Explore Nexas Remote"><button role="tab" id="tab-remote" aria-controls="panel-remote" aria-selected="true" tabindex="0" data-demo="remote">'+icon('screen')+'Remote support</button><button role="tab" id="tab-fleet" aria-controls="panel-fleet" aria-selected="false" tabindex="-1" data-demo="fleet">'+icon('fleet')+'Managed devices</button><button role="tab" id="tab-consent" aria-controls="panel-consent" aria-selected="false" tabindex="-1" data-demo="consent">'+icon('shield')+'Control & consent</button></div><div class="demo-window"><div class="window-bar"><span class="window-dots" aria-hidden="true"><i></i><i></i><i></i></span><span>NEXAS REMOTE WORKSPACE</span><span>PRODUCT ILLUSTRATION</span></div><div role="tabpanel" id="panel-remote" aria-labelledby="tab-remote"><div class="demo-canvas"><div class="screen-illustration"><div class="screen-top"><span>Office workstation · Windows 11</span><span class="badge">Remote session</span></div><div class="screen-desktop">'+horizon(0)+'<div class="desktop-icons">'+icon('files')+icon('globe')+'</div><div class="sample-window"><div class="sample-toolbar">'+icon('files')+'<span>Project files</span><span>···</span></div><div class="sample-files">'+['Documents','Reports','Shared'].map(t=>'<div>'+icon('files')+t+'</div>').join('')+'</div></div><svg class="cursor-shape" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m5 3 14 10-7 1-3 7z"/></svg><span class="cursor-label">Technician</span></div><div class="demo-toolbar"><span>'+icon('screen')+'Display 1</span><span>'+icon('cursor')+'Remote control</span><span>'+icon('shield')+'Device policy</span></div></div></div><div class="demo-caption"><div><small>SEE · UNDERSTAND · RESOLVE</small><h3>Switch displays.</h3></div><p>Choose a monitor and adjust picture quality during the session.</p></div></div><div role="tabpanel" id="panel-fleet" aria-labelledby="tab-fleet" hidden><div class="demo-canvas"><div class="device-demo-list">'+[['Office workstation','Windows · Main office','Ready'],['Accounts laptop','Windows · Finance','Ready'],['Workshop desktop','Windows · Operations','Offline']].map(([n,d,s])=>'<div class="device-demo">'+icon('screen')+'<div><strong>'+n+'</strong><small>'+d+'</small></div><span class="badge">'+s+'</span></div>').join('')+'</div></div><div class="demo-caption"><div><small>ENROLL · ORGANIZE · CONNECT</small><h3>Your devices, in view.</h3></div><p>Check readiness and choose the right device before opening a session.</p></div></div><div role="tabpanel" id="panel-consent" aria-labelledby="tab-consent" hidden><div class="demo-canvas"><div class="consent-card">'+icon('shield')+'<h3>You choose what to share.</h3><p>For a browser support session, select the screen or window your technician can see. Stop sharing whenever you need to.</p><div class="consent-options" aria-hidden="true"><span>Not now</span><span>Choose a screen</span></div></div></div><div class="demo-caption"><div><small>PERMISSION IS PART OF SUPPORT</small><h3>Clear access. Clear control.</h3></div><p>Browser sharing uses customer consent. Enrolled devices use administrator-approved policies.</p></div></div></div><span class="illustration-label">Illustrative product view · No live customer data</span></div>';}

function priceText(p){
 if(p.price==null||!Number.isSafeInteger(p.price)||p.price<0)return 'Request pricing';
 let formatted;try{formatted=new Intl.NumberFormat('en-IN',{style:'currency',currency:p.currency,maximumFractionDigits:p.price%100===0?0:2}).format(p.price/100)}catch{return 'Request pricing'}
 return escape(formatted)+' <small>/ '+(p.interval==='year'?'year':'month')+'</small>';
}
function offerTerms(offer,p){
 if(isLaunch(p.id))return (p.interval==='year'?'First year only':'First 3 monthly payments')+(offer?.linkedPlanIds?.includes(p.id)?' · then regular price with authorized AutoPay':' · fresh consent for regular pricing');
 if(isNewPlan(p.id))return 'Regular price · '+p.concurrent+' concurrent session'+(p.concurrent===1?'':'s');
 if(offer?.autoPay&&offer.planIds?.includes(p.id))return 'Pay now · automatic renewal with consent';
 return 'Contact us for paid activation';
}
function planCards(plans,brief=false,offer=null,contactEmail=null){
 if(!plans.length)return '<article class="plan"><div class="plan-label">A PLAN FOR YOUR TEAM</div><h3>Let’s find the right fit.</h3><div class="plan-price">Request pricing</div><p class="plan-sub">Tell us your device count, technician count and support needs.</p><ul class="bullet-list"><li>'+icon('check')+'A scoped plan for your workspace</li><li>'+icon('check')+'Feature and device requirements reviewed together</li><li>'+icon('check')+'Payment and renewal details before you subscribe</li></ul>'+button('Discuss your requirements','/contact')+'</article>';
 return '<div class="pricing-grid">'+(brief&&plans.some(p=>isNewPlan(p.id))?plans.filter(p=>p.interval==='month'&&!isLaunch(p.id)).map(p=>plans.find(q=>q.id===p.id.replace('_regular_','_launch_'))||p):plans.slice(0,brief?3:12)).map((p,i)=>`
 <article class="plan${i===1?' featured':''}">
 <div class="plan-label">Workspace subscription</div><h3>${escape(p.name)}</h3>
 <div class="plan-price">${priceText(p)}</div><p class="plan-sub">${offerTerms(offer,p)}</p>
 ${limits(p)}
 <ul class="bullet-list">${highlights(p,plans,brief).map(k=>'<li>'+icon('check')+escape(labels[k])+'</li>').join('')}</ul>
 ${planAction(p,offer,i!==1)}</article>`).join('')+'</div>';
}
function requirementsCards(){return '<div class="requirements-grid"><article class="requirements-card">'+icon('windows')+'<h3>Windows devices</h3><p>For unattended access, use Windows 10 or 11 (x64) and an enrollment invitation from your administrator.</p><small>Windows asks for administrator permission. Nexas Remote asks separately for ongoing access.</small></article><article class="requirements-card">'+icon('globe')+'<h3>Browser workspace</h3><p>Use a current desktop browser for the technician dashboard. Customers joining a browser session need screen-sharing support.</p><small>Mobile browsers can open the dashboard; screen-sharing and control availability differ by platform.</small></article><article class="requirements-card">'+icon('bolt')+'<h3>A working connection</h3><p>Internet access is required on both ends. Firewalls must allow the HTTPS, WebSocket and WebRTC connections used by your deployment.</p><small>Responsive control depends on network latency, device performance and the selected viewing quality.</small></article></div>';}
const faqs=[
 ['Does anyone need to be at the PC for unattended support?', 'No. After someone approves ongoing access during enrollment, authorized technicians can reconnect while the PC is online and the Nexas Remote agent is running in a signed-in Windows session. Access depends on the technician’s role and device policy.'],
 ['How can I pause unattended access?', 'Open the Nexas Remote icon in the Windows notification area and pause support. To revoke access, contact your device administrator.'],
 ['How do unattended devices connect?','Use the administrator’s invitation link or eight-character code. The Windows EXE reads the code from its original filename. Review the publisher and approve persistent remote access only for a team you trust. The dashboard checks the desktop and service separately.'],
 ['How do I join a support session?','Open Join support, enter the six-digit code from your technician and choose the screen or window to share. You can stop sharing at any time.'],
 ['Does a browser session allow full remote control?','Browser support provides screen sharing and chat. Full mouse and keyboard control is available on enrolled Windows devices when the account permissions and device policy allow it.'],
 ['What if a renewal fails?','Sign in and open Company & billing. Use Pay outstanding invoice for the existing balance, then refresh payment status. If a payment is already processing, wait for confirmation or contact billing support before paying again.'],
 ['Can I buy a plan online?','Select a plan with a Subscribe button, verify your email and pay through Razorpay. Access starts after payment confirmation. If the plan says Contact sales, ask the team about activation.'],
 ['Can I cancel automatic renewal?','An administrator can review invoices and cancel an active renewal under Company & billing. Confirm cancellation and check when the paid period ends. Access continues through the current paid period.'],
 ['Why is Ctrl+Alt+Delete unavailable?','Ctrl+Alt+Delete requires an active Windows session, a connected service and permission under Windows policy. Open Session tools → Input and choose Check again after the device reports its status. Contact your administrator if the service is unavailable.'],
 ['What affects screen quality?','Responsiveness depends on the network, the remote device and video quality. Use connection diagnostics to check for delays and adjust the picture quality during the session.'],
 ['Are all features included in every plan?','Available tools depend on the assigned plan, technician permissions, device policy and agent capabilities. Review your requirements with our team before activation.'],
];
function faqList(){return '<div class="faq-list">'+faqs.map(([q,a])=>'<details><summary>'+q+'</summary><p>'+a+'</p></details>').join('')+'</div>';}
function home(plans,offer){return '<section class="hero"><div class="wrap"><div class="hero-grid"><div class="hero-copy"><div class="eyebrow"><span class="dot"></span>'+(offer?.freeTrial?'SEVEN-DAY FREE TRIAL':offer?.autoPay?'SUBSCRIPTIONS OPEN':'NEXAS REMOTE FOR IT TEAMS')+'</div><h1>Unattended <em>remote support.</em></h1><p>Nexas Remote lets your IT team support Windows PCs even when nobody is at the keyboard. Once a PC is enrolled with permission, authorized technicians can reconnect from a browser without a new session code.</p><div class="actions">'+(offer?.freeTrial?button('Start free trial','/signup')+button('Compare plans','/pricing',true):button('Compare plans','/pricing')+button('How it works','#unattended',true))+'</div>'+startingPrice(plans,offer)+'<div class="hero-note"><span>'+icon('windows')+'Windows 10 &amp; 11</span><span>'+icon('shield')+'Permission-based access</span></div></div>'+demo()+'</div></div></section><section class="audience" aria-label="Quick links"><div class="wrap"><strong>Already have an invitation?</strong><a href="/install">Enroll a Windows PC '+arrow+'</a><a href="/join">Join with a six-digit code '+arrow+'</a><a href="/admin">Sign in to your workspace '+arrow+'</a></div></section><section class="section wrap" id="features"><div class="section-head"><div><div class="eyebrow">01 · SESSION TOOLS</div><h2>Support your Windows PCs</h2></div><p>Check device health, connect to an online PC and review session history from one dashboard.</p></div>'+featureCards()+'<div class="features-link"><span>Tools follow your plan, permissions and device capabilities.</span><a class="text-link" href="/features">Explore all features '+arrow+'</a></div></section><section class="section flow-section" id="unattended"><div class="wrap flow-grid"><div class="flow-copy"><div class="eyebrow">02 · GET CONNECTED</div><h2>How unattended<br>access works</h2><p>After approval, select an online PC in Devices and choose View only or Connect. The Windows agent must be running in a signed-in session. People at the PC can pause support from the tray icon.</p><a class="text-link" href="/help">Get setup help '+arrow+'</a></div><div class="step-list"><article class="step"><span class="step-number">'+icon('windows')+'</span><div><h3>Eight characters · Windows device</h3><p>For unattended access, open your administrator’s invitation and keep the downloaded EXE filename unchanged. Check the publisher, then approve installation and ongoing access separately. Only grant access to a team you trust.</p><a class="text-link" href="/install">Open device enrollment '+arrow+'</a></div></article><article class="step"><span class="step-number">'+icon('globe')+'</span><div><h3>Six digits · Browser session</h3><p>For one-time help, share a screen or window and chat with a technician. You can stop sharing at any time. This does not enroll the PC.</p><a class="text-link" href="/join">Join a session '+arrow+'</a></div></article></div></div></section><section class="section wrap wide-panel"><div class="control-art"><header><span>ACCESS THAT MAKES SENSE</span>'+icon('shield')+'</header>'+[['key','Account permissions','The right tools for the role','Role-based'],['screen','Customer sharing','Choose a screen. Stop anytime.','Consent'],['fleet','Enrolled devices','Persistent access approved at setup','Policy'],['clock','Session history','Review events and operations','Audit']].map(([i,n,d,b])=>'<div class="control-row">'+icon(i)+'<div><strong>'+n+'</strong><small>'+d+'</small></div><span class="badge">'+b+'</span></div>').join('')+'<p>Illustration of access controls · Availability depends on the plan and device.</p></div><div><div class="eyebrow">03 · PERMISSIONS</div><h2>Who has access?</h2><p class="section-copy">Limit access by role and device group. People at an enrolled PC can pause support from the Nexas Remote tray icon.</p><ul class="bullet-list"><li>'+icon('check')+'Separate company workspaces and technician roles</li><li>'+icon('check')+'Customer consent for browser screen sharing</li><li>'+icon('check')+'Device pause, revocation and access policy controls</li><li>'+icon('check')+'Audit history and connection diagnostics</li></ul><a class="text-link" href="/features#access">Explore access controls '+arrow+'</a></div></section><section class="section flow-section"><div class="wrap"><div class="section-head"><div><div class="eyebrow">04 · PLANS AND PRICING</div><h2>Plans for your workspace</h2></div><p>Each plan covers a company workspace. Count all enabled accounts, including the administrator.</p></div>'+planCards(plans,true,offer)+'<div class="features-link"><span>'+(offer?.freeTrial?'Seven days free, no AutoPay required.':'Access starts after payment confirmation.')+'</span><a class="text-link" href="/pricing">View plans and feature comparison '+arrow+'</a></div></div></section><section class="section wrap"><div class="section-head"><div><div class="eyebrow">05 · SYSTEM REQUIREMENTS</div><h2>What you need</h2></div><a class="text-link" href="/requirements">Full system requirements '+arrow+'</a></div>'+requirementsCards()+'</section><section class="section wrap faq-grid"><div><div class="eyebrow">06 · HELP</div><h2>Common questions</h2><p>Practical answers about devices, access and getting started.</p><a class="text-link" href="/help">Support & FAQ '+arrow+'</a></div>'+faqList()+'</section>'+closing();}

function featuresPage(){return intro('THE NEXAS REMOTE TOOLKIT','What your team<br><em>can do remotely.</em>','Provide unattended support for enrolled Windows PCs. Check device health before connecting, switch monitors during a session and review activity afterwards. Available tools depend on your plan, role and device settings.')+'<section class="wrap page-section">'+features.map(([i,n,h,p],index)=>'<article class="feature-detail"'+(index===3?' id="access"':'')+'><div><div class="eyebrow">'+n+'</div><h2>'+icon(i)+h+'</h2><p>'+p+'</p></div><ul class="bullet-list">'+[
 ['Browser screen sharing with customer consent','Live viewing of enrolled Windows devices','Multiple displays and quality settings','Connection events and startup diagnostics'],
 ['Mouse, keyboard and scrolling on Windows','Controller and view-only roles','Input health, reconnect and keyboard tools','Ctrl+Alt+Delete when the Windows service and policy allow it'],
 ['Windows EXE setup with an eight-character invitation code','Device groups and scoped permissions','Separate desktop and Windows service status','Agent versions, update status and rollback details'],
 ['Company workspace isolation','Role-based technician permissions','Privacy screen and local input protection where supported','Visible release and restore controls'],
 ['Permission-gated file uploads and downloads','Clipboard updates with consent where required','Remote operations with recorded results','Device-dependent network and service tools'],
 ['Count-based input audit and session events','Recording policy and plan controls','Connection troubleshooting history','On-demand fleet jobs and Wake-on-LAN where configured'],
 ][index].map(t=>'<li>'+icon('check')+t+'</li>').join('')+'</ul></article>').join('')+'<div class="notice"><strong>Unattended access or one-time help?</strong> Browser sessions provide customer-approved screen sharing and chat. Full remote input requires an enrolled Windows agent and permission to control the device.</div></section>'+closing();}
const launchStyle=`
:root{--accent:#5040bd;--primary:#5140c7;--soft:#eeebff;--bg:#f8f9fe;--ink:#151932;--panel:#f0f2fc;--line:#dcdfee}
html[data-theme=dark]{--primary:#b9b1ff;--accent:#b9b1ff;--soft:#2a2650;--on-primary:#14152b}
body{font-family:system-ui,sans-serif}
.brand-mark{background:linear-gradient(135deg,#6858ec,#3d2faf)}
.nav-links a[href="/admin"]{display:none}
.site-header{box-shadow:0 6px 24px #22204a08}
.hero{padding:72px 0 82px}
.hero:before{background:radial-gradient(ellipse at 83% 58%,#9482fa27,transparent 52%),radial-gradient(ellipse at 22% 15%,#89d5e622,transparent 53%)}
.hero-grid{grid-template-columns:minmax(0,1fr) minmax(0,1.14fr);gap:36px}
.hero h1{font-size:clamp(43px,5.1vw,74px);line-height:1.02;letter-spacing:-.065em}
.hero h1 em{font-size:1.1em;margin-top:2px}
.hero-copy>p{font-size:clamp(16px,1.28vw,18px);line-height:1.65;max-width:510px;margin:22px 0 26px}
.start-price{display:block;font-size:14px;color:var(--muted);margin-top:24px}
.start-price strong{color:var(--ink)}.start-price small{font-size:1em}
.hero-note{font-size:12px;margin-top:14px;gap:14px}
.product-demo{box-shadow:0 24px 65px #39348120}
.demo-tabs button,.demo-caption p,.demo-toolbar,.screen-top,.device-demo small{font-size:12px}
.demo-caption h3{font-size:19px}
.screen-illustration{transform:none;min-width:0;background:var(--surface)}
.screen-desktop{overflow:hidden;isolation:isolate;min-height:210px;align-items:start}
.screen-desktop .horizon{position:absolute;inset:0;width:100%;height:100%;z-index:-1}
.sample-window{font-size:11px;box-shadow:0 14px 28px #10173942}
.cursor-label{background:#4430b1;font-size:11px}
.demo-toolbar{flex-wrap:wrap;gap:8px 16px}
.audience{background:var(--surface);font-size:14px}
.audience .wrap>a,.step a{display:inline-flex;align-items:center;gap:8px;color:var(--accent);font-weight:650}
.audience .wrap>a:hover,.step a:hover,.start-price:hover{text-decoration:underline}
.step a{margin-top:10px;font-size:14px}
.feature-card p,.requirements-card>p,.step p,.features-link,.plan .plan-sub,.comparison,.faq-list p{font-size:14px}
.section{padding-block:76px}
.section-head h2{max-width:730px}
.section-head>p{max-width:385px}
.plan .plan-label{font-weight:700;font-size:11px;margin-bottom:10px}
.plan.featured{box-shadow:0 12px 34px #473ca512}
.plan .plan-price,.tier-body .plan-price{font-size:32px;font-variant-numeric:tabular-nums;line-height:1.25;margin:14px 0 6px}
.capacity{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:14px 0;margin-top:12px;border-block:1px solid var(--line);color:var(--muted);font-size:13px}
.capacity>div+div{border-left:1px solid var(--line);padding-left:16px}
.capacity b{display:block;font-size:21px;line-height:1.2;color:var(--ink)}
.plan .bullet-list{border:0;padding-top:0}
.plan .btn,.tiers .btn{overflow-wrap:anywhere;white-space:normal}.tier-body ul{list-style:none}.tiers .land svg{display:block}.plan .bullet-list li{font-size:14px}
.comparison th{font-size:13px}
.table-wrap{overscroll-behavior-x:contain}
.comparison th[scope=row]{position:sticky;left:0;min-width:135px;max-width:200px}
.comparison th,.comparison td{overflow-wrap:anywhere;min-width:126px}
.pay-guide{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:26px;padding:30px;border:1px solid var(--line);border-radius:20px;background:var(--panel)}
.pay-guide svg{width:26px;height:26px;color:var(--accent);margin-bottom:12px}
.pay-guide h3{font-size:20px}.pay-guide p{font-size:14px;margin:9px 0 0}
#needs{border:0;margin:20px auto 0;max-width:840px;padding:0;display:flex;flex-wrap:wrap;justify-content:center;gap:8px}
#needs legend{margin:0 auto 9px;font-size:13px;font-weight:600;color:var(--muted)}
#needs label{display:flex;align-items:center;gap:7px;border:1px solid var(--line);border-radius:22px;padding:8px 14px;font-size:13px;background:var(--surface);cursor:pointer}
#needs label:has(:checked){background:var(--soft);border-color:var(--accent);color:var(--accent)}
#needs input{width:16px;height:16px;accent-color:var(--primary);margin:0}
@media(min-width:901px) and (max-width:1120px){.nav-actions .signin{display:block}.demo-tabs button{font-size:10px}.hero .btn{padding:12px;gap:7px}.sample-window{font-size:9px}}
@media(max-width:900px){.nav-links a[href="/admin"]{display:block}.hero-grid{grid-template-columns:minmax(0,1fr)}.hero{padding:52px 0}.hero h1{font-size:clamp(38px,8.6vw,67px)}.demo-canvas{padding:18px}.pay-guide{grid-template-columns:1fr}.section{padding-block:56px}.audience .wrap{gap:18px}}
@media(max-width:560px){.hero{padding:40px 0}.hero h1{font-size:clamp(34px,10.3vw,54px)}.hero .btn{padding:12px;gap:8px}.hero-grid{gap:30px}.hero-note{font-size:11px;gap:10px}.demo-tabs button{font-size:10px;flex-direction:column;padding:6px 3px;line-height:1.25}.demo-canvas{padding:9px;min-height:220px}.screen-top,.demo-toolbar,.demo-caption p{font-size:10px}.demo-caption h3{font-size:15px}.screen-desktop{min-height:160px}.sample-window{font-size:8px;min-width:0}.audience .wrap{align-items:flex-start;flex-direction:column;gap:10px}.plan{padding:22px}.comparison th,.comparison td{padding:12px 10px}.comparison th[scope=row]{width:112px;min-width:112px}.section{padding-block:46px}.step h3{font-size:18px}.btn{white-space:normal}.demo-tabs button{min-width:0;overflow-wrap:anywhere}.demo-caption{grid-template-columns:repeat(2,minmax(0,1fr))}.sample-files{grid-template-columns:repeat(3,minmax(0,1fr));overflow-wrap:anywhere}.window-bar{flex-wrap:wrap}.brand small{letter-spacing:.45px}.pay-guide{padding:20px}.capacity b{font-size:19px}.tier-body .plan-price{font-size:28px}}
`;
const priceStyle=`
:root{--accent:#5443d5;--soft:#efedff;--bg:#f8f8fe;--primary:#5443d5}
html[data-theme=dark]{--accent:#b9b1ff;--soft:#292449;--primary:#b9b1ff}
body{font-family:system-ui,sans-serif}
.brand-mark{background:#5745dc}
.finder{padding:54px 0 12px;text-align:center}
.finder .eyebrow{justify-content:center;margin-bottom:12px}
.btn span[aria-hidden]{font-size:0;width:15px;height:15px;position:relative}
.btn span[aria-hidden]:before,.btn span[aria-hidden]:after{content:"";position:absolute;top:2px;right:2px;width:9px;height:9px;border-right:2px solid;border-top:2px solid}
.btn span[aria-hidden]:after{width:13px;height:0;transform:rotate(-45deg);transform-origin:right center;border-right:0;right:3px}
.finder h1{font-size:clamp(38px,5vw,68px);letter-spacing:-.06em;margin:12px 0 16px}
.finder h1 em{letter-spacing:-.05em}
.finder p{font-size:16px}
.sizing{display:inline-flex;align-items:center;gap:24px;margin:10px auto 0;background:var(--surface);border:1px solid var(--line);border-radius:18px;padding:12px 18px;box-shadow:0 8px 36px #25165509}
.counter{display:flex;align-items:center;gap:12px;font-size:14px;font-weight:600}
.counter label{display:flex;align-items:center;gap:7px}
.counter svg{width:18px;color:var(--accent)}
.counter span{display:flex;align-items:center;gap:4px}
.counter button{border:0;border-radius:9px;width:36px;height:36px;color:var(--accent);background:var(--soft);font-size:20px;line-height:1}
.counter button:hover{background:var(--primary);color:var(--on-primary)}
.counter input{appearance:textfield;background:transparent;border:0;border-bottom:1px solid var(--line);width:66px;text-align:center;color:var(--ink);font-size:16px;font-weight:700;border-radius:0;padding:4px 0}
.counter input::-webkit-inner-spin-button,.counter input::-webkit-outer-spin-button{appearance:none}
#fit{font-size:14px;min-height:24px;margin:14px 0;color:var(--muted)}
#fit a{color:var(--accent);text-decoration:underline}
.tiers{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:22px}
.tiers article{min-width:0;border:1px solid var(--line);background:var(--surface);border-radius:22px;overflow:hidden;display:flex;flex-direction:column;transition:box-shadow .25s,border-color .25s}
.tiers .matched{border-color:var(--accent);box-shadow:0 0 0 2px var(--accent),0 18px 46px #4538ad1a}
.land{position:relative;height:138px;overflow:hidden;background:#292859}
.land svg{width:100%;height:100%;transition:transform .65s}
.tiers article:hover .land svg{transform:scale(1.07)}
.land span{display:none;position:absolute;right:14px;top:14px;color:#302478;background:#fff;padding:5px 11px;font-weight:700;border-radius:30px;font-size:12px}
.matched .land span{display:block}
.tier-body{padding:22px 26px 26px;display:flex;flex-direction:column;flex:1;overflow-wrap:anywhere}
.tier-body h2{font-size:29px;letter-spacing:-.05em}
.tier-body .plan-price{font-size:19px;letter-spacing:-.035em;margin:14px 0 2px}
.tier-body p{font-size:14px;margin:8px 0 0}
.tier-body .plan-sub{font-size:13px;margin:0 0 20px}
.tier-body .btn{width:100%;margin-top:0;min-height:46px;padding:10px 14px}
.tier-body .bullet-list{margin:22px 0 0;gap:10px;font-size:14px}
.tier-body li{font-size:14px}
.compare-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:16px;margin:52px 0 20px}
.compare-head h2{font-size:clamp(28px,4vw,44px)}
.compare-head label{font-size:14px;cursor:pointer}
.compare-head input{width:18px;height:18px;vertical-align:middle;accent-color:var(--accent)}
.comparison td[data-included="true"]{color:var(--accent);font-weight:650}
.pricing-note{font-size:14px;max-width:800px;margin:26px auto;text-align:center}
@media(max-width:680px){.finder{padding-top:35px}.sizing{display:grid;gap:10px;width:min(100%,360px);padding:12px}.counter{justify-content:space-between;gap:3px}.counter svg{display:none}.counter input{width:54px}.tier-body{padding:20px}.tiers{grid-template-columns:1fr}.finder h1 em{display:block}}
@media(prefers-reduced-motion:reduce){.land svg,.tiers article{transition:none}.tiers article:hover .land svg{transform:none}}
`;

const billingStyle=`
.billing-page{padding:56px 0 48px;max-width:1140px}
.billing-hero{text-align:center;margin:0 auto 26px;max-width:760px}
.billing-hero h1{font-size:clamp(35px,4.6vw,59px);letter-spacing:-.055em;line-height:1.07}
.billing-hero h1 em{color:var(--accent)}
.billing-hero p{font-size:15px;margin:16px 0 0}
.billing-switch{margin:0;min-width:0;border:0;padding:0}
.billing-toggle{display:flex;width:max-content;max-width:100%;margin:0 auto 30px;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:4px;gap:4px}
.billing-toggle label{display:block;text-align:center;min-width:118px;padding:10px 18px;border-radius:8px;font-weight:650;font-size:14px;cursor:pointer;color:var(--muted)}
#billing-month:checked~.billing-toggle label[for=billing-month],#billing-year:checked~.billing-toggle label[for=billing-year]{background:var(--surface);color:var(--accent);box-shadow:0 2px 7px #25204414}
#billing-month:focus-visible~.billing-toggle label[for=billing-month],#billing-year:focus-visible~.billing-toggle label[for=billing-year]{outline:2px solid var(--accent);outline-offset:2px}
.billing-panel{display:none}
#billing-month:checked~#billing-panel-month,#billing-year:checked~#billing-panel-year{display:block}
.billing-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}
.billing-card{padding:24px;min-width:0;box-shadow:0 8px 28px #28214c08;overflow:visible}
.billing-card.featured{border:2px solid var(--accent);padding:23px;background:linear-gradient(180deg,var(--soft),var(--surface) 155px);box-shadow:0 12px 30px #5040bd20}
.billing-card-top{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.billing-card-top h3{font-size:24px;letter-spacing:-.04em}
.billing-recommended,.billing-discount{display:inline-block;border-radius:30px;background:var(--soft);color:var(--accent);padding:3px 8px;font-size:11px;font-weight:700;white-space:nowrap}
.billing-description{font-size:13px;margin:6px 0 0}
.billing-price-block{min-height:142px;margin:12px 0 10px}
.billing-card .plan-price{font-size:clamp(28px,3vw,40px);letter-spacing:-.055em;margin:0 0 3px}
.billing-card .plan-price small{font-size:13px;color:var(--muted)}
.billing-regular{font-size:13px;color:var(--muted);display:flex;align-items:center;flex-wrap:wrap;gap:4px}
.billing-regular small{font-size:inherit}
.billing-card .plan-sub{font-size:12px;line-height:1.5;margin:8px 0 0}
.billing-card .btn{margin:0;justify-content:center;width:100%;min-height:45px}
.billing-limits{margin:22px 0 0;padding:16px 0;border-block:1px solid var(--line);display:grid;gap:10px}
.billing-limits div{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:13px}
.billing-limits dt{color:var(--muted)}
.billing-limits dd{margin:0;font-weight:700;font-variant-numeric:tabular-nums}
.billing-card .bullet-list{margin:17px 0 0;gap:9px}
.billing-card .bullet-list li{font-size:13px}
.billing-card .bullet-list svg{width:17px;height:17px}
.billing-comparison{margin:22px 0 0;border:1px solid var(--line);border-radius:12px;background:var(--surface);padding:16px 20px}
.billing-comparison summary{color:var(--accent);cursor:pointer;font-size:14px;font-weight:650}
.billing-comparison .table-wrap{margin:14px 0 0}
.billing-offer{margin:22px 0 0;font-size:13px}
.billing-page .pricing-note{font-size:13px;margin:18px auto 0}
@media(max-width:900px){.billing-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:650px){.billing-page{padding-top:36px}.billing-grid{grid-template-columns:1fr}.billing-card{padding:22px}.billing-card.featured{padding:21px}.billing-price-block{min-height:0;margin-bottom:16px}.billing-toggle label{min-width:108px}.billing-card .plan-price{font-size:36px}}
`;

const finderScript=String.raw`;(function setupFinder(){
 const controls=document.querySelector('.sizing');
 if(!controls)return;
 const inputs=[...controls.querySelectorAll('input')];
 const cards=[...document.querySelectorAll('.tiers article')];
 const feedback=document.getElementById('fit');
 const match=()=>{
   const [devices,accounts]=inputs.map(i=>i.valueAsNumber);
   const valid=inputs.every(i=>i.validity.valid);
   const needs=[...document.querySelectorAll('#needs input:checked')].map(el=>el.value);
   const best=valid&&cards.find(c=>Number(c.dataset.devices)>=devices&&Number(c.dataset.accounts)>=accounts&&needs.every(k=>c.dataset.tools.split(' ').includes(k)));
   cards.forEach(c=>c.classList.toggle('matched',c===best));
   feedback.textContent=valid?'':'Enter whole numbers from 1 to 999,999.';
   if(best){
     const link=document.createElement('a');
     link.href='#'+best.id;
     link.textContent=best.querySelector('h2').textContent;
     feedback.append(link,' fits your selection. ',best.querySelector('.plan-price').textContent);
   }else if(valid){
     const link=document.createElement('a');
     link.href='/contact?topic=pricing';link.textContent='Ask about a custom plan';feedback.append('No listed plan fits. ');
     feedback.append(link);
   }
 };
 const needs=document.getElementById('needs');
 if(needs){needs.hidden=false;needs.addEventListener('change',match)}
 controls.hidden=false;
 controls.addEventListener('input',match);
 controls.addEventListener('click',e=>{
   if(!e.target.dataset.step)return;
   const input=e.target.closest('.counter').querySelector('input');
   input.value=Math.max(1,Math.min(999999,Math.floor(input.valueAsNumber||0)+Number(e.target.dataset.step)));
   match();
 });
 match();
 const filter=document.getElementById('differences');
 const rows=[...document.querySelectorAll('.comparison tbody tr')];
 const same=rows.filter(row=>new Set([...row.cells].slice(1).map(c=>c.textContent)).size===1);
 filter.parentElement.hidden=cards.length<2;
 filter.onchange=()=>{
   same.forEach(row=>row.hidden=filter.checked);
   document.getElementById('same').hidden=!(filter.checked&&same.length===rows.length);
 };
})();`;

function sizingField(id,name,iconName){
 return `<div class="counter"><label for="${id}">${icon(iconName)}${name}</label><span>
 <button type="button" aria-label="Decrease ${name}" data-step="-1">−</button>
 <input type="number" inputmode="numeric" id="${id}" value="1" min="1" max="999999" required>
 <button type="button" aria-label="Increase ${name}" data-step="1">+</button></span></div>`;
}
function pricingPage(plans,offer){
 if(plans.some(p=>isNewPlan(p.id))){
  const tiers=['starter','team','business'];
  const descriptions=['For independent IT professionals','For small IT support teams','For growing service desks'];
  const selectPlans=interval=>tiers.map(tier=>{
   const regular=plans.find(p=>p.id===tier+'_regular_'+interval+'_v2');
   const promo=plans.find(p=>p.id===tier+'_launch_'+interval+'_v2');
   return regular?{tier,regular,promo}:null;
  }).filter(Boolean);
  const available=['month','year'].filter(interval=>selectPlans(interval).length);
  const card=({tier,regular,promo})=>{
   const i=tiers.indexOf(tier),featured=tier==='team',period=regular.interval==='year'?'year':'month';
   const discount=promo&&regular.price>0&&promo.currency===regular.currency&&promo.price>=0&&promo.price<regular.price?Math.floor((regular.price-promo.price)*100/regular.price):0;
   return `<article class="plan billing-card${featured?' featured':''}">
    <div class="billing-card-top"><h3>${escape(tier[0].toUpperCase()+tier.slice(1))}</h3>${featured?'<span class="billing-recommended">Recommended</span>':''}</div>
    <p class="billing-description">${descriptions[i]}</p>
    <div class="billing-price-block"><div class="plan-price">${priceText(promo||regular)}</div>
    ${promo?'<div class="billing-regular">Regular '+priceText(regular)+(discount?' <span class="billing-discount">'+discount+'% off</span>':'')+'</div><p class="plan-sub">'+(period==='year'?'First year only':'First 3 monthly payments')+(offer?.linkedPlanIds?.includes(promo.id)?'; then regular price with authorized AutoPay.':'; fresh consent for regular pricing.')+'</p>':'<p class="plan-sub">Billed '+(period==='year'?'annually':'monthly')+' per workspace.</p>'}</div>
    ${planAction(regular,offer,!featured)}
    <dl class="billing-limits"><div><dt>Unattended devices</dt><dd>${escape(regular.devices.toLocaleString('en-IN'))}</dd></div><div><dt>Technician accounts</dt><dd>${escape(regular.technicians.toLocaleString('en-IN'))}</dd></div><div><dt>Concurrent sessions</dt><dd>${escape(regular.concurrent)}</dd></div></dl>
    <ul class="bullet-list">${highlights(regular,plans,false).slice(0,6).map(k=>'<li>'+icon('check')+escape(labels[k])+'</li>').join('')}</ul>
   </article>`;
  };
  const panel=interval=>{
   const choices=selectPlans(interval),period=interval==='year'?'Annual':'Monthly';
   const rows=publicFeatures.map(k=>'<tr><th scope="row">'+escape(labels[k])+'</th>'+choices.map(({regular:p})=>'<td>'+escape(includesFeature(p,k)?'Included':p.features?.[k]&&k==='recordingDownload'?'Existing recordings only, if permitted':'Not included')+'</td>').join('')+'</tr>').join('');
   return '<section class="billing-panel" id="billing-panel-'+interval+'" aria-label="'+period+' plans"><div class="pricing-grid billing-grid">'+choices.map(card).join('')+'</div><details class="billing-comparison"><summary>Compare all '+period.toLowerCase()+' plan features</summary><div class="table-wrap" tabindex="0" role="region" aria-label="'+period+' feature comparison"><table class="comparison"><thead><tr><th scope="col">Workspace feature</th>'+choices.map(({tier})=>'<th scope="col">'+escape(tier[0].toUpperCase()+tier.slice(1))+'</th>').join('')+'</tr></thead><tbody>'+rows+'</tbody></table></div></details></section>';
  };
  return '<section class="wrap billing-page"><header class="billing-hero"><h1>Remote support for <em>every team.</em></h1><p>'+(offer?.freeTrial?'Try Nexas Remote for seven days on up to five devices. No card or automatic payment required.':'Choose a workspace subscription.')+'</p></header><fieldset class="billing-switch"><legend class="sr-only">Billing period</legend>'+available.map((interval,i)=>'<input class="sr-only billing-radio" type="radio" name="billing-period" id="billing-'+interval+'"'+(i===0?' checked':'')+'>').join('')+'<div class="billing-toggle">'+available.map(interval=>'<label for="billing-'+interval+'">'+(interval==='month'?'Monthly':'Annually')+'</label>').join('')+'</div>'+available.map(panel).join('')+'</fieldset>'+(plans.some(p=>isLaunch(p.id))?'<p class="notice billing-offer"><strong>Limited-time launch offer.</strong> '+(offer?.linkedPlanIds?.length?'First 100 paying businesses or 31 March 2027, whichever comes first.':'First 100 paying businesses or 60 days, whichever comes first.')+' Subject to availability at checkout. Review the renewal schedule before authorizing payment. Plans without a linked offer require fresh approval for a new regular-price term.</p>':'')+billingSummary(offer)+'</section>'+closing();
 }
 const filters=publicFeatures.filter(k=>plans.some(p=>includesFeature(p,k))&&plans.some(p=>!includesFeature(p,k)));
 const cards=plans.map((p,i)=>{
   const terms=offerTerms(offer,p);
   const items=highlights(p,plans,false);
   return `<article id="tier-${i}" data-devices="${escape(p.devices)}" data-accounts="${escape(p.technicians)}" data-tools="${items.join(' ')}">
    <div class="land">${horizon(i)}<span>Fits your selection</span></div>
    <div class="tier-body"><h2>${escape(p.name)}</h2>
    ${limits(p)}
    <div class="plan-price">${priceText(p)}</div><p class="plan-sub">${terms}</p>
    ${planAction(p,offer)}
    <ul class="bullet-list">${items.map(k=>'<li>'+icon('check')+escape(labels[k])+'</li>').join('')}</ul></div></article>`;
 }).join('');
 const rows=[['Workspace price',p=>priceText(p).replace(/<\/?small>/g,'')],['Enrolled devices',p=>p.devices.toLocaleString('en-IN')],['Accounts including admin',p=>p.technicians.toLocaleString('en-IN')],
   ...publicFeatures.map(k=>[labels[k],p=>includesFeature(p,k)?'Included':p.features?.[k]&&k==='recordingDownload'?'Existing recordings only, if permitted':'Not included'])];
 return `<div class="wrap page-section" style="padding-top:0">
 <section class="finder"><div class="eyebrow">PLANS &amp; PRICING</div>
 <h1>Choose your <em>workspace plan.</em></h1>
 ${plans.length?`<p>Count the PCs you need for unattended support and all enabled accounts, including the administrator. Prices are per workspace.</p>
 <div class="sizing" hidden>${sizingField('devices','Devices','screen')}${sizingField('accounts','Accounts','fleet')}</div>
 ${filters.length?`<fieldset id="needs" hidden><legend>Which features do you need?</legend>${filters.map(k=>'<label><input type="checkbox" value="'+k+'">'+escape(labels[k])+'</label>').join('')}</fieldset>`:''}
 <div role="status" id="fit"></div>`:''}</section>
 ${plans.length?`<div class="tiers">${cards}</div>`:planCards([],false,offer)}
 <p class="pricing-note">Tools also depend on technician permissions, device settings and Windows support. <a href="/contact?topic=pricing"><u>Ask about pricing and taxes</u></a></p>
 ${plans.length?billingSummary(offer):''}
 ${plans.length?`<div class="compare-head"><h2>Compare plans</h2><label hidden><input id="differences" type="checkbox"> Show differences only</label></div>
 <div class="table-wrap" tabindex="0" role="region" aria-label="Compare plans"><table class="comparison"><caption class="sr-only">Published plan feature comparison</caption><thead><tr><th scope="col">Workspace feature</th>${plans.map(p=>'<th scope="col">'+escape(p.name)+'</th>').join('')}</tr></thead>
 <tbody>${rows.map(([label,value])=>'<tr><th scope="row">'+escape(label)+'</th>'+plans.map(p=>'<td data-included="'+(value(p)==='Included')+'">'+escape(value(p))+'</td>').join('')+'</tr>').join('')}</tbody></table></div>
 <p hidden id="same" role="status">All listed limits and features match.</p>`:''}
 </div>`+closing();
}
function requirementsPage(){return intro('SYSTEM REQUIREMENTS','System <em>requirements.</em>','For unattended support, keep the enrolled Windows PC online with the agent running in a signed-in session. Technicians connect from a current browser.')+'<section class="wrap page-section">'+requirementsCards()+'<div class="table-wrap"><table class="comparison"><caption class="sr-only">Support modes and requirements</caption><thead><tr><th scope="col">Support path</th><th scope="col">What you need</th><th scope="col">What it provides</th></tr></thead><tbody><tr><th scope="row">Customer browser session</th><td>A screen-sharing capable desktop browser and a six-digit support code</td><td>Screen sharing and session chat</td></tr><tr><th scope="row">Unattended Windows access</th><td>Windows 10/11 x64, approved EXE, eight-character code and network access</td><td>Live viewing and permitted mouse/keyboard control</td></tr><tr><th scope="row">Technician browser workspace</th><td>A current browser and an authorized Nexas Remote account</td><td>Device management, viewing and permission-gated tools</td></tr></tbody></table></div><div class="notice"><strong>Windows setup.</strong> Use the EXE provided through your company invitation. Check the publisher and approve ongoing access separately. Do not install a test build on a customer PC. ARM64 and other operating systems do not currently have the same native control support.</div><div class="feature-detail"><div><div class="eyebrow">BEFORE A SESSION</div><h2>A short readiness check.</h2><p>Review the device and network before inviting your technician.</p></div><ul class="bullet-list"><li>'+icon('check')+'Keep both computers online during the session</li><li>'+icon('check')+'Have the customer or device administrator approve the access</li><li>'+icon('check')+'Check that the remote desktop worker is running in a signed-in Windows session</li><li>'+icon('check')+'Ask your network administrator about firewall restrictions if the connection fails</li><li>'+icon('check')+'Use connection diagnostics to review performance on your devices</li></ul></div></section>'+closing();}
function helpPage(){return intro('SUPPORT & GETTING STARTED','Get help with <em>Nexas Remote.</em>','Set up unattended access to a Windows PC, manage enrolled devices or join a one-time screen share.')+'<section class="wrap page-section"><div class="support-grid"><article class="support-card">'+icon('fleet')+'<h2>Set up unattended access</h2><p>Use the eight-character enrollment code from your administrator. Keep the EXE filename unchanged. Approve ongoing access only if you recognize the support team.</p>'+button('Open device enrollment','/install')+'</article><article class="support-card">'+icon('screen')+'<h2>I have a support code.</h2><p>Your technician’s six-digit code opens a browser support session. Choose the screen or window you want to share, and stop sharing whenever you need to.</p>'+button('Join my session','/join',true)+'</article><article class="support-card">'+icon('key')+'<h2>I’m a technician.</h2><p>Sign in with your existing account to view your company workspace. Ask your administrator for account access or help with your assigned permissions.</p>'+button('Open the dashboard','/admin',true)+'</article><article class="support-card">'+icon('mail')+'<h2>I need product help.</h2><p>Tell us about your setup, the behavior you see and the steps you have tried. For connection issues, include the non-sensitive error and timing details.</p>'+button('Contact the team','/contact?topic=support',true)+'</article></div></section><section class="section wrap faq-grid"><div><div class="eyebrow">COMMON QUESTIONS</div><h2>Clear before<br>we connect.</h2><p>What to expect from Nexas Remote’s support paths.</p></div>'+faqList()+'</section>'+closing();}
function contactPage(contactEmail){return intro('LET’S TALK ABOUT YOUR TEAM','Contact the <em>Nexas Remote team.</em>','Request a demo of unattended support, compare plans or ask about device enrollment. Tell us how many Windows PCs your team supports.')+'<section class="wrap page-section contact-grid"><aside class="contact-aside"><div class="eyebrow">A DIRECT CONVERSATION</div><h2>What do you need help with?</h2><p>Tell us how many devices and technicians you support, and which tools matter to your work.</p>'+(contactEmail?'<a class="text-link" href="mailto:'+escape(contactEmail)+'">'+icon('mail')+escape(contactEmail)+' '+arrow+'</a>':'')+'<div class="process-note"><div><b>01</b><span><strong>Share your setup</strong><br>Devices, team size and support needs.</span></div><div><b>02</b><span><strong>Compare options</strong><br>Device limits, account counts and support tools.</span></div><div><b>03</b><span><strong>Choose a subscription</strong><br>Review the price and renewal terms before paying.</span></div></div><p class="status-note">Need help right now? Your assigned technician can provide a support code. <a class="text-link" href="/join">Join support '+arrow+'</a></p></aside><form class="enquiry" id="product-enquiry"><div class="form-head"><span>YOUR NEXAS REMOTE BRIEF</span><span class="badge">EMAIL ENQUIRY</span></div><label class="enquiry-trap" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label><div class="form-grid"><label>Your name *<input name="name" autocomplete="name" maxlength="80" required></label><label>Work email *<input name="email" type="email" autocomplete="email" maxlength="200" required></label><label>Company<input name="company" autocomplete="organization" maxlength="120"></label><label>How can we help?<select name="topic"><option value="demo">Product demo</option><option value="pricing">Plans & pricing</option><option value="support">Product support</option><option value="rollout">Device rollout</option></select></label><label>Number of devices<input name="devices" type="number" min="1" max="1000000" placeholder="e.g. 25"></label><label>Number of technicians<input name="technicians" type="number" min="1" max="1000000" placeholder="e.g. 3"></label><label class="full">What needs to work better? *<textarea name="message" maxlength="2000" placeholder="Your current setup, the problem and what you’d like Nexas Remote to help with." required></textarea></label></div><div class="actions"><button class="btn" type="submit">Send enquiry '+arrow+'</button><button class="btn secondary" type="button" id="copy-enquiry">Copy brief</button></div><p class="form-note">Your enquiry is saved for the Nexas Remote team. We use your details to respond and retain website records for 90 days. Please leave out passwords, access codes and private logs.</p><p class="form-result" id="enquiry-result" role="status"></p><noscript><p>Enable JavaScript to submit this form.</p></noscript></form></section>';}

export const productScript=String.raw`
(()=>{
const menu=document.querySelector('.menu-toggle'),nav=document.getElementById('product-nav');
function closeMenu(){nav.classList.remove('open');menu.setAttribute('aria-expanded','false');menu.setAttribute('aria-label','Open navigation')}
menu.addEventListener('click',()=>{const open=menu.getAttribute('aria-expanded')!=='true';nav.classList.toggle('open',open);menu.setAttribute('aria-expanded',String(open));menu.setAttribute('aria-label',open?'Close navigation':'Open navigation')});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&nav.classList.contains('open')){closeMenu();menu.focus()}});
nav.addEventListener('click',event=>{if(event.target.closest('a'))closeMenu()});
const tabs=[...document.querySelectorAll('[data-demo]')];
function activate(tab){tabs.forEach(t=>{const active=t===tab;t.setAttribute('aria-selected',String(active));t.tabIndex=active?0:-1;document.getElementById(t.getAttribute('aria-controls')).hidden=!active})}
tabs.forEach((tab,index)=>{tab.addEventListener('click',()=>activate(tab));tab.addEventListener('keydown',event=>{let next;if(event.key==='ArrowRight')next=(index+1)%tabs.length;if(event.key==='ArrowLeft')next=(index+tabs.length-1)%tabs.length;if(event.key==='Home')next=0;if(event.key==='End')next=tabs.length-1;if(next!==undefined){event.preventDefault();activate(tabs[next]);tabs[next].focus()}})});
const form=document.getElementById('product-enquiry');if(!form)return;
const query=new URLSearchParams(location.search);if(['demo','pricing','support','rollout'].includes(query.get('topic')))form.elements.topic.value=query.get('topic');else if(query.has('plan'))form.elements.topic.value='pricing';
function brief(){const value=new FormData(form);const plan=(query.get('plan')||'').slice(0,60);return 'Nexas Remote enquiry\n\nName: '+value.get('name')+'\nWork email: '+value.get('email')+'\nCompany: '+(value.get('company')||'Not specified')+'\nTopic: '+form.elements.topic.selectedOptions[0].textContent+(plan?'\nRequested plan: '+plan:'')+'\nDevices: '+(value.get('devices')||'Not specified')+'\nTechnicians: '+(value.get('technicians')||'Not specified')+'\n\n'+value.get('message')}
let startedAt=Date.now(),submissionId=crypto.randomUUID(),sending=false,sent=false;
form.addEventListener('submit',async event=>{event.preventDefault();if(sending||sent||!form.reportValidity())return;
 const button=form.querySelector('[type="submit"]'),result=document.getElementById('enquiry-result');
 sending=true;button.disabled=true;button.textContent='Sending…';result.textContent='';
 try{const values=Object.fromEntries(new FormData(form));const response=await fetch('/api/public/enquiries',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...values,plan:(query.get('plan')||'').slice(0,60),startedAt,submissionId}),signal:AbortSignal.timeout(20000)});const data=await response.json();if(!response.ok)throw Error(data.error||'Your enquiry could not be submitted.');sent=true;result.textContent=data.message+' Reference: '+data.id;button.textContent='Enquiry received';}
 catch(error){result.textContent=error.name==='TimeoutError'?'We could not confirm receipt. Try again; retries will not create another enquiry.':error.message;button.textContent='Send enquiry';}
 finally{sending=false;button.disabled=sent;}
});
document.getElementById('copy-enquiry').addEventListener('click',async()=>{if(!form.reportValidity())return;try{await navigator.clipboard.writeText(brief());document.getElementById('enquiry-result').textContent='Brief copied. Keep it for your records or share it with your Nexas Remote support team.'}catch{document.getElementById('enquiry-result').textContent='Copy is unavailable in this browser. Use Send enquiry or email the team directly.'}});
})();
`;

const meta={
 ...comparisonMeta,
 ...policyMeta,
 '/':['Unattended Remote Support for Windows | Nexas Remote','Nexas Remote provides unattended remote support for Windows. Connect to approved PCs from your browser, check device health and review session history.'],
 '/features':['Features — Nexas Remote','Explore unattended Windows support with Nexas Remote, including remote control, device health, file transfer and access permissions.'],
 '/pricing':['Plans & pricing — Nexas Remote','Compare Nexas Remote plans for unattended Windows support, device limits and account allowances. Find a plan for your team and manage renewals in your workspace.'],
 '/requirements':['System requirements — Nexas Remote','Check requirements for unattended Windows access, one-time screen sharing, technician accounts and network connectivity.'],
 '/help':['Support & FAQ — Nexas Remote','Enroll a Windows PC for unattended support, pause access or join a one-time Nexas Remote browser session.'],
 '/contact':['Contact & demos — Nexas Remote','Request a demo of Nexas Remote unattended remote support for Windows, discuss pricing or ask about enrollment.'],
};
export function productPage(path='/',plans=[],origin='https://nexasremote.com',offer=null,contactEmail=null){
 const [title,description]=meta[path]||meta['/'];
 const content=policyPaths.includes(path)?policyPage(path):path.startsWith('/compare')?comparisonSection(plans,offer,path.endsWith('zoho-assist')?'zoho':path.endsWith('screenconnect')?'screen':'',false,true)+closing():path.startsWith('/solutions/')?solutionPage(path,plans,offer)+closing():path==='/features'?featuresPage():path==='/pricing'?pricingPage(plans,offer)+comparisonSection(plans,offer,'',true):path==='/requirements'?requirementsPage():path==='/help'?helpPage():path==='/contact'?contactPage(contactEmail):home(plans,offer)+comparisonSection(plans,offer,'',true);
 const canonical=new URL(path,origin).href;
 const structured=JSON.stringify({'@context':'https://schema.org','@type':'SoftwareApplication',name:'Nexas Remote',applicationCategory:'BusinessApplication',operatingSystem:'Windows 10/11 x64; web browser',url:new URL('/',origin).href,description:meta['/'][1]}).replace(/</g,'\\u003c');
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#f5f7fb"><title>'+title+'</title><meta name="description" content="'+description+'"><link rel="canonical" href="'+escape(canonical)+'"><meta property="og:type" content="website"><meta property="og:site_name" content="Nexas Remote"><meta property="og:title" content="'+title+'"><meta property="og:description" content="'+description+'"><meta property="og:url" content="'+escape(canonical)+'"><meta name="twitter:card" content="summary"><link rel="icon" href="/relaydesk-icon.svg" type="image/svg+xml"><script>'+themeScript+'</script><style>'+css+(path==='/pricing'?priceStyle:'') +launchStyle+comparisonCss+policyCss+(path==='/pricing'?billingStyle:'')+'\n.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}</style><script type="application/ld+json">'+structured+'</script></head><body>'+nav(path,offer)+'<main id="main">'+content+'</main>'+footer(contactEmail)+'<script>'+productScript+(path==='/pricing'?'\n'+finderScript:'')+'</script></body></html>';
}

export function productSitemap(origin){return '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+productPaths.map(path=>'<url><loc>'+escape(new URL(path,origin).href)+'</loc></url>').join('')+'</urlset>';}
