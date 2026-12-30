import {welcome} from './welcome.js';
export function trialPage(pilot=false,planSummary=''){
return welcome('Subscribe to Nexas Remote',`${pilot?'<p class="private"><strong>Private checkout test</strong><br>One simulated ₹1 payment. No renewals.</p>':''}<div id="step">STEP 1 OF 3</div>
<form id="emailForm"><h1>Subscribe to Nexas Remote</h1>
${planSummary?'<aside class="subscription-offer"><strong>'+planSummary+'</strong><small>First payment due today. You can change plans before paying.</small></aside>':''}
<p>Verify your email, review your plan and pay through Razorpay. Access starts once we confirm your first payment.</p>
<label>Work email<input id="email" placeholder="you@company.com" type="email" required maxlength="200" autocomplete="email"></label><button>Send verification code</button></form>
<form id="codeForm" hidden><h1>Check your email</h1><p id="destination"></p>
<label>Six-digit code<input id="code" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"></label><button>Verify and see plans</button>
<button class="secondary" type="button" id="resend">Resend code</button></form>
<form id="planForm" hidden><h1>Choose your plan</h1><p>The first payment is due today. You’ll be signed in to manage payments in Company &amp; billing.</p><div id="plans"></div>
<label>Your name<input id="person" required maxlength="100" autocomplete="name"></label>
<label>Company name<input id="company" required maxlength="120" autocomplete="organization"></label>
<label>Create password<input id="password" type="password" autocomplete="new-password" minlength="15" required></label>
<small>Use at least 15 characters and at most 72 UTF-8 bytes.</small>
<p id="terms" aria-live="polite">Select a plan to review the payment schedule.</p>
<label><input type="checkbox" required id="consent">${pilot?'I approve this one-time ₹1 test payment.':'I agree to pay now and authorize automatic renewals on the schedule above.'}</label>
<button>Continue to payment</button></form>
<div id="created" hidden><h1>Complete your payment</h1><p>Your account is ready. You’ll return to Company &amp; billing after checkout. If you leave, sign in to resume.</p><a id="checkout" hidden rel="noreferrer">Open Razorpay checkout</a></div>
<p id="message" role="status"></p><nav><a href="/login">Sign in</a> <a href="/signup${pilot?'/pilot':''}">Start over</a> <a href="/pricing">Pricing</a></nav>`,`
<script>
const el=id=>document.getElementById(id);
let challenge,verified,choice;
const requestedPlan=new URLSearchParams(location.search).get('plan');
function step(n){
 ['emailForm','codeForm','planForm','created'].forEach((id,i)=>el(id).hidden=i!==n-1);
 el('step').style.setProperty('--progress',Math.min(100,n*100/3)+'%');
 el('step').textContent=n===4?'ACCOUNT CREATED':'STEP '+n+' OF 3';
}
async function post(route,data){
 const res=await fetch('/api/auth/'+(route==='login'?'':'${pilot?'pilot/':''}')+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
 const reply=await res.json();if(!res.ok)throw Error(reply.error||'Please try again.');return reply;
}
let busy=false;
async function run(action){
 if(busy)return;busy=true;el('message').textContent='Please wait…';
 document.querySelectorAll('button').forEach(b=>b.disabled=true);
 try{await action();el('message').textContent=''}catch(e){el('message').textContent=e.message}
 finally{busy=false;document.querySelectorAll('button').forEach(b=>b.disabled=false)}
}
async function send(){
 const email=el('email').value.trim();
 const result=await post('signup',{email});
 if(!result.challenge)throw Error('Reload this page to check signup availability.');
 challenge=result.challenge;step(2);el('code').value='';el('code').focus();
 el('destination').textContent='If '+email+' is eligible, a code will arrive shortly. It expires in 10 minutes. Already registered? Sign in below.';
}
el('emailForm').onsubmit=e=>{e.preventDefault();run(send)};
el('resend').onclick=()=>run(send);
el('codeForm').onsubmit=e=>{e.preventDefault();run(async()=>{
 verified=await post('verify-code',{challenge,code:el('code').value});step(3);
 for(const plan of verified.plans){
 const label=document.createElement('label'),radio=document.createElement('input'),detail=document.createElement('small');
 const rate=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(plan.amountMinor/100)+(plan.cycles===1?' once':' per '+plan.interval);
 label.className='plan';radio.type='radio';radio.name='plan';radio.value=plan.planId;radio.required=true;
 detail.textContent=plan.devices+' devices · '+plan.accounts+' accounts including admin';
 label.append(radio,plan.name+' · '+rate,detail);el('plans').append(label);
 radio.onchange=()=>{choice=plan;el('consent').checked=false;
 el('terms').textContent='Due now: '+new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(plan.amountMinor/100)+(plan.cycles===1?'. One payment only.':'. Renews automatically at '+rate+' for up to '+plan.cycles+' payments including today. Cancel renewal in Company & billing.');};
 if(plan.planId===requestedPlan){radio.checked=true;radio.onchange()}
 }
})};
el('planForm').onsubmit=e=>{e.preventDefault();run(async()=>{
 const reply=await post('verify-email',{token:verified.token,name:el('person').value,company:el('company').value,password:el('password').value,...choice,autoPay:el('consent').checked,payNow:true});
 const password=el('password').value;el('password').value='';el('code').value='';step(4);
 const link=el('checkout');link.href='/app/billing';link.textContent='Sign in to continue payment';link.hidden=false;
 // Use the normal login checks and HttpOnly session. Never persist the password.
 const session=await post('login',{email:el('email').value.trim(),password});
 if(session.mfaRequired||!session.ok){location.replace('/app/billing');return}
 if(session.redirectTo==='/account/mfa'){location.replace('/account/mfa');return}
 const pending=reply.subscription;
 link.href=pending?.checkoutUrl?'/billing/checkout#'+encodeURIComponent(pending.id):'/app/billing?checkout=review';
 link.textContent=pending?.checkoutUrl?'Continue to Razorpay':'Check payment status';
 location.replace(link.href);
})};
</script>`);
}

