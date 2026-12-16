// Resend/Svix raw-body HMAC verification using Workers Web Crypto.
// https://docs.svix.com/receiving/verifying-payloads/how-manual
const events={'email.sent':[10,'provider_accepted'],'email.delivery_delayed':[20,'delayed'],'email.delivered':[50,'delivered'],'email.failed':[80,'failed'],'email.bounced':[90,'bounced'],'email.complained':[100,'complained']};
const bytes=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
export const deliveryProjection=`(SELECT e.status FROM account_email_delivery_events e WHERE e.provider_id=o.provider_id ORDER BY e.priority DESC,e.occurred_at DESC,e.id DESC LIMIT 1)`;
export function emailDelivery(env,{HttpError,json}){
 async function webhook(request){
  const secret=String(env.RESEND_WEBHOOK_SECRET||'');
  if(!/^whsec_[A-Za-z0-9+/=]+$/.test(secret))throw new HttpError(503,'Email delivery tracking is not configured.');
  const id=request.headers.get('svix-id')||'',timestamp=request.headers.get('svix-timestamp')||'',signatures=request.headers.get('svix-signature')||'';
  if(!/^[A-Za-z0-9_-]{1,200}$/.test(id)||!/^\d{1,12}$/.test(timestamp)||Math.abs(Date.now()/1000-Number(timestamp))>300||signatures.length>2048)throw new HttpError(400,'Invalid webhook signature.');
  if(Number(request.headers.get('content-length'))>32768)throw new HttpError(413,'Webhook too large.');
  // Bound streaming bodies even when content-length is missing or dishonest.
  const reader=request.body?.getReader(),chunks=[];let size=0;
  if(reader)try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>32768){await reader.cancel();throw new HttpError(413,'Webhook too large.');}chunks.push(value);}}finally{reader.releaseLock();}
  const raw=new Uint8Array(size);let offset=0;for(const chunk of chunks){raw.set(chunk,offset);offset+=chunk.length;}
  const prefix=new TextEncoder().encode(id+'.'+timestamp+'.'),signed=new Uint8Array(prefix.length+raw.length);signed.set(prefix);signed.set(raw,prefix.length);
  let verified=false;
  try{const key=await crypto.subtle.importKey('raw',bytes(secret.slice(6)),{name:'HMAC',hash:'SHA-256'},false,['verify']);for(const part of signatures.split(' ')){if(!part.startsWith('v1,'))continue;try{if(await crypto.subtle.verify('HMAC',key,bytes(part.slice(3)),signed))verified=true;}catch{}}}catch{}
  if(!verified)throw new HttpError(400,'Invalid webhook signature.');
  let event;try{event=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw));}catch{throw new HttpError(400,'Invalid webhook payload.');}
  const definition=Object.hasOwn(events,event?.type)?events[event.type]:null;if(!definition)return json({ok:true,ignored:true});
  const providerId=event?.data?.email_id,occurred=Date.parse(event?.created_at);
  if(typeof providerId!=='string'||!providerId||providerId.length>100||!Number.isFinite(occurred)||occurred>Date.now()+300000)throw new HttpError(400,'Invalid delivery event.');
  // Persist signed events before matching: callbacks may arrive before /emails responds.
  // No recipient, raw payload, subject, link, token or free-form provider error is stored.
  await env.DB.prepare('INSERT INTO account_email_delivery_events(id,provider_id,status,priority,occurred_at,received_at) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING').bind(id,providerId,definition[1],definition[0],occurred,Date.now()).run();
  return json({ok:true});
 }
 return {webhook};
}
