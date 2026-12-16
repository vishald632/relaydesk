// Shared by the dashboard and account pages. Credentials live only in transient inputs.
export const reauthUiScript=`
var rdReauthPending=null;
function showReauthDialog(){
 if(rdReauthPending)return rdReauthPending;
 rdReauthPending=(async function(){
  var profileResponse=await fetch('/api/admin/security/mfa'),profile=await profileResponse.json();
  if(!profileResponse.ok)throw new Error(profile.error||'Sign in again.');
  if(!profile.passwordConfigured)throw new Error('Set up your password at /account/password before confirming sensitive actions.');
  var previous=document.activeElement,dialog=document.createElement('dialog');dialog.setAttribute('aria-labelledby','reauthTitle');
  dialog.style.cssText='width:min(460px,calc(100vw - 32px));max-height:calc(100dvh - 32px);overflow:auto;border:1px solid #53637c;border-radius:16px;padding:24px;background:var(--panel,#111b29);color:var(--text,#eef3fb);font:16px/1.5 system-ui';
  dialog.innerHTML='<form><h2 id="reauthTitle">Confirm sensitive action</h2><p>Confirm your identity. This confirmation lasts five minutes.</p><label style="display:grid;gap:6px">Current password<input name="password" type="password" autocomplete="current-password" required style="font:inherit;width:100%;min-height:46px"></label><label data-factor style="display:grid;gap:6px;margin-top:16px">Authenticator or recovery code<input name="code" autocomplete="one-time-code" maxlength="48" style="font:inherit;width:100%;min-height:46px"></label><p role="status" aria-live="polite"></p><div style="display:flex;gap:12px;flex-wrap:wrap"><button type="submit" style="font:inherit;min-height:44px">Confirm identity</button><button type="button" data-cancel style="font:inherit;min-height:44px">Cancel</button></div></form>';
  document.body.appendChild(dialog);var form=dialog.querySelector('form'),password=form.elements.password,code=form.elements.code,status=dialog.querySelector('[role=status]'),button=dialog.querySelector('[type=submit]');
  dialog.querySelector('[data-factor]').hidden=!profile.enabled;dialog.querySelector('[data-factor]').style.display=profile.enabled?'grid':'none';code.required=profile.enabled;
  var abort=new AbortController();
  try{return await new Promise(function(resolve,reject){
   function cancel(){abort.abort();reject(new Error('Identity confirmation was cancelled.'));}
   dialog.addEventListener('cancel',function(e){e.preventDefault();cancel()});dialog.querySelector('[data-cancel]').onclick=cancel;
   form.onsubmit=async function(event){event.preventDefault();button.disabled=true;status.textContent='';try{
    var response=await fetch('/api/admin/security/reauth',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password:password.value,code:code.value}),signal:abort.signal}),data=await response.json();
    if(!response.ok)throw new Error(data.error||'Identity confirmation failed.');resolve(data);
   }catch(error){if(!abort.signal.aborted)status.textContent=error.message;}finally{button.disabled=false;code.value='';}};
   dialog.showModal();password.focus();
  });}finally{password.value='';code.value='';abort.abort();dialog.close();dialog.remove();if(previous&&previous.isConnected)previous.focus();}
 })().finally(function(){rdReauthPending=null;});return rdReauthPending;
}
`;
