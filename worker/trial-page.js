import {welcome} from './welcome.js';
export function trialPage(pilot=false,planSummary=''){
return welcome('Subscribe to RelayDesk',`${pilot?'<p class="private"><strong>Private checkout test</strong><br>One simulated ₹1 payment. No renewals.</p>':''}<div id="step">STEP 1 OF 3</div>
<form id="emailForm"><h1>Subscribe to RelayDesk</h1>
${planSummary?'<aside class="subscription-offer"><strong>'+planSummary+'</strong><small>First payment due today. You can change plans before paying.</small></aside>':''}
<p>Verify your email, review your plan and pay through Razorpay. Access starts once we confirm your first payment.</p>
<label>Work email<input id="email" placeholder="you@company.com" type="email" required maxlength="200" autocomplete="email"></label><button>Send verification code</button></form>
<form id="codeForm" hidden><h1>Check your email</h1><p id="destination"></p>
<label>Six-digit code<input id="code" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"></label><button>Verify and see plans</button>
<button class="secondary" type="button" id="resend">Resend code</button></form>
<form id="planForm" hidden><h1>Choose your plan</h1><p>The first payment is due today. Manage renewals in Company &amp; billing.</p><div id="plans"></div>
<label>Your name<input id="person" required maxlength="100" autocomplete="name"></label>
<label>Company name<input id="company" required maxlength="120" autocomplete="organization"></label>
<label>Create password<input id="password" type="password" autocomplete="new-password" minlength="15" required></label>
<small>Use at least 15 characters and at most 72 UTF-8 bytes.</small>
<p id="terms" aria-live="polite">Select a plan to review the payment schedule.</p>
<label><input type="checkbox" required id="consent">${pilot?'I approve this one-time ₹1 test payment.':'I agree to pay now and authorize automatic renewals on the schedule above.'}</label>
<button>Continue to payment</button></form>
<div id="created" hidden><h1>Complete your payment</h1><p>After payment, sign in to use RelayDesk. If you leave checkout, sign in and open Company &amp; billing to finish payment.</p><a id="checkout" hidden rel="noreferrer">Open Razorpay checkout</a></div>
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
 const res=await fetch('/api/auth/${pilot?'pilot/':''}'+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data)});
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
 el('password').value='';step(4);
 const link=reply.subscription?.checkoutUrl;
 if(link){el('checkout').href=link;el('checkout').hidden=false;location.assign(link)}
 else el('created').querySelector('h1').textContent='Check your payment status';
})};
</script>`);
}
