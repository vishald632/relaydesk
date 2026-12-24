import {themePicker,themeScript,themeStyle} from './theme.js';

export function trialPage(pilot=false){
return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Start a one-day trial · RelayDesk</title><style>
*{box-sizing:border-box}body{margin:0;background:var(--bg,#0c1320);color:var(--text,#f5f7ff);font:16px/1.55 system-ui}
main{max-width:620px;margin:4vh auto;padding:16px}header{display:flex;align-items:center;justify-content:space-between;margin-bottom:24px}
section{padding:clamp(16px,5vw,36px);background:var(--panel,#151e2d);border:1px solid var(--line,#354155);border-radius:18px}
h1{font-size:clamp(22px,5vw,30px);line-height:1.22;margin:12px 0}p,small{color:var(--muted,#bbc6d9)}a,#step{color:var(--accent,#b5c2ff)}
#step{font-weight:700;letter-spacing:.08em;font-size:13px}input,button{font:inherit;color:inherit}
input:not([type=checkbox],[type=radio]),button{display:block;width:100%;padding:12px;border-radius:9px;background:var(--bg,#0c1320);border:1px solid var(--line,#45516a);margin-top:6px}
label{display:block;margin:14px 0}button{background:#b4c0ff;color:#0c1730;font-weight:700;cursor:pointer;margin-top:20px}button:disabled{opacity:.55}button.secondary{color:inherit;background:transparent}
.plan{border:1px solid var(--line,#45516a);padding:14px;border-radius:10px;cursor:pointer}.plan:has(:checked){outline:2px solid var(--accent,#b5c2ff)}
input[type=checkbox],input[type=radio]{width:18px;height:18px;vertical-align:middle;margin-right:8px}small{display:block}#message{overflow-wrap:anywhere}#terms{padding:15px;border-left:3px solid var(--accent,#b5c2ff)}
${themeStyle}</style><script>${themeScript}</script></head><body><main><header><strong>RelayDesk</strong>${themePicker}</header>
<section>${pilot?'<p><strong>Private live test · Invite only</strong><br>Razorpay verifies your payment method with a refundable ₹5 charge. One ₹1 payment is scheduled after the trial. No further renewals.</p>':''}<div id="step">STEP 1 OF 3</div>
<form id="emailForm"><h1>Start your one-day trial</h1><p>Verify your email, choose your plan and approve AutoPay on Razorpay. Cancel before the first debit to avoid the plan charge.</p>
<label>Work email<input id="email" type="email" required maxlength="200" autocomplete="email"></label><button>Send verification code</button></form>
<form id="codeForm" hidden><h1>Check your email</h1><p id="destination"></p>
<label>Six-digit code<input id="code" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code"></label><button>Verify and see plans</button>
<button class="secondary" type="button" id="resend">Resend code</button></form>
<form id="planForm" hidden><h1>Choose your plan</h1><p>All listed plans include a one-day trial. After approval, sign in with your new password.</p><div id="plans"></div>
<label>Your name<input id="person" required maxlength="100" autocomplete="name"></label>
<label>Company name<input id="company" required maxlength="120" autocomplete="organization"></label>
<label>Create password<input id="password" type="password" autocomplete="new-password" minlength="15" required></label>
<small>Use at least 15 characters and at most 72 UTF-8 bytes.</small>
<p id="terms" aria-live="polite">Select a plan to review the payment schedule.</p>
<label><input type="checkbox" required id="consent">${pilot?'I approve the refundable ₹5 verification and one scheduled ₹1 debit.':'I agree to the selected plan and automatic recurring payments shown above.'}</label>
<button>Continue to Razorpay</button></form>
<div id="created" hidden><h1>Complete your authorization</h1><p>Sign in after approval to check activation in Company &amp; billing.</p><a id="checkout" hidden rel="noreferrer">Open Razorpay checkout</a></div>
<p id="message" role="status"></p><a href="/login">Sign in</a> · <a href="/signup${pilot?'/pilot':''}">Start over</a> · <a href="/pricing">Pricing</a></section></main>
<script>
const el=id=>document.getElementById(id);
let challenge,verified,choice;
function step(n){
 ['emailForm','codeForm','planForm','created'].forEach((id,i)=>el(id).hidden=i!==n-1);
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
 const time=seconds=>new Date(seconds*1000).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST';
 for(const plan of verified.plans){
 const label=document.createElement('label'),radio=document.createElement('input'),detail=document.createElement('small');
 const rate=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(plan.amountMinor/100)+(plan.cycles===1?' once':' per '+plan.interval);
 label.className='plan';radio.type='radio';radio.name='plan';radio.required=true;
 detail.textContent=plan.devices+' devices · '+plan.accounts+' accounts including admin';
 label.append(radio,plan.name+' · '+rate,detail);el('plans').append(label);
 radio.onchange=()=>{choice=plan;el('consent').checked=false;
 el('terms').textContent='Approve by '+time(verified.trialEnd-86400)+'. Access starts on verified authorization. First scheduled debit on '+time(verified.trialEnd)+(${pilot}?' for ₹1 once. No renewal.':', then '+rate+' for up to '+plan.cycles+' payments including the first.')+' Cancel before that first debit in Company & billing to avoid the plan fee. Your bank may show a temporary verification charge.'};
 }
})};
el('planForm').onsubmit=e=>{e.preventDefault();run(async()=>{
 const reply=await post('verify-email',{token:verified.token,name:el('person').value,company:el('company').value,password:el('password').value,...choice,autoPay:el('consent').checked,trialEnd:verified.trialEnd});
 el('password').value='';step(4);
 const link=reply.subscription?.checkoutUrl;
 if(link){el('checkout').href=link;el('checkout').hidden=false;location.assign(link)}
})};
</script></body></html>`;
}
