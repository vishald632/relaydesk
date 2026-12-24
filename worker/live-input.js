// No durable command queue or per-event writes on the interactive path.
// Every batch checks current database authority, including revocation and takeover.
export function normalizeLiveInput(payload) {
  if(!payload||typeof payload!=="object"||Array.isArray(payload))throw Error("Invalid input payload.");
  const action=payload.action;
  const number=(value,min,max)=>{if(typeof value!=="number"||!Number.isFinite(value)||value<min||value>max)throw Error("Invalid input coordinates or wheel delta.");return value;};
  if(["click","move","down","up","double-click"].includes(action)){
    const button=action==='move'&&payload.button===undefined?'left':payload.button;
    if(!["left","right","middle"].includes(button))throw Error("Invalid pointer button.");
    return {action,button,x:number(payload.x,0,1),y:number(payload.y,0,1)};
  }
  if(action==="wheel")return {action,deltaX:Math.round(number(payload.deltaX,-2400,2400)),deltaY:Math.round(number(payload.deltaY,-2400,2400))};
  if(action==="type") {if(typeof payload.text!=="string"||payload.text.length>2000)throw Error("Invalid input text.");return {action,text:payload.text};}
  if(action==="key"||action==="key-state"){
    const key=String(payload.key||"").toUpperCase();
    if(!["OEM_1","OEM_PLUS","OEM_COMMA","OEM_MINUS","OEM_PERIOD","OEM_2","OEM_3","OEM_4","OEM_5","OEM_6","OEM_7","ENTER","TAB","ESC","BACKSPACE","DELETE","INSERT","HOME","END","PAGEUP","PAGEDOWN","UP","DOWN","LEFT","RIGHT","SPACE","CTRL+C","CTRL+V","CTRL+A","CTRL+X","ALT+TAB","WIN","CTRL","ALT","SHIFT",...Array.from({length:12},(_,i)=>`F${i+1}`)].includes(key)&&!/^[A-Z0-9]$/.test(key))throw Error("Unsupported keyboard command.");
    if(action==="key-state"&&typeof payload.pressed!=="boolean")throw Error("Invalid key state.");
    return {action,key,...(action==="key-state"?{pressed:payload.pressed}:{})};
  }
  throw Error("Unsupported live input action.");
}
export async function liveInputAuthority(env, identity, now=Date.now()) {
  const native=Boolean(identity.nativeLaunchId);
  const sessionTable=native?'native_launch_sessions':'security_sessions';
  const delegated=identity.supportAccess===true && !native;

  const row=await env.DB.prepare(`SELECT d.secret_hash,d.agent_version,d.access_policy_json,d.last_seen_at,t.role,t.status AS technician_status,t.password_updated_at,t.totp_enabled,t.platform_admin,
    a.created_at,a.last_seen_at AS session_seen,a.${native?'session_expires_at':'expires_at'} AS session_expiry,a.revoked_at,${native?"'native'":'a.auth_method'} AS auth_method,
    ${native?'parent.expires_at AS parent_expiry,parent.revoked_at AS parent_revoked,a.view_only,a.redeemed_at,': ''}
    cfg.session_timeout_minutes,cfg.ip_allowlist,w.status AS company_status,s.status AS subscription_status,s.expires_at AS subscription_expiry,p.features_json,
    c.session_id AS controller_session,c.expires_at AS control_expiry,
    v.id AS shared_viewer,v.expires_at AS shared_expiry,
    r.desired_active,r.local_paused,r.lease_until,
    ${delegated ? "g.expires_at AS support_expiry, g.can_control AS support_control," : ""}
    EXISTS(SELECT 1 FROM device_permissions dp WHERE dp.technician_id=t.id AND dp.device_id=d.id AND dp.can_control=1)
      OR EXISTS(SELECT 1 FROM group_permissions gp JOIN device_group_members gm ON gm.group_id=gp.group_id WHERE gp.technician_id=t.id AND gm.device_id=d.id AND gp.can_control=1) AS granted
    FROM devices d JOIN technicians t ON t.id=? AND ${delegated ? "t.platform_admin=1" : "t.workspace_id=d.workspace_id"}
    ${delegated ? "JOIN platform_support_grants g ON g.workspace_id=d.workspace_id AND g.owner_technician_id=t.id" : ""}
    JOIN ${sessionTable} a ON a.id=? AND a.user_id=t.user_id ${native?'AND a.device_id=d.id':''}
    ${native?'JOIN security_sessions parent ON parent.id=a.parent_session_id AND parent.user_id=t.user_id':''}
    JOIN workspaces w ON w.id=d.workspace_id JOIN workspace_subscriptions s ON s.workspace_id=w.id
    JOIN subscription_plans p ON p.id=s.plan_id JOIN security_settings cfg ON cfg.id=w.id
    LEFT JOIN device_control_leases c ON c.device_id=d.id
    LEFT JOIN realtime_viewer_leases v ON v.id=? AND v.device_id=d.id AND v.security_session_id=? AND v.owner_user_id=t.user_id AND v.shared_input=1
    LEFT JOIN realtime_streams r ON r.device_id=d.id AND r.generation=v.generation
    WHERE d.id=? AND d.workspace_id=? AND d.revoked_at IS NULL`).bind(identity.technicianId,identity.nativeLaunchId||identity.sessionId,identity.viewerId||"",identity.sessionId,identity.deviceId,identity.workspaceId).first();
  const deny=()=>{throw Error("Live input permission expired or changed. Reconnect and acquire control.");};
  now=Math.max(now,Date.now());
  if(!row||row.technician_status!=="active"||!['administrator','technician'].includes(row.role)||row.revoked_at!==null||row.session_expiry<=now||row.session_seen+Number(row.session_timeout_minutes)*60000<=now||row.auth_method==='password'&&row.password_updated_at>row.created_at||row.company_status!=="active"||!['active','trialing'].includes(row.subscription_status)||row.subscription_expiry<=now||row.role!=="administrator"&&!row.granted)deny();
  const primary = row.controller_session === identity.sessionId && row.control_expiry > now;
  const shared = !native && row.shared_viewer && row.shared_expiry > now && row.desired_active && !row.local_paused && row.lease_until > now;
  if (!primary && !shared) deny();
  row.sharedInput = !primary && Boolean(shared);
  if(delegated && (!row.support_control || row.support_expiry<=now))deny();
  if(env.ADMIN_MFA_REQUIRED==='true'&&(row.role==='administrator'||row.platform_admin)&&!row.totp_enabled)deny();
  if(!allowedIp(identity.ip||'',row.ip_allowlist))deny();
  if(native&&(row.parent_revoked!==null||row.parent_expiry<=now||row.view_only||!row.redeemed_at))deny();
  const features=JSON.parse(row.features_json||'{}');if(features.remoteView===false||features.remoteControl===false||native&&features.nativeViewer===false)deny();
  return row;
}

function allowedIp(ip,allowlist){
 const entries=String(allowlist||'').split(/[\s,]+/).filter(Boolean);if(!entries.length)return true;
 const number=v=>{const p=String(v).split('.').map(Number);return p.length===4&&p.every(x=>Number.isInteger(x)&&x>=0&&x<=255)?(((p[0]<<24)>>>0)+(p[1]<<16)+(p[2]<<8)+p[3])>>>0:null;};
 return entries.some(entry=>{if(!entry.includes('/'))return ip===entry;const [network,bitsText]=entry.split('/'),bits=Number(bitsText),a=number(ip),b=number(network);if(a===null||b===null||!Number.isInteger(bits)||bits<0||bits>32)return false;const mask=bits===0?0:(0xffffffff<<(32-bits))>>>0;return (a&mask)===(b&mask);});
}
