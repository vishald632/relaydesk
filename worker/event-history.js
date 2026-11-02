import {csvCell} from './csv-export.js';
const attentionSql="(e.event_type LIKE '%failed%' OR e.event_type LIKE '%denied%' OR e.event_type LIKE '%blocked%' OR e.event_type LIKE '%rate_limited%' OR e.event_type LIKE '%recovery_used%')";
const documentSql="CASE WHEN json_valid(e.detail_json) THEN e.detail_json ELSE '{}' END";
const valueSql=key=>`json_extract(${documentSql},'$.${key}')`;
const summarySql="substr(CASE "+['message','deviceName','name','action'].map(key=>`WHEN json_type(${documentSql},'$.${key}')='text' AND ${valueSql(key)}!='' THEN ${valueSql(key)} `).join('')+`WHEN ${valueSql('localApprovalRequired')}=1 THEN 'Local approval required' ELSE '' END,1,180)`;
const actorSql="CASE e.actor_type WHEN 'admin' THEN COALESCE(NULLIF(t.name,''),'Administrator') WHEN 'agent' THEN 'Device agent' WHEN 'customer' THEN 'Customer' WHEN 'system' THEN 'System' ELSE 'Other actor' END";
const literal=value=>'%'+value.replace(/[\\%_]/g,char=>'\\'+char)+'%';
export function eventHistory({all,json,download,fail}){
 function invalid(message){throw fail(400,message)}
 function filters(url){
  const q=(url.searchParams.get('q')||'').trim();if(q.length>200)invalid('Search must be 200 characters or fewer.');
  const number=(key,fallback,max)=>{const raw=url.searchParams.get(key);if(raw===null)return fallback;const n=Number(raw);if(!/^\d+$/.test(raw)||!Number.isSafeInteger(n)||n<0||n>max)invalid('Invalid '+key+' filter.');return n};
  const since=number('since',0,Number.MAX_SAFE_INTEGER),limit=Math.max(1,number('limit',100,1000));let cursor=null;
  const encoded=url.searchParams.get('cursor');if(encoded){try{if(encoded.length>600)throw Error();const base=encoded.replace(/-/g,'+').replace(/_/g,'/');cursor=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(base),c=>c.charCodeAt(0))));if(!Number.isSafeInteger(cursor.at)||cursor.at<0||typeof cursor.id!=='string'||!cursor.id||cursor.id.length>120)throw Error()}catch{invalid('Invalid event cursor. Reload the first page.')}}
  return {q,since,limit,cursor};
 }
 function page(rows,limit,workspaceId){const hasMore=rows.length>limit,events=rows.slice(0,limit);let nextCursor=null;if(hasMore){const last=events.at(-1);nextCursor=btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify({at:last.createdAt,id:last.id})))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')}return {workspaceId,events,hasMore,nextCursor}}
 function pagination(f,clauses,args){if(f.cursor){clauses.push('(e.created_at < ? OR (e.created_at = ? AND e.id < ?))');args.push(f.cursor.at,f.cursor.at,f.cursor.id)}}
 async function audit(user,url){
  const f=filters(url),actor=url.searchParams.get('actor')||'all';if(!['all','admin','agent','customer','system'].includes(actor))invalid('Unsupported audit actor filter.');
  const clauses=['e.workspace_id=?','e.created_at>=?'],args=[user.workspaceId,f.since];
  if(user.role!=='administrator'){clauses.push("((e.actor_type='admin' AND e.actor_id=?) OR e.target_id IN (SELECT device_id FROM device_permissions WHERE technician_id=? AND can_view=1) OR e.target_id IN (SELECT gm.device_id FROM device_group_members gm JOIN group_permissions gp ON gp.group_id=gm.group_id WHERE gp.technician_id=? AND gp.can_view=1) OR e.target_id IN (SELECT id FROM support_sessions WHERE admin_user_id=?))");args.push(user.id,user.technicianId,user.technicianId,user.id)}
  if(actor!=='all'){clauses.push('e.actor_type=?');args.push(actor)}
  if(f.q){clauses.push(`lower(COALESCE(e.actor_type,'') || ' ' || ${actorSql} || ' ' || CASE WHEN e.actor_type='admin' THEN 'Administrator' ELSE '' END || ' ' || e.action || ' ' || e.target_type || ' ' || COALESCE(e.target_id,'') || ' ' || ${summarySql}) LIKE ? ESCAPE '\\'`);args.push(literal(f.q.toLowerCase()))}
  pagination(f,clauses,args);args.push(f.limit+1);
  const rows=await all(`SELECT e.id,e.actor_type,e.action,e.target_type,e.target_id,e.created_at,${actorSql} AS actor_label,${summarySql} AS summary,${valueSql('operationId')} AS operation_id FROM audit_events e LEFT JOIN technicians t ON e.actor_type='admin' AND t.user_id=e.actor_id AND t.workspace_id=e.workspace_id WHERE ${clauses.join(' AND ')} ORDER BY e.created_at DESC,e.id DESC LIMIT ?`,...args);
  return page(rows.map(row=>({id:row.id,actorType:row.actor_type,actorLabel:row.actor_label,action:row.action,targetType:row.target_type,targetId:row.target_id,detailSummary:row.summary,operationId:typeof row.operation_id==='string'?row.operation_id:null,createdAt:Number(row.created_at)})),f.limit,user.workspaceId);
 }
 async function security(user,url){
  if(user.role!=='administrator')throw fail(403,'Administrator access is required to review company security events.');
  const f=filters(url),category=url.searchParams.get('category')||'all';if(!['all','attention','activity'].includes(category))invalid('Unsupported security event filter.');
  const clauses=['e.workspace_id=?','e.created_at>=?',"e.event_type!='password.attempt'"],args=[user.workspaceId,f.since];
  if(category!=='all')clauses.push((category==='activity'?'NOT ':'')+attentionSql);
  if(f.q){clauses.push("lower(COALESCE(e.email,'') || ' ' || e.event_type) LIKE ? ESCAPE '\\'");args.push(literal(f.q.toLowerCase()))}
  pagination(f,clauses,args);args.push(f.limit+1);
  const rows=await all(`SELECT e.id,e.email,e.event_type,e.detail_json,e.created_at,CASE WHEN ${attentionSql} THEN 1 ELSE 0 END AS attention FROM security_events e WHERE ${clauses.join(' AND ')} ORDER BY e.created_at DESC,e.id DESC LIMIT ?`,...args);
  return page(rows.map(row=>{let detail={};try{const parsed=JSON.parse(row.detail_json);if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))detail=parsed}catch{}
   const details=[];for(const [key,label] of Object.entries({role:'Role',status:'Status',reason:'Reason',timeout:'Timeout (minutes)',reauth:'Confirmation window (minutes)',ipAllowlistEnabled:'IP restriction enabled',technicianId:'Account ID',sessionId:'Login ID',groupId:'Group ID',name:'Name'})){const value=detail[key];if(['string','number','boolean'].includes(typeof value))details.push({label,value:String(value).slice(0,180)})}
   return {id:row.id,email:row.email||'',type:row.event_type,needsReview:Boolean(row.attention),details,createdAt:Number(row.created_at)};
  }),f.limit,user.workspaceId);
 }
 return {audit:async(user,url)=>json(await audit(user,url)),security:async(user,url)=>json(await security(user,url)),csv:async(user,url)=>{const source=new URL(url);source.searchParams.set('limit','1000');source.searchParams.delete('cursor');const {events}=await audit(user,source);const rows=[['Time','Actor','Action','Target type','Target ID','Detail'],...events.map(e=>[new Date(e.createdAt).toISOString(),e.actorLabel,e.action,e.targetType,e.targetId,e.detailSummary])];return download(rows.map(row=>row.map(csvCell).join(',')).join('\r\n'),'RelayDesk-Audit-'+new Date().toISOString().slice(0,10)+'.csv','text/csv; charset=utf-8')}};
}