// The checkout ID pins the intended purchase if another tab has changed accounts
// or replaced an unpaid checkout. The SDK never receives application credentials.
export function checkoutPage(nonce){
 return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Payment · Nexas Remote</title><style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f4f6fc;color:#18243d;font:16px/1.55 system-ui}
main{width:min(440px,92vw);padding:clamp(20px,5vw,36px);border-radius:20px;background:white;border:1px solid #dfe3ef;box-shadow:0 12px 42px #2839600c}
b,a{color:#414fbd}h1{font-size:26px;margin:22px 0 4px}strong{font-size:22px}p{color:#506078}
button,a{display:block;text-align:center;margin:14px 0 0}button{width:100%;border:0;background:#4154c0;border-radius:9px;color:#fff;padding:12px;font:inherit;font-weight:600;cursor:pointer}button:disabled{opacity:.65}
</style></head><body><main><b>Nexas Remote</b><h1 id="plan">Secure checkout</h1>
<strong id="amount"></strong><p id="message" role="status">Checking your subscription…</p>
<button type="button" id="open" disabled>Open Razorpay</button>
<a href="/app/billing?checkout=closed" id="back">Return to billing</a></main>
<script nonce="${nonce}">
const $=id=>document.getElementById(id), api='/api/admin/billing/razorpay';
const expected=location.hash.slice(1);
history.replaceState(null,'','/billing/checkout');
let returning=false;
function dashboard(outcome){location.replace('/app/billing?checkout='+outcome)}
async function confirmPayment(order,reply){
 if(returning)return;
 returning=true;$('open').disabled=true;$('message').textContent='Verifying payment with Razorpay…';
 const timeout=setTimeout(()=>dashboard('review'),12000);
 try{
   const result=await fetch(api+'/confirm',{method:'POST',headers:{'content-type':'application/json'},
     body:JSON.stringify({id:order.id,razorpay_payment_id:reply.razorpay_payment_id,
       razorpay_subscription_id:reply.razorpay_subscription_id,razorpay_signature:reply.razorpay_signature})});
   dashboard(result.ok?'returned':'review');
 }catch{dashboard('review')}finally{clearTimeout(timeout)}
}
async function init(){
 const res=await fetch(api+'/checkout',{cache:'no-store'});
 if(!res.ok){dashboard('review');return}
 const order=await res.json();
 if(!expected||order.id!==expected){dashboard('review');return}
 const amount=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(order.amountMinor/100);
 const label=order.planId.replace(/_v2$/,'').replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());
 $('plan').textContent=label+' subscription';
 $('amount').textContent=amount+' due today';
 $('message').textContent=order.introCycles?'First '+order.introCycles+' payment(s) at '+amount+', then '+new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(order.regularAmountMinor/100)+' per '+order.interval+' for the remaining authorized cycles. Cancel renewal in Billing.':order.cycles===1?'One payment only.':'Renews at '+amount+' per '+order.interval+' for up to '+order.cycles+' payments including today. Manage renewal in Billing.';
 const sdk=document.createElement('script');
 sdk.src='https://checkout.razorpay.com/v1/checkout.js';
 await new Promise((resolve,reject)=>{sdk.onload=resolve;sdk.onerror=reject;document.head.append(sdk)});
 const open=()=>{
   if(returning)return;
   try{
     const checkout=new window.Razorpay({key:order.keyId,subscription_id:order.subscriptionId,
       name:'Nexas Remote',description:label+' subscription',theme:{color:'#4154c0'},
       handler:reply=>confirmPayment(order,reply),retry:{enabled:true},
       modal:{ondismiss:()=>{if(!returning){returning=true;dashboard('closed')}}}});
     checkout.open();
   }catch{unavailable()}
 };
 $('open').disabled=false;$('open').onclick=open;open();
}
function unavailable(){
 $('message').textContent='Checkout could not open. Return to billing to check your payment status or try again.';
 $('open').disabled=true;
}
init().catch(unavailable);
</script></body></html>`;
}

