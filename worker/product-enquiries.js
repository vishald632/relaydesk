import {accountEmailConfig} from './account-email.js';
import {deliveryProjection} from './email-delivery.js';
function validAddress(value){const address=String(value||'').trim().toLowerCase();return address.length<=200&&/^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(address)?address:null;}
export function enquiryInbox(env){return validAddress(env.ENQUIRY_NOTIFICATION_TO);}
// PUBLIC_SUPPORT_EMAIL is an explicit opt-in to public display, independent of
// private enquiry routing. Preserve the company-domain-only legacy fallback.
export function enquiryPublicAddress(env){if(env.PUBLIC_SUPPORT_EMAIL!==undefined)return validAddress(env.PUBLIC_SUPPORT_EMAIL);const address=enquiryInbox(env);return address&&/@nexasremote\.com$/.test(address)?address:null;}
const topics={demo:'Product demo',pricing:'Plans & pricing',support:'Product support',rollout:'Device rollout'};
export function productEnquiries(env,{HttpError,json,parseBody,randomToken,hashToken,requestIp,encrypt,decrypt,mail,audit}){
 const inbox=enquiryInbox(env);
 function configuration(){const cfg=accountEmailConfig(env),sender=cfg?.from.match(/<([^<>]+)>$/)?.[1]||cfg?.from;return cfg&&inbox&&/@(?:[a-z0-9-]+\.)*(?:printnexas|nexasremote)\.com$/i.test(sender)?cfg:null;}
 const stmt=(sql,...v)=>env.DB.prepare(sql).bind(...v),first=(sql,...v)=>stmt(sql,...v).first();
 function owner(user){if(!user.platformAdmin||user.role!=='administrator'||user.nativeLaunchId)throw new HttpError(403,'Platform administrator access is required.');}
 function text(value,max,required=false){if(typeof value!=='string'||value.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value))throw new HttpError(400,'Check the enquiry fields.');value=value.trim();if(required&&!value)throw new HttpError(400,'Complete all required fields.');return value;}
 function count(value){if(value===''||value==null)return null;if(!['number','string'].includes(typeof value))throw new HttpError(400,'Invalid count.');const n=Number(value);if(!Number.isSafeInteger(n)||n<1||n>1000000)throw new HttpError(400,'Enter a valid device and technician count.');return n;}
 async function submit(request,ctx){
  const origin=new URL(request.url).origin;
  if(request.headers.get('origin')!==origin||request.headers.get('sec-fetch-site')==='cross-site')throw new HttpError(403,'Submit this enquiry from the Nexas Remote website.');
  if(!/^application\/json(?:;|$)/i.test(request.headers.get('content-type')||''))throw new HttpError(415,'Use the website enquiry form.');
  const body=await parseBody(request,10000);if(!body||typeof body!=='object'||Array.isArray(body))throw new HttpError(400,'Invalid enquiry.');
  if(body.website||!Number.isFinite(body.startedAt)||Date.now()-body.startedAt<2000||Date.now()-body.startedAt>86400000)throw new HttpError(400,'Please review the form and try again.');
  if(typeof body.submissionId!=='string'||!/^[a-f0-9-]{32,40}$/i.test(body.submissionId))throw new HttpError(400,'Refresh the form and try again.');
  const data={name:text(body.name,80,true),email:text(body.email,200,true).toLowerCase(),company:text(body.company??'',120),topic:body.topic,plan:text(body.plan??'',60),devices:count(body.devices),technicians:count(body.technicians),message:text(body.message,2000,true)};
  if(!/^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/.test(data.email)||!Object.hasOwn(topics,data.topic)||/[\r\n]/.test(data.name+data.company+data.plan))throw new HttpError(400,'Check your email, name and topic.');
  const requestHash=await hashToken('enquiry:'+body.submissionId),contentHash=await hashToken(JSON.stringify(data));
  async function duplicate(){const existing=await first('SELECT id,content_hash FROM product_enquiries WHERE request_hash=?',requestHash);if(!existing)return null;if(existing.content_hash!==contentHash)throw new HttpError(409,'This submission changed. Refresh the form before sending a new enquiry.');return existing.id;}
  const accepted=id=>json({ok:true,id,message:'Enquiry received. Our team will review it.'},{status:202});
  let existing=await duplicate();if(existing)return accepted(existing);
  const cfg=configuration();if(!cfg)throw new HttpError(503,'Enquiries are temporarily unavailable. Please contact your Nexas Remote support team.');
  const now=Date.now(),id=randomToken('enquiry',16),emailHash=await hashToken('enquiry-email:'+env.RELAYDESK_SECURITY_KEY+data.email),ipHash=await hashToken('enquiry-ip:'+env.RELAYDESK_SECURITY_KEY+requestIp(request));
  const brief=`Name: ${data.name}\nEmail: ${data.email}\nCompany: ${data.company||'Not specified'}\nTopic: ${topics[data.topic]}\nRequested plan: ${data.plan||'Not specified'}\nDevices: ${data.devices??'Not specified'}\nTechnicians: ${data.technicians??'Not specified'}\n\n${data.message}`;
  const notification=await mail.prepare({kind:'product-enquiry',to:inbox,enquiry:{brief,email:data.email,topic:topics[data.topic]},link:cfg.origin+'/owner/enquiries',expiresAt:now+86400000,when:{sql:'EXISTS(SELECT 1 FROM product_enquiries WHERE id=?)',values:[id]}});
  const results=await env.DB.batch([
   stmt(`INSERT INTO product_enquiries(id,request_hash,content_hash,email_hash,ip_hash,payload_encrypted,outbox_id,created_at,updated_at)
    SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM product_enquiries WHERE ip_hash=? AND created_at>?)<3
    AND (SELECT COUNT(*) FROM product_enquiries WHERE email_hash=? AND created_at>?)<3
    AND (SELECT COUNT(*) FROM product_enquiries WHERE created_at>?)<30 ON CONFLICT(request_hash) DO NOTHING`,id,requestHash,contentHash,emailHash,ipHash,await encrypt(JSON.stringify(data)),notification.id,now,now,ipHash,now-900000,emailHash,now-3600000,now-3600000),notification.statement
  ]);
  if(!results[0].meta?.changes){existing=await duplicate();if(existing)return accepted(existing);throw new HttpError(429,'Too many enquiries. Please try again later or email our team directly.');}
  await mail.kick(ctx);return accepted(id);
 }
 async function listing(user,url){
  owner(user);const status=url.searchParams.get('status')||'all';if(!['all','new','reviewed','closed'].includes(status))throw new HttpError(400,'Invalid enquiry filter.');
  let cursor;try{if(url.searchParams.has('cursor')){cursor=JSON.parse(atob(url.searchParams.get('cursor')));if(!Number.isSafeInteger(cursor.time)||cursor.time<0||typeof cursor.id!=='string'||cursor.id.length>120)throw Error();}}catch{throw new HttpError(400,'Invalid page cursor.');}
  const where=['e.created_at>?'],values=[Date.now()-90*86400000];if(status!=='all'){where.push('e.status=?');values.push(status);}if(cursor){where.push('(e.created_at<? OR (e.created_at=? AND e.id<?))');values.push(cursor.time,cursor.time,cursor.id);}
  let rows=(await stmt(`SELECT e.id,e.status,e.revision,e.created_at,e.updated_at,e.payload_encrypted,o.status AS queueStatus,${deliveryProjection} AS deliveryStatus FROM product_enquiries e LEFT JOIN account_email_outbox o ON o.id=e.outbox_id WHERE ${where.join(' AND ')} ORDER BY e.created_at DESC,e.id DESC LIMIT 26`,...values).all()).results||[];
  const more=rows.length>25;rows=rows.slice(0,25);const last=rows.at(-1),items=[];
  for(const {payload_encrypted,created_at,updated_at,...row} of rows)items.push({...row,createdAt:created_at,updatedAt:updated_at,...JSON.parse(await decrypt(payload_encrypted))});
  return json({items,nextCursor:more?btoa(JSON.stringify({time:last.created_at,id:last.id})):null,notificationInbox:inbox,configured:Boolean(configuration()),retentionDays:90});
 }
 async function update(user,request,id){
  owner(user);const body=await parseBody(request,1024);if(!['new','reviewed','closed'].includes(body.status)||!Number.isSafeInteger(body.revision)||body.revision<1)throw new HttpError(400,'Invalid enquiry update.');
  const changed=await stmt('UPDATE product_enquiries SET status=?,revision=revision+1,updated_at=?,updated_by=? WHERE id=? AND revision=? AND created_at>?',body.status,Date.now(),user.id,id,body.revision,Date.now()-90*86400000).run();
  if(!changed.meta?.changes)throw new HttpError(409,'This enquiry changed or expired. Refresh and try again.');
  await audit(user,request,'enquiry.status.updated',{enquiryId:id,status:body.status});return json({ok:true});
 }
 async function cleanup(){await stmt('DELETE FROM product_enquiries WHERE created_at<?',Date.now()-90*86400000).run();}
 return {submit,listing,update,cleanup};
}
