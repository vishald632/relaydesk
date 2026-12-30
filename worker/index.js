import {concurrentAdmissionSql} from './launch-catalog.js';
import {trialPage,checkoutPage} from './trial-page.js';
import {onlineBilling,billingMode as razorpayMode,pilotSettings,pilotAvailable} from './online-billing.js';
import {testBilling} from "./test-billing.js";
import {readBoundedBody,readBoundedJson} from './request-body.js';
import {eventHistory} from './event-history.js';
import {validateSecurityPolicy} from './security-policy.js';
import {productEnquiries,enquiryPublicAddress} from './product-enquiries.js';
import {subscriptionReminders} from './subscription-reminders.js';
import {companySetup} from './company-setup.js';
import {emailDelivery} from './email-delivery.js';
import {teamInvitations} from './team-invitations.js';
import {invitationPage} from './invitation-page.js';
import {publicTrialOffer} from './account-email.js';
import {workspaceOnboarding} from './onboarding.js';
import {ownerConsole} from "./owner-console.js";
import {consoleLanding,consoleView} from "./console-routing.js";
import {adminHost,appHost,adminOrigin,isAdminHost,isAppHost,isOwner,browserHostAllowed,ownerMfaRequired,ownerPageRedirect,ownerHostRestricted,ownerLoginDestination,adminPathAllowed} from "./admin-domain.js";
import {createTurnIceLoader} from "./turn-credentials.js";
import {cleanupExpiredPayloads} from "./retention-cleanup.js";
import {csvCell} from "./csv-export.js";
import {releaseQualification,installerPublicationMode} from "./release-qualification.js";
import {CURRENT_NATIVE_AGENT_VERSION} from "./release-metadata.js";
import {mfaService} from "./mfa.js";
import {mfaAccountPage} from "./mfa-pages.js";
import {accountEmailService} from "./account-email.js";
import {accountEntryPage} from "./account-pages.js";
import { transferFilenameHeader, asciiTransferFilename, encodedTransferFilename, transferDisposition } from "./transfer-filenames.js";
import {liveInputAuthority} from "./live-input.js";
import { hashPassword, verifyPassword, validPassword } from "./password-hash.js";
import { bootstrapPage } from "./bootstrap-page.js";
import { passwordPage } from "./auth-pages.js";
import { capabilitiesFor, supportsCommand, supportsOperation, matchingWakeAdapter } from "./device-capabilities.js";
import { activeInstaller, installerAdmin, installerDownload } from "./installer-package.js";
import { forbiddenPage, installPage, joinPage, quickSupportPage, notFoundPage, signInPage } from "./pages.js";
import { agentReadme, agentScript, configExample, installScript, realtimeMain, realtimePackage, realtimePreload, realtimeRenderer } from "./agent-assets.js";
import { adminUiAssets } from "./admin-ui-assets.js";
import { describeSfuFailure } from "./sfu-errors.js";
import {themeScript} from "./theme.js";
import {commandFeature,planFeatures} from "./plan-features.js";
import { saasService } from "./saas.js";
import { productPage, productPaths, publicProductPlans, productSitemap } from "./product-site.js";
export { DeviceSignalHub } from "./signal-hub.js";

const joinAttempts = new Map();
const encoder = new TextEncoder();
const MAX_JSON_BYTES = 64 * 1024;
const MAX_FRAME_BYTES = 4 * 1024 * 1024;
const AGENT_ONLINE_MS = 30_000;
const CURRENT_AGENT_VERSION = "1.9.0";
const SESSION_TTL_MS = 30 * 60 * 1000;
const INSTALL_INVITE_TTL_MS = 20 * 60 * 1000;
const FILE_TRANSFER_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_RECORDING_BYTES = 75 * 1024 * 1024;
const CONTROL_LEASE_MS = 45_000;
const INSTALL_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const securityAttempts = new Map();
const loadTurnIce = createTurnIceLoader();
const relayDeskIcon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#071019"/><path d="M94 142h324v214H282v54h78v38H152v-38h78v-54H94z" fill="#63f5ce"/><path d="M140 190h232v118H140z" fill="#10283a"/><circle cx="350" cy="214" r="17" fill="#78aaff"/></svg>`;
const relayDeskManifest = {
  id: "/console",
  name: "Nexas Remote",
  short_name: "Nexas Remote",
  description: "Browser-first Nexas Remote technician console and adaptive HD remote viewer.",
  start_url: "/admin",
  scope: "/",
  display: "standalone",
  background_color: "#071019",
  theme_color: "#071019",
  icons: [{ src: "/relaydesk-icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" }],
  shortcuts: [{ name: "Fleet", url: "/admin" }, { name: "Live support", url: "/admin?view=sessions" }],
};
// The worker only supplies installation lifecycle; forwarding every GET through
// it makes a transient network failure appear as a service-worker fetch failure.
const relayDeskServiceWorker = `self.addEventListener("install",event=>event.waitUntil(self.skipWaiting()));self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));`;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function securityHeaders(extra = {}) {
  return {
    "cache-control": "no-store",
    "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' wss:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    "permissions-policy": "camera=(), geolocation=(), microphone=(self), display-capture=(self)",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    ...extra,
  };
}

function html(body, status = 200) {
  return new Response(body, {
    status,
    headers: securityHeaders({ "content-type": "text/html; charset=utf-8" }),
  });
}

function json(data, init = {}) {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: securityHeaders({ "content-type": "application/json; charset=utf-8", ...(init.headers || {}) }),
  });
}

function redirect(path, status = 302) {
  return new Response(null, { status, headers: securityHeaders({ location: path }) });
}

function download(text, filename, contentType = "text/plain; charset=utf-8") {
  return new Response(text, {
    headers: securityHeaders({
      "content-type": contentType,
      "content-disposition": `attachment; filename="${filename}"`,
    }),
  });
}

function adminUiAsset(pathname) {
  const asset = adminUiAssets[pathname];
  if (!asset) return null;
  return new Response(asset.body, {
    headers: securityHeaders({
      "content-type": asset.contentType,
      "cache-control": pathname.startsWith("/console-assets/") ? "public, max-age=31536000, immutable" : "no-store",
    }),
  });
}

function versionParts(value) {
  return String(value || "0").split(".").slice(0, 3).map((part) => Number.parseInt(part, 10) || 0);
}

function versionIsOlder(current, latest) {
  const left = versionParts(current);
  const right = versionParts(latest);
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index] < right[index];
  }
  return false;
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256Bytes(value) {
  const digest = await crypto.subtle.digest("SHA-256", value);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function database(env) {
  if (!env?.DB) throw new HttpError(503, "The RelayDesk database is temporarily unavailable.");
  return env.DB;
}

function bucket(env) {
  if (!env?.BUCKET) throw new HttpError(503, "The RelayDesk frame store is temporarily unavailable.");
  return env.BUCKET;
}

function realtimeConfig(env) {
  const appId = cleanText(env?.REALTIME_SFU_APP_ID, 200);
  const token = String(env?.REALTIME_SFU_BEARER_TOKEN || "").trim();
  return { appId, token, configured: Boolean(appId && token) };
}

function turnConfig(env) {
  const keyId = cleanText(env?.REALTIME_TURN_KEY_ID, 200);
  const token = String(env?.REALTIME_TURN_API_TOKEN || "").trim();
  return { keyId, token, configured: Boolean(keyId && token) };
}

async function turnIceConfiguration(env) {
  const started = performance.now();
  try { return await loadTurnIce(env); }
  catch { throw new HttpError(502, "Cloudflare TURN credentials are temporarily unavailable. RelayDesk will retry with the standard SFU path."); }
  finally { addTiming(env, "turn_credentials", performance.now() - started); }
}

async function adminIceConfiguration(env, user) {
  requireRole(user, ["administrator", "technician", "viewer"]);
  return json(await turnIceConfiguration(env));
}

async function sfuRequest(env, pathname, options = {}) {
  const started = performance.now();
  const config = realtimeConfig(env);
  if (!config.configured) throw new HttpError(503, "Cloudflare Realtime is not configured yet.");
  let response, data;
  try {
  response = await fetch(`https://rtc.live.cloudflare.com/v1/apps/${encodeURIComponent(config.appId)}${pathname}`, {
    method: options.method || "POST",
    headers: { authorization: `Bearer ${config.token}`, ...(options.body ? { "content-type": "application/json" } : {}) },
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(12_000),
  });
  data = await response.json().catch(() => ({ errorCode: "invalid_response" }));
  } catch (error) {
    throw sfuFailure(pathname, 0, ["AbortError", "TimeoutError"].includes(error?.name) ? "request_timeout" : "network_error");
  } finally {
    addTiming(env, pathname.endsWith("/sessions/new") ? "sfu_session_create" : pathname.endsWith("/tracks/new") ? "sfu_track_create" : pathname.endsWith("/renegotiate") ? "sfu_answer" : "sfu_other", performance.now() - started);
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) data = { errorCode: "invalid_response" };
  const tracks = Array.isArray(data.tracks) ? data.tracks : [];
  const closingChannels = pathname.endsWith("/datachannels/close");
  const closing = pathname.endsWith("/tracks/close") || closingChannels;
  if (closing && response.status === 410 && data.errorCode === "session_error") return { expired: true };
  const failedTracks = tracks.filter((track) => track?.errorCode && !(closing && track.errorCode === "close_track_error"));
  const missingCloseResult = closing && response.ok && (options.body?.tracks || []).some((requested) => !tracks.some((track) => String(track?.mid) === String(requested.mid)));
  const channels = data.dataChannels || (data.dataChannel ? [data.dataChannel] : []);
  const failedChannel = Array.isArray(channels) ? channels.find(channel => channel?.errorCode) : null;
  const missingChannel = closingChannels && response.ok && (options.body?.dataChannels || []).some(requested => !Array.isArray(channels) || !channels.some(channel => channel?.id === requested.id));
  if (!response.ok || data.errorCode || failedTracks.length || missingCloseResult || failedChannel || missingChannel) {
    throw sfuFailure(pathname, response.status, data.errorCode || failedTracks[0]?.errorCode || failedChannel?.errorCode || "http_error");
  }
  return data;
}

function sfuFailure(pathname, status, code) {
  const detail = describeSfuFailure(pathname, status, code);
  console.warn("SFU request failed", detail.sfu);
  const failure = new HttpError(502, detail.message);
  failure.sfu = detail.sfu;
  failure.sfuStatus = detail.sfu.status;
  failure.sfuCode = detail.sfu.code;
  return failure;
}

function addTiming(env, name, ms) { if (env._timings) env._timings[name] = (env._timings[name] || 0) + ms; }
function recordDatabaseTiming(env,kind,started,statements=1){
  const elapsed=performance.now()-started;addTiming(env,kind,elapsed);
  if(env._dbProfile){env._dbProfile.roundTrips++;env._dbProfile.statements+=statements;env._dbProfile.maxMs=Math.max(env._dbProfile.maxMs,elapsed)}
}
function timingHeader(env){
  const metrics=Object.entries(env._timings).map(([name,ms])=>`${name};dur=${ms.toFixed(1)}`);
  const p=env._dbProfile;
  if(p)metrics.push(`db_roundtrips;desc="${p.roundTrips}"`,`db_statements;desc="${p.statements}"`,`db_slowest;dur=${p.maxMs.toFixed(1)}`);
  return metrics.join(", ");
}
async function dbFirst(env, sql, ...values) {
  const started = performance.now();
  try { return await database(env).prepare(sql).bind(...values).first(); } finally { recordDatabaseTiming(env,"db_read",started); }
}
async function dbAll(env, sql, ...values) {
  const started=performance.now();
  try{return (await database(env).prepare(sql).bind(...values).all()).results||[]}finally{recordDatabaseTiming(env,"db_read",started)}
}
async function dbRun(env, sql, ...values) {
  const started = performance.now();
  try { return await database(env).prepare(sql).bind(...values).run(); } finally { recordDatabaseTiming(env,"db_write",started); }
}
async function dbWriteFirst(env, sql, ...values) {
  const started = performance.now();
  try { return await database(env).prepare(sql).bind(...values).first(); } finally { recordDatabaseTiming(env, "db_write", started); }
}
async function dbWriteBatch(env,operations){
  const started=performance.now();
  try{return await database(env).batch(operations.map(op=>database(env).prepare(op.sql).bind(...op.values)))}finally{recordDatabaseTiming(env,"db_write",started,operations.length)}
}

async function dbReadBatch(env, operations) {
  const started = performance.now();
  try { return await database(env).batch(operations.map(op => database(env).prepare(op.sql).bind(...op.values))); }
  finally { recordDatabaseTiming(env, "db_read", started, operations.length); }
}

async function notifySignalHub(env, deviceId, message) {
  if (!env?.SIGNAL_HUB?.idFromName) return false;
  try {
    const id = env.SIGNAL_HUB.idFromName(deviceId);
    const response = await env.SIGNAL_HUB.get(id).fetch("https://signal.internal/notify", {
      method: "POST",
      body: JSON.stringify(message),
    });
    return response.ok;
  } catch (error) {
    console.warn("Durable signal notification failed; agents will continue using compatibility polling.", { deviceId, error: error?.message });
    return false;
  }
}

async function openLiveSignal(request, env, deviceId, role) {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") throw new HttpError(400, "A WebSocket upgrade is required.");
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) throw new HttpError(403, "Cross-origin signaling is not allowed.");
  if (!env.SIGNAL_HUB?.idFromName) throw new HttpError(503, "Live signaling is unavailable; HTTP polling remains available.");
  const stub = env.SIGNAL_HUB.get(env.SIGNAL_HUB.idFromName(deviceId));
  // Authentication has already been verified by the public route. Do not forward secrets.
  return stub.fetch(new Request("https://signal.internal/connect", { headers: { upgrade: "websocket", "x-relaydesk-role": role } }));
}

async function openLiveInput(request,env,identity) {
  if(request.headers.get('upgrade')?.toLowerCase()!=='websocket')throw new HttpError(400,'WebSocket upgrade required.');
  const origin=request.headers.get('origin');if(origin&&origin!==new URL(request.url).origin)throw new HttpError(403,'Cross-origin input denied.');
  if(!env.SIGNAL_HUB?.idFromName)throw new HttpError(503,'Live input unavailable.');
  return env.SIGNAL_HUB.get(env.SIGNAL_HUB.idFromName(identity.deviceId)).fetch(new Request('https://signal.internal/input/connect',{headers:{upgrade:'websocket','x-relaydesk-input-identity':JSON.stringify(identity)}}));
}
function parseCsv(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function decodeDisplayName(request) {
  if (request.headers.get("oai-authenticated-user-full-name-encoding") !== "percent-encoded-utf-8") return null;
  try {
    return decodeURIComponent(request.headers.get("oai-authenticated-user-full-name") || "");
  } catch {
    return null;
  }
}

function currentUser(request) {
  const id = request.headers.get("oai-authenticated-user-id");
  if (!id) return null;
  const email = request.headers.get("oai-authenticated-user-email") || "";
  return { id, email, name: decodeDisplayName(request) || email || "Administrator" };
}

function requestIp(request) { return cleanText(request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0] || "unknown", 80); }
function cookieValue(request, name) {
  const cookie = request.headers.get("cookie") || "";
  for (const part of cookie.split(";")) { const [key, ...rest] = part.trim().split("="); if (key === name) { try { return decodeURIComponent(rest.join("=")); } catch { return ""; } } }
  return "";
}
function bytesToBase64Url(bytes) { let binary = ""; for (const byte of bytes) binary += String.fromCharCode(byte); return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, ""); }
function base64UrlToBytes(value) { const source = String(value || "").replace(/-/g, "+").replace(/_/g, "/"); const binary = atob(source + "=".repeat((4 - source.length % 4) % 4)); return Uint8Array.from(binary, (char) => char.charCodeAt(0)); }
function base32Encode(bytes) { const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let bits = 0; let value = 0; let output = ""; for (const byte of bytes) { value = (value << 8) | byte; bits += 8; while (bits >= 5) { output += alphabet[(value >>> (bits - 5)) & 31]; bits -= 5; } } if (bits) output += alphabet[(value << (5 - bits)) & 31]; return output; }
function base32Decode(source) { const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; let bits = 0; let value = 0; const output = []; for (const char of String(source || "").toUpperCase().replace(/[^A-Z2-7]/g, "")) { const index = alphabet.indexOf(char); if (index < 0) continue; value = (value << 5) | index; bits += 5; if (bits >= 8) { output.push((value >>> (bits - 8)) & 255); bits -= 8; } } return new Uint8Array(output); }

async function securityCryptoKey(env) {
  const raw = base64UrlToBytes(env?.RELAYDESK_SECURITY_KEY || "");
  if (raw.byteLength !== 32) throw new HttpError(503, "RelayDesk security encryption is not configured.");
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}
async function encryptSecuritySecret(env, value) { const iv = crypto.getRandomValues(new Uint8Array(12)); const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await securityCryptoKey(env), encoder.encode(value)); return `${bytesToBase64Url(iv)}.${bytesToBase64Url(new Uint8Array(ciphertext))}`; }
async function decryptSecuritySecret(env, value) { const [iv, ciphertext] = String(value || "").split("."); if (!iv || !ciphertext) throw new Error("Invalid encrypted secret."); const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: base64UrlToBytes(iv) }, await securityCryptoKey(env), base64UrlToBytes(ciphertext)); return new TextDecoder().decode(plaintext); }
async function totpStep(secret, code, now = Date.now()) {
  const normalized=String(code||'').trim();if(!/^[0-9]{6}$/.test(normalized))return null;
  const key=await crypto.subtle.importKey('raw',base32Decode(secret),{name:'HMAC',hash:'SHA-1'},false,['sign']);
  for(const offset of [0,-1,1]){const step=Math.floor(now/30000)+offset;let counter=BigInt(step);const bytes=new Uint8Array(8);for(let i=7;i>=0;i--){bytes[i]=Number(counter&255n);counter>>=8n;}const digest=new Uint8Array(await crypto.subtle.sign('HMAC',key,bytes)),start=digest[digest.length-1]&15,number=((digest[start]&127)<<24)|(digest[start+1]<<16)|(digest[start+2]<<8)|digest[start+3];if(String(number%1000000).padStart(6,'0')===normalized)return step;}
  return null;
}
async function verifyTotp(secret,code,now=Date.now()){return (await totpStep(secret,code,now))!==null;}

async function securitySettings(env, workspaceId = env._workspaceId || "global") { return (await dbFirst(env, "SELECT * FROM security_settings WHERE id = ?", workspaceId)) || { session_timeout_minutes: 30, sensitive_reauth_minutes: 5, ip_allowlist: "" }; }
function ipv4Number(value) { const parts = String(value).split(".").map(Number); return parts.length === 4 && parts.every((part) => Number.isInteger(part) && part >= 0 && part <= 255) ? (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0 : null; }
function ipAllowed(ip, allowlist) { const entries = String(allowlist || "").split(/[\s,]+/).filter(Boolean); if (!entries.length) return true; return entries.some((entry) => { if (!entry.includes("/")) return entry === ip; const [network, bitsText] = entry.split("/"); const value = ipv4Number(ip); const base = ipv4Number(network); const bits = Number(bitsText); if (value === null || base === null || !Number.isInteger(bits) || bits < 0 || bits > 32) return false; const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0; return (value & mask) === (base & mask); }); }
async function securityEvent(env,principal,request,eventType,detail={}) {
  const workspaceId=principal?.workspaceId||principal?.technician?.workspace_id||(principal?.email?(await dbFirst(env,"SELECT workspace_id FROM technicians WHERE lower(email)=lower(?)",principal.email))?.workspace_id:null)||env._workspaceId||"global";
  await dbRun(env,"INSERT INTO security_events(id,user_id,email,event_type,ip_hash,detail_json,created_at,workspace_id) VALUES(?,?,?,?,?,?,?,?)",randomToken("sec",10),principal?.id||null,principal?.email||null,eventType,await hashToken(requestIp(request)),JSON.stringify(detail).slice(0,4000),Date.now(),workspaceId);
}

async function identityAccess(request, env) {
  // Platform identity is allowed only inside the explicitly configured Sites gateway.
  if (env?.AUTH_MODE !== "sites") return { user: null, allowed: false };
  const identity = currentUser(request); if (!identity) return { user: null, allowed: false };
  const owner = parseCsv(env?.ADMIN_USER_IDS).includes(identity.id.toLowerCase()) || parseCsv(env?.ADMIN_EMAILS).includes(identity.email.toLowerCase());
  let technician = await dbFirst(env, "SELECT * FROM technicians WHERE user_id = ? OR lower(email) = lower(?) ORDER BY CASE WHEN user_id = ? THEN 0 ELSE 1 END LIMIT 1", identity.id, identity.email, identity.id);
  if (owner && !technician) { const id = randomToken("tech", 10); await dbRun(env, "INSERT INTO technicians (id, user_id, email, name, role, status, created_at, platform_admin) SELECT ?, ?, ?, ?, 'administrator', 'active', ?, CASE WHEN NOT EXISTS(SELECT 1 FROM technicians) THEN 1 ELSE 0 END", id, identity.id, identity.email.toLowerCase(), identity.name, Date.now()); technician = await dbFirst(env, "SELECT * FROM technicians WHERE id = ?", id); }
  if (technician && !technician.user_id) { await dbRun(env, "UPDATE technicians SET user_id = ?, name = ? WHERE id = ? AND user_id IS NULL", identity.id, identity.name, technician.id); technician.user_id = identity.id; }
  if (!technician || technician.status !== "active") return { user: identity, allowed: false };
  return { user: { ...identity, technicianId: technician.id, workspaceId: technician.workspace_id, platformAdmin: Boolean(technician.platform_admin), role: owner ? "administrator" : technician.role, totpEnabled: Boolean(technician.totp_enabled), technician }, allowed: true };
}

async function authenticateAdministrator(request, env) {
  const nativeToken = (request.headers.get("authorization") || "").match(/^RelayDesk-Launch\s+(.+)$/i)?.[1];
  if (nativeToken) {
    const now = Date.now();
    const launch = await dbFirst(env, "SELECT * FROM native_launch_sessions WHERE session_hash = ? AND redeemed_at IS NOT NULL AND revoked_at IS NULL AND session_expires_at > ?", await hashToken(nativeToken), now);
    if (!launch || launch.ip_hash !== await hashToken(requestIp(request))) throw new HttpError(401, "The native viewer session is invalid or expired. Reopen it from the dashboard.");
    const parent = await dbFirst(env, "SELECT * FROM security_sessions WHERE id = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > ?", launch.parent_session_id || "", launch.user_id, now);
    const technician = await dbFirst(env, "SELECT * FROM technicians WHERE id = ? AND user_id = ? AND status = 'active'", launch.technician_id, launch.user_id);
    if (!parent || !technician) throw new HttpError(401, "The technician login was revoked, expired or disabled.");
    const settings = await securitySettings(env, technician.workspace_id);
    if (!ipAllowed(requestIp(request), settings.ip_allowlist)) throw new HttpError(403, "This network is not allowed by the RelayDesk IP policy.");
    const path = new URL(request.url).pathname;
    const devicePath = `/api/admin/devices/${encodeURIComponent(launch.device_id)}/`;
    const action = path.startsWith(devicePath) ? path.slice(devicePath.length) : "";
    const allowed = (request.method === "GET" && (path === "/api/admin/realtime/ice" || /^(viewer-bootstrap|input-socket|frame|diagnostics|access-policy|realtime\/state|control\/state|files\/transfers)$/.test(action) || /^\/api\/admin\/commands\/[^/]+$/.test(path) || /^\/api\/admin\/transfers\/[^/]+\/download$/.test(path))) ||
      (request.method === "POST" && (path === "/api/native/session/close" || /^(commands|realtime\/(start|subscribe|answer|keepalive|stop|close|switch)|control\/(acquire|keepalive|release)|files\/(upload|request))$/.test(action)));
    if (!allowed) throw new HttpError(403, "Native viewer tokens can only access their device session.");
    const viewOnly = Boolean(launch.view_only) || technician.role === "viewer";
    if (viewOnly && (/^files\//.test(action) || /^\/api\/admin\/transfers\//.test(path))) throw new HttpError(403, "File transfers are not available in a view-only native session.");
    if (viewOnly && /^\/api\/admin\/commands\//.test(path)) throw new HttpError(403, "Command results are not available in a view-only native session.");
    if (viewOnly && request.method !== "GET" && /^(commands|control\/(acquire|keepalive)|files\/)/.test(action)) throw new HttpError(403, "This native session is view only.");
    if (request.headers.get("x-relaydesk-user-active") === "1" && now - Number(launch.last_seen_at || 0) >= 5000) {
      const expiry = now + Math.round(clamp(settings.session_timeout_minutes, 5, 720, 30)) * 60000;
      await dbRun(env, "UPDATE native_launch_sessions SET last_seen_at = ?, session_expires_at = ? WHERE id = ?", now, expiry, launch.id);
      await dbRun(env, "UPDATE security_sessions SET last_seen_at = ?, expires_at = ? WHERE id = ? AND revoked_at IS NULL", now, expiry, parent.id);
    }
    const accessRole = launch.role === "technician" && technician.role === "administrator" ? "technician" : technician.role;
    const role = viewOnly ? "viewer" : accessRole;
    const principal = { id: launch.user_id, technicianId: launch.technician_id, role, name: technician.name, securitySessionId: `native:${launch.id}`, nativeDeviceId: launch.device_id, nativeLaunchId: launch.id, nativeViewOnly: viewOnly, nativeAccessRole: accessRole, totpEnabled:Boolean(technician.totp_enabled), reauthUntil: 0 };
    await ownedDevice(env, principal, launch.device_id);
    return principal;
  }
  const local = await localPasswordSession(request, env);
  if (local) {
    const now=Date.now(), settings=local.securitySettings;
    const expires=request.headers.get("x-relaydesk-user-active")==="1"?now+Math.round(clamp(settings.session_timeout_minutes,5,720,30))*60_000:Number(local.session.expires_at);
    if (now - Number(local.session.last_seen_at || 0) >= 5000) await dbRun(env,"UPDATE security_sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?",now,expires,local.securitySessionId);
    return local;
  }
  const access = await identityAccess(request, env);
  if (access.user?.technician?.password_hash) throw new HttpError(401, "Sign in with your RelayDesk email and password.");
  if (!access.user) throw new HttpError(401, "Administrator sign-in is required.");
  if (!access.allowed) throw new HttpError(403, "This account is not authorized to administer RelayDesk.");
  const settings = await securitySettings(env, access.user.technician.workspace_id); if (!ipAllowed(requestIp(request), settings.ip_allowlist)) { await securityEvent(env, access.user, request, "ip.blocked"); throw new HttpError(403, "This network address is not allowed by the RelayDesk IP policy."); }
  const token = cookieValue(request, "rd_session"); if (!token) throw new HttpError(401, "RelayDesk security session required.");
  const now = Date.now(); const session = await dbFirst(env, "SELECT * FROM security_sessions WHERE token_hash = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > ?", await hashToken(token), access.user.id, now);
  if (!session) throw new HttpError(401, "Your RelayDesk security session expired. Verify your identity again.");
  const activeRequest = request.headers.get("x-relaydesk-user-active") === "1";
  const expiresAt = activeRequest ? now + Math.round(clamp(settings.session_timeout_minutes, 5, 720, 30)) * 60_000 : Number(session.expires_at);
  await dbRun(env, "UPDATE security_sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?", now, expiresAt, session.id);
  await dbRun(env, "UPDATE technicians SET last_activity_at = ? WHERE id = ?", now, access.user.technicianId);
  return { ...access.user, securitySessionId: session.id, reauthUntil: Number(session.reauth_until || 0) };
}

function mfa(env,ctx){return mfaService(env,{HttpError,json,parseBody,cleanText,randomToken,hashToken,requestIp,cookieValue,verifyPassword,passwordAttempt,securitySettings,ipAllowed,securityEvent,passwordPrincipal,base32Encode,totpStep,requireReauth,dummyHash:DUMMY_PASSWORD_HASH,encrypt:value=>encryptSecuritySecret(env,value),decrypt:value=>decryptSecuritySecret(env,value),notify:(kind,email)=>accountMail(env).notify(kind,email,ctx)});}
function accountMail(env){return accountEmailService(env,{HttpError,json,startCheckout:(workspaceId,body,req)=>onlineBilling(env,{HttpError,json,origin:new URL(req.url).origin,license:id=>saas(env).license(id)}).start({workspaceId},body),parseBody,cleanText,randomToken,hashToken,requestIp,validPassword,hashPassword,passwordAttempt,encrypt:value=>encryptSecuritySecret(env,value),decrypt:value=>decryptSecuritySecret(env,value)});}
function teamInvite(env){return teamInvitations(env,{HttpError,json,parseBody,cleanText,randomToken,hashToken,hashPassword,validPassword,passwordAttempt,requireReauth,mail:accountMail(env),saas:saas(env),audit:(user,request,action,detail)=>securityEvent(env,user,request,action,detail)});}
function subscriptionMail(env){return subscriptionReminders(env,{HttpError,json,parseBody,cleanText,randomToken,mail:accountMail(env),audit:(user,request,action,detail)=>securityEvent(env,user,request,action,detail)});}
function enquiries(env){return productEnquiries(env,{HttpError,json,parseBody,randomToken,hashToken,requestIp,encrypt:v=>encryptSecuritySecret(env,v),decrypt:v=>decryptSecuritySecret(env,v),mail:accountMail(env),audit:(u,r,a,d)=>securityEvent(env,u,r,a,d)});}
function customerSetup(env){return companySetup(env,{HttpError,json,parseBody,cleanText,randomToken,hashToken,hashPassword,validPassword,passwordAttempt,requireReauth,mail:accountMail(env),requireAccess:id=>saas(env).requireAccess(id),cleanup:(id,ctx)=>cleanupPasswordViewers(env,id,ctx),audit:(user,request,action,detail)=>securityEvent(env,user,request,action,detail)});}
function saas(env, request = null, user = null) {
  return saasService(env, { HttpError, json, parseBody, cleanText, randomToken, hashToken,mail:accountMail(env),prepareSetup:values=>customerSetup(env).prepare(values),
    readFirst:(sql,...values)=>dbFirst(env,sql,...values),readAll:(sql,...values)=>dbAll(env,sql,...values),
    reconcile: workspaceId => reconcileWorkspaceAccess(env,workspaceId),
    audit: (action, detail) => request && user ? securityEvent(env, user, request, action, detail) : Promise.resolve() });
}
async function platformSupportGrant(request, env, user, ctx) {
  requireRole(user, ["administrator"]);
  if (user.nativeLaunchId || user.supportAccess || user.workspaceId === "global") throw new HttpError(403, "Use your company administrator account.");
  const db = database(env);
  if (request.method === "GET") {
    const grants = await dbAll(env, `SELECT t.email, g.can_control AS canControl, g.can_record AS canRecord,
      g.can_delete_recordings AS canDeleteRecordings, g.expires_at AS expiresAt
      FROM platform_support_grants g JOIN technicians t ON t.id = g.owner_technician_id
      WHERE g.workspace_id = ? AND g.expires_at > ? ORDER BY t.email`, user.workspaceId, Date.now());
    return json({ grants });
  }
  requireReauth(user);
  const body = await parseBody(request, 2048);
  const email = cleanText(body.email, 254).toLowerCase();
  const owner = await dbFirst(env, "SELECT id, user_id FROM technicians WHERE lower(email) = ? AND platform_admin = 1 AND status = 'active'", email);
  if (!owner?.user_id) throw new HttpError(404, "No active platform owner matches that email.");
  const now = Date.now();
  const audit = (action, detail) => db.prepare(`INSERT INTO audit_events
    (id, actor_type, actor_id, action, target_type, target_id, detail_json, created_at, workspace_id)
    VALUES (?, 'admin', ?, ?, 'workspace', ?, ?, ?, ?)`)
    .bind(randomToken("evt", 10), user.id, action, user.workspaceId, JSON.stringify({ ownerTechnicianId: owner.id, ...detail }), now, user.workspaceId);
  const expireViewers = db.prepare(`UPDATE realtime_viewer_leases SET expires_at = 0
    WHERE owner_user_id = ? AND device_id IN (SELECT id FROM devices WHERE workspace_id = ?)`)
    .bind(owner.user_id, user.workspaceId);
  if (request.method === "DELETE") {
    await db.batch([
      db.prepare("DELETE FROM platform_support_grants WHERE workspace_id = ? AND owner_technician_id = ?").bind(user.workspaceId, owner.id),
      expireViewers,
      audit("platform_support.revoked", {}),
    ]);
    await cleanupPasswordViewers(env, owner.user_id, ctx);
    return json({ ok: true });
  }
  const expiresAt = now + 60 * 60_000;
  const canControl = body.canControl === true;
  const canRecord = canControl && body.canRecord === true;
  const canDeleteRecordings = body.canDeleteRecordings === true;
  await db.batch([
    db.prepare(`INSERT INTO platform_support_grants
      (workspace_id, owner_technician_id, granted_by, can_control, can_record, can_delete_recordings, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(workspace_id, owner_technician_id) DO UPDATE SET granted_by=excluded.granted_by,
        can_control=excluded.can_control,can_record=excluded.can_record,
        can_delete_recordings=excluded.can_delete_recordings,expires_at=excluded.expires_at`)
      .bind(user.workspaceId, owner.id, user.technicianId, Number(canControl), Number(canRecord), Number(canDeleteRecordings), expiresAt),
    expireViewers,
    audit("platform_support.granted", { canControl, canRecord, canDeleteRecordings, expiresAt }),
  ]);
  await cleanupPasswordViewers(env, owner.user_id, ctx);
  return json({ ok: true, expiresAt });
}

async function scopedPlatformSupport(request, env, user, workspaceId) {
  requirePlatform(user);
  const url = new URL(request.url);
  const path = url.pathname;
  if (!/^\/api\/admin\/(?:recording-policy|recordings(?:\/[^/]+(?:\/(?:content|state))?)?|realtime\/ice|commands\/[^/]+|devices\/[^/]+\/(?:viewer-bootstrap|frame|access-policy|input-socket|commands|diagnostics|connection-events|realtime\/(?:start|state|subscribe|answer|stop|keepalive|close|switch|signal)|control\/(?:state|acquire|keepalive|release)))$/.test(path)) {
    throw new HttpError(403, "Company support grants apply only to the remote viewer and recordings.");
  }
  if (path.endsWith("/access-policy") && request.method !== "GET" ||
      path.endsWith("/recording-policy") && request.method !== "GET") {
    throw new HttpError(403, "Only the company administrator can change company policy.");
  }
  if (/\/devices\/[^/]+\/commands$/.test(path) && request.method === "POST") {
    const body = await parseBody(request.clone(), 4096);
    if (body.type !== "input") throw new HttpError(403, "Company support commands are limited to keyboard and pointer input.");
  }
  const grant = await dbFirst(env, `SELECT g.*, COALESCE(p.ip_allowlist, '') AS ip_allowlist
    FROM platform_support_grants g LEFT JOIN security_settings p ON p.id = g.workspace_id
    WHERE g.workspace_id = ? AND g.owner_technician_id = ? AND g.expires_at > ?`, workspaceId, user.technicianId, Date.now());
  if (!grant || !ipAllowed(requestIp(request), grant.ip_allowlist)) throw new HttpError(403, "Company support access has expired, been revoked, or is unavailable on this network.");
  if (path === "/api/admin/recordings" && request.method === "GET" && !grant.can_record && !grant.can_delete_recordings) {
    throw new HttpError(403, "This company has not granted access to saved recordings.");
  }
  if ((path === "/api/admin/recordings" && request.method === "POST" ||
       /\/recordings\/[^/]+\/(?:content|state)$/.test(path) && request.method !== "GET") && !grant.can_record) {
    throw new HttpError(403, "This company has not granted recording access.");
  }
  return { ...user, workspaceId, supportAccess: grant, role: grant.can_control ? "technician" : "viewer", platformAdmin: false };
}

async function requireAdmin(request, env) {
  const user = await authenticateAdministrator(request, env);
  const tech = user.technician || await dbFirst(env, "SELECT workspace_id,platform_admin FROM technicians WHERE id = ?", user.technicianId);
  if (!tech?.workspace_id) throw new HttpError(403, "This account has no company workspace.");
  user.workspaceId = tech.workspace_id;
  user.platformAdmin = Boolean(tech.platform_admin) && !user.nativeLaunchId;
  env._workspaceId = user.workspaceId;
  if(!browserHostAllowed(request,user,env))throw new HttpError(403,"Use the appropriate Nexas Remote sign-in portal.");
  if((ownerMfaRequired(request,user)||env.ADMIN_MFA_REQUIRED==='true'&&(user.platformAdmin||user.role==='administrator'))&&!user.totpEnabled){
    const path=new URL(request.url).pathname;
    let release=request.method==='POST'&&(/\/realtime\/(stop|close)$|\/control\/release$/.test(path)||path==='/api/native/session/close');
    if(request.method==='POST'&&/\/devices\/[^/]+\/commands$/.test(path)){const body=await parseBody(request.clone(),4096);release=['privacy-screen','local-input'].includes(body.type)&&body.payload?.enabled===false;}
    if(!release&&!['/account/mfa','/api/admin/security/mfa','/api/admin/security/totp/setup','/api/admin/security/totp/confirm','/api/admin/security/reauth','/api/admin/security/password'].includes(path))throw new HttpError(403,'Administrator MFA is required. Set up your authenticator at /account/mfa.');
  }
  const supportWorkspace = new URL(request.url).searchParams.get("supportCompany");
  if (supportWorkspace) {
    const scoped = await scopedPlatformSupport(request, env, user, supportWorkspace);
    env._workspaceId = scoped.workspaceId;
    return scoped;
  }
  return user;
}
async function reconcileWorkspaceAccess(env, workspaceId) {
  const license = await saas(env).license(workspaceId), active=saas(env).entitled(license), features=planFeatures(license.features_json);
  const devices=await dbAll(env,"SELECT id,name FROM devices WHERE workspace_id=? AND revoked_at IS NULL",workspaceId);
  for(const device of devices) {
    const pending=await dbAll(env,"SELECT id,type,payload_json FROM commands WHERE device_id=? AND status IN ('pending','delivered')",device.id);
    for(const command of pending){const feature=commandFeature(command.type,safeParse(command.payload_json,{}));if(feature && (!active||!features[feature]||(['input','privacy-screen','local-input','clipboard-set','secure-attention'].includes(command.type)&&(!features.remoteControl||!features.remoteView))))await dbRun(env,"UPDATE commands SET status='expired',completed_at=? WHERE id=?",Date.now(),command.id);}
    if(!active || !features.remoteView || !features.nativeViewer)await dbRun(env,"UPDATE native_launch_sessions SET revoked_at=? WHERE device_id=? AND revoked_at IS NULL",Date.now(),device.id);
    if(!active || !features.remoteView){const stream=await ensureRealtimeRow(env,device.id);await deactivateRealtime(env,device.id,stream.generation,null);}
    if(!active || !features.remoteView || !features.remoteControl)await dbRun(env,"DELETE FROM device_control_leases WHERE device_id=?",device.id);
    const types=[];if(!active||!features.remoteView||!features.remoteControl||!features.screenBlank)types.push('privacy-screen');if(!active||!features.remoteView||!features.remoteControl||!features.localInputBlock)types.push('local-input');
    if(types.length)await queueSafetyRelease(env,{deviceId:device.id,deviceName:device.name,actorId:'system',actorType:'system',reason:'subscription_features_changed',types});
  }
}
function requirePlatform(user) {
  if (!user.platformAdmin || user.role !== "administrator" || user.nativeLaunchId) throw new HttpError(403, "This action requires the RelayDesk platform administrator.");
  return user;
}
async function auditWorkspace(env, actorType, actorId, targetType, targetId) {
  const tables = { device: "devices", session: "support_sessions", automation_job: "automation_jobs", install_invite: "install_invites" };
  const table = tables[targetType];
  if (table && targetId) { const row = await dbFirst(env, `SELECT workspace_id FROM ${table} WHERE id = ?`, targetId); if (row) return row.workspace_id; }
  if (actorType === "admin" && actorId) { const tech = await dbFirst(env, "SELECT workspace_id FROM technicians WHERE user_id = ?", actorId); if (tech) return tech.workspace_id; }
  return env._workspaceId || "global";
}

function requireRole(user, roles) { if (!roles.includes(user.role)) throw new HttpError(403, "Your RelayDesk role does not permit this action."); return user; }
function requireReauth(user) {
  if(user.nativeLaunchId||Number(user.reauthUntil||0)<=Date.now())throw new HttpError(428,'Confirm your password and verification code before this sensitive action.');
  return user;
}

async function parseBody(request, maxBytes = MAX_JSON_BYTES) {
  return readBoundedJson(request, maxBytes, HttpError);
}

function cleanText(value, max = 80) {
  return String(value || "").trim().replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, max);
}

function randomToken(prefix, bytes = 24) {
  const data = new Uint8Array(bytes);
  crypto.getRandomValues(data);
  const value = Array.from(data, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${prefix}_${value}`;
}

async function hashToken(value) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(String(value)));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function randomInstallCode() {
  const data = new Uint8Array(8);
  crypto.getRandomValues(data);
  return Array.from(data, (byte) => INSTALL_CODE_ALPHABET[byte & 31]).join("");
}

function base64Utf8(value) {
  const bytes = encoder.encode(String(value));
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function safeParse(value, fallback = {}) {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function clamp(value, min, max, fallback) {
  if (value === null || value === undefined || value === "") return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
}

async function writeAudit(env, { actorType, actorId = null, action, targetType, targetId = null, detail = {} }) {
  await dbRun(
    env,
    "INSERT INTO audit_events (id, actor_type, actor_id, action, target_type, target_id, detail_json, created_at, workspace_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    randomToken("evt", 10),
    actorType,
    actorId,
    action,
    targetType,
    targetId,
    JSON.stringify(detail).slice(0, 8000),
    Date.now(),
    await auditWorkspace(env, actorType, actorId, targetType, targetId),
  );
}

function latestVersionForDevice(row, env) {
  const major = Number(String(row.agent_version || "").split(".")[0]);
  if (Number.isFinite(major) && major >= 2) {
    const release = nativeRelease(env);
    return release.configured && compareVersions(release.version, CURRENT_NATIVE_AGENT_VERSION) > 0 ? release.version : CURRENT_NATIVE_AGENT_VERSION;
  }
  return CURRENT_AGENT_VERSION;
}

function deviceAccessPolicy(device) {
  const source = safeParse(device.access_policy_json, {});
  const mode = value => ["approval", "unattended", "disabled"].includes(value) ? value : "approval";
  return { clipboardMode: mode(source.clipboardMode), fileMode: mode(source.fileMode) };
}

async function accessPolicy(request, env, user, deviceId) {
  const device = await ownedDevice(env, user, deviceId);
  if (request.method === "GET") return json({ policy: deviceAccessPolicy(device) });
  requireRole(user, ["administrator"]);requireReauth(user);
  const body = await parseBody(request);
  if (!["approval", "unattended", "disabled"].includes(body.clipboardMode) || !["approval", "unattended", "disabled"].includes(body.fileMode)) throw new HttpError(400, "Choose valid clipboard and file policies.");
  const policy = { clipboardMode: body.clipboardMode, fileMode: body.fileMode };
  await dbRun(env, "UPDATE devices SET access_policy_json = ? WHERE id = ?", JSON.stringify(policy), deviceId);
  await writeAudit(env, { actorType: "admin", actorId: user.id, action: "device.access_policy.updated", targetType: "device", targetId: deviceId, detail: policy });
  return json({ policy, message: "Policy saved. The agent applies it on its next heartbeat; installation authorization is still required for unattended access." });
}

async function authorizeServiceCommand(request, env, agentId) {
  await authenticateAgent(request, env, agentId);
  const body = await parseBody(request);
  const command = await dbFirst(env, "SELECT * FROM commands WHERE id = ? AND device_id = ? AND status IN ('pending','delivered')", cleanText(body.commandId, 120), agentId);
  if (!command || Date.now() - command.created_at > (command.type === "agent-uninstall" ? 7 * 86400000 : 300000)) throw new HttpError(409, "This service request is expired or no longer pending.");
  const payload = safeParse(command.payload_json, {});
  if (!["system-restart", "system-shutdown", "agent-uninstall", "secure-attention", "rotate-secret"].includes(command.type) && !(command.type === "operation-run" && ["flush-dns", "repair-relaydesk"].includes(payload.operationType))) throw new HttpError(403, "This command cannot run in the privileged service.");
  const actor = await dbFirst(env, "SELECT * FROM technicians WHERE user_id = ?", command.actor_user_id);
  if (!actor || actor.status !== "active") throw new HttpError(403, "The requesting technician is no longer active.");
  const feature=commandFeature(command.type,payload);
  if(feature)await saas(env).requireFeature(actor.workspace_id,feature);
  const principal = { id: actor.user_id, technicianId: actor.id, role: actor.role };
  await ownedDevice(env, principal, agentId, false, "control");
  if (["agent-uninstall", "rotate-secret", "operation-run"].includes(command.type)) requireRole(principal, ["administrator"]);
  if (command.type === "secure-attention") {
    const lease = await currentControlLease(env, agentId);
    if (!lease || lease.technician_id !== actor.id) throw new HttpError(409, "The requesting technician no longer controls this computer.");
  }
  await writeAudit(env, { actorType: "agent", actorId: agentId, action: "service.command.authorized", targetType: "device", targetId: agentId, detail: { commandId: command.id, type: command.type, technicianId: command.actor_user_id } });
  return json({ id: command.id, type: command.type, payload, createdAt: command.created_at });
}

async function serviceStatus(request, env, agentId) {
  await authenticateAgent(request, env, agentId);
  const body = await parseBody(request);
  const status = { updatedAt: Date.now(), state: "online", desktopSession: body.desktopSession === true, privilegedReady: body.privilegedReady === true, version: cleanText(body.version, 40) };
  await dbRun(env, "UPDATE devices SET service_status_json = ? WHERE id = ?", JSON.stringify(status), agentId);
  return json({ ok: true });
}

function deviceReadiness(row) {
  const diagnostics = safeParse(row.diagnostics_json, {}), caps = diagnostics.capabilities || {};
  const service = safeParse(row.service_status_json, {});
  const serviceOnline = !row.revoked_at && Date.now() - Number(service.updatedAt || 0) < 45000;
  const desktopOnline = !row.revoked_at && Date.now() - Number(row.last_seen_at || 0) < AGENT_ONLINE_MS;
  const state = serviceOnline && !service.desktopSession ? "no-user-signed-in" : !desktopOnline ? "desktop-offline" : caps.desktopState || "not-reported";
  return { serviceOnline, desktopOnline, desktopState: state, privilegedReady: serviceOnline && service.privilegedReady && caps.privilegedReady === true, videoState: diagnostics.autoHd?.state || "not-reported", videoDetail: diagnostics.autoHd?.detail || "", serviceVersion: service.version || "" };
}

function summarizeDevice(row, env) {
  const lastSeenAt = row.last_seen_at ? Number(row.last_seen_at) : null;
  const diagnostics = safeParse(row.diagnostics_json, {});
  const latestAgentVersion = latestVersionForDevice(row, env);
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    revoked: Boolean(row.revoked_at),
    revokedAt: row.revoked_at ? Number(row.revoked_at) : null,
    online: !row.revoked_at && Boolean(lastSeenAt && Date.now() - lastSeenAt < AGENT_ONLINE_MS),
    platform: row.platform,
    hostname: row.hostname,
    agentVersion: row.agent_version,
    latestAgentVersion,
    automaticUpdateConfigured: Number(String(row.agent_version || "").split(".")[0]) < 2 || (nativeRelease(env).configured && compareVersions(nativeRelease(env).version, latestAgentVersion) >= 0),
    updateAvailable: versionIsOlder(row.agent_version, latestAgentVersion),
    capabilities: capabilitiesFor(row),
    readiness: deviceReadiness(row),
    accessPolicy: deviceAccessPolicy(row),
    diagnostics: {
      controller: diagnostics.controller || null,
      autoHd: diagnostics.autoHd || null,
      update: diagnostics.update || null,
      generatedAt: diagnostics.generatedAt || null,
    },
    inventory: safeParse(row.inventory_json, {}),
    health: safeParse(row.health_json, {}),
    lastInventoryAt: row.last_inventory_at ? Number(row.last_inventory_at) : null,
    monitors: safeParse(row.monitors_json, []),
    selectedMonitorId: row.selected_monitor_id,
    streamQuality: Number(row.stream_quality || 72),
    streamWidth: Number(row.stream_width || 1280),
    wakeOnLan: { macAddress: row.wol_mac || "", broadcastAddress: row.wol_broadcast || "" },
    lastSeenAt,
    lastFrameAt: row.last_frame_at ? Number(row.last_frame_at) : null,
    createdAt: Number(row.created_at),
  };
}

function agentConfig(origin, agentId, secret) {
  return {
    serverUrl: origin,
    agentId,
    secret,
    pollIntervalMs: 900,
    heartbeatIntervalMs: 10_000,
    capabilities: {
      screenView: true,
      pointerAndKeyboard: true,
      privacyScreenWithLocalApproval: true,
      localInputPauseWithLocalApproval: true,
      unattendedPrivacyControls: true,
      secureFileTransfer: true,
      protectedPowerActions: true,
      systemInventory: true,
      multiMonitorCombined: true,
    },
    safety: {
      showConsole: false,
      privacyScreenMaximumSeconds: 300,
      localInputPauseMaximumSeconds: 30,
      localApprovalRequired: false,
      preauthorizedAtInstallation: true,
    },
  };
}

function buildOneFileInstaller(config, deviceName) {
  const agentBase64 = base64Utf8(agentScript);
  const configBase64 = base64Utf8(`${JSON.stringify(config, null, 2)}\n`);
  const installerBase64 = base64Utf8(installScript);
  const realtimePackageBase64 = base64Utf8(realtimePackage);
  const realtimeMainBase64 = base64Utf8(realtimeMain);
  const realtimePreloadBase64 = base64Utf8(realtimePreload);
  const realtimeRendererBase64 = base64Utf8(realtimeRenderer);
  const deviceNameBase64 = base64Utf8(deviceName);
  return `# RelayDesk unattended support setup
# This installer is consent-based and removable from this Windows account. The installed agent runs in the notification area.
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

trap {
  Write-Host ""
  Write-Host "RelayDesk setup stopped: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host "If the control agent was installed first, it may still be online in compatibility mode."
  Read-Host "Press Enter to close this window" | Out-Null
  exit 1
}

$windowsPrincipal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $windowsPrincipal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Host "RelayDesk needs one Windows administrator approval to install reliable unattended access." -ForegroundColor Yellow
  $elevationArguments = "-NoProfile -ExecutionPolicy Bypass -File " + [char]34 + $PSCommandPath + [char]34
  $elevated = Start-Process -FilePath powershell.exe -Verb RunAs -ArgumentList $elevationArguments -Wait -PassThru
  exit $elevated.ExitCode
}

function Write-EmbeddedFile([string]$Path, [string]$Base64) {
  [IO.File]::WriteAllBytes($Path, [Convert]::FromBase64String($Base64))
}

function Get-CompatibleNode {
  $command = Get-Command node.exe -ErrorAction SilentlyContinue
  if (-not $command) { return $null }
  try {
    $major = [int]((& $command.Source --version).TrimStart("v").Split(".")[0])
    if ($major -ge 20) { return $command }
  } catch {}
  return $null
}

$deviceName = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String("${deviceNameBase64}"))
Write-Host ""
Write-Host "RelayDesk unattended support setup" -ForegroundColor Cyan
Write-Host "Device: $deviceName"
Write-Host "This installs a background support agent with a notification-area icon. It starts when this Windows user signs in."
Write-Host "An authorized RelayDesk administrator can view and control this computer while the agent is running."
Write-Host "This one administrator-approved installation authorizes the bounded privacy shield and local-input pause without repeated prompts."
Write-Host "The privacy shield can be restored locally with Esc; Ctrl+Alt+Delete remains available during an input pause."
Write-Host "The agent can be removed later with the uninstall command shown at the end."
Write-Host ""
$continue = Read-Host "Continue with persistent access installation? [Y/N]"
if ($continue -notmatch "(?i)^y(es)?$") {
  Write-Host "Installation cancelled. Nothing was installed."
  exit 0
}

$node = Get-CompatibleNode
if (-not $node) {
  $winget = Get-Command winget.exe -ErrorAction SilentlyContinue
  if (-not $winget) {
    throw "Node.js 20 or later is required, and WinGet is unavailable. Install Node.js LTS from nodejs.org, then run this setup again."
  }
  $installNode = Read-Host "Node.js 20 or later is missing. Install the official Node.js LTS package with WinGet now? [Y/N]"
  if ($installNode -notmatch "(?i)^y(es)?$") {
    throw "Node.js installation was declined. Nothing was installed."
  }
  & $winget.Source install --id OpenJS.NodeJS.LTS --exact --source winget --accept-package-agreements --accept-source-agreements
  if ($LASTEXITCODE -ne 0) { throw "WinGet could not install Node.js LTS (exit code $LASTEXITCODE)." }
  $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
  $node = Get-CompatibleNode
  if (-not $node) { throw "Node.js was installed but is not available yet. Sign out and back in, then run this setup again." }
}

$tempDirectory = Join-Path ([IO.Path]::GetTempPath()) ("RelayDesk-" + [Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $tempDirectory -Force | Out-Null
try {
  $agentPath = Join-Path $tempDirectory "relaydesk-agent.mjs"
  $configPath = Join-Path $tempDirectory "relaydesk-config.json"
  $installerPath = Join-Path $tempDirectory "install-relaydesk.ps1"
  $realtimeDirectory = Join-Path $tempDirectory "realtime-agent"
  New-Item -ItemType Directory -Path $realtimeDirectory -Force | Out-Null
  Write-EmbeddedFile $agentPath "${agentBase64}"
  Write-EmbeddedFile $configPath "${configBase64}"
  Write-EmbeddedFile $installerPath "${installerBase64}"
  Write-EmbeddedFile (Join-Path $realtimeDirectory "package.json") "${realtimePackageBase64}"
  Write-EmbeddedFile (Join-Path $realtimeDirectory "main.cjs") "${realtimeMainBase64}"
  Write-EmbeddedFile (Join-Path $realtimeDirectory "preload.cjs") "${realtimePreloadBase64}"
  Write-EmbeddedFile (Join-Path $realtimeDirectory "renderer.html") "${realtimeRendererBase64}"
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $installerPath -ConfigPath $configPath -AgentPath $agentPath -RealtimeAgentPath $realtimeDirectory -NoFailurePause
  if ($LASTEXITCODE -ne 0) { throw "RelayDesk installation failed (exit code $LASTEXITCODE)." }
} finally {
  Remove-Item $tempDirectory -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host ""
Write-Host "RelayDesk setup process finished." -ForegroundColor Green
Write-Host "This setup window will close automatically."
Start-Sleep -Seconds 2
exit 0
`;
}

function buildRealtimeRepairInstaller() {
  const agentBase64 = base64Utf8(agentScript);
  const packageBase64 = base64Utf8(realtimePackage);
  const mainBase64 = base64Utf8(realtimeMain);
  const preloadBase64 = base64Utf8(realtimePreload);
  const rendererBase64 = base64Utf8(realtimeRenderer);
  return `# RelayDesk realtime component repair
param([switch]$Silent)
$ErrorActionPreference = "Stop"
$installDirectory = Join-Path $env:LOCALAPPDATA "RelayDesk"
$realtimeDirectory = Join-Path $installDirectory "realtime-agent"
$electronPath = Join-Path $installDirectory "electron\\electron.exe"
$configPath = Join-Path $installDirectory "config.json"
$agentPath = Join-Path $installDirectory "relaydesk-agent.mjs"
$controlLauncherPath = Join-Path $installDirectory "start-control-agent.vbs"
$realtimeLauncherPath = Join-Path $installDirectory "start-video-agent.vbs"
$legacyRealtimeLauncherPath = Join-Path $installDirectory "start-realtime-agent.vbs"
$statusPath = Join-Path $installDirectory "relaydesk-realtime-status.json"
$controlStatusPath = Join-Path $installDirectory "relaydesk-status.json"
$pausePath = Join-Path $installDirectory "relaydesk-paused"
$startupPath = Join-Path ([Environment]::GetFolderPath("Startup")) "RelayDesk Realtime.lnk"
$controlStartupPath = Join-Path ([Environment]::GetFolderPath("Startup")) "RelayDesk Agent.lnk"
$programPath = Join-Path ([Environment]::GetFolderPath("Programs")) "RelayDesk Remote Support.lnk"
$oldControlProgramPath = Join-Path ([Environment]::GetFolderPath("Programs")) "RelayDesk Control Agent.lnk"
$startupTaskName = "RelayDesk Background Agent"
$realtimeTaskName = "RelayDesk Auto HD Agent"
$runKey = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run"
$runValueName = "RelayDesk"
$realtimeRunValueName = "RelayDeskAutoHD"
$setupLogPath = Join-Path $installDirectory "relaydesk-setup.log"
$updateStatePath = Join-Path $installDirectory "relaydesk-update-state.json"
$rollbackDirectory = Join-Path $installDirectory "update-rollback"
$targetVersion = "1.8.1"

trap {
  $failureMessage = $_.Exception.Message
  if (Test-Path $rollbackDirectory) {
    $ErrorActionPreference = "SilentlyContinue"
    Stop-ScheduledTask -TaskName $startupTaskName
    Stop-ScheduledTask -TaskName $realtimeTaskName
    Get-CimInstance Win32_Process | Where-Object { $_.Name -eq "electron.exe" -and $_.CommandLine -like "*RelayDesk*realtime-agent*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
    Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object { $_.CommandLine -like "*RelayDesk*relaydesk-agent.mjs*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
    if (Test-Path (Join-Path $rollbackDirectory "relaydesk-agent.mjs")) { Copy-Item (Join-Path $rollbackDirectory "relaydesk-agent.mjs") $agentPath -Force }
    if (Test-Path (Join-Path $rollbackDirectory "config.json")) { Copy-Item (Join-Path $rollbackDirectory "config.json") $configPath -Force }
    if (Test-Path (Join-Path $rollbackDirectory "realtime-agent")) { Remove-Item $realtimeDirectory -Recurse -Force; Copy-Item (Join-Path $rollbackDirectory "realtime-agent") $realtimeDirectory -Recurse -Force }
    if (Test-Path (Join-Path $rollbackDirectory "start-control-agent.vbs")) { Copy-Item (Join-Path $rollbackDirectory "start-control-agent.vbs") $controlLauncherPath -Force }
    if (Test-Path (Join-Path $rollbackDirectory "start-video-agent.vbs")) { Copy-Item (Join-Path $rollbackDirectory "start-video-agent.vbs") $realtimeLauncherPath -Force }
    Start-ScheduledTask -TaskName $startupTaskName
    Start-ScheduledTask -TaskName $realtimeTaskName
    @{ status = "rolled_back"; version = $targetVersion; error = $failureMessage; updatedAt = (Get-Date).ToUniversalTime().ToString("o") } | ConvertTo-Json | Set-Content $updateStatePath -Encoding UTF8
    Add-Content -Path $setupLogPath -Value ("{0:u} UPDATE ROLLBACK {1}: {2}" -f (Get-Date), $targetVersion, $failureMessage)
    $ErrorActionPreference = "Stop"
  }
  Write-Host ""
  Write-Host "RelayDesk realtime repair failed and the previous version was restored: $failureMessage" -ForegroundColor Red
  if (-not $Silent) { Read-Host "Press Enter to close this window" | Out-Null }
  exit 1
}

$windowsPrincipal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $windowsPrincipal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  $elevationArguments = "-NoProfile -ExecutionPolicy Bypass -File " + [char]34 + $PSCommandPath + [char]34
  if ($Silent) { $elevationArguments += " -Silent" }
  $elevated = Start-Process -FilePath powershell.exe -Verb RunAs -ArgumentList $elevationArguments -Wait -PassThru
  exit $elevated.ExitCode
}

function Write-EmbeddedFile([string]$Path, [string]$Base64) {
  [IO.File]::WriteAllBytes($Path, [Convert]::FromBase64String($Base64))
}

function Write-HiddenLauncher([string]$Path, [string]$Executable, [string]$Arguments, [string]$ProcessFragment) {
  $command = ('"{0}" {1}' -f $Executable, $Arguments).Replace('"', '""')
  $workingDirectory = $installDirectory.Replace('"', '""')
  $pauseFile = (Join-Path $installDirectory "relaydesk-paused").Replace('"', '""')
  $content = @"
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
shell.CurrentDirectory = "$workingDirectory"
Function IsRunning(fragment)
  IsRunning = False
  On Error Resume Next
  Set processes = GetObject("winmgmts:").InstancesOf("Win32_Process")
  For Each item In processes
    If Not IsNull(item.CommandLine) Then
      If InStr(1, LCase(item.CommandLine), LCase(fragment), 1) > 0 Then IsRunning = True: Exit Function
    End If
  Next
  On Error GoTo 0
End Function
Do
  If Not fso.FileExists("$pauseFile") Then
    If Not IsRunning("$ProcessFragment") Then
      shell.Run "$command", 0, False
    End If
  End If
  WScript.Sleep 8000
Loop
"@
  Set-Content -Path $Path -Value $content -Encoding Unicode
}

function Register-RelayDeskStartup([string]$TaskName, [string]$LauncherPath, [string]$RunLevel, [string]$RunValueName) {
  $wscriptPath = Join-Path $env:WINDIR "System32\\wscript.exe"
  $registered = $false
  try {
    $currentUser = [Security.Principal.WindowsIdentity]::GetCurrent().Name
    $action = New-ScheduledTaskAction -Execute $wscriptPath -Argument ($quote + $LauncherPath + $quote) -WorkingDirectory $installDirectory
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $currentUser
    $principal = New-ScheduledTaskPrincipal -UserId $currentUser -LogonType Interactive -RunLevel $RunLevel
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -MultipleInstances IgnoreNew
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description "Start RelayDesk in the signed-in Windows session" -Force | Out-Null
    Start-ScheduledTask -TaskName $TaskName
    $registered = $true
  } catch {
    Add-Content -Path $setupLogPath -Value ("{0:u} STARTUP TASK WARNING {1}: {2}" -f (Get-Date), $TaskName, $_.Exception.Message) -ErrorAction SilentlyContinue
  }
  New-Item -Path $runKey -Force | Out-Null
  if ($registered) {
    Remove-ItemProperty -Path $runKey -Name $RunValueName -Force -ErrorAction SilentlyContinue
  } else {
    Set-ItemProperty -Path $runKey -Name $RunValueName -Value ($quote + $wscriptPath + $quote + " " + $quote + $LauncherPath + $quote)
  }
}

if (-not (Test-Path $electronPath)) { throw "The RelayDesk realtime runtime is not installed. Run the full RelayDesk installer first." }
if (-not (Test-Path $configPath)) { throw "The existing RelayDesk device configuration was not found." }
if (-not (Test-Path $agentPath)) { throw "The existing RelayDesk control agent was not found." }
$node = Get-Command node.exe -ErrorAction SilentlyContinue
if (-not $node) { throw "Node.js is not available. Repair or reinstall Node.js, then run this update again." }

Remove-Item $rollbackDirectory -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Path $rollbackDirectory -Force | Out-Null
Copy-Item $agentPath (Join-Path $rollbackDirectory "relaydesk-agent.mjs") -Force
Copy-Item $configPath (Join-Path $rollbackDirectory "config.json") -Force
Copy-Item $realtimeDirectory (Join-Path $rollbackDirectory "realtime-agent") -Recurse -Force
if (Test-Path $controlLauncherPath) { Copy-Item $controlLauncherPath (Join-Path $rollbackDirectory "start-control-agent.vbs") -Force }
if (Test-Path $realtimeLauncherPath) { Copy-Item $realtimeLauncherPath (Join-Path $rollbackDirectory "start-video-agent.vbs") -Force }
@{ status = "applying"; version = $targetVersion; updatedAt = (Get-Date).ToUniversalTime().ToString("o") } | ConvertTo-Json | Set-Content $updateStatePath -Encoding UTF8

Stop-ScheduledTask -TaskName $startupTaskName -ErrorAction SilentlyContinue
Stop-ScheduledTask -TaskName $realtimeTaskName -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process |
  Where-Object { $_.Name -eq "electron.exe" -and $_.CommandLine -like "*RelayDesk*realtime-agent*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

$deviceConfig = Get-Content $configPath -Raw | ConvertFrom-Json
if (-not $deviceConfig.capabilities) { $deviceConfig | Add-Member -NotePropertyName capabilities -NotePropertyValue ([PSCustomObject]@{}) }
$deviceConfig.capabilities | Add-Member -NotePropertyName unattendedPrivacyControls -NotePropertyValue $true -Force
$deviceConfig.capabilities | Add-Member -NotePropertyName privacyScreenWithLocalApproval -NotePropertyValue $true -Force
$deviceConfig.capabilities | Add-Member -NotePropertyName localInputPauseWithLocalApproval -NotePropertyValue $true -Force
if (-not $deviceConfig.safety) { $deviceConfig | Add-Member -NotePropertyName safety -NotePropertyValue ([PSCustomObject]@{}) }
$deviceConfig.safety | Add-Member -NotePropertyName localApprovalRequired -NotePropertyValue $false -Force
$deviceConfig.safety | Add-Member -NotePropertyName preauthorizedAtInstallation -NotePropertyValue $true -Force
$configJson = $deviceConfig | ConvertTo-Json -Depth 10
[IO.File]::WriteAllText($configPath, $configJson + [Environment]::NewLine, (New-Object Text.UTF8Encoding($false)))
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
  Where-Object { $_.CommandLine -like "*RelayDesk*relaydesk-agent.mjs*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Get-CimInstance Win32_Process |
  Where-Object { $_.Name -eq "wscript.exe" -and ($_.CommandLine -like "*RelayDesk*start-control-agent.vbs*" -or $_.CommandLine -like "*RelayDesk*start-video-agent.vbs*" -or $_.CommandLine -like "*RelayDesk*start-realtime-agent.vbs*") } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

New-Item -ItemType Directory -Path $realtimeDirectory -Force | Out-Null
Write-EmbeddedFile $agentPath "${agentBase64}"
Write-EmbeddedFile (Join-Path $realtimeDirectory "package.json") "${packageBase64}"
Write-EmbeddedFile (Join-Path $realtimeDirectory "main.cjs") "${mainBase64}"
Write-EmbeddedFile (Join-Path $realtimeDirectory "preload.cjs") "${preloadBase64}"
Write-EmbeddedFile (Join-Path $realtimeDirectory "renderer.html") "${rendererBase64}"
Remove-Item $statusPath -Force -ErrorAction SilentlyContinue
Remove-Item $controlStatusPath -Force -ErrorAction SilentlyContinue
Remove-Item $pausePath -Force -ErrorAction SilentlyContinue
Remove-Item $legacyRealtimeLauncherPath -Force -ErrorAction SilentlyContinue

$shell = New-Object -ComObject WScript.Shell
$quote = [char]34
$agentArguments = $quote + $agentPath + $quote + " " + $quote + $configPath + $quote
Write-HiddenLauncher $controlLauncherPath $node.Source $agentArguments "relaydesk-agent.mjs"
$controlShortcut = $shell.CreateShortcut($controlStartupPath)
$controlShortcut.TargetPath = Join-Path $env:WINDIR "System32\\wscript.exe"
$controlShortcut.Arguments = $quote + $controlLauncherPath + $quote
$controlShortcut.WorkingDirectory = $installDirectory
$controlShortcut.Description = "RelayDesk background control agent"
$controlShortcut.WindowStyle = 7
$controlShortcut.Save()
Remove-Item $oldControlProgramPath -Force -ErrorAction SilentlyContinue
Start-Process -FilePath $controlShortcut.TargetPath -ArgumentList $controlShortcut.Arguments -WorkingDirectory $installDirectory

Write-Host "Waiting for the RelayDesk background control agent..."
$controlDeadline = (Get-Date).AddSeconds(20)
$controlReady = $false
do {
  Start-Sleep -Milliseconds 500
  if (Test-Path $controlStatusPath) {
    try {
      $controlStatus = Get-Content $controlStatusPath -Raw | ConvertFrom-Json
      if ($controlStatus.state -eq "connected") { $controlReady = $true; break }
      if ($controlStatus.state -eq "error") { throw $controlStatus.detail }
    } catch {
      if ($_.Exception.Message -notlike "*Unexpected character*") { throw }
    }
  }
} while ((Get-Date) -lt $controlDeadline)
if (-not $controlReady) { throw "The RelayDesk background control agent did not reconnect." }

$shortcut = $shell.CreateShortcut($startupPath)
$shortcut.TargetPath = $electronPath
$shortcut.Arguments = $quote + $realtimeDirectory + $quote + " " + $quote + $configPath + $quote + " --background"
$shortcut.WorkingDirectory = $installDirectory
$shortcut.Description = "RelayDesk low-latency screen streaming agent"
$shortcut.WindowStyle = 7
$shortcut.Save()
$programShortcut = $shell.CreateShortcut($programPath)
$programShortcut.TargetPath = $electronPath
$programShortcut.Arguments = $quote + $realtimeDirectory + $quote + " " + $quote + $configPath + $quote + " --show-status"
$programShortcut.WorkingDirectory = $installDirectory
$programShortcut.Description = "Open RelayDesk remote support status"
$programShortcut.WindowStyle = 1
$programShortcut.Save()

$startupArguments = $quote + $realtimeDirectory + $quote + " " + $quote + $configPath + $quote + " --background"
Write-HiddenLauncher $controlLauncherPath $node.Source $agentArguments "relaydesk-agent.mjs"
Write-HiddenLauncher $realtimeLauncherPath $electronPath $startupArguments "realtime-agent"
Remove-Item $controlStartupPath -Force -ErrorAction SilentlyContinue
Remove-Item $startupPath -Force -ErrorAction SilentlyContinue
Register-RelayDeskStartup $startupTaskName $controlLauncherPath "Highest" $runValueName
Register-RelayDeskStartup $realtimeTaskName $realtimeLauncherPath "Limited" $realtimeRunValueName

Write-Host "Waiting for the repaired RelayDesk realtime component..."
$deadline = (Get-Date).AddSeconds(25)
$ready = $false
$detail = $null
do {
  Start-Sleep -Milliseconds 500
  if (Test-Path $statusPath) {
    try {
      $status = Get-Content $statusPath -Raw | ConvertFrom-Json
      $detail = $status.detail
      if ($status.state -in @("ready", "waiting", "connecting", "streaming")) { $ready = $true; break }
      if ($status.state -eq "error") { throw $status.detail }
    } catch {
      if ($_.Exception.Message -notlike "*Unexpected character*") { $detail = $_.Exception.Message }
    }
  }
} while ((Get-Date) -lt $deadline)

if (-not $ready) {
  if ([string]::IsNullOrWhiteSpace($detail)) { $detail = "The realtime component did not become ready." }
  throw $detail
}

Write-Host "RelayDesk realtime component repaired and ready." -ForegroundColor Green
Write-Host "RelayDesk will stay in the background. Use its tray icon to pause, open status, or exit."
Write-Host "This setup window will close automatically."
@{ status = "installed"; version = $targetVersion; updatedAt = (Get-Date).ToUniversalTime().ToString("o") } | ConvertTo-Json | Set-Content $updateStatePath -Encoding UTF8
Remove-Item $rollbackDirectory -Recurse -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds $(if ($Silent) { 1 } else { 2 })
exit 0
`;
}

async function createInstallInvite(request, env, user) {
  await saas(env).requireFeature(user.workspaceId,"enrollment");
  await saas(env).requireAccess(user.workspaceId);
  const body = await parseBody(request);
  const deviceName = cleanText(body.name || "Customer PC", 80) || "Customer PC";
  let code;
  let codeHash;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    code = randomInstallCode();
    codeHash = await hashToken(code);
    const existing = await dbFirst(env, "SELECT id FROM install_invites WHERE code_hash = ?", codeHash);
    if (!existing) break;
    code = null;
    codeHash = null;
  }
  if (!code || !codeHash) throw new HttpError(503, "Unable to create an installation code. Please try again.");
  const inviteId = randomToken("install", 10);
  const createdAt = Date.now();
  const expiresAt = createdAt + INSTALL_INVITE_TTL_MS;
  await dbRun(
    env,
    "INSERT INTO install_invites (id, owner_user_id, code_hash, device_name, status, consent_json, created_at, expires_at, workspace_id) VALUES (?, ?, ?, ?, 'open', '{}', ?, ?, ?)",
    inviteId,
    user.id,
    codeHash,
    deviceName,
    createdAt,
    expiresAt,
    user.workspaceId,
  );
  await writeAudit(env, {
    actorType: "admin",
    actorId: user.id,
    action: "install_invite.created",
    targetType: "install_invite",
    targetId: inviteId,
    detail: { deviceName, expiresAt },
  });
  const origin = isAdminHost(request)?"https://"+appHost:new URL(request.url).origin;
  return json({ code, expiresAt, deviceName, customerUrl: `${origin}/install?code=${code}` }, { status: 201 });
}

async function provisionInstallInvite(request, env, enrollment) {
  checkJoinRate(request);
  const body = await parseBody(request);
  const code = String(body.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  if (code.length !== 8) throw new HttpError(400, "Enter the complete eight-character installation code.");
  if (body.consent?.persistentAccess !== true) throw new HttpError(400, "Persistent-access consent is required before downloading the installer.");
  const now = Date.now();
  const invite = await dbFirst(env, "SELECT * FROM install_invites WHERE code_hash = ? AND status = 'open' AND expires_at > ?", await hashToken(code), now);
  if (!invite) throw new HttpError(404, "This installation code is invalid, expired, or already used.");
  await saas(env).requireFeature(invite.workspace_id,"enrollment");
  const claim = await dbRun(env, "UPDATE install_invites SET status = 'redeeming' WHERE id = ? AND status = 'open' AND expires_at > ?", invite.id, now);
  if (!claim.success || Number(claim.meta?.changes || 0) !== 1) throw new HttpError(409, "This installation code was already used. Ask the administrator for a new code.");

  const agentId = randomToken("agent", 10);
  const secret = randomToken("secret", 24);
  const consent = {
    persistentAccess: true,
    visibleAgent: true,
    unattendedPrivacyControls: true,
    oneTimeAdministratorApproval: true,
    localRecoveryControls: true,
    grantedAt: now,
  };
  try {
    await dbRun(
      env,
      "INSERT INTO devices (id, owner_user_id, name, secret_hash, status, monitors_json, stream_quality, stream_width, created_at, workspace_id) VALUES (?, ?, ?, ?, 'offline', '[]', 72, 1280, ?, ?)",
      agentId,
      invite.owner_user_id,
      invite.device_name,
      await hashToken(secret),
      now,
      invite.workspace_id,
    );
    const redeemed = await dbRun(
      env,
      "UPDATE install_invites SET status = 'redeemed', consent_json = ?, redeemed_at = ?, redeemed_device_id = ? WHERE id = ? AND status = 'redeeming'",
      JSON.stringify(consent),
      now,
      agentId,
      invite.id,
    );
    if (!redeemed.success || Number(redeemed.meta?.changes || 0) !== 1) throw new Error("Installation invitation could not be finalized.");
  } catch (error) {
    await dbRun(env, "DELETE FROM devices WHERE id = ? AND last_seen_at IS NULL", agentId).catch(() => {});
    await dbRun(env, "UPDATE install_invites SET status = 'open' WHERE id = ? AND status = 'redeeming' AND expires_at > ?", invite.id, Date.now()).catch(() => {});
    throw error;
  }

  await Promise.all([
    writeAudit(env, {
      actorType: "customer",
      actorId: invite.id,
      action: "install_invite.consent_granted",
      targetType: "device",
      targetId: agentId,
      detail: { deviceName: invite.device_name, persistentAccess: true, unattendedPrivacyControls: true, grantedAt: now },
    }),
    writeAudit(env, {
      actorType: "customer",
      actorId: invite.id,
      action: "device.enrolled",
      targetType: "device",
      targetId: agentId,
      detail: { name: invite.device_name, enrollment },
    }),
  ]);
  const origin = new URL(request.url).origin;
  return { config: agentConfig(origin, agentId, secret), deviceName: invite.device_name, agentId };
}

async function redeemInstallInvite(request, env) {
  const enrollment = await provisionInstallInvite(request, env, "one_file_installer");
  const script = buildOneFileInstaller(enrollment.config, enrollment.deviceName);
  return download(script, "RelayDesk-Setup.ps1", "text/plain; charset=utf-8");
}

async function nativeInstallerRequest(request, env, ctx) {
  checkJoinRate(request);
  const url = new URL(request.url);
  const body = request.method === "POST" ? await parseBody(request) : { code: url.searchParams.get("code") };
  const code = String(body.code || "").toUpperCase();
  if (!/^[A-Z0-9]{8}$/.test(code)) throw new HttpError(400, "Enter the complete eight-character installation code.");
  const release = await activeInstaller(env);
  if (!release) throw new HttpError(503, "The administrator has not uploaded the Windows installer yet. Your code has not been used.");
  const invite = await dbFirst(env, "SELECT id,workspace_id,device_name,expires_at FROM install_invites WHERE code_hash = ? AND status = 'open' AND expires_at > ?", await hashToken(code), Date.now());
  if (!invite) throw new HttpError(404, "This installation code is invalid, expired, or already used.");
  await saas(env).requireFeature(invite.workspace_id,"enrollment");
  const full = url.searchParams.get("full") === "1";
  const msi = full ? null : await activeInstaller(env,"msi");
  const chosen = full ? release : msi&&msi.fullSha256===release.sha256?msi:release;
  if (request.method === "POST") return json({ companyName:(await saas(env).license(invite.workspace_id)).workspace_name,deviceName:invite.device_name,expiresAt:invite.expires_at,version: release.version, signingProfile: release.signingProfile, productionEligible: releaseQualification(release).productionEligible, size: chosen.size, bootstrap: false, format:chosen.kind==='msi'?'msi':'exe', downloadUrl: "/api/install/native/download?code=" + code + (full ? "&full=1" : "") });
  // The offline MSI and EXE bypass bootstrap. Keep transfer telemetry separate
  // from token-authenticated setup reports. Never buffer or stall the stream.
  return installerDownload(env, chosen, code, request, (transfer, partial) => {
    const record = stage => bucket(env).put("install-transfer/" + invite.id, JSON.stringify({stage, updatedAt: Date.now()})).catch(() => {});
    const started = record("downloading");
    const done = transfer.then(() => partial ? null : "sent", () => "interrupted")
      .then(async stage => { await started; if (stage) await record(stage); }).catch(() => {});
    ctx?.waitUntil?.(done);
  });
}

async function bootstrapManifest(request, env) {
  checkJoinRate(request);
  const body = await parseBody(request), code = String(body.code || "").toUpperCase();
  if (!/^[A-Z0-9]{8}$/.test(code)) throw new HttpError(400, "Enter a valid installation code.");
  const codeHash = await hashToken(code);
  const invite = await dbFirst(env, "SELECT id,workspace_id,device_name,expires_at FROM install_invites WHERE code_hash = ? AND status = 'open' AND expires_at > ?", codeHash, Date.now());
  if (!invite) throw new HttpError(404, "Installation code expired or already used. Request a fresh code.");
  await saas(env).requireFeature(invite.workspace_id,"enrollment");
  const release = await activeInstaller(env);
  if (!release) throw new HttpError(503, "Installer is not published.");
  const token = randomToken("progress", 32);
  await bucket(env).put("install-progress/" + codeHash, JSON.stringify({ tokenHash: await hashToken(token), expiresAt: Date.now() + 3600000, stage: "downloading", updatedAt: Date.now() }));
  return json({ deviceName:invite.device_name,companyName:(await saas(env).license(invite.workspace_id)).workspace_name,expiresAt:invite.expires_at,sha256: release.sha256, size: release.size, progressToken: token, downloadUrl: "/api/install/native/download?full=1&code=" + code });
}
async function installationProgress(request, env, user = null) {
  const body = request.method === "GET" ? { code: new URL(request.url).searchParams.get("code") } : await parseBody(request);
  const code = String(body.code || "").toUpperCase();
  if (!/^[A-Z0-9]{8}$/.test(code)) throw new HttpError(400, "Invalid installation code.");
  const codeHash = await hashToken(code), key = "install-progress/" + codeHash;
  if (request.method === "GET") {
    requireRole(user, ["administrator"]);
    const invite = await dbFirst(env, "SELECT i.id, i.status, i.expires_at, i.redeemed_at, d.last_seen_at, d.service_status_json, d.diagnostics_json, d.revoked_at FROM install_invites i LEFT JOIN devices d ON d.id = i.redeemed_device_id AND d.workspace_id = i.workspace_id WHERE i.code_hash = ? AND i.workspace_id = ?", codeHash, user.workspaceId);
    if (!invite) throw new HttpError(404, "Enrollment not found.");
    const status = (stage, message = "", updatedAt = null) => json({stage, message, updatedAt}, {headers: {"cache-control":"no-store"}});
    if (invite.revoked_at) return status("revoked");
    if (invite.last_seen_at) {
      const ready = deviceReadiness(invite);
      const service = !ready.serviceOnline ? "waiting" : ready.privilegedReady && ready.desktopOnline ? "ready" : "unconfirmed";
      return json({stage: ready.desktopOnline ? "online" : "installed", service, message: "", updatedAt: invite.last_seen_at}, {headers: {"cache-control":"no-store"}});
    }
    if (invite.status === "open" && invite.expires_at <= Date.now()) return status("expired");
    const read = async name => {
      try {
        const object = await bucket(env).get(name);
        return object ? JSON.parse(await new Response(object.body).text()) : null;
      } catch { return null; }
    };
    const [setup, transfer] = await Promise.all([read(key), read("install-transfer/" + invite.id)]);
    if (setup && !["downloading","verifying","enrolling"].includes(setup.stage)) return status(setup.stage, setup.message, setup.updatedAt);
    if (invite.status === "redeemed" || invite.status === "redeeming") return status("enrolling", "", invite.redeemed_at);
    const latest = !setup || transfer?.updatedAt > setup.updatedAt ? transfer : setup;
    return status(latest?.stage || "waiting", latest?.message, latest?.updatedAt);
  }
  const object = await bucket(env).get(key);
  const progress = object ? JSON.parse(await new Response(object.body).text()) : null;
  if (!progress || progress.expiresAt < Date.now() || await hashToken(String(body.token || "")) !== progress.tokenHash) throw new HttpError(403, "Progress token expired or invalid.");
  const stages = ["downloading", "verifying", "enrolling", "installing", "installed", "failed"];
  if (!stages.includes(body.stage)) throw new HttpError(400, "Invalid installation stage.");
  await bucket(env).put(key, JSON.stringify({ ...progress, stage: body.stage, message: cleanText(body.message, 300), updatedAt: Date.now() }));
  return json({ ok: true });
}

async function redeemNativeInstallInvite(request, env) {
  const enrollment = await provisionInstallInvite(request, env, "native_one_file_installer");
  return json({ agentId: enrollment.agentId, deviceName: enrollment.deviceName, config: enrollment.config });
}

function parseVersion(value) {
  const match = String(value || "").trim().match(/^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/);
  return match ? match.slice(1).map(Number) : null;
}

function compareVersions(left, right) {
  const a = parseVersion(left);
  const b = parseVersion(right);
  if (!a || !b) return 0;
  for (let index = 0; index < 3; index += 1) if (a[index] !== b[index]) return a[index] - b[index];
  return 0;
}

function nativeRelease(env) {
  const version = cleanText(env?.NATIVE_AGENT_VERSION, 40);
  const downloadUrl = String(env?.NATIVE_AGENT_DOWNLOAD_URL || "").trim();
  const sha256 = String(env?.NATIVE_AGENT_SHA256 || "").replace(/\s/g, "").toLowerCase();
  const publisherThumbprint = String(env?.NATIVE_AGENT_PUBLISHER_THUMBPRINT || "").replace(/\s/g, "").toUpperCase();
  let secureUrl = false;
  try { secureUrl = new URL(downloadUrl).protocol === "https:"; } catch { secureUrl = false; }
  const configured = Boolean(parseVersion(version) && secureUrl && /^[a-f0-9]{64}$/.test(sha256) && /^[A-F0-9]{40,128}$/.test(publisherThumbprint));
  return { configured, version, downloadUrl, sha256, publisherThumbprint };
}

async function publishedNativeRelease(env, version = null) {
  const key = version ? `native-installers/releases/${version}.json` : "native-installers/active.json";
  const object = await bucket(env).get(key);
  if (!object) return null;
  const release = JSON.parse(await new Response(object.body).text());
  if (!parseVersion(release.version) || !/^[a-f0-9]{64}$/i.test(release.sha256 || "") || !/^[a-f0-9]{40,128}$/i.test(release.publisherThumbprint || "") || !Array.isArray(release.keys)) return null;
  return release;
}

async function signUpdateDownload(env, agentId, version, expires) {
  const secret = base64UrlToBytes(env?.RELAYDESK_SECURITY_KEY || "");
  if (secret.byteLength !== 32) throw new HttpError(503, "RelayDesk security signing is not configured.");
  const key = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = await crypto.subtle.sign("HMAC", key, encoder.encode(`${agentId}\n${version}\n${expires}`));
  return bytesToBase64Url(new Uint8Array(bytes));
}

async function updateDownloadUrl(request, env, agentId, release) {
  const expires = Date.now() + 15 * 60_000;
  const signature = await signUpdateDownload(env, agentId, release.version, expires);
  return `${new URL(request.url).origin}/api/agent/native-update/download?agentId=${encodeURIComponent(agentId)}&version=${encodeURIComponent(release.version)}&expires=${expires}&signature=${encodeURIComponent(signature)}`;
}

async function updatePolicy(env) {
  return await dbFirst(env, "SELECT * FROM agent_update_policy WHERE id = 'global'") || { enabled: 0, rollout_percent: 0, auto_pause_failures: 3 };
}

async function pauseRolloutAfterFailures(env, targetVersion) {
  if (!targetVersion) return;
  const policy = await updatePolicy(env);
  const failures = await dbFirst(env, "SELECT COUNT(*) AS count FROM agent_update_attempts WHERE target_version = ? AND status IN ('failed','rolled_back')", targetVersion);
  if (Number(failures?.count || 0) >= Number(policy.auto_pause_failures || 3))
    await dbRun(env, "UPDATE agent_update_policy SET enabled = 0, updated_at = ? WHERE id = 'global'", Date.now());
}

async function rolloutEligible(env, device, release, policy) {
  if (!policy.enabled) return false;
  const assignment = await dbFirst(env, "SELECT ring FROM agent_update_assignments WHERE device_id = ?", device.id);
  if (assignment?.ring === "hold") return false;
  if (assignment?.ring === "canary") return true;
  if (!releaseQualification(release).productionEligible) return false;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(`${release.version}:${device.id}`)));
  const bucketNumber = ((digest[0] << 8) | digest[1]) % 100;
  return bucketNumber < Math.max(0, Math.min(100, Number(policy.rollout_percent)));
}

async function registerNativeRelease(env, release) {
  const now = Number(release.publishedAt || Date.now());
  await database(env).batch([
    database(env).prepare("UPDATE agent_update_releases SET active = 0").bind(),
    database(env).prepare("INSERT INTO agent_update_releases (version, sha256, publisher_thumbprint, size_bytes, published_at, active) VALUES (?, ?, ?, ?, ?, 1) ON CONFLICT(version) DO UPDATE SET sha256 = excluded.sha256, publisher_thumbprint = excluded.publisher_thumbprint, size_bytes = excluded.size_bytes, published_at = excluded.published_at, active = 1").bind(release.version, release.sha256, release.publisherThumbprint, Number(release.size), now),
  ]);
}

async function agentNativeUpdate(request, env, agentId, url) {
  const device = await authenticateAgent(request, env, agentId);
  const currentVersion = cleanText(url.searchParams.get("currentVersion"), 40);
  const release = await publishedNativeRelease(env);
  const policy = await updatePolicy(env);
  const eligible = release && await rolloutEligible(env, device, release, policy);
  let available = Boolean(release && eligible && parseVersion(currentVersion) && compareVersions(release.version, currentVersion) > 0);
  let attempt = null;
  // Downloads resolve versioned archives, even when the offer came from active.json.
  const [rollback, target] = available ? await Promise.all([
    publishedNativeRelease(env,currentVersion), publishedNativeRelease(env,release.version)
  ]) : [null,null];
  if (available) {
    const mode = installerPublicationMode(env);
    const production = mode === 'production' || productionDomain(url.hostname);
    const complete = item => item && Number.isSafeInteger(item.size) && item.size > 0 &&
      item.keys.length > 0 && item.keys.every(key => typeof key === 'string' && key.startsWith('native-installers/'));
    available = mode !== 'invalid' && Boolean(complete(rollback) && complete(target)) &&
      rollback.version === currentVersion && target.version === release.version &&
      rollback.publisherThumbprint.toUpperCase() === target.publisherThumbprint.toUpperCase() &&
      target.sha256 === release.sha256 && target.publisherThumbprint === release.publisherThumbprint &&
      target.size === release.size && JSON.stringify(target.keys) === JSON.stringify(release.keys) &&
      (!production || (mode === 'production' && [target, release, rollback].every(item => releaseQualification(item).productionEligible)));
  }
  if (available) {
    const attemptId = randomToken("upd", 10);
    await dbRun(env, "INSERT INTO agent_update_attempts (id, device_id, from_version, target_version, status, offered_at) VALUES (?, ?, ?, ?, 'offered', ?) ON CONFLICT(device_id,target_version) DO NOTHING", attemptId, agentId, currentVersion, release.version, Date.now());
    attempt = await dbFirst(env, "SELECT id, status FROM agent_update_attempts WHERE device_id = ? AND target_version = ?", agentId, release.version);
    if (["failed", "rolled_back", "completed"].includes(attempt?.status)) available = false;
  }
  return json({
    available,
    currentVersion,
    version: available ? release.version : null,
    downloadUrl: available ? await updateDownloadUrl(request, env, agentId, release) : null,
    sha256: available ? release.sha256 : null,
    publisherThumbprint: available ? release.publisherThumbprint : null,
    publishedAt: available ? release.publishedAt : null,
    automatic: available,
    attemptId: available ? attempt?.id || null : null,
    rollbackVersion: available ? rollback?.version || null : null,
    rollbackDownloadUrl: available && rollback ? await updateDownloadUrl(request, env, agentId, rollback) : null,
    rollbackSha256: available ? rollback?.sha256 || null : null,
    rollbackPublisherThumbprint: available ? rollback?.publisherThumbprint || null : null,
  });
}

async function nativeUpdateDownload(request, env, url) {
  const agentId = cleanText(url.searchParams.get("agentId"), 80);
  const version = cleanText(url.searchParams.get("version"), 40);
  const expires = Number(url.searchParams.get("expires"));
  const signature = String(url.searchParams.get("signature") || "");
  if (!agentId || !parseVersion(version) || !Number.isSafeInteger(expires) || expires < Date.now() || expires > Date.now() + 20 * 60_000) throw new HttpError(403, "Update link expired.");
  const expected = await signUpdateDownload(env, agentId, version, expires);
  let valid = false;
  try {
    const suppliedBytes = base64UrlToBytes(signature), expectedBytes = base64UrlToBytes(expected);
    if (suppliedBytes.length === expectedBytes.length) {
      let difference = 0;
      for (let index = 0; index < suppliedBytes.length; index += 1) difference |= suppliedBytes[index] ^ expectedBytes[index];
      valid = difference === 0;
    }
  } catch { valid = false; }
  if (!valid) throw new HttpError(403, "Update link signature is invalid.");
  const device = await dbFirst(env, "SELECT id FROM devices WHERE id = ? AND revoked_at IS NULL", agentId);
  if (!device) throw new HttpError(403, "Device is no longer active.");
  const release = await publishedNativeRelease(env, version);
  if (!release) throw new HttpError(404, "This signed update is no longer available.");
  return installerDownload(env, release, `Update-${version}`, request);
}

async function agentUpdateState(request, env, agentId) {
  await authenticateAgent(request, env, agentId);
  const body = await parseBody(request);
  const attemptId = cleanText(body.attemptId, 80), status = cleanText(body.status, 40);
  if (!["downloading", "installing", "failed"].includes(status)) throw new HttpError(400, "Invalid update status.");
  const result = await dbRun(env, "UPDATE agent_update_attempts SET status = ?, message = ?, started_at = COALESCE(started_at, ?), completed_at = CASE WHEN ? = 'failed' THEN ? ELSE completed_at END WHERE id = ? AND device_id = ?", status, cleanText(body.message, 500), Date.now(), status, Date.now(), attemptId, agentId);
  if (!Number(result.meta?.changes || 0)) throw new HttpError(404, "Update attempt was not found.");
  if (status === "failed") {
    const attempt = await dbFirst(env, "SELECT target_version FROM agent_update_attempts WHERE id = ?", attemptId);
    await pauseRolloutAfterFailures(env, attempt?.target_version);
  }
  return json({ ok: true });
}

async function createEnrollment(request, env, user) {
  await saas(env).requireFeature(user.workspaceId,"enrollment");
  await saas(env).requireAccess(user.workspaceId);
  const body = await parseBody(request);
  const name = cleanText(body.name || "Windows device", 80);
  const agentId = randomToken("agent", 10);
  const secret = randomToken("secret", 24);
  const secretHash = await hashToken(secret);
  const createdAt = Date.now();
  await dbRun(
    env,
    "INSERT INTO devices (id, owner_user_id, name, secret_hash, status, monitors_json, stream_quality, stream_width, created_at, workspace_id) VALUES (?, ?, ?, ?, 'offline', '[]', 72, 1280, ?, ?)",
    agentId,
    user.id,
    name,
    secretHash,
    createdAt,
    user.workspaceId,
  );
  await writeAudit(env, {
    actorType: "admin",
    actorId: user.id,
    action: "device.enrolled",
    targetType: "device",
    targetId: agentId,
    detail: { name },
  });
  const origin = new URL(request.url).origin;
  const config = agentConfig(isAdminHost(request)?"https://"+appHost:origin, agentId, secret);
  return json({ agentId, name, config, downloads: { agent: `${origin}/downloads/relaydesk-agent.mjs`, installer: `${origin}/downloads/install-relaydesk.ps1` } }, { status: 201 });
}

async function viewerBootstrap(env, user, deviceId) {
  const device = await ownedDevice(env, user, deviceId);
  const realtime = await ensureRealtimeRow(env, deviceId);
  const features=planFeatures((await saas(env).license(user.workspaceId)).features_json);
  let canControl=false;if(user.role!=="viewer"){try{await ownedDevice(env,user,deviceId,false,"control");canControl=true;}catch(error){if(error.status!==403)throw error;}}
  return json({ device: {...summarizeDevice(device, env),permissions:{canControl}}, current: { role: user.role, userId: user.id, name: user.name || "Technician", features: { ...features, ...(user.supportAccess ? {
    recording: Boolean(user.supportAccess.can_record) && features.recording,
    clipboard: false, privacyScreen: false, localInput: false, fileTransfer: false, nativeViewer: false, operations: false,
  } : {}) } }, readiness: { configured: realtimeConfig(env).configured, agentOnline: Date.now() - Number(realtime.agent_seen_at) < AGENT_ONLINE_MS, localPaused: Boolean(realtime.local_paused), nativeFallbackAvailable: Number(String(device.agent_version || "").split(".")[0]) >= 2 } });
}

async function adminOverview(env, user, searchParams) {
  const subscription = await saas(env).license(user.workspaceId);
  const deviceQuery = user.role === "administrator"
    ? dbAll(env, "SELECT * FROM devices WHERE workspace_id = ? AND revoked_at IS NULL ORDER BY name COLLATE NOCASE", user.workspaceId)
    : dbAll(env, "SELECT DISTINCT d.* FROM devices d LEFT JOIN device_permissions dp ON dp.device_id = d.id AND dp.technician_id = ? LEFT JOIN device_group_members gm ON gm.device_id = d.id LEFT JOIN group_permissions gp ON gp.group_id = gm.group_id AND gp.technician_id = ? WHERE d.workspace_id = ? AND d.revoked_at IS NULL AND (dp.can_view = 1 OR gp.can_view = 1) ORDER BY d.name COLLATE NOCASE", user.technicianId, user.technicianId, user.workspaceId);
  const disabledQuery = user.role === "administrator"
    ? dbAll(env, "SELECT * FROM devices WHERE workspace_id = ? AND revoked_at IS NOT NULL ORDER BY revoked_at DESC LIMIT 100", user.workspaceId)
    : Promise.resolve([]);
  const [deviceRows, disabledRows, openSessions, actionsToday, realtimeRows, updateRelease, policy, assignments, controlRows] = await Promise.all([
    deviceQuery,
    disabledQuery,
    dbFirst(env, "SELECT COUNT(*) AS count FROM support_sessions WHERE admin_user_id = ? AND status != 'ended' AND expires_at > ?", user.id, Date.now()),
    dbFirst(env, "SELECT COUNT(*) AS count FROM audit_events WHERE actor_type = 'admin' AND actor_id = ? AND created_at >= ?", user.id, new Date().setHours(0, 0, 0, 0)),
    dbAll(env, "SELECT r.device_id, r.agent_seen_at, r.publisher_connected_at, r.last_error FROM realtime_streams r JOIN devices d ON d.id=r.device_id WHERE d.workspace_id=?", user.workspaceId),
    publishedNativeRelease(env).catch(() => null),
    updatePolicy(env).catch(() => ({ enabled: 0 })),
    dbAll(env, "SELECT a.device_id, a.ring FROM agent_update_assignments a JOIN devices d ON d.id=a.device_id WHERE d.workspace_id=?", user.workspaceId).catch(() => []),
    user.role === "technician" ? dbAll(env,"SELECT dp.device_id FROM device_permissions dp JOIN devices d ON d.id=dp.device_id WHERE dp.technician_id=? AND dp.can_control=1 AND d.workspace_id=? UNION SELECT gm.device_id FROM group_permissions gp JOIN device_group_members gm ON gm.group_id=gp.group_id JOIN devices d ON d.id=gm.device_id WHERE gp.technician_id=? AND gp.can_control=1 AND d.workspace_id=?",user.technicianId,user.workspaceId,user.technicianId,user.workspaceId) : Promise.resolve([]),
  ]);
  const now = Date.now();
  const controlIds = new Set(controlRows.map(row=>row.device_id));
  const visibleIds = new Set(deviceRows.map((row) => row.id));
  const groups = new Map();
  const updateRings = new Map(assignments.map(row => [row.device_id, row.ring]));
  const ids = [...visibleIds];
  for (let start = 0; start < ids.length; start += 80) {
    const part = ids.slice(start, start + 80);
    const groupRows = await dbAll(env, `SELECT gm.device_id, g.id, g.name FROM device_group_members gm JOIN device_groups g ON g.id = gm.group_id WHERE gm.device_id IN (${part.map(() => "?").join(",")}) ORDER BY g.name COLLATE NOCASE`, ...part);
    for (const row of groupRows) { if (!groups.has(row.device_id)) groups.set(row.device_id, []); groups.get(row.device_id).push({ id: row.id, name: row.name }); }
  }
  const visibleRealtime = realtimeRows.filter((row) => visibleIds.has(row.device_id));
  const onlineControllers = deviceRows.filter((row) => row.last_seen_at && now - Number(row.last_seen_at) < AGENT_ONLINE_MS).length;
  const onlineMediaAgents = visibleRealtime.filter((row) => row.agent_seen_at && now - Number(row.agent_seen_at) < AGENT_ONLINE_MS).length;
  const readyPublishers = visibleRealtime.filter((row) => row.publisher_connected_at && !row.last_error).length;
  const summarize = row => ({ ...summarizeDevice(row, env), permissions:{canControl:user.role==="administrator" || (user.role==="technician"&&controlIds.has(row.id))},
    updateAvailable: versionIsOlder(row.agent_version, updateRelease?.version || CURRENT_NATIVE_AGENT_VERSION),
    automaticUpdateConfigured: Boolean(policy.enabled && updateRelease), updateRing: updateRings.get(row.id) || "general", groups: groups.get(row.id) || [] });
  let visibleRows = deviceRows;
  let fleet, selectedDevice;
  if (searchParams?.get("fleet") === "1") {
    const search = cleanText(searchParams.get("search"), 160).toLowerCase();
    const group = cleanText(searchParams.get("group"), 96) || "all";
    const status = searchParams.get("status");
    const pageSize = 25;
    const online = row => Boolean(row.last_seen_at && now - Number(row.last_seen_at) < AGENT_ONLINE_MS);
    const attention = row => {
      const diagnostics = safeParse(row.diagnostics_json,{});
      return versionIsOlder(row.agent_version,updateRelease?.version || CURRENT_NATIVE_AGENT_VERSION) ||
        [diagnostics.controller,diagnostics.autoHd,diagnostics.update].some(value => /^(failed|error|missing)$/i.test(value?.state || ""));
    };
    const filtered = deviceRows.filter(row => {
      const membership = groups.get(row.id) || [];
      if(group!=="all"&&!membership.some(entry=>entry.id===group))return false;
      if(status==="online"&&!online(row)||status==="offline"&&online(row)||status==="attention"&&!attention(row))return false;
      return !search || [row.name,row.hostname,row.platform,row.agent_version,...membership.map(item=>item.name)].join(" ").toLowerCase().includes(search);
    });
    const pages = Math.max(1,Math.ceil(filtered.length/pageSize));
    const page = Math.min(pages,Math.max(1,Math.floor(Number(searchParams.get("page"))||1)));
    visibleRows = filtered.slice((page-1)*pageSize,page*pageSize);
    const selected = deviceRows.find(row=>row.id===searchParams.get("selected"));
    if(selected&&!visibleRows.some(row=>row.id===selected.id))selectedDevice=summarize(selected);
    const visibleGroups = new Map([...groups.values()].flat().map(item=>[item.id,item]));
    fleet = {total:filtered.length, page, pages, enrolled:deviceRows.length+disabledRows.length,
      online:onlineControllers, attention:deviceRows.filter(attention).length,
      groups:[...visibleGroups.values()].sort((a,b)=>a.name.localeCompare(b.name))};
  }
  return json({
    devices: visibleRows.map(summarize),
    fleet, selectedDevice,
    disabledDevices: disabledRows.map((row) => summarizeDevice(row, env)),
    latestAgentVersion: CURRENT_NATIVE_AGENT_VERSION,
    openSessions: Number(openSessions?.count || 0),
    actionsToday: Number(actionsToday?.count || 0),
    architecture: {
      controlPlane: { state: "healthy", detail: "Worker API and D1 are responding" },
      sessionCoordinator: { state: env.SIGNAL_HUB ? "healthy" : "fallback", detail: env.SIGNAL_HUB ? "Durable Object signaling active" : "Bounded polling fallback active" },
      mediaRelay: { state: realtimeConfig(env).configured ? "healthy" : "setup", detail: realtimeConfig(env).configured ? `${onlineMediaAgents} media agents online · ${readyPublishers} publishers ready` : "Cloudflare Realtime credentials required" },
      turnRelay: { state: turnConfig(env).configured ? "healthy" : "setup", detail: turnConfig(env).configured ? "TURN/UDP, TURN/TCP, and TURN/TLS fallback enabled" : "Add Cloudflare TURN key credentials for restrictive networks" },
      nativeAgents: { state: onlineControllers ? "healthy" : "idle", detail: `${onlineControllers} controller${onlineControllers === 1 ? "" : "s"} online` },
    },
  });
}

async function fleetAnalytics(env, user, url) {
  if (user.nativeLaunchId || user.supportAccess) throw new HttpError(403, "Use your own workspace dashboard.");
  const now = Date.now();
  const scope = ["d.workspace_id = ?", "d.revoked_at IS NULL"];
  const values = [user.workspaceId];
  if (user.role !== "administrator") {
    scope.push("(EXISTS (SELECT 1 FROM device_permissions dp WHERE dp.device_id=d.id AND dp.technician_id=? AND dp.can_view=1) OR EXISTS (SELECT 1 FROM group_permissions gp JOIN device_group_members gm ON gm.group_id=gp.group_id WHERE gm.device_id=d.id AND gp.technician_id=? AND gp.can_view=1))");
    values.push(user.technicianId,user.technicianId);
  }
  const where = scope.join(" AND ");
  const release = await publishedNativeRelease(env).catch(()=>null);
  const target = release?.version || null;
  const [rows, attempts] = await Promise.all([
    dbAll(env, `SELECT d.id,d.name,d.hostname,d.agent_version,d.last_seen_at,d.inventory_json,d.health_json,d.last_inventory_at FROM devices d WHERE ${where} ORDER BY d.name COLLATE NOCASE,d.id`, ...values),
    target ? dbAll(env,`SELECT a.device_id,a.status FROM agent_update_attempts a JOIN devices d ON d.id=a.device_id WHERE ${where} AND a.target_version=?`,...values,target) : Promise.resolve([]),
  ]);
  const stateById = new Map(attempts.map(a=>[a.device_id,a.status]));
  const versions = new Map(), updateCounts = new Map();
  const boundedPercent = n => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
  const usedPercent = (total,free) => typeof total === "number" && typeof free === "number" && total > 0 && free >= 0 && free <= total ? Math.round((total-free)/total*100) : null;
  const date = value => Number.isFinite(Date.parse(value)) ? Date.parse(value) : null;
  const devices = rows.map(row=>{
    const rawInventory=safeParse(row.inventory_json,{}), rawHealth=safeParse(row.health_json,{});
    const inventory=rawInventory&&typeof rawInventory==="object"?rawInventory:{}, health=rawHealth&&typeof rawHealth==="object"?rawHealth:{};
    const seen=Number(row.last_seen_at)||null, online=!!seen&&now-seen<AGENT_ONLINE_MS;
    const collectedAt=date(inventory.collectedAt), healthAt=date(health.collectedAt);
    const version=row.agent_version||"Unknown";
    versions.set(version,(versions.get(version)||0)+1);
    const available=!!target&&!!parseVersion(row.agent_version)&&versionIsOlder(row.agent_version,target);
    const updateStatus=stateById.get(row.id) || (target && parseVersion(row.agent_version) ? available ? "not_offered" : "current" : "unknown");
    updateCounts.set(updateStatus,(updateCounts.get(updateStatus)||0)+1);
    const disks=(Array.isArray(inventory.disks)?inventory.disks:[]).slice(0,16).filter(d=>d&&typeof d==="object").map(d=>({name:cleanText(d.name,80),usedPercent:usedPercent(d.sizeBytes,d.freeBytes)}));
    const win=health.windowsUpdate;
    return {id:row.id,name:row.name,hostname:row.hostname,online,lastSeenAt:seen,agentVersion:version,updateStatus,
      collectedAt,healthAt,cpuPercent:collectedAt?boundedPercent(inventory.cpuUtilizationPercent):null,
      memoryPercent:collectedAt?usedPercent(inventory.memoryTotalBytes,inventory.memoryFreeBytes):null,
      disks:collectedAt?disks:[],uptimeSeconds:collectedAt&&typeof inventory.uptimeSeconds==="number"&&Number.isFinite(inventory.uptimeSeconds)&&inventory.uptimeSeconds>=0?inventory.uptimeSeconds:null,
      health:healthAt&&["healthy","warning","critical"].includes(health.overall)?health.overall:"unknown",
      windowsUpdate:win&&date(win.collectedAt)?{rebootRequired:typeof win.rebootRequired==="boolean"?win.rebootRequired:null,lastSuccessfulInstall:date(win.lastSuccessfulInstall),collectedAt:date(win.collectedAt)}:null};
  });
  const filter = cleanText(url.searchParams.get("deviceId"),100);
  if (filter && !devices.some(d=>d.id===filter)) throw new HttpError(404,"Device not found.");
  const historyWhere = where+(filter?" AND d.id=?":"");
  const historyValues = filter?[...values,filter]:values;
  const [gaps,samples] = await Promise.all([
    dbAll(env,`SELECT e.device_id,d.name,e.created_at,e.detail_json FROM connection_events e JOIN devices d ON d.id=e.device_id WHERE ${historyWhere} AND e.source='agent' AND e.code='contact_resumed' AND e.created_at>=? ORDER BY e.created_at DESC,e.id LIMIT 100`,...historyValues,now-7*86400000),
    dbAll(env,`SELECT e.device_id,d.name,e.created_at,e.detail_json FROM connection_events e JOIN devices d ON d.id=e.device_id WHERE ${historyWhere} AND e.source='browser' AND e.code='quality_sample' AND e.created_at>=? ORDER BY e.created_at DESC,e.id LIMIT 100`,...historyValues,now-7*86400000),
  ]);
  const history=gaps.flatMap(r=>{const last=safeParse(r.detail_json,{}).lastContactAt;return Number.isFinite(last)&&last<r.created_at?[{deviceId:r.device_id,name:r.name,lastContactAt:last,resumedAt:r.created_at}]:[]});
  const quality=samples.map(r=>({deviceId:r.device_id,name:r.name,at:r.created_at,...connectionDetail(safeParse(r.detail_json,{}))}));
  return json({generatedAt:now,targetVersion:target,historyDeviceId:filter||null,devices,versions:[...versions].map(([version,count])=>({version,count})).sort((a,b)=>b.count-a.count||a.version.localeCompare(b.version)),updates:Object.fromEntries(updateCounts),history,quality,historyDays:7});
}

async function adminUpdateRollout(request, env, user) {
  if(request.method === "POST") requirePlatform(user);
  if (request.method === "POST") {
    requireRole(user, ["administrator"]);requireReauth(user);
    const body = await parseBody(request);
    const enabled = body.enabled === true ? 1 : 0;
    const rolloutPercent = Math.max(0, Math.min(100, Number(body.rolloutPercent) || 0));
    if (enabled) {
      const target = await publishedNativeRelease(env);
      if (!target || (body.releaseHash && body.releaseHash !== target.sha256)) throw new HttpError(409, "Refresh and review the published release before enabling updates.");
      const mode = installerPublicationMode(env);
      if (mode === "invalid" || (productionDomain(new URL(request.url).hostname) && mode !== "production")) throw new HttpError(409, "Production signing and publication mode are required on this server.");
      if ((mode === "production" || rolloutPercent > 0) && !releaseQualification(target).productionEligible) throw new HttpError(409, "This build is limited to pilot devices. Choose 0% or publish a production-qualified release.");
    }
    const autoPauseFailures = Math.max(1, Math.min(25, Number(body.autoPauseFailures) || 3));
    await dbRun(env, "UPDATE agent_update_policy SET enabled = ?, rollout_percent = ?, auto_pause_failures = ?, updated_by = ?, updated_at = ? WHERE id = 'global'", enabled, rolloutPercent, autoPauseFailures, user.id, Date.now());
    await writeAudit(env, { actorType: "admin", actorId: user.id, action: "agent_update.rollout_changed", targetType: "fleet", targetId: "global", detail: { enabled: Boolean(enabled), rolloutPercent, autoPauseFailures } });
  }
  if(user.platformAdmin) await dbRun(env, "UPDATE agent_update_attempts SET status = 'failed', message = 'No healthy agent heartbeat was received within 20 minutes.', completed_at = ? WHERE status IN ('offered','downloading','installing') AND offered_at < ?", Date.now(), Date.now() - 20 * 60_000);
  const activeRelease = await dbFirst(env, "SELECT version FROM agent_update_releases WHERE active = 1 LIMIT 1");
  if(user.platformAdmin) await pauseRolloutAfterFailures(env, activeRelease?.version);
  const [policy, release, counts, attempts] = await Promise.all([
    updatePolicy(env),
    publishedNativeRelease(env).catch(() => null),
    dbAll(env, "SELECT COALESCE(agent_version, 'unknown') AS version, COUNT(*) AS count FROM devices WHERE workspace_id=? AND revoked_at IS NULL GROUP BY agent_version ORDER BY version",user.workspaceId),
    dbAll(env, "SELECT a.status, COUNT(*) AS count FROM agent_update_attempts a JOIN devices d ON d.id=a.device_id WHERE d.workspace_id=? AND target_version = (SELECT version FROM agent_update_releases WHERE active = 1 LIMIT 1) GROUP BY a.status",user.workspaceId),
  ]);
  // Policy applies across workspaces. Expose only aggregate counts to a platform administrator.
  let fleet = null;
  if (user.platformAdmin && user.role === "administrator" && !user.nativeLaunchId) {
    const [rings, outcomes] = await dbReadBatch(env, [
      {sql: "SELECT COALESCE(a.ring,'general') AS ring, COUNT(*) AS n FROM devices d LEFT JOIN agent_update_assignments a ON a.device_id=d.id WHERE d.revoked_at IS NULL GROUP BY 1", values: []},
      {sql: "SELECT a.status, COUNT(*) AS n FROM agent_update_attempts a JOIN devices d ON d.id=a.device_id WHERE d.revoked_at IS NULL AND a.target_version=? GROUP BY a.status", values: [release?.version || ""]},
    ]);
    fleet = {rings: Object.fromEntries(rings.results.map(r => [r.ring, Number(r.n)])), attempts: Object.fromEntries(outcomes.results.map(r => [r.status, Number(r.n)])), releaseHash: release?.sha256, qualified: releaseQualification(release).productionEligible, publicationMode: installerPublicationMode(env), productionHost: productionDomain(new URL(request.url).hostname)};
  }
  return json({
    fleet,
    release: release ? { version: release.version, publishedAt: release.publishedAt, size: release.size, signingProfile: release.signingProfile } : null,
    policy: { enabled: Boolean(policy.enabled), rolloutPercent: Number(policy.rollout_percent), autoPauseFailures: Number(policy.auto_pause_failures), updatedAt: Number(policy.updated_at || 0) },
    versions: counts.map(row => ({ version: row.version, count: Number(row.count) })),
    attempts: attempts.map(row => ({ status: row.status, count: Number(row.count) })),
  });
}

async function adminDeviceUpdateRing(request, env, user, deviceId) {
  requireRole(user, ["administrator"]);
  await ownedDevice(env, user, deviceId, true);
  const body = await parseBody(request);
  const ring = ["canary", "general", "hold"].includes(body.ring) ? body.ring : "general";
  await dbRun(env, "INSERT INTO agent_update_assignments (device_id, ring) VALUES (?, ?) ON CONFLICT(device_id) DO UPDATE SET ring = excluded.ring", deviceId, ring);
  await writeAudit(env, { actorType: "admin", actorId: user.id, action: "agent_update.ring_changed", targetType: "device", targetId: deviceId, detail: { ring } });
  return json({ ok: true, ring });
}

function securityAttemptKey(request, identity) { return `${requestIp(request)}|${identity?.email?.toLowerCase() || "anonymous"}`; }
async function securityRateLimited(env, request, identity, key) { const now = Date.now(); const recent = (securityAttempts.get(key) || []).filter((time) => now - time < 10 * 60_000); securityAttempts.set(key, recent); if (recent.length >= 5) return true; const durable = await dbFirst(env, "SELECT COUNT(*) AS count FROM security_events WHERE lower(email) = lower(?) AND ip_hash = ? AND event_type = 'login.2fa_failed' AND created_at >= ?", identity.email || "", await hashToken(requestIp(request)), now - 10 * 60_000); return Number(durable?.count || 0) >= 5; }
function recordSecurityFailure(key) { const recent = securityAttempts.get(key) || []; recent.push(Date.now()); securityAttempts.set(key, recent.slice(-10)); }

async function createSecuritySession(request, env) {
  const local = await localPasswordSession(request, env);
  if (local) {if(!browserHostAllowed(request,local,env))throw new HttpError(403,"Use the appropriate Nexas Remote sign-in portal.");return json({ok:true,role:local.role,twoFactorEnabled:local.totpEnabled,sessionId:local.securitySessionId});}
  const access = await identityAccess(request, env);
  if (access.user?.technician?.password_hash) throw new HttpError(401,"Sign in with your RelayDesk email and password.");
  if (!access.user) throw new HttpError(401,"Sign in with your RelayDesk email and password.");
  if(access.allowed&&!browserHostAllowed(request,access.user,env))throw new HttpError(403,"Use the appropriate Nexas Remote sign-in portal.");
  if (!access.allowed) { await securityEvent(env, access.user, request, "login.denied"); throw new HttpError(403, "This account has not been invited to RelayDesk."); }
  const settings = await securitySettings(env, access.user.workspaceId);
  if (!ipAllowed(requestIp(request), settings.ip_allowlist)) { await securityEvent(env, access.user, request, "ip.blocked"); throw new HttpError(403, "This network address is not allowed by the RelayDesk IP policy."); }
  const existingToken = cookieValue(request, "rd_session");
  if (existingToken) {
    const existing = await dbFirst(env, "SELECT * FROM security_sessions WHERE token_hash = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > ?", await hashToken(existingToken), access.user.id, Date.now());
    if (existing) {
      const timeoutMinutes = Math.round(clamp(settings.session_timeout_minutes, 5, 720, 30));
      await dbRun(env, "UPDATE security_sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?", Date.now(), Date.now() + timeoutMinutes * 60_000, existing.id);
      return json({ ok: true, role: access.user.role, twoFactorEnabled: access.user.totpEnabled, sessionId: existing.id, timeoutMinutes });
    }
  }
  const key = securityAttemptKey(request, access.user); if (await securityRateLimited(env, request, access.user, key)) { await securityEvent(env, access.user, request, "login.rate_limited"); throw new HttpError(429, "Too many verification attempts. Try again in ten minutes."); }
  const body = await parseBody(request); let verified = !access.user.totpEnabled;
  if (access.user.totpEnabled) { try { verified = await mfa(env).verifyFactor(access.user.technician,body.code); } catch { verified = false; } }
  if (!verified) { recordSecurityFailure(key); await securityEvent(env, access.user, request, "login.2fa_failed"); return json({ error: "Enter the six-digit code from your authenticator app.", twoFactorRequired: true }, { status: 428 }); }
  securityAttempts.delete(key);
  const token = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32))); const now = Date.now(); const timeoutMinutes = Math.round(clamp(settings.session_timeout_minutes, 5, 720, 30)); const id = randomToken("sess", 12);
  await dbRun(env, "INSERT INTO security_sessions (id, user_id, token_hash, ip_hash, user_agent, created_at, last_seen_at, expires_at, reauth_until) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", id, access.user.id, await hashToken(token), await hashToken(requestIp(request)), cleanText(request.headers.get("user-agent"), 300), now, now, now + timeoutMinutes * 60_000, now + 300000);
  await dbRun(env, "UPDATE technicians SET last_login_at = ?, last_activity_at = ? WHERE id = ?", now, now, access.user.technicianId);
  await securityEvent(env, access.user, request, "login.succeeded", { role: access.user.role });
  return json({ ok: true, role: access.user.role, twoFactorEnabled: access.user.totpEnabled, sessionId: id, timeoutMinutes }, { headers: { "set-cookie": `rd_session=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000` } });
}

async function securityOverview(request, env, user) {
  const summaryOnly = new URL(request.url).searchParams.get("summary") === "1";
  const administrator = user.role === "administrator" && !summaryOnly;
  const [license, settings, technicians, sessions, groups, groupMembers, devicePermissions, groupPermissions, events] = await Promise.all([
    saas(env).license(user.workspaceId),
    user.securitySettings || securitySettings(env),
    administrator ? dbAll(env, "SELECT id, user_id, email, name, role, status, totp_enabled, created_at, last_login_at, last_activity_at FROM technicians WHERE workspace_id = ? ORDER BY name", user.workspaceId) : [],
    administrator ? dbAll(env, "SELECT id, user_id, ip_hash, user_agent, created_at, last_seen_at, expires_at, reauth_until, revoked_at FROM security_sessions WHERE user_id IN (SELECT user_id FROM technicians WHERE workspace_id=?) AND revoked_at IS NULL AND expires_at > ? ORDER BY last_seen_at DESC", user.workspaceId, Date.now()) : [],
    administrator ? dbAll(env, "SELECT * FROM device_groups WHERE workspace_id=? ORDER BY name",user.workspaceId) : [],
    administrator ? dbAll(env, "SELECT * FROM device_group_members WHERE group_id IN (SELECT id FROM device_groups WHERE workspace_id=?)",user.workspaceId) : [],
    administrator ? dbAll(env, "SELECT * FROM device_permissions WHERE technician_id IN (SELECT id FROM technicians WHERE workspace_id=?)",user.workspaceId) : [],
    administrator ? dbAll(env, "SELECT * FROM group_permissions WHERE technician_id IN (SELECT id FROM technicians WHERE workspace_id=?)",user.workspaceId) : [],
    administrator ? dbAll(env, "SELECT * FROM security_events WHERE workspace_id=? ORDER BY created_at DESC LIMIT 100",user.workspaceId) : summaryOnly ? [] : dbAll(env, "SELECT * FROM security_events WHERE user_id = ? ORDER BY created_at DESC LIMIT 100", user.id),
  ]);
  return json({ current: { userId: user.id, technicianId: user.technicianId, email: user.email, name: user.name, role: user.role, workspaceId: user.workspaceId, platformAdmin: Boolean(user.platformAdmin), features:planFeatures(license.features_json), subscriptionActive:saas(env).entitled(license), twoFactorEnabled: user.totpEnabled, sessionId: user.securitySessionId, reauthUntil: user.reauthUntil }, settings: user.role === "administrator" ? { sessionTimeoutMinutes: Number(settings.session_timeout_minutes), privilegedReauthentication: "enabled", ipAllowlist: settings.ip_allowlist, currentIp: requestIp(request) } : null, technicians: technicians.map((row) => ({ ...row, totpEnabled: Boolean(row.totp_enabled) })), sessions: sessions.map((row) => ({ ...row, current: row.id === user.securitySessionId })), groups: groups.map((group) => ({ ...group, deviceIds: groupMembers.filter((row) => row.group_id === group.id).map((row) => row.device_id) })), devicePermissions, groupPermissions, events: events.map((row) => ({ id: row.id, userId: row.user_id, email: row.email, type: row.event_type, detail: safeParse(row.detail_json, {}), createdAt: Number(row.created_at) })) });
}

async function setupTotp(request,env,user){return mfa(env).setup(request,user);}
async function confirmTotp(request,env,user,ctx){return mfa(env,ctx).confirm(request,user);}
async function reauthenticate(request,env,user){return mfa(env).reauth(request,user);}

async function saveTechnician(request, env, user) {
  requireRole(requireReauth(user), ["administrator"]);
  const body=await parseBody(request), email=cleanText(body.email,200).toLowerCase();
  const role=["administrator","technician","viewer"].includes(body.role)?body.role:"viewer";
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new HttpError(400,"Enter a valid technician email address.");
  const existing=await dbFirst(env,"SELECT * FROM technicians WHERE lower(email)=lower(?)",email);
  if(existing&&existing.workspace_id!==user.workspaceId)throw new HttpError(409,"This email is unavailable for this company.");
  if(existing?.platform_admin&&(!user.platformAdmin||existing.id===user.technicianId))throw new HttpError(409,"Platform administrator access cannot be changed here.");
  if(existing?.id===user.technicianId&&existing.role!==role)throw new HttpError(409,"Use another administrator to change your own access.");
  const id=existing?.id||randomToken("tech",10),name=cleanText(body.name||email,100);
  if(existing){
    const changed=await dbRun(env,"UPDATE technicians SET name=?,role=?,status='active' WHERE id=? AND workspace_id=? AND (role!='administrator' OR status!='active' OR ?='administrator' OR (SELECT COUNT(*) FROM technicians WHERE workspace_id=? AND role='administrator' AND status='active')>1)",name,role,id,user.workspaceId,role,user.workspaceId);
    if(!changed.meta?.changes)throw new HttpError(409,"Keep at least one active company administrator. Refresh account access before retrying.");
  }
  else await dbRun(env,"INSERT INTO technicians(id,email,name,role,status,created_at,workspace_id) VALUES(?,?,?,?,'active',?,?)",id,email,name,role,Date.now(),user.workspaceId);
  await securityEvent(env,user,request,"technician.saved",{technicianId:id,email,role});
  return json({ok:true,technicianId:id});
}

async function updateTechnician(request, env, user, technicianId) {
  requireRole(requireReauth(user),["administrator"]);
  if(technicianId===user.technicianId)throw new HttpError(409,"Use another administrator to change your own access.");
  const target=await dbFirst(env,"SELECT * FROM technicians WHERE id=? AND workspace_id=?",technicianId,user.workspaceId);
  if(!target)throw new HttpError(404,"Technician not found.");
  if(target.platform_admin)throw new HttpError(409,"Platform administrator access cannot be changed here.");
  const body=await parseBody(request),role=body.role===undefined?target.role:["administrator","technician","viewer"].includes(body.role)?body.role:"viewer",status=body.status===undefined?target.status:body.status==="disabled"?"disabled":"active";
  const hasExpected=body.expectedRole!==undefined||body.expectedStatus!==undefined;
  if(hasExpected&&(!["administrator","technician","viewer"].includes(body.expectedRole)||!["active","disabled"].includes(body.expectedStatus)))throw new HttpError(400,"Expected account role and status are required together.");
  if(hasExpected&&(body.expectedRole!==target.role||body.expectedStatus!==target.status))throw new HttpError(409,"Account access changed. Refresh before retrying.");
  if(target.role==='administrator'&&(status==='disabled'||role!=='administrator')) {
    const admins=await dbFirst(env,"SELECT COUNT(*) AS n FROM technicians WHERE workspace_id=? AND role='administrator' AND status='active'",user.workspaceId);
    if(Number(admins.n)<=1)throw new HttpError(409,"Keep at least one active company administrator.");
  }
  const changed=await dbRun(env,"UPDATE technicians SET role=?,status=? WHERE id=? AND workspace_id=? AND role=? AND status=? AND (role!='administrator' OR status!='active' OR (?='administrator' AND ?='active') OR (SELECT COUNT(*) FROM technicians WHERE workspace_id=? AND role='administrator' AND status='active')>1)",role,status,technicianId,user.workspaceId,target.role,target.status,role,status,user.workspaceId);
  if(!changed.meta?.changes)throw new HttpError(409,"Account access changed or the last administrator is protected. Refresh before retrying.");
  if(status==='disabled')await dbRun(env,"UPDATE security_sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL",Date.now(),target.user_id||'');
  await securityEvent(env,user,request,"technician.updated",{technicianId,role,status});
  return json({ok:true});
}

async function revokeSecuritySession(request, env, user, sessionId, ctx) {
  requireRole(requireReauth(user), ["administrator"]);
  const target=await dbFirst(env,"SELECT s.id FROM security_sessions s JOIN technicians t ON t.user_id=s.user_id WHERE s.id=? AND t.workspace_id=?",sessionId,user.workspaceId);
  if(!target)throw new HttpError(404,"Login session not found.");
  const now=Date.now(),db=database(env);
  await db.batch([
    db.prepare("UPDATE security_sessions SET revoked_at = COALESCE(revoked_at,?) WHERE id = ?").bind(now,sessionId),
    db.prepare("UPDATE native_launch_sessions SET revoked_at = COALESCE(revoked_at,?) WHERE parent_session_id = ?").bind(now,sessionId),
  ]);
  const devices = await dbAll(env, "SELECT DISTINCT device_id FROM realtime_viewer_leases WHERE security_session_id = ? OR security_session_id IN (SELECT 'native:' || id FROM native_launch_sessions WHERE parent_session_id = ?)", sessionId, sessionId);
  for (const device of devices) {
    await pruneRealtimeViewers(env, device.device_id);
    const stream = await ensureRealtimeRow(env, device.device_id);
    if (stream.desired_active && !realtimeActive(stream)) await deactivateRealtime(env, device.device_id, stream.generation, ctx);
    else await scheduleRealtimeCleanup(env, device.device_id, ctx);
  }
  await securityEvent(env, user, request, "session.revoked", { sessionId });
  return json({ ok: true, current: sessionId === user.securitySessionId });
}

async function saveSecuritySettings(request, env, user) {
  requireRole(requireReauth(user), ["administrator"]);
  const body=await parseBody(request);let policy;
  try{policy=validateSecurityPolicy(body)}catch(error){throw new HttpError(400,error.message)}
  if(policy.ipAllowlist&&!ipAllowed(requestIp(request),policy.ipAllowlist))throw new HttpError(400,"The new IP allowlist must include your current address before it can be saved.");
  const expected=body.expectedPolicy;
  if(expected!==undefined&&(!expected||!Number.isInteger(expected.sessionTimeoutMinutes)||typeof expected.ipAllowlist!=="string"||expected.ipAllowlist.length>4096))throw new HttpError(400,"Invalid policy revision. Reload the policy before saving.");
  const sql="UPDATE security_settings SET session_timeout_minutes=?,sensitive_reauth_minutes=5,ip_allowlist=?,updated_at=? WHERE id=?";
  const args=[policy.sessionTimeoutMinutes,policy.ipAllowlist,Date.now(),user.workspaceId];
  if(expected)args.push(expected.sessionTimeoutMinutes,expected.ipAllowlist);
  const result=await dbRun(env,sql+(expected?" AND session_timeout_minutes=? AND ip_allowlist=?":""),...args);
  if(!result.meta?.changes)throw new HttpError(409,"This policy changed or is unavailable. Reload it and review your changes again.");
  await securityEvent(env,user,request,"settings.updated",{timeout:policy.sessionTimeoutMinutes,reauth:5,ipAllowlistEnabled:Boolean(policy.ipAllowlist)});
  return json({ok:true});
}

async function saveDeviceGroup(request, env, user) {
  requireRole(requireReauth(user),["administrator"]);
  const body=await parseBody(request),id=cleanText(body.id,80)||randomToken("grp",10),name=cleanText(body.name,100);
  if(!name)throw new HttpError(400,"Enter a device-group name.");
  const existing=await dbFirst(env,"SELECT workspace_id FROM device_groups WHERE id=?",id);
  if(existing&&existing.workspace_id!==user.workspaceId)throw new HttpError(404,"Device group not found.");
  const ids=[...new Set(Array.isArray(body.deviceIds)?body.deviceIds:[])].slice(0,500).map(id=>cleanText(id,80));
  for(const deviceId of ids)await ownedDevice(env,user,deviceId,true);
  const db=database(env);
  await db.batch([
    db.prepare("INSERT INTO device_groups(id,name,created_by,created_at,workspace_id) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name WHERE workspace_id=excluded.workspace_id").bind(id,name,user.id,Date.now(),user.workspaceId),
    db.prepare("DELETE FROM device_group_members WHERE group_id=?").bind(id),
    ...ids.map(deviceId=>db.prepare("INSERT INTO device_group_members(group_id,device_id) VALUES(?,?)").bind(id,deviceId)),
  ]);
  await securityEvent(env,user,request,"group.saved",{groupId:id,name});return json({ok:true,groupId:id});
}

async function savePermissions(request,env,user) {
  requireRole(requireReauth(user),["administrator"]);
  const body=await parseBody(request),technicianId=cleanText(body.technicianId,80);
  if(!await dbFirst(env,"SELECT id FROM technicians WHERE id=? AND workspace_id=?",technicianId,user.workspaceId))throw new HttpError(404,"Technician not found.");
  // Granular clients preserve mixed permissions; older clients keep their bulk API.
  const granular=body.deviceGrants!==undefined||body.groupGrants!==undefined;
  function grants(value,limit){
    if(!Array.isArray(value)||value.length>limit)throw new HttpError(400,"Invalid permission assignments.");
    const ids=new Set();return value.map(row=>{
      if(!row||typeof row.id!=="string"||!row.id||row.id.length>80||typeof row.canControl!=="boolean"||ids.has(row.id))throw new HttpError(400,"Invalid permission assignment.");
      ids.add(row.id);return {id:row.id,canControl:row.canControl};
    });
  }
  if(granular&&(body.deviceIds!==undefined||body.groupIds!==undefined||body.canControl!==undefined))throw new HttpError(400,"Use one permission format per request.");
  const devices=granular?grants(body.deviceGrants,500):[...new Set(Array.isArray(body.deviceIds)?body.deviceIds:[])].slice(0,500).map(id=>({id:cleanText(id,80),canControl:Boolean(body.canControl)}));
  const groups=granular?grants(body.groupGrants,200):[...new Set(Array.isArray(body.groupIds)?body.groupIds:[])].slice(0,200).map(id=>({id:cleanText(id,80),canControl:Boolean(body.canControl)}));
  for(const {id} of devices)await ownedDevice(env,user,id,true);
  for(const {id} of groups)if(!await dbFirst(env,"SELECT id FROM device_groups WHERE id=? AND workspace_id=?",id,user.workspaceId))throw new HttpError(404,"Device group not found.");
  const db=database(env);
  await db.batch([
    db.prepare("DELETE FROM device_permissions WHERE technician_id=?").bind(technicianId),
    db.prepare("DELETE FROM group_permissions WHERE technician_id=?").bind(technicianId),
    ...devices.map(row=>db.prepare("INSERT INTO device_permissions(technician_id,device_id,can_view,can_control) VALUES(?,?,1,?)").bind(technicianId,row.id,row.canControl?1:0)),
    ...groups.map(row=>db.prepare("INSERT INTO group_permissions(technician_id,group_id,can_view,can_control) VALUES(?,?,1,?)").bind(technicianId,row.id,row.canControl?1:0)),
  ]);
  await securityEvent(env,user,request,"permissions.updated",{technicianId,deviceAssignments:devices.length,groupAssignments:groups.length,canControl:devices.concat(groups).some(row=>row.canControl)});return json({ok:true});
}

async function ownedDevice(env, user, deviceId, includeRevoked = false, capability = "view") {
  const reads=env._ownedDeviceReads;
  if(!reads)return readOwnedDevice(env,user,deviceId,includeRevoked,capability);
  const key=JSON.stringify([user.id,user.technicianId,user.workspaceId,user.role,user.securitySessionId,user.nativeDeviceId,user.nativeViewOnly,user.nativeAccessRole,deviceId,includeRevoked,capability]);
  if(!reads.has(key))reads.set(key,readOwnedDevice(env,user,deviceId,includeRevoked,capability));
  return reads.get(key);
}
async function readOwnedDevice(env, user, deviceId, includeRevoked = false, capability = "view") {
  if (user.nativeDeviceId && user.nativeDeviceId !== deviceId) throw new HttpError(403, "This native viewer session is bound to another device.");
  const workspaceId = user.workspaceId || (await dbFirst(env, "SELECT workspace_id FROM technicians WHERE id = ?", user.technicianId))?.workspace_id;
  if (!workspaceId) throw new HttpError(403, "This account has no company workspace.");
  // Reuse a device/permission snapshot only inside this HTTP request. A later
  // request must read revocation, workspace and permission changes again.
  const key = JSON.stringify([user.technicianId, workspaceId, user.role, deviceId, includeRevoked]);
  const reads = env._ownedDeviceRows;
  let pending = reads?.get(key);
  if (!pending) {
    pending = (async () => {
      const administrator = user.role === "administrator" || Boolean(user.supportAccess);
      const permissions = administrator ? "" : `, (EXISTS (SELECT 1 FROM device_permissions dp WHERE dp.technician_id = ? AND dp.device_id = devices.id AND dp.can_view = 1) OR EXISTS (SELECT 1 FROM group_permissions gp JOIN device_group_members gm ON gm.group_id = gp.group_id WHERE gp.technician_id = ? AND gm.device_id = devices.id AND gp.can_view = 1)) AS startup_can_view, (EXISTS (SELECT 1 FROM device_permissions dp WHERE dp.technician_id = ? AND dp.device_id = devices.id AND dp.can_control = 1) OR EXISTS (SELECT 1 FROM group_permissions gp JOIN device_group_members gm ON gm.group_id = gp.group_id WHERE gp.technician_id = ? AND gm.device_id = devices.id AND gp.can_control = 1)) AS startup_can_control`;
      const result = await dbFirst(env, `SELECT *${permissions} FROM devices WHERE id = ? AND workspace_id = ?${includeRevoked ? "" : " AND revoked_at IS NULL"}`, ...(administrator ? [] : [user.technicianId, user.technicianId, user.technicianId, user.technicianId]), deviceId, workspaceId);
      if (!result) throw new HttpError(404, "Device not found.");
      const {startup_can_view, startup_can_control, ...device} = result;
      return {device, canView: Boolean(startup_can_view), canControl: Boolean(startup_can_control)};
    })();
    reads?.set(key, pending);
  }
  const {device: row, canView, canControl} = await pending;
  if (user.supportAccess && (capability === "view" || user.supportAccess.can_control)) return row;
  if (user.role === "administrator" || (capability === "view" && user.nativeViewOnly && user.nativeAccessRole === "administrator")) return row;
  if (capability === "control" && user.role === "viewer") throw new HttpError(403, "View-only technicians cannot control devices.");
  if (!(capability === "control" ? canControl : canView)) throw new HttpError(403, "You do not have permission to access this device.");
  return row;
}

async function createNativeLaunch(request, env, user, deviceId) {
  await saas(env).requireFeature(user.workspaceId,"nativeViewer");
  if (user.nativeLaunchId) throw new HttpError(403, "Launch native viewers from the signed-in dashboard.");
  const body = await parseBody(request);
  const viewOnly = body.viewOnly === true || user.role === "viewer";
  await saas(env).requireFeature(user.workspaceId,"remoteView");
  if(!viewOnly)await saas(env).requireFeature(user.workspaceId,"remoteControl");
  await ownedDevice(env, user, deviceId, false, viewOnly ? "view" : "control");
  const ticket = randomToken("launch", 32);
  const now = Date.now();
  const settings = await securitySettings(env);
  const expiresAt = now + Math.round(clamp(settings.session_timeout_minutes, 5, 720, 30)) * 60000;
  await dbRun(env, "DELETE FROM native_launch_sessions WHERE session_expires_at <= ? OR revoked_at IS NOT NULL", now);
  await dbRun(env, "INSERT INTO native_launch_sessions (id, ticket_hash, device_id, user_id, technician_id, role, ip_hash, created_at, ticket_expires_at, session_expires_at, parent_session_id, view_only, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", randomToken("nls", 12), await hashToken(ticket), deviceId, user.id, user.technicianId, user.role, await hashToken(requestIp(request)), now, now + 60000, expiresAt, user.securitySessionId, viewOnly ? 1 : 0, now);
  await writeAudit(env, { actorType: "admin", actorId: user.id, action: "native_viewer.ticket_created", targetType: "device", targetId: deviceId, detail: {viewOnly} });
  const origin = isAdminHost(request)?"https://"+appHost:new URL(request.url).origin;
  return json({ uri: `relaydesk-native://connect?server=${encodeURIComponent(origin)}&ticket=${encodeURIComponent(ticket)}`, expiresAt: now + 60000 });
}

async function redeemNativeLaunch(request, env) {
  const body = await parseBody(request);
  const ticket = cleanText(body.ticket, 200);
  const now = Date.now();
  const row = await dbFirst(env, "SELECT * FROM native_launch_sessions WHERE ticket_hash = ? AND redeemed_at IS NULL AND revoked_at IS NULL AND ticket_expires_at > ?", await hashToken(ticket), now);
  if (!row || row.ip_hash !== await hashToken(requestIp(request))) throw new HttpError(401, "This native viewer launch ticket is invalid or expired.");
  const parent = await dbFirst(env, "SELECT id FROM security_sessions WHERE id = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > ?", row.parent_session_id || "", row.user_id, now);
  const technician = await dbFirst(env, "SELECT id, role FROM technicians WHERE id = ? AND status = 'active'", row.technician_id);
  if (!parent || !technician) throw new HttpError(401, "Sign in again before launching the native viewer.");
  const sessionToken = randomToken("viewer", 32);
  const result = await dbRun(env, "UPDATE native_launch_sessions SET session_hash = ?, redeemed_at = ? WHERE id = ? AND redeemed_at IS NULL", await hashToken(sessionToken), now, row.id);
  if (!result.meta?.changes) throw new HttpError(409, "This native viewer launch ticket was already used.");
  await writeAudit(env, { actorType: "admin", actorId: row.user_id, action: "native_viewer.opened", targetType: "device", targetId: row.device_id });
  return json({ sessionToken, deviceId: row.device_id, viewOnly: Boolean(row.view_only) || technician.role === "viewer", expiresAt: Number(row.session_expires_at) });
}

async function ensureRealtimeRow(env, deviceId) {
  const existing = await dbFirst(env, "SELECT * FROM realtime_streams WHERE device_id = ?", deviceId);
  if (existing) return existing;
  await dbRun(
    env,
    "INSERT OR IGNORE INTO realtime_streams (device_id, desired_active, generation, target_fps, max_width, monitor_id, updated_at) VALUES (?, 0, 0, 60, 1920, 'display-0', ?)",
    deviceId,
    Date.now(),
  );
  return dbFirst(env, "SELECT * FROM realtime_streams WHERE device_id = ?", deviceId);
}

const REALTIME_LEASE_MS = 60_000;

function warmIdleMs(env, device) {
  // Only agents with the explicit idle-muting protocol may retain a publisher.
  if (compareVersions(device.agent_version || "0", "2.6.8") < 0) return 0;
  const seconds = env.REALTIME_WARM_IDLE_SECONDS == null ? 60 : Number(env.REALTIME_WARM_IDLE_SECONDS);
  return Number.isFinite(seconds) ? Math.max(0, Math.min(120, seconds)) * 1000 : 0;
}

function realtimeActive(row) {
  return Boolean(row?.desired_active && !row.local_paused && Number(row.lease_until) > Date.now());
}

async function cleanupRealtimeTracks(env, deviceId) {
  await dbRun(env, "UPDATE realtime_tracks SET close_pending = 1, updated_at = ? WHERE device_id = ? AND close_pending = 2 AND updated_at < ?", Date.now(), deviceId, Date.now() - 30_000);
  const tracks = await dbAll(env, "SELECT * FROM realtime_tracks WHERE device_id = ? AND close_pending = 1 AND updated_at <= ? ORDER BY updated_at LIMIT 8", deviceId, Date.now());
  const results = await Promise.allSettled(tracks.map(async (track) => {
    const claimed = await dbRun(env, "UPDATE realtime_tracks SET close_pending = 2, updated_at = ? WHERE session_id = ? AND close_pending = 1", Date.now(), track.session_id);
    if (!claimed.meta?.changes) return;
    try {
      if (track.mid) await sfuRequest(env, `/sessions/${encodeURIComponent(track.session_id)}/tracks/close`, {
        method: "PUT", body: { tracks: [{ mid: track.mid }], force: true },
      });
      if (track.transport_channel_id != null) await sfuRequest(env, `/sessions/${encodeURIComponent(track.session_id)}/datachannels/close`, {
        method: "PUT", body: { dataChannels: [{ id: track.transport_channel_id }], force: true },
      });
      await dbRun(env, "DELETE FROM realtime_tracks WHERE session_id = ? AND close_pending = 2", track.session_id);
    } catch (error) {
      await dbRun(env, "UPDATE realtime_tracks SET close_pending = 1, updated_at = ? WHERE session_id = ? AND close_pending = 2", Date.now() + 30_000, track.session_id);
      throw error;
    }
  }));
  if (results.some((result) => result.status === "rejected")) {
    console.warn("Realtime track cleanup pending", { deviceId, count: tracks.length });
  }
}

async function scheduleRealtimeCleanup(env, deviceId, ctx) {
  const cleanup = cleanupRealtimeTracks(env, deviceId);
  if (ctx && typeof ctx.waitUntil === "function") {
    ctx.waitUntil(cleanup);
    return;
  }
  await cleanup;
}

async function deactivateRealtime(env, deviceId, generation, ctx, preserveViewers = false, onlyWithoutViewers = false) {
  const changed = await dbRun(env,
    `UPDATE realtime_streams SET desired_active = 0, generation = generation + 1, lease_until = 0, publisher_session_id = NULL, publisher_mid = NULL, publisher_connected_at = NULL, updated_at = ? WHERE device_id = ? AND generation = ?${onlyWithoutViewers ? " AND NOT EXISTS (SELECT 1 FROM realtime_viewer_leases v WHERE v.device_id = realtime_streams.device_id AND v.expires_at > ?)" : ""}`,
    ...[Date.now(), deviceId, Number(generation), ...(onlyWithoutViewers ? [Date.now()] : [])]);
  if (changed.meta?.changes) {
    await dbRun(env, "UPDATE realtime_tracks SET close_pending = 1 WHERE device_id = ? AND generation <= ?", deviceId, Number(generation));
    if (!preserveViewers) await dbRun(env, "DELETE FROM realtime_viewer_leases WHERE device_id = ? AND generation <= ?", deviceId, Number(generation));
  }
  await scheduleRealtimeCleanup(env, deviceId, ctx);
  if (changed.meta?.changes) await notifySignalHub(env, deviceId, { type: "realtime.changed" });
  return Boolean(changed.meta?.changes);
}

async function currentControlLease(env, deviceId) {
  return dbFirst(env, "SELECT * FROM device_control_leases WHERE device_id = ? AND expires_at > ?", deviceId, Date.now());
}

function controlLeaseJson(row, user) {
  if (!row) return { mode: "available", controller: null, isController: false };
  const isController = row.session_id === user.securitySessionId && user.role !== "viewer" && !user.nativeViewOnly;
  return {
    mode: isController ? "controller" : "view-only",
    isController,
    controller: { technicianId: row.technician_id, name: row.technician_name, acquiredAt: Number(row.acquired_at), expiresAt: Number(row.expires_at) },
  };
}

async function acquireControlLease(env, user, deviceId, force = false, knownLease = undefined) {
  await saas(env).requireFeature(user.workspaceId,"remoteView");
  await saas(env).requireFeature(user.workspaceId,"remoteControl");
  await saas(env).requireAccess(user.workspaceId || (await dbFirst(env,"SELECT workspace_id FROM technicians WHERE id=?",user.technicianId))?.workspace_id);
  await ownedDevice(env, user, deviceId, false, "control");
  const existing = knownLease === undefined ? await currentControlLease(env, deviceId) : knownLease;
  if (existing && existing.session_id !== user.securitySessionId && !(force && user.role === "administrator")) return controlLeaseJson(existing, user);
  const now = Date.now();
  const name = cleanText(user.name || user.email || "Technician", 100);
  const acquired = await dbWriteFirst(env, "INSERT INTO device_control_leases (device_id, session_id, technician_id, technician_name, acquired_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(device_id) DO UPDATE SET session_id = excluded.session_id, technician_id = excluded.technician_id, technician_name = excluded.technician_name, acquired_at = CASE WHEN device_control_leases.session_id = excluded.session_id THEN device_control_leases.acquired_at ELSE excluded.acquired_at END, last_seen_at = excluded.last_seen_at, expires_at = excluded.expires_at WHERE device_control_leases.session_id = excluded.session_id OR device_control_leases.expires_at <= ? OR ? = 1 RETURNING *", deviceId, user.securitySessionId, user.technicianId, name, now, now, now + CONTROL_LEASE_MS, now, force && user.role === "administrator" ? 1 : 0);
  if (acquired && (!existing || existing.session_id !== user.securitySessionId)) await writeAudit(env, { actorType: "admin", actorId: user.id, action: force ? "control.force_taken" : "control.acquired", targetType: "device", targetId: deviceId, detail: { technicianName: name } });
  return controlLeaseJson(acquired || await currentControlLease(env, deviceId), user);
}

async function controlLease(request, env, user, deviceId, action) {
  await ownedDevice(env,user,deviceId);
  if (action === "state") return json(controlLeaseJson(await currentControlLease(env, deviceId), user));
  if (action === "acquire") {
    await saas(env).requireFeature(user.workspaceId,"remoteView");
    await saas(env).requireFeature(user.workspaceId,"remoteControl");
    const body = await request.json().catch(() => ({}));
    return json(await acquireControlLease(env, user, deviceId, Boolean(body.force)));
  }
  if (action === "keepalive") {
    await saas(env).requireFeature(user.workspaceId,"remoteView");
    await saas(env).requireFeature(user.workspaceId,"remoteControl");
    await saas(env).requireAccess(user.workspaceId);
    const changed = await dbRun(env, "UPDATE device_control_leases SET last_seen_at = ?, expires_at = ? WHERE device_id = ? AND session_id = ? AND expires_at > ?", Date.now(), Date.now() + CONTROL_LEASE_MS, deviceId, user.securitySessionId, Date.now());
    if (!changed.meta?.changes) throw new HttpError(409, "Control belongs to another technician. Request or take control before sending input.");
    return json(controlLeaseJson(await currentControlLease(env, deviceId), user));
  }
  if (action === "release") {
    const released = await dbRun(env, "DELETE FROM device_control_leases WHERE device_id = ? AND session_id = ?", deviceId, user.securitySessionId);
    if (released.meta?.changes) await queueSafetyRelease(env, { deviceId, deviceName: "Remote device", actorId: user.id, actorType: "admin", reason: "control_released" });
    await writeAudit(env, { actorType: "admin", actorId: user.id, action: "control.released", targetType: "device", targetId: deviceId });
    return json({ mode: "available", controller: null, isController: false });
  }
  throw new HttpError(404, "Control-session action not found.");
}

async function requireControlLease(env, user, deviceId) {
  await saas(env).requireAccess(user.workspaceId || (await dbFirst(env,"SELECT workspace_id FROM technicians WHERE id=?",user.technicianId))?.workspace_id);
  const lease = await currentControlLease(env, deviceId);
  if (!lease || lease.session_id !== user.securitySessionId) throw new HttpError(409, lease ? `${lease.technician_name} currently controls this device. Open as view-only or take control as an administrator.` : "Acquire control before sending remote input.");
  await dbRun(env, "UPDATE device_control_leases SET last_seen_at = ?, expires_at = ? WHERE device_id = ? AND session_id = ?", Date.now(), Date.now() + CONTROL_LEASE_MS, deviceId, user.securitySessionId);
}

function expiredRealtimeViewersQuery(deviceId) {
  return { sql: "SELECT v.* FROM realtime_viewer_leases v LEFT JOIN security_sessions s ON s.id = v.security_session_id LEFT JOIN native_launch_sessions n ON n.id = substr(v.security_session_id, 8) WHERE v.device_id = ? AND (v.expires_at <= ? OR (v.security_session_id NOT LIKE 'native:%' AND (s.id IS NULL OR s.revoked_at IS NOT NULL OR s.expires_at <= ?)) OR (v.security_session_id LIKE 'native:%' AND (n.id IS NULL OR n.revoked_at IS NOT NULL OR n.session_expires_at <= ?)))", values: [deviceId, Date.now(), Date.now(), Date.now()] };
}
async function pruneRealtimeViewers(env, deviceId, knownExpired) {
  const query = expiredRealtimeViewersQuery(deviceId);
  const expired = knownExpired ?? await dbAll(env, query.sql, ...query.values);
  for (const viewer of expired) {
    if (viewer.subscriber_session_id) await dbRun(env, "UPDATE realtime_tracks SET close_pending = 1, updated_at = ? WHERE session_id = ? AND role = 'viewer'", Date.now(), viewer.subscriber_session_id);
    await dbRun(env, "DELETE FROM realtime_viewer_leases WHERE id = ?", viewer.id);
  }
  if (expired.length) {
    await dbRun(env, "UPDATE realtime_streams SET lease_until = 0 WHERE device_id = ? AND NOT EXISTS (SELECT 1 FROM realtime_viewer_leases WHERE device_id = ? AND expires_at > ?)", deviceId, deviceId, Date.now());
    for (const sessionId of new Set(expired.map((viewer) => viewer.security_session_id))) {
      const released = await dbRun(env, "DELETE FROM device_control_leases WHERE device_id = ? AND session_id = ? AND NOT EXISTS (SELECT 1 FROM realtime_viewer_leases WHERE device_id = ? AND security_session_id = ? AND expires_at > ?)", deviceId, sessionId, deviceId, sessionId, Date.now());
      if (released.meta?.changes) await queueSafetyRelease(env, { deviceId, deviceName: "Remote device", actorId: "system", actorType: "system", reason: "viewer_session_expired" });
    }
  }
  return expired.length > 0;
}

function realtimeViewerLimit(accounts) { return Math.min(100, Math.max(4, Number(accounts) * 2)); }

async function registerRealtimeViewer(env, user, deviceId, row, requestedId, attaching = false) {
  const viewerId = cleanText(requestedId, 100) || randomToken("view", 16);
  const now = Date.now();
  // Capacity and ownership are enforced by this one atomic statement. A failed
  // registration gets a diagnostic read; successful launches need no preflight.
  const supportGuard = user.supportAccess ? ` AND EXISTS (SELECT 1 FROM platform_support_grants
      WHERE workspace_id = ? AND owner_technician_id = ? AND expires_at > ?)` : "";
  // Recheck the stream at registration because control acquisition can outlive
  // the startup snapshot. Count prior viewers before inserting in the same batch.
  const registration = {
    sql: "INSERT INTO realtime_viewer_leases (id, device_id, owner_user_id, security_session_id, generation, expires_at, updated_at) SELECT ?, ?, ?, ?, ?, ?, ? WHERE ((SELECT COUNT(*) FROM realtime_viewer_leases WHERE device_id = ? AND expires_at > ?) < MIN(100, MAX(4, (SELECT COUNT(*) FROM technicians WHERE workspace_id = ? AND status = 'active') * 2)) OR EXISTS (SELECT 1 FROM realtime_viewer_leases WHERE id = ?)) AND EXISTS (SELECT 1 FROM realtime_streams WHERE device_id = ? AND generation = ? AND desired_active = 1 AND local_paused = 0 AND lease_until > ?)" + supportGuard + concurrentAdmissionSql + " ON CONFLICT(id) DO UPDATE SET generation = excluded.generation, expires_at = excluded.expires_at, updated_at = excluded.updated_at WHERE realtime_viewer_leases.device_id = excluded.device_id AND realtime_viewer_leases.owner_user_id = excluded.owner_user_id AND realtime_viewer_leases.security_session_id = excluded.security_session_id RETURNING id",
    values: [viewerId, deviceId, user.id, user.securitySessionId, row.generation, Math.min(now + REALTIME_LEASE_MS, user.supportAccess?.expires_at ?? Infinity), now, deviceId, now, user.workspaceId, viewerId, deviceId, row.generation, now, ...(user.supportAccess ? [user.workspaceId, user.technicianId, now] : []),deviceId,user.workspaceId,now,viewerId],
  };
  let registered, warmResume = false;
  if (attaching && row.publisher_connected_at) {
    const [prior, inserted] = await dbWriteBatch(env, [
      {sql: "SELECT 1 FROM realtime_viewer_leases WHERE device_id = ? AND generation = ? AND expires_at > ? LIMIT 1", values: [deviceId, row.generation, now]},
      registration,
    ]);
    registered = inserted.results?.[0];
    warmResume = !prior.results?.length;
  } else {
    registered = await dbWriteFirst(env, registration.sql, ...registration.values);
  }
  if (!registered) {
    const existing = await dbFirst(env, "SELECT device_id, owner_user_id, security_session_id FROM realtime_viewer_leases WHERE id = ?", viewerId);
    if (existing && (existing.device_id !== deviceId || existing.owner_user_id !== user.id || existing.security_session_id !== user.securitySessionId)) throw new HttpError(403, "This viewer belongs to another browser session.");
    throw new HttpError(409, "The viewer limit was reached or this viewer belongs to another session.");
  }
  if (user.supportAccess) await writeAudit(env, { actorType: "admin", actorId: user.id, action: "platform_support.viewer_opened", targetType: "device", targetId: deviceId });
  return { viewerId, warmResume };
}

async function requireRealtimeViewer(env, user, deviceId, viewerId) {
  const viewer = await dbFirst(env, "SELECT * FROM realtime_viewer_leases WHERE id = ? AND device_id = ? AND owner_user_id = ? AND security_session_id = ? AND expires_at > ?", cleanText(viewerId, 100), deviceId, user.id, user.securitySessionId, Date.now());
  if (!viewer) throw new HttpError(409, "This viewer expired or was disconnected. Reopen the remote screen.");
  return viewer;
}

async function startRealtime(request, env, user, deviceId, ctx) {
  await saas(env).requireFeature(user.workspaceId,"remoteView");
  await saas(env).requireAccess(user.workspaceId);
  const device = await ownedDevice(env, user, deviceId);
  if (!realtimeConfig(env).configured) throw new HttpError(503, "Cloudflare Realtime credentials must be configured before 60 FPS mode can start.");
  const body = await parseBody(request);
  const viewOnly = user.role === "viewer" || body.viewOnly === true;
  if (viewOnly && body.restartPublisher) throw new HttpError(403, "Acquire control before restarting video.");
  const startupReads = await dbReadBatch(env, [expiredRealtimeViewersQuery(deviceId), {sql: "SELECT * FROM device_control_leases WHERE device_id = ? AND expires_at > ?", values: [deviceId, Date.now()]},
    {sql: "SELECT * FROM realtime_streams WHERE device_id = ?", values: [deviceId]},
  ]);
  const pruned = await pruneRealtimeViewers(env, deviceId, startupReads[0].results || []);
  // Pruning may release control. Never use the earlier snapshot in that case.
  const initialControl = pruned ? await currentControlLease(env, deviceId) : startupReads[1].results?.[0] || null;
  let control = controlLeaseJson(initialControl, user);
  if (!viewOnly) {
    try { control = await acquireControlLease(env, user, deviceId, Boolean(body.forceControl), initialControl); }
    catch (error) { if (error.status !== 403) throw error; control = { ...control, isController: false, mode: "view-only" }; }
  }
  if (viewOnly) control = { ...control, isController: false, mode: "view-only" };
  const targetFps = [15, 30, 60].includes(Number(body.fps)) ? Number(body.fps) : 60;
  const maxWidth = [0, 960, 1280, 1600, 1920].includes(Number(body.maxWidth)) ? Number(body.maxWidth) : 1920;
  const monitorId = cleanText(body.monitorId || device.selected_monitor_id || "display-0", 64);
  if (monitorId === "all" && Number(String(device.agent_version).split(".")[0]) >= 2) throw new HttpError(400, "The native capture engine supports individual displays. Select a monitor; combined native capture is not implemented yet.");
  // Pruning may expire the stream, so discard that snapshot after any cleanup.
  let previous = (!pruned && startupReads[2].results?.[0]) || await ensureRealtimeRow(env, deviceId);
  if (realtimeActive(previous) && body.restartPublisher !== true) {
    const {viewerId, warmResume} = await registerRealtimeViewer(env, user, deviceId, previous, body.viewerId, warmIdleMs(env, device) > 0);
    await dbRun(env, "UPDATE realtime_streams SET lease_until = ? WHERE device_id = ? AND generation = ? AND desired_active = 1", Date.now() + REALTIME_LEASE_MS, deviceId, previous.generation);
    await notifySignalHub(env, deviceId, { type: "realtime.changed", generation: Number(previous.generation) });
    return json({ ok: true, viewerId, warmResume, generation: Number(previous.generation), targetFps: Number(previous.target_fps), maxWidth: Number(previous.max_width), monitorId: previous.monitor_id, status: control.isController ? "attached" : "view_only", control }, { status: 202 });
  }
  if (!viewOnly && !control.isController) throw new HttpError(409, "A technician with control must start or repair this screen stream.");
  if (previous.local_paused) throw new HttpError(409, "The customer paused remote support. They must resume it on their computer.");
  if (Date.now() - Number(previous.agent_seen_at) > AGENT_ONLINE_MS) throw new HttpError(409, "Install or open the updated RelayDesk realtime agent on this computer.");
  const monitors = safeParse(device.monitors_json, []);
  if (!monitors.some((monitor) => monitor.id === monitorId) && !(monitorId === "all" && monitors.length > 1)) throw new HttpError(400, "This monitor is no longer available. Refresh the device.");
  // Inactive rows need no generation bump. Concurrent launch/popup starts can
  // atomically compete for the same inactive generation and attach to the winner.
  if (previous.desired_active) {
    await deactivateRealtime(env, deviceId, previous.generation, ctx, body.restartPublisher === true);
    previous = await ensureRealtimeRow(env, deviceId);
  }
  const startupTime = Date.now();
  const [changed, streamResult] = await dbWriteBatch(env, [
    {sql: "UPDATE realtime_streams SET desired_active = 1, generation = generation + 1, target_fps = ?, max_width = ?, monitor_id = ?, publisher_session_id = NULL, publisher_mid = NULL, publisher_connected_at = NULL, last_error = NULL, updated_at = ?, lease_until = ? WHERE device_id = ? AND generation = ? AND desired_active = 0 AND local_paused = 0", values: [targetFps, maxWidth, monitorId, startupTime, startupTime + REALTIME_LEASE_MS, deviceId, previous.generation]},
    {sql: "SELECT * FROM realtime_streams WHERE device_id = ?", values: [deviceId]},
  ]);
  const row = streamResult.results?.[0];
  if (!realtimeActive(row)) throw new HttpError(409, "The stream changed while connecting. Reopen the viewer.");
  const {viewerId} = await registerRealtimeViewer(env, user, deviceId, row, body.viewerId);
  if (body.restartPublisher === true && changed.meta?.changes) await dbRun(env, "UPDATE realtime_viewer_leases SET generation = ? WHERE device_id = ?", row.generation, deviceId);
  if (!changed.meta?.changes) return json({ ok: true, viewerId, generation: Number(row.generation), targetFps: Number(row.target_fps), maxWidth: Number(row.max_width), monitorId: row.monitor_id, status: "attached", control }, { status: 202 });
  // Access, control and the viewer lease are confirmed. Wake capture now while
  // compatibility bookkeeping and the durable audit record finish below.
  await notifySignalHub(env, deviceId, { type: "realtime.changed", generation: Number(row.generation) });
  // Keep these durable writes on the request, in one atomic database round trip.
  await dbWriteBatch(env, [
    {sql: "UPDATE devices SET selected_monitor_id = ?, stream_width = ? WHERE id = ?", values: [monitorId, maxWidth, deviceId]},
    {sql: "INSERT INTO commands (id, device_id, actor_user_id, type, payload_json, status, created_at, attempts) VALUES (?, ?, ?, 'stream-config', ?, 'pending', ?, 0)", values: [randomToken("cmd", 10), deviceId, user.id, JSON.stringify({active: false, monitorId, maxWidth, quality: 72, fps: 4}), Date.now()]},
    {sql: "INSERT INTO audit_events (id, actor_type, actor_id, action, target_type, target_id, detail_json, created_at, workspace_id) VALUES (?, 'admin', ?, 'realtime.started', 'device', ?, ?, ?, ?)", values: [randomToken("evt", 10), user.id, deviceId, JSON.stringify({targetFps, maxWidth, monitorId}), Date.now(), device.workspace_id]},
  ]);
  return json({ ok: true, viewerId, generation: Number(row.generation), targetFps, maxWidth, monitorId, status: "waiting_for_agent", control }, { status: 202 });
}

async function switchRealtimeMonitor(request, env, user, deviceId) {
  const body = await parseBody(request);
  const viewOnly = body.viewOnly === true;
  const device = await ownedDevice(env, user, deviceId, false, viewOnly ? "view" : "control");
  let viewer;
  if (viewOnly) {
    await saas(env).requireFeature(user.workspaceId, "remoteView");
    await saas(env).requireAccess(user.workspaceId);
    viewer = await requireRealtimeViewer(env, user, deviceId, body.viewerId);
  } else {
    await requireControlLease(env, user, deviceId);
  }
  const row = await ensureRealtimeRow(env, deviceId);
  if (!realtimeActive(row)) throw new HttpError(409, "Start the remote screen before switching monitors.");
  if (viewer && Number(viewer.generation) !== Number(row.generation)) throw new HttpError(409, "This viewer is connected to an older screen session. Reopen the remote screen.");
  const monitorId = cleanText(body.monitorId, 64);
  if (monitorId === "all" && Number(String(device.agent_version).split(".")[0]) >= 2) throw new HttpError(400, "Select an individual monitor for the native capture engine.");
  const monitors = safeParse(device.monitors_json, []);
  if (!monitors.some((monitor) => monitor.id === monitorId) && !(monitorId === "all" && monitors.length > 1)) throw new HttpError(400, "This monitor is no longer available.");
  const now = Date.now();
  const revision = Math.max(now, Number(row.updated_at || 0) + 1);
  // One device publishes one display. A read-only viewer can change it only
  // while it is the sole viewer and nobody holds the input control lease.
  const viewerGuard = viewer ? ` AND EXISTS (SELECT 1 FROM realtime_viewer_leases
      WHERE id = ? AND device_id = realtime_streams.device_id AND generation = realtime_streams.generation AND expires_at > ?)
    AND NOT EXISTS (SELECT 1 FROM realtime_viewer_leases
      WHERE device_id = realtime_streams.device_id AND generation = realtime_streams.generation AND id != ? AND expires_at > ?)
    AND NOT EXISTS (SELECT 1 FROM device_control_leases
      WHERE device_id = realtime_streams.device_id AND expires_at > ?)` : "";
  const [changed] = await dbWriteBatch(env, [
    {sql: "UPDATE realtime_streams SET monitor_id = ?, updated_at = ? WHERE device_id = ? AND generation = ? AND desired_active = 1 AND updated_at = ?" + viewerGuard, values: [monitorId, revision, deviceId, row.generation, row.updated_at, ...(viewer ? [viewer.id, now, viewer.id, now, now] : [])]},
    {sql: "UPDATE devices SET selected_monitor_id = ? WHERE id = ? AND changes() = 1 AND EXISTS (SELECT 1 FROM realtime_streams WHERE device_id = ? AND generation = ? AND updated_at = ?)", values: [monitorId, deviceId, deviceId, row.generation, revision]},
    {sql: "INSERT INTO audit_events (id, actor_type, actor_id, action, target_type, target_id, detail_json, created_at, workspace_id) SELECT ?, 'admin', ?, 'realtime.monitor_switched', 'device', ?, ?, ?, ? WHERE changes() = 1 AND EXISTS (SELECT 1 FROM realtime_streams WHERE device_id = ? AND generation = ? AND updated_at = ?)", values: [randomToken("evt", 10), user.id, deviceId, JSON.stringify({monitorId, seamless: true, revision}), revision, device.workspace_id, deviceId, row.generation, revision]},
  ]);
  if (!changed.meta?.changes) throw new HttpError(409, viewer
    ? "View-only monitor switching requires a current connection and no other active viewer or controller."
    : "The stream changed while switching screens. Try again.");
  const notified = await notifySignalHub(env, deviceId, { type: "realtime.changed", generation: Number(row.generation), monitorId, monitorRevision: revision });
  return json({ ok: true, generation: Number(row.generation), monitorId, monitorRevision: revision, captureConfirmation: compareVersions(device.agent_version || "0", "2.6.16") >= 0, notified, status: "switching_track" });
}

async function stopRealtime(request, env, user, deviceId, ctx) {
  const closingAt=Date.now();
  const device = await ownedDevice(env, user, deviceId);
  const row = await ensureRealtimeRow(env, deviceId);
  const body = await parseBody(request);
  if (body.generation != null && Number(body.generation) !== Number(row.generation)) return json({ ok: true, stale: true, safetyReleased: false });
  await pruneRealtimeViewers(env, deviceId);
  if (body.viewerId) {
    const viewer = await dbFirst(env, "SELECT * FROM realtime_viewer_leases WHERE id = ? AND device_id = ? AND owner_user_id = ? AND security_session_id = ?", cleanText(body.viewerId, 100), deviceId, user.id, user.securitySessionId);
    if (!viewer) return json({ ok: true, stale: true, safetyReleased: false });
    if (viewer.subscriber_session_id) await dbRun(env, "UPDATE realtime_tracks SET close_pending = 1, updated_at = ? WHERE session_id = ? AND role = 'viewer'", Date.now(), viewer.subscriber_session_id);
    await dbRun(env, "DELETE FROM realtime_viewer_leases WHERE id = ?", viewer.id);
  } else {
    // Compatibility for older clients: they may stop only a stream they control,
    // and never one with a registered modern viewer.
    await requireControlLease(env, user, deviceId);
    const modern = await dbFirst(env, "SELECT COUNT(*) AS n FROM realtime_viewer_leases WHERE device_id = ?", deviceId);
    if (Number(modern.n)) throw new HttpError(409, "Close this viewer using its session identifier.");
  }
  const remaining = await dbFirst(env, "SELECT COUNT(*) AS n, SUM(CASE WHEN security_session_id = ? THEN 1 ELSE 0 END) AS own FROM realtime_viewer_leases WHERE device_id = ? AND expires_at > ?", user.securitySessionId, deviceId, Date.now());
  const lastViewer = Number(remaining.n) === 0;
  const warmMs = body.viewerId && realtimeActive(row) && row.publisher_connected_at && !row.last_error ? warmIdleMs(env, device) : 0;
  let standby = false;
  if (lastViewer && warmMs > 0) {
    const retained = await dbRun(env, "UPDATE realtime_streams SET lease_until = ?, updated_at = ? WHERE device_id = ? AND generation = ? AND desired_active = 1 AND NOT EXISTS (SELECT 1 FROM realtime_viewer_leases WHERE device_id = ? AND expires_at > ?)", Date.now() + warmMs, Date.now(), deviceId, row.generation, deviceId, Date.now());
    standby = Boolean(retained.meta?.changes);
    if (standby) await notifySignalHub(env, deviceId, { type: "realtime.changed", generation: Number(row.generation) });
  }
  const stopped = lastViewer && !standby && await deactivateRealtime(env, deviceId, row.generation, ctx, false, true);
  const lease = await currentControlLease(env, deviceId);
  // A replacement viewer can join between the count above and this write.
  // A late close must never take its input lease away.
  const releaseControl = !Number(remaining.own) && lease?.session_id === user.securitySessionId &&
    Boolean((await dbRun(env,`DELETE FROM device_control_leases WHERE device_id=? AND session_id=? AND last_seen_at<=?
      AND NOT EXISTS (SELECT 1 FROM realtime_viewer_leases v WHERE v.device_id=device_control_leases.device_id
        AND v.security_session_id=device_control_leases.session_id AND v.expires_at>?)`,
      deviceId,user.securitySessionId,closingAt,Date.now())).meta?.changes);
  const safetyReleased = (lastViewer || releaseControl) && body.preserveSafety !== true;
  if (safetyReleased) {
    await queueSafetyRelease(env, {
      deviceId,
      deviceName: device.name,
      actorId: user.id,
      actorType: "admin",
      reason: "viewer_closed",
    });
  }
  if (!stopped) await scheduleRealtimeCleanup(env, deviceId, ctx);
  await writeAudit(env, { actorType: "admin", actorId: user.id, action: "realtime.stopped", targetType: "device", targetId: deviceId });
  return json({ ok: true, streamStopped: Boolean(stopped), warmStandby: standby, safetyReleased: Boolean(safetyReleased) });
}

function monitorCaptureState(row) {
  if (!row.publisher_connected_at || !row.monitor_ready_revision || row.monitor_ready_revision !== row.updated_at) return null;
  return {type:"monitor.capture_ready",generation:Number(row.generation),monitorId:row.monitor_id,monitorRevision:Number(row.monitor_ready_revision)};
}

async function adminRealtimeState(env, user, deviceId, startupOnly = false) {
  const device = await ownedDevice(env, user, deviceId);
  if (startupOnly) {
    const snapshot=await dbFirst(env, `SELECT r.*,
      CASE WHEN c.device_id IS NOT NULL THEN json_object('session_id',c.session_id,'technician_id',c.technician_id,'technician_name',c.technician_name,'acquired_at',c.acquired_at,'expires_at',c.expires_at) END AS control_json
      FROM realtime_streams r LEFT JOIN device_control_leases c ON c.device_id=r.device_id AND c.expires_at>?
      WHERE r.device_id=?`,Date.now(),deviceId);
    const row=snapshot||await ensureRealtimeRow(env,deviceId);
    return json({desiredActive: realtimeActive(row), localPaused: Boolean(row.local_paused), generation: Number(row.generation), publisherReady: Boolean(realtimeActive(row) && row.publisher_session_id && row.publisher_connected_at && row.quality_profile !== "standby"), publisherSessionId: row.publisher_session_id || null, lastError: row.last_error || null, monitorCapture: monitorCaptureState(row), control: controlLeaseJson(safeParse(snapshot?.control_json,null), user)});
  }
  const row = await ensureRealtimeRow(env, deviceId);
  const diagnostics = safeParse(device.diagnostics_json, {});
  const controllerMajorVersion = Number(String(device.agent_version || "").split(".")[0]);
  const latestAgentVersion = latestVersionForDevice(device, env);
  const [lease, safetyCommands, viewers] = await Promise.all([
    currentControlLease(env, deviceId),
    dbAll(env, "SELECT id, type, status, result_json, created_at, completed_at FROM commands WHERE device_id = ? AND type IN ('privacy-screen','local-input') ORDER BY created_at DESC LIMIT 8", deviceId),
    dbFirst(env, "SELECT COUNT(*) AS n FROM realtime_viewer_leases WHERE device_id = ? AND generation = ? AND expires_at > ?", deviceId, row.generation, Date.now()),
  ]);
  const latestSafety = {};
  for (const command of safetyCommands) if (!latestSafety[command.type]) latestSafety[command.type] = { id: command.id, status: command.status, result: safeParse(command.result_json, {}), createdAt: Number(command.created_at), completedAt: command.completed_at ? Number(command.completed_at) : null };
  return json({
    configured: realtimeConfig(env).configured,
    turnConfigured: turnConfig(env).configured,
    controllerOnline: Date.now() - Number(device.last_seen_at || 0) < AGENT_ONLINE_MS,
    controllerVersion: device.agent_version || null,
    nativeFallbackAvailable: Number.isFinite(controllerMajorVersion) && controllerMajorVersion >= 2,
    automaticUpdateConfigured: controllerMajorVersion < 2 || (nativeRelease(env).configured && compareVersions(nativeRelease(env).version, latestAgentVersion) >= 0),
    latestAgentVersion,
    updateAvailable: versionIsOlder(device.agent_version, latestAgentVersion),
    desiredActive: realtimeActive(row),
    agentOnline: Date.now() - Number(row.agent_seen_at) < AGENT_ONLINE_MS,
    localPaused: Boolean(row.local_paused),
    generation: Number(row.generation),
    targetFps: Number(row.target_fps),
    maxWidth: Number(row.max_width),
    monitorId: row.monitor_id,
    monitorCapture: monitorCaptureState(row),
    warmStandby: Boolean(realtimeActive(row) && row.publisher_connected_at && Number(viewers.n) === 0 && warmIdleMs(env, device) > 0),
    publisherReady: Boolean(realtimeActive(row) && row.publisher_session_id && row.publisher_connected_at && row.quality_profile !== "standby"),
    publisherSessionId: row.publisher_session_id || null,
    publisherConnectedAt: row.publisher_connected_at ? Number(row.publisher_connected_at) : null,
    lastError: row.last_error || null,
    control: controlLeaseJson(lease, user),
    safety: { privacy: latestSafety["privacy-screen"] || null, localInput: latestSafety["local-input"] || null },
    diagnostics: { controller: diagnostics.controller || null, autoHd: diagnostics.autoHd || null, update: diagnostics.update || null, generatedAt: diagnostics.generatedAt || null },
    nativeTelemetry: row.telemetry_at ? {
      fps: Number(row.actual_fps || 0), width: Number(row.actual_width || 0), height: Number(row.actual_height || 0),
      bitrateKbps: Number(row.actual_bitrate_kbps || 0), qualityProfile: row.quality_profile || null,
      transportPath: row.transport_path || null, updatedAt: Number(row.telemetry_at),
    } : null,
  });
}

async function viewerConnectionSnapshot(env,user,deviceId,viewerId,subscriberId="") {
  const row=await dbFirst(env, `SELECT v.*,
    CASE WHEN r.device_id IS NOT NULL THEN json_object('generation',r.generation,'desired_active',r.desired_active,'local_paused',r.local_paused,'lease_until',r.lease_until,'publisher_session_id',r.publisher_session_id,'publisher_connected_at',r.publisher_connected_at,'quality_profile',r.quality_profile) END AS stream_json,
    CASE WHEN t.session_id IS NOT NULL THEN json_object('session_id',t.session_id,'device_id',t.device_id,'owner_user_id',t.owner_user_id,'generation',t.generation,'role',t.role,'mid',t.mid,'close_pending',t.close_pending,'transport_channel_id',t.transport_channel_id,'transport_state',t.transport_state) END AS track_json,
    (SELECT COUNT(*) FROM realtime_tracks n WHERE n.device_id=v.device_id AND n.role='viewer' AND n.close_pending=0) AS viewer_count,
    (SELECT COUNT(*) FROM technicians WHERE workspace_id=? AND status='active') AS active_accounts
    FROM realtime_viewer_leases v LEFT JOIN realtime_streams r ON r.device_id=v.device_id
    LEFT JOIN realtime_tracks t ON t.session_id=?
    WHERE v.id=? AND v.device_id=? AND v.owner_user_id=? AND v.security_session_id=? AND v.expires_at>?`,user.workspaceId,subscriberId,cleanText(viewerId,100),deviceId,user.id,user.securitySessionId,Date.now());
  if(!row)throw new HttpError(409,"This viewer expired or was disconnected. Reopen the remote screen.");
  const {stream_json,track_json,viewer_count,active_accounts,...viewer}=row;
  const stream=safeParse(stream_json,null);
  if(!stream)throw new HttpError(409,"This screen stream was replaced. Reopen the remote screen.");
  return {viewer,stream,track:safeParse(track_json,null),viewerCount:Number(viewer_count),viewerLimit:realtimeViewerLimit(active_accounts)};
}

async function prepareViewerTransport(env, user, deviceId, viewer, row, ctx, viewerCount, viewerLimit) {
  if (viewerCount >= viewerLimit) throw new HttpError(409, "Close another viewer before opening more connections.");
  const session = await sfuRequest(env, "/sessions/new");
  if (!session.sessionId) throw new HttpError(502, "Cloudflare did not create a receiving session.");
  const reserved = await dbRun(env, "INSERT INTO realtime_tracks (session_id, device_id, owner_user_id, generation, role, mid, transport_state, updated_at) SELECT ?, ?, ?, ?, 'viewer', '', 1, ? WHERE (SELECT COUNT(*) FROM realtime_tracks WHERE device_id = ? AND role = 'viewer' AND close_pending = 0) < ?", session.sessionId, deviceId, user.id, row.generation, Date.now(), deviceId, viewerLimit);
  if (!reserved.meta?.changes) throw new HttpError(409, "Close another viewer before opening more connections.");
  try {
    const transport = await sfuRequest(env, `/sessions/${encodeURIComponent(session.sessionId)}/datachannels/establish`, { body: { dataChannel: { location: "remote", dataChannelName: "server-events" } } });
    const channelId = transport.dataChannel?.id;
    if (!Number.isInteger(channelId) || channelId < 0 || channelId > 65534) throw new HttpError(502, "Cloudflare returned an incomplete browser transport.");
    if (transport.sessionDescription?.type !== "offer" || !transport.sessionDescription.sdp) throw new HttpError(502, "Cloudflare returned an incomplete browser transport offer.");
    const now = Date.now();
    const operations = [
      {sql: "UPDATE realtime_tracks SET transport_channel_id = ?, updated_at = ? WHERE session_id = ? AND device_id = ? AND owner_user_id = ? AND role = 'viewer' AND transport_state = 1 AND close_pending = 0", values: [channelId, now, session.sessionId, deviceId, user.id]},
      {sql: "UPDATE realtime_viewer_leases SET subscriber_session_id = ?, updated_at = ? WHERE id = ? AND device_id = ? AND owner_user_id = ? AND security_session_id = ? AND expires_at > ? AND generation = ? AND subscriber_session_id IS ? AND EXISTS (SELECT 1 FROM realtime_streams WHERE device_id = ? AND generation = ? AND desired_active = 1 AND local_paused = 0 AND lease_until > ?) AND EXISTS (SELECT 1 FROM realtime_tracks WHERE session_id = ? AND device_id = ? AND owner_user_id = ? AND transport_state = 1 AND close_pending = 0 AND transport_channel_id = ?)", values: [session.sessionId, now, viewer.id, deviceId, user.id, user.securitySessionId, now, row.generation, viewer.subscriber_session_id, deviceId, row.generation, now, session.sessionId, deviceId, user.id, channelId]},
    ];
    if (viewer.subscriber_session_id) operations.push({sql: "UPDATE realtime_tracks SET close_pending = 1, updated_at = ? WHERE session_id = ? AND role = 'viewer' AND EXISTS (SELECT 1 FROM realtime_viewer_leases WHERE id = ? AND subscriber_session_id = ?)", values: [now, viewer.subscriber_session_id, viewer.id, session.sessionId]});
    const [, assigned] = await dbWriteBatch(env, operations);
    if (!assigned.meta?.changes) throw new HttpError(409, "This viewer closed or changed while preparing its connection.");
    await scheduleRealtimeCleanup(env, deviceId, ctx);
    return json({ preparedSessionId: session.sessionId, preparedAt: Date.now(), dataChannelId: channelId, sessionDescription: transport.sessionDescription });
  } catch (error) {
    await dbRun(env, "UPDATE realtime_tracks SET close_pending = 1, updated_at = ? WHERE session_id = ?", Date.now(), session.sessionId);
    await scheduleRealtimeCleanup(env, deviceId, ctx);
    throw error;
  }
}

async function subscribeRealtime(request, env, user, deviceId, ctx) {
  await saas(env).requireFeature(user.workspaceId,"remoteView");
  await saas(env).requireAccess(user.workspaceId);
  await ownedDevice(env, user, deviceId);
  const body = await parseBody(request);
  const prepared=cleanText(body.preparedSessionId,200);
  const snapshot=await viewerConnectionSnapshot(env,user,deviceId,body.viewerId,prepared);
  const {viewer,stream:row}=snapshot;
  if (body.prepareOnly === true) {
    if (!realtimeActive(row)) throw new HttpError(409, "Start the viewer before preparing its connection.");
    if (body.transport === true) return prepareViewerTransport(env, user, deviceId, viewer, row, ctx, snapshot.viewerCount, snapshot.viewerLimit);
    const session = await sfuRequest(env, "/sessions/new");
    if (!session.sessionId) throw new HttpError(502, "Cloudflare did not create a receiving session.");
    const assigned = await dbRun(env, "UPDATE realtime_viewer_leases SET subscriber_session_id = ?, updated_at = ? WHERE id = ? AND expires_at > ?", session.sessionId, Date.now(), viewer.id, Date.now());
    if (!assigned.meta?.changes) throw new HttpError(409, "This viewer closed while preparing its connection.");
    return json({ preparedSessionId: session.sessionId, preparedAt: Date.now() });
  }
  if (!realtimeActive(row) || !row.publisher_session_id || !row.publisher_connected_at || row.quality_profile === "standby") throw new HttpError(409, "The realtime agent is still preparing the screen stream.");
  if (prepared && prepared !== viewer.subscriber_session_id) throw new HttpError(403, "This receiving session belongs to another viewer.");
  const transport = snapshot.track;
  if (transport && (transport.role !== "viewer" || transport.mid || transport.transport_channel_id == null || transport.transport_state !== 2 || transport.close_pending || transport.owner_user_id !== user.id || transport.device_id !== deviceId || transport.generation !== row.generation)) throw new HttpError(409, "This receiving session was already subscribed or replaced. Reconnect the viewer.");
  if (!transport && snapshot.viewerCount >= snapshot.viewerLimit) throw new HttpError(409, "Close another viewer before opening more connections.");
  if (transport) {
    const claim = await dbRun(env, "UPDATE realtime_tracks SET transport_state = 3, updated_at = ? WHERE session_id = ? AND transport_state = 2 AND close_pending = 0", Date.now(), prepared);
    if (!claim.meta?.changes) throw new HttpError(409, "This connection is already negotiating. Reconnect the viewer.");
  }
  let session = prepared ? { sessionId: prepared } : await sfuRequest(env, "/sessions/new");
  if (!session.sessionId) throw new HttpError(502, "Cloudflare Realtime did not create a subscriber session.");
  const pull = () => sfuRequest(env, `/sessions/${encodeURIComponent(session.sessionId)}/tracks/new`, {
    body: { tracks: [{ location: "remote", sessionId: row.publisher_session_id, trackName: "screen" }] },
  });
  let subscription;
  try { subscription = await pull(); }
  catch (error) {
    // A confirmed expired allocation is safe to replace; uncertain mutations are never retried here.
    if (transport || !prepared || error.sfuStatus !== 410 || error.sfuCode !== "session_error") throw error;
    session = await sfuRequest(env, "/sessions/new");
    if (!session.sessionId) throw new HttpError(502, "Cloudflare did not create a replacement receiving session.");
    subscription = await pull();
  }
  const result = subscription.tracks?.[0];
  if (result?.mid == null || subscription.sessionDescription?.type !== "offer") throw new HttpError(502, "Cloudflare returned an incomplete subscription.");
  const now = Date.now();
  const trackWrite = transport
    ? {sql: "UPDATE realtime_tracks SET mid = ?, transport_state = 4, updated_at = ? WHERE session_id = ? AND device_id = ? AND owner_user_id = ? AND transport_state = 3 AND close_pending = 0", values: [String(result.mid), now, session.sessionId, deviceId, user.id]}
    : {sql: "INSERT INTO realtime_tracks (session_id, device_id, owner_user_id, generation, role, mid, updated_at) VALUES (?, ?, ?, ?, 'viewer', ?, ?)", values: [session.sessionId, deviceId, user.id, row.generation, String(result.mid), now]};
  // Check the current publication and viewer in the same transaction as the
  // assignment. A slow SFU response cannot overwrite a newer receiver.
  const [, assigned] = await dbWriteBatch(env, [trackWrite, {
    sql: "UPDATE realtime_viewer_leases SET subscriber_session_id = ?, generation = ?, updated_at = ? WHERE id = ? AND device_id = ? AND owner_user_id = ? AND security_session_id = ? AND expires_at > ? AND generation = ? AND subscriber_session_id IS ? AND EXISTS (SELECT 1 FROM realtime_streams WHERE device_id = ? AND generation = ? AND publisher_session_id = ? AND desired_active = 1 AND local_paused = 0 AND lease_until > ?) AND EXISTS (SELECT 1 FROM realtime_tracks WHERE session_id = ? AND device_id = ? AND owner_user_id = ? AND generation = ? AND role = 'viewer' AND close_pending = 0 AND mid = ?)",
    values: [session.sessionId, row.generation, now, viewer.id, deviceId, user.id, user.securitySessionId, now, viewer.generation, viewer.subscriber_session_id, deviceId, row.generation, row.publisher_session_id, now, session.sessionId, deviceId, user.id, row.generation, String(result.mid)],
  }]);
  if (!assigned.meta?.changes) {
    await dbRun(env, "UPDATE realtime_tracks SET close_pending = 1 WHERE session_id = ? AND device_id = ? AND owner_user_id = ?", session.sessionId, deviceId, user.id);
    await scheduleRealtimeCleanup(env, deviceId, ctx);
    throw new HttpError(409, "This stream or viewer changed while connecting. Reconnect the viewer.");
  }
  return json({ subscriberSessionId: session.sessionId, sessionDescription: subscription.sessionDescription, publisherSessionId: row.publisher_session_id });
}

async function answerRealtime(request, env, user, deviceId) {
  await ownedDevice(env, user, deviceId);
  const body = await parseBody(request);
  const subscriberSessionId = cleanText(body.subscriberSessionId, 200);
  const description = body.sessionDescription;
  if (!subscriberSessionId || description?.type !== "answer" || typeof description?.sdp !== "string" || !description.sdp) throw new HttpError(400, "A valid realtime answer is required.");
  if (description.sdp.length > 60_000) throw new HttpError(413, "The video negotiation answer exceeds the size limit. Save viewer diagnostics.");
  const {viewer,stream,track}=await viewerConnectionSnapshot(env,user,deviceId,body.viewerId,subscriberSessionId);
  if (!track || track.device_id!==deviceId || track.owner_user_id!==user.id || track.role!=="viewer" || track.close_pending || viewer.subscriber_session_id !== subscriberSessionId) throw new HttpError(403, "This subscriber session is not authorized for this viewer.");
  if (!realtimeActive(stream) || track.generation !== stream.generation) throw new HttpError(409, "This stream was replaced. Reconnect the viewer.");
  if (body.transportOnly === true) {
    if (track.mid || track.transport_channel_id == null || track.transport_state !== 1) throw new HttpError(409, "This browser transport is already negotiating.");
    const claimed = await dbRun(env, "UPDATE realtime_tracks SET transport_state = 5, updated_at = ? WHERE session_id = ? AND transport_state = 1 AND close_pending = 0", Date.now(), subscriberSessionId);
    if (!claimed.meta?.changes) throw new HttpError(409, "This browser transport is already negotiating.");
  } else if (!track.mid) throw new HttpError(409, "Attach the screen before answering its video offer.");
  await sfuRequest(env, `/sessions/${encodeURIComponent(subscriberSessionId)}/renegotiate`, {
    method: "PUT",
    body: { sessionDescription: { type: "answer", sdp: description.sdp } },
  });
  if (body.transportOnly === true) {
    const accepted = await dbRun(env, "UPDATE realtime_tracks SET transport_state = 2, updated_at = ? WHERE session_id = ? AND transport_state = 5 AND close_pending = 0", Date.now(), subscriberSessionId);
    if (!accepted.meta?.changes) throw new HttpError(409, "This browser transport closed while connecting.");
  }
  return json({ ok: true });
}

async function keepRealtimeAlive(request, env, user, deviceId) {
  await saas(env).requireFeature(user.workspaceId,"remoteView");
  await saas(env).requireAccess(user.workspaceId);
  await ownedDevice(env, user, deviceId);
  const body = await parseBody(request);
  await requireRealtimeViewer(env, user, deviceId, body.viewerId);
  const now=Date.now(),generation=Number(body.generation),viewerId=cleanText(body.viewerId,100);
  const alive="EXISTS(SELECT 1 FROM realtime_streams r WHERE r.device_id=? AND r.generation=? AND r.desired_active=1 AND r.local_paused=0 AND r.lease_until>?)";
  const [result,renewal]=await dbWriteBatch(env,[
    {sql:"UPDATE realtime_streams SET lease_until = ? WHERE device_id = ? AND generation = ? AND desired_active = 1 AND local_paused = 0 AND lease_until > ?",values:[now+REALTIME_LEASE_MS,deviceId,generation,now]},
    {sql:"UPDATE realtime_viewer_leases SET expires_at = ?, updated_at = ? WHERE id = ? AND expires_at > ? AND "+alive+concurrentAdmissionSql,values:[Math.min(now+REALTIME_LEASE_MS,user.supportAccess?.expires_at??Infinity),now,viewerId,now,deviceId,generation,now,deviceId,user.workspaceId,now,viewerId]},
    {sql:"UPDATE device_control_leases SET last_seen_at = ?, expires_at = ? WHERE device_id = ? AND session_id = ? AND expires_at > ? AND "+alive,values:[now,now+CONTROL_LEASE_MS,deviceId,user.securitySessionId,now,deviceId,generation,now]},
  ]);
  if (!renewal.meta?.changes && result.meta?.changes) throw new HttpError(409, "The workspace viewer limit was reached or the viewer expired. Close another session before reconnecting.");
  if (!result.meta?.changes) throw new HttpError(409, "Screen sharing stopped or was paused on the customer computer. Start a new view after they resume support.");
  if (body.fps != null || body.maxWidth != null) {
    await ownedDevice(env, user, deviceId, false, "control");
    await requireControlLease(env, user, deviceId);
    const fps = [30, 60].includes(Number(body.fps)) ? Number(body.fps) : null;
    const width = [0, 960, 1280, 1600, 1920].includes(Number(body.maxWidth)) ? Number(body.maxWidth) : null;
    if (fps == null || width == null) throw new HttpError(400, "Choose a supported video FPS and resolution limit.");
    // Keep the selection revision stable while adaptive quality changes. The
    // native capture acknowledgement is scoped to updated_at, not profile changes.
    await dbRun(env, "UPDATE realtime_streams SET target_fps = ?, max_width = ? WHERE device_id = ? AND generation = ? AND desired_active = 1", fps, width, deviceId, Number(body.generation));
  }
  return adminRealtimeState(env, user, deviceId, body.summaryOnly === true);
}

async function closeRealtimeViewer(request, env, user, deviceId, ctx) {
  await ownedDevice(env, user, deviceId);
  const body = await parseBody(request);
  const subscriber = cleanText(body.subscriberSessionId, 200);
  const associated = await dbFirst(env, "SELECT * FROM realtime_viewer_leases WHERE subscriber_session_id = ? AND device_id = ?", subscriber, deviceId);
  if (associated && (associated.security_session_id !== user.securitySessionId || associated.owner_user_id !== user.id)) throw new HttpError(403, "This subscriber belongs to another browser session.");
  await dbRun(env, "UPDATE realtime_tracks SET close_pending = 1, updated_at = ? WHERE session_id = ? AND device_id = ? AND owner_user_id = ? AND role = 'viewer'", Date.now(), subscriber, deviceId, user.id);
  await scheduleRealtimeCleanup(env, deviceId, ctx);
  return json({ ok: true });
}

function validateCommand(type, rawPayload) {
  const payload = rawPayload && typeof rawPayload === "object" ? rawPayload : {};
  if (type === "screenshot-request") return {};
  if (type === "diagnose-repair") return {};
  if (type === "system-restart" || type === "system-shutdown") return { delaySeconds: Math.round(clamp(payload.delaySeconds, 30, 300, 60)), localCancelAvailable: true };
  if (type === "stream-config") {
    return {
      active: Boolean(payload.active),
      monitorId: cleanText(payload.monitorId || "display-0", 64),
      maxWidth: [0, 960, 1280, 1600, 1920].includes(Number(payload.maxWidth)) ? Number(payload.maxWidth) : 1280,
      quality: Math.round(clamp(payload.quality, 35, 92, 72)),
      fps: [1, 2, 4, 8].includes(Number(payload.fps)) ? Number(payload.fps) : 4,
    };
  }
  if (type === "input") {
    const action = cleanText(payload.action, 20);
    if (["click", "move", "down", "up", "double-click"].includes(action)) {
      return {
        action,
        button: ["left", "right", "middle"].includes(payload.button) ? payload.button : "left",
        x: clamp(payload.x, 0, 1, 0.5),
        y: clamp(payload.y, 0, 1, 0.5),
      };
    }
    if (action === "wheel") return { action, deltaX: Math.round(clamp(payload.deltaX, -2400, 2400, 0)), deltaY: Math.round(clamp(payload.deltaY, -2400, 2400, 0)) };
    if (action === "type") return { action, text: String(payload.text || "").slice(0, 2000) };
    if (action === "key" || action === "key-state") {
      const key = cleanText(payload.key, 24).toUpperCase();
      const supported = ["OEM_1","OEM_PLUS","OEM_COMMA","OEM_MINUS","OEM_PERIOD","OEM_2","OEM_3","OEM_4","OEM_5","OEM_6","OEM_7","ENTER", "TAB", "ESC", "BACKSPACE", "DELETE", "INSERT", "HOME", "END", "PAGEUP", "PAGEDOWN", "UP", "DOWN", "LEFT", "RIGHT", "SPACE", "CTRL+C", "CTRL+V", "CTRL+A", "CTRL+X", "ALT+TAB", "WIN", "CTRL", "ALT", "SHIFT", ...Array.from({ length: 12 }, (_, index) => `F${index + 1}`)];
      if (!supported.includes(key) && !/^[A-Z0-9]$/.test(key)) {
        throw new HttpError(400, "Unsupported keyboard command.");
      }
      return { action, key, pressed: action === "key-state" ? Boolean(payload.pressed) : undefined };
    }
    throw new HttpError(400, "Unsupported input action.");
  }
  if (type === "secure-attention") return {};
  if (type === "operation-run") {
    const operationId = cleanText(payload.operationId, 100);
    const operationType = cleanText(payload.operationType, 80);
    const timeoutSeconds = Math.round(clamp(payload.timeoutSeconds, 5, 120, 60));
    if (!operationId || !operationType) throw new HttpError(400, "A valid operation job is required.");
    return { operationId, operationType, timeoutSeconds };
  }
  if (type === "wake-on-lan") {
    const macAddress = cleanText(payload.macAddress, 32).toUpperCase();
    const broadcastAddress = cleanText(payload.broadcastAddress || "255.255.255.255", 80);
    const attemptId = cleanText(payload.attemptId, 100);
    if (!/^([0-9A-F]{2}[:-]){5}[0-9A-F]{2}$/.test(macAddress) || !/^(?:\d{1,3}\.){3}\d{1,3}$/.test(broadcastAddress) || !attemptId) throw new HttpError(400, "Valid Wake-on-LAN settings are required.");
    return { macAddress, broadcastAddress, attemptId, retries: Math.round(clamp(payload.retries, 1, 5, 3)) };
  }
  if (type === "privacy-screen") {
    return { enabled: Boolean(payload.enabled), renewOnly: payload.renewOnly === true, durationSec: Math.round(clamp(payload.durationSec, 10, 300, 300)), oneTimeAdministratorApproval: true, localRecovery: "Escape" };
  }
  if (type === "local-input") {
    return { enabled: Boolean(payload.enabled), renewOnly: payload.renewOnly === true, durationSec: Math.round(clamp(payload.durationSec, 5, 30, 30)), oneTimeAdministratorApproval: true, localRecovery: "Ctrl+Alt+Delete" };
  }
  if (type === "clipboard-set") return { text: String(payload.text || "").slice(0, 10_000), localApprovalRequired: true };
  throw new HttpError(400, "Unsupported remote-control command.");
}

async function queueRepair(env, user, deviceId) {
  await saas(env).requireFeature(user.workspaceId,"operations");
  await saas(env).requireAccess(user.workspaceId);
  const device = await ownedDevice(env, user, deviceId, false, "control");
  if (!supportsCommand(device, "diagnose-repair")) throw new HttpError(409, "Upgrade this native agent to 2.6.0 or later with video reset support.");
  if (!device.last_seen_at || Date.now() - Number(device.last_seen_at) >= AGENT_ONLINE_MS) throw new HttpError(409, "The controller is offline. Start RelayDesk on the Windows computer before running repair.");
  const id = randomToken("cmd", 10);
  await dbRun(env, "INSERT INTO commands (id, device_id, actor_user_id, type, payload_json, status, created_at, attempts) VALUES (?, ?, ?, 'diagnose-repair', '{}', 'pending', ?, 0)", id, deviceId, user.id, Date.now());
  await writeAudit(env, { actorType: "admin", actorId: user.id, action: "diagnostics.repair.queued", targetType: "device", targetId: deviceId, detail: { deviceName: device.name } });
  return json({ commandId: id, status: "pending", message: "Video reset queued. Completion and video recovery have not yet been verified." }, { status: 202 });
}

const connectionEventCatalog = {
  connecting: ["Signaling", "info", "Viewer requested a connection."],
  first_frame: ["Video", "info", "Browser received the first playing video frame."],
  input_ready: ["Control", "info", "The browser input channel is ready."],
  monitor_frame: ["Video", "info", "Browser observed a frame after the screen request."],
  monitor_timeout: ["Video", "warning", "The viewer timed out waiting for screen confirmation."],
  monitor_rejected: ["Video", "warning", "The selected screen could not be requested."],
  network_interrupted: ["Transport", "warning", "Browser reported a temporary transport interruption."],
  recovery_started: ["Recovery", "warning", "Viewer started a reconnect attempt."],
  generation_changed: ["Signaling", "info", "Publisher generation changed; viewer is reconnecting."],
  publisher_restart: ["Recovery", "warning", "Controller requested a publisher restart after a confirmed stall."],
  decoder_stall: ["Video", "warning", "Browser detected a sustained video decoding stall."],
  video_wait_timeout: ["Video", "warning", "Browser waited for video frames but none became playable."],
  signaling_delayed: ["Signaling", "warning", "Status or lease request was delayed; existing video was preserved."],
  quality_adapted: ["Quality", "info", "Viewer adjusted the requested video profile."],
  quality_sample: ["Quality", "info", "Browser reported a measured connection sample."],
  contact_resumed: ["Availability", "info", "Agent contact resumed after an observed reporting gap."],
  ended: ["Session", "info", "Viewer closed its remote screen session."],
  connection_failed: ["Connection", "error", "Viewer could not establish or continue the session."],
  publisher_connected: ["Publisher", "info", "Agent reported its publisher connected."],
  publisher_disconnected: ["Publisher", "warning", "Agent reported its publisher disconnected."],
};

function connectionDetail(value) {
  const input = value && typeof value === "object" ? value : {};
  const result = {};
  for (const [key, max] of Object.entries({ attempt: 1000, httpStatus: 599, width: 7680, height: 4320, fps: 120, latencyMs: 120000, startupMs: 300000, switchMs: 300000, lossPercent: 100, bitrateKbps: 100000, adaptationLevel: 3, lastContactAt: Number.MAX_SAFE_INTEGER })) {
    const number = input[key]; if (typeof number === "number" && Number.isFinite(number) && number >= 0 && number <= max) result[key] = Math.round(number * 100) / 100;
  }
  if (typeof input.warmResume === "boolean") result.warmResume = input.warmResume;
  if (input.startupStages && typeof input.startupStages === "object") {
    const stages = {};
    for (const stage of ["security_session", "viewer_bootstrap", "start_requested", "start_accepted", "publisher_ready", "transport_candidates_ready", "browser_transport_ready", "transport_fallback", "subscribed", "browser_candidates_ready", "answer_accepted", "first_frame"]) {
      const ms = input.startupStages[stage];
      if (typeof ms === "number" && Number.isFinite(ms) && ms >= 0 && ms <= 300000) stages[stage] = Math.round(ms);
    }
    if (Object.keys(stages).length) result.startupStages = stages;
  }
  if (["Direct", "Cloudflare SFU", "TURN/UDP", "TURN/TCP", "TURN/TLS", "Reconnecting"].includes(input.path)) result.path = input.path;
  return result;
}

async function appendConnectionEvent(env, event) {
  const catalog = connectionEventCatalog[event.code];
  if (!catalog) return;
  const now = Date.now();
  const id = randomToken("evt", 10);
  // Coalesce repeated callbacks. This history is observational and never
  // authorizes control, restarts, or device enrollment.
  await dbRun(env, "INSERT INTO connection_events (id, device_id, viewer_id, actor_user_id, source, generation, layer, code, severity, message, detail_json, created_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM connection_events WHERE device_id = ? AND viewer_id = ? AND source = ? AND code = ? AND generation = ? AND created_at >= ?)", id, event.deviceId, event.viewerId, event.actorId || null, event.source, event.generation || 0, catalog[0], event.code, catalog[1], catalog[2], JSON.stringify(connectionDetail(event.detail)), now, event.deviceId, event.viewerId, event.source, event.code, event.generation || 0, now - 3000);
  await dbRun(env, "DELETE FROM connection_events WHERE id IN (SELECT id FROM connection_events WHERE created_at < ? ORDER BY created_at LIMIT 100)", now - 7 * 86400000);
}

async function reportConnectionEvent(request, env, user, deviceId) {
  await ownedDevice(env, user, deviceId);
  const body = await parseBody(request, 4096);
  const code = cleanText(body.code, 50), viewerId = cleanText(body.viewerId, 100);
  if (!Object.hasOwn(connectionEventCatalog, code) || code === "contact_resumed" || code.startsWith("publisher_") && code !== "publisher_restart") throw new HttpError(400, "Unknown browser connection event.");
  if (!/^[a-zA-Z0-9_-]{8,100}$/.test(viewerId)) throw new HttpError(400, "A valid viewer incident ID is required.");
  const recent = await dbFirst(env, "SELECT COUNT(*) AS count FROM connection_events WHERE device_id = ? AND actor_user_id = ? AND created_at > ?", deviceId, user.id, Date.now() - 60000);
  if (Number(recent?.count) >= 120) throw new HttpError(429, "Connection event reporting is temporarily rate limited.");
  await appendConnectionEvent(env, { deviceId, viewerId, actorId: user.id, source: "browser", generation: Math.round(clamp(body.generation, 0, 2147483647, 0)), code, detail: body.detail });
  if(code==='first_frame')await dbRun(env,"INSERT INTO workspace_onboarding(workspace_id,first_video_at) SELECT workspace_id,? FROM devices WHERE id=? AND workspace_id=? ON CONFLICT(workspace_id) DO NOTHING",Date.now(),deviceId,user.workspaceId);
  return json({ ok: true });
}

async function connectionEvents(env, user, url) {
  const deviceId = cleanText(url.searchParams.get("deviceId"), 100);
  if (deviceId) await ownedDevice(env, user, deviceId, user.role === "administrator");
  const conditions = ["e.created_at >= ?", "d.workspace_id = ?"];
  const values = [Date.now() - 7 * 86400000, user.workspaceId];
  if (deviceId || user.nativeDeviceId) { conditions.push("e.device_id = ?"); values.push(deviceId || user.nativeDeviceId); }
  if (user.role !== "administrator") {
    conditions.push("d.revoked_at IS NULL AND (EXISTS (SELECT 1 FROM device_permissions dp WHERE dp.device_id = e.device_id AND dp.technician_id = ? AND dp.can_view = 1) OR EXISTS (SELECT 1 FROM group_permissions gp JOIN device_group_members gm ON gm.group_id = gp.group_id WHERE gm.device_id = e.device_id AND gp.technician_id = ? AND gp.can_view = 1))");
    values.push(user.technicianId, user.technicianId);
  }
  if (url.searchParams.get("summary") === "1") {
    const sample = await dbAll(env, `SELECT e.code, e.viewer_id, e.device_id, e.detail_json, e.created_at FROM connection_events e
      JOIN devices d ON d.id=e.device_id WHERE ${conditions.join(" AND ")} AND e.source='browser'
      AND e.code IN ('connecting','first_frame','input_ready','recovery_started','connection_failed','monitor_frame','monitor_timeout','monitor_rejected')
      ORDER BY e.created_at DESC,e.id DESC LIMIT 500`,...values);
    const times = (code,key) => sample.filter(row=>row.code===code).map(row=>safeParse(row.detail_json, {})[key])
      .filter(Number.isFinite).sort((a,b)=>a-b);
    const metrics = series => ({samples:series.length,medianMs:series.length?series[Math.ceil(series.length/2)-1]:null,
      p95Ms:series.length?series[Math.ceil(series.length*.95)-1]:null});
    const pendingRecovery=new Map(),reconnects=[];
    let reconnectStarted=0;
    for(const entry of [...sample].reverse()){
      const key=entry.device_id+":"+entry.viewer_id;
      if(entry.code==="connecting"||entry.code==="connection_failed")pendingRecovery.delete(key);
      if(entry.code==="recovery_started"){
        if(!pendingRecovery.has(key)){pendingRecovery.set(key,entry.created_at);reconnectStarted++}
      }
      if(entry.code==="first_frame"&&pendingRecovery.has(key)){
        reconnects.push(Math.max(0,entry.created_at-pendingRecovery.get(key)));
        pendingRecovery.delete(key);
      }
    }
    const count = code => sample.filter(row=>row.code===code).length;
    return json({sampleSize:sample.length,sampleCapped:sample.length===500,days:7,
      firstFrame:metrics(times("first_frame","startupMs")),inputReady:metrics(times("input_ready","startupMs")),
      monitorFrame:metrics(times("monitor_frame","switchMs")), reconnect:metrics(reconnects.sort((a,b)=>a-b)),
      reconnectStarted,monitorTimeouts:count("monitor_timeout"),monitorRejected:count("monitor_rejected")});
  }
  const rows = await dbAll(env, `SELECT e.*, d.name AS device_name FROM connection_events e JOIN devices d ON d.id = e.device_id WHERE ${conditions.join(" AND ")} AND e.code<>'quality_sample' ORDER BY e.created_at DESC, e.id LIMIT 100`, ...values);
  return json({ events: rows.map((row) => ({ id: row.id, deviceId: row.device_id, deviceName: row.device_name, viewerId: row.viewer_id, source: row.source, generation: row.generation, layer: row.layer, code: row.code, severity: row.severity, message: row.message, createdAt: row.created_at, detail: connectionDetail(safeParse(row.detail_json, {})) })) });
}

async function deviceDiagnostics(env, user, deviceId) {
  const device = await ownedDevice(env, user, deviceId);
  const realtime = await ensureRealtimeRow(env, deviceId);
  const diagnostics = normalizeDiagnostics(safeParse(device.diagnostics_json, {}));
  const inventory = normalizeInventory(safeParse(device.inventory_json, {}));
  const health = normalizeHealth(safeParse(device.health_json, {}));
  const recent = await dbAll(env, "SELECT type, status, result_json, created_at, completed_at FROM commands WHERE device_id = ? ORDER BY created_at DESC LIMIT 12", deviceId);
  const events = await dbAll(env, "SELECT created_at, source, layer, code, message, viewer_id, generation FROM connection_events WHERE device_id = ? ORDER BY created_at DESC LIMIT 30", deviceId);
  const lines = [
    "RelayDesk diagnostics", `Generated: ${new Date().toISOString()}`, `Device: ${device.name}`, `Hostname: ${device.hostname || "Unknown"}`,
    `Platform: ${device.platform || "Unknown"}`, `Installed version: ${device.agent_version || "Unknown"}`, `Latest version: ${latestVersionForDevice(device, env)}`,
    `Controller online: ${Date.now() - Number(device.last_seen_at || 0) < AGENT_ONLINE_MS ? "yes" : "no"}`,
    `Auto HD online: ${Date.now() - Number(realtime.agent_seen_at || 0) < AGENT_ONLINE_MS ? "yes" : "no"}`,
    `Relay configured: ${realtimeConfig(env).configured ? "yes" : "no"}`, `Relay publisher ready: ${realtime.publisher_connected_at ? "yes" : "no"}`,
    `Last relay error: ${realtime.last_error || "none"}`, "", "Controller status", JSON.stringify(diagnostics.controller, null, 2), "", "Auto HD status", JSON.stringify(diagnostics.autoHd, null, 2),
    "", "Update status", JSON.stringify(diagnostics.update, null, 2), "", "System inventory", JSON.stringify(inventory, null, 2), "", "Service and process health", JSON.stringify(health, null, 2), "", "Recent commands",
    ...recent.map((row) => `${new Date(Number(row.created_at)).toISOString()} ${row.type} ${row.status} ${row.result_json || ""}`),
    "", "Connection timeline (reported observations)",
    ...events.map((row) => `${new Date(Number(row.created_at)).toISOString()} ${row.source} ${row.layer} ${row.code}: ${row.message} (incident ${row.viewer_id}, generation ${row.generation})`),
    "", "Recent controller log", diagnostics.recentControllerLog || "No controller log uploaded.", "", "Recent setup log", diagnostics.recentSetupLog || "No setup log uploaded.",
  ];
  const safeName = String(device.name || "device").replace(/[^a-z0-9_-]+/gi, "-").replace(/^-|-$/g, "") || "device";
  return download(lines.join("\n"), `RelayDesk-Diagnostics-${safeName}.txt`);
}

function commandAuditDetail(type, payload) {
  if (type === "input" && payload.action === "type") return { action: "type", characterCount: payload.text.length };
  if (type === "clipboard-set") return { characterCount: payload.text.length, localApprovalRequired: true };
  return payload;
}

async function queueSafetyRelease(env, {
  deviceId,
  deviceName = "Remote computer",
  actorId = "system",
  actorType = "system",
  reason = "session_ended",
  types = ["privacy-screen", "local-input"],
} = {}) {
  const allowed = types.filter((type) => type === "privacy-screen" || type === "local-input");
  const createdAt = Date.now();
  const commandIds = [];
  for (const type of allowed) {
    await dbRun(
      env,
      "UPDATE commands SET status = 'expired', completed_at = ? WHERE device_id = ? AND type = ? AND status = 'pending'",
      createdAt,
      deviceId,
      type,
    );
    const id = randomToken("cmd", 10);
    const payload = validateCommand(type, { enabled: false });
    await dbRun(
      env,
      "INSERT INTO commands (id, device_id, actor_user_id, type, payload_json, status, created_at, attempts) VALUES (?, ?, ?, ?, ?, 'pending', ?, 0)",
      id,
      deviceId,
      actorId,
      type,
      JSON.stringify(payload),
      createdAt,
    );
    commandIds.push(id);
  }
  if (commandIds.length) {
    await writeAudit(env, {
      actorType,
      actorId,
      action: "remote_safety.release_queued",
      targetType: "device",
      targetId: deviceId,
      detail: { deviceName, reason, controls: allowed },
    });
    await notifySignalHub(env, deviceId, { type: "command.available", commandIds, createdAt });
  }
  return commandIds;
}

async function queueCommand(request, env, user, deviceId) {
  const body = await parseBody(request);
  const type = cleanText(body.type, 40);
  if (user.nativeLaunchId && !["input", "privacy-screen", "local-input", "clipboard-set", "secure-attention", "system-restart", "system-shutdown", "stream-config", "screenshot-request"].includes(type)) throw new HttpError(403, "This command is outside the native viewer session scope.");
  if (["operation-run", "wake-on-lan"].includes(type)) throw new HttpError(400, "Use the dedicated operation or Wake-on-LAN action.");
  const payload = validateCommand(type, body.payload);
  const safetyRelease = (type === "privacy-screen" || type === "local-input") && payload.enabled === false;
  const viewingOnly = safetyRelease || ["screenshot-request", "stream-config"].includes(type);
  const device = await ownedDevice(env, user, deviceId, false, viewingOnly ? "view" : "control");
  const planFeature=commandFeature(type,payload);
  if(planFeature)await saas(env).requireFeature(user.workspaceId,planFeature);
  if(!viewingOnly && planFeature && ["input","privacy-screen","local-input","clipboard-set","secure-attention"].includes(type)){await saas(env).requireFeature(user.workspaceId,"remoteControl");await saas(env).requireFeature(user.workspaceId,"remoteView");}
  if (type === "clipboard-set" && deviceAccessPolicy(device).clipboardMode === "disabled") throw new HttpError(403, "Clipboard is disabled by device policy.");
  if (!safetyRelease && !(type === "stream-config" && payload.active === false)) await saas(env).requireAccess(user.workspaceId);
  if (!safetyRelease && ["input", "privacy-screen", "local-input", "clipboard-set", "secure-attention"].includes(type)) await requireControlLease(env, user, deviceId);
  if (!safetyRelease && !supportsCommand(device, type)) throw new HttpError(409, "This action is not supported by the installed native agent. Check device capabilities or upgrade the agent.");
  const lastSeenAt = Number(device.last_seen_at || 0);
  if (!safetyRelease && (!lastSeenAt || Date.now() - lastSeenAt >= AGENT_ONLINE_MS)) {
    throw new HttpError(409, "This device is offline. Start RelayDesk Agent on the Windows computer, wait until it shows Online, then try again.");
  }
  if (safetyRelease) {
    const [commandId] = await queueSafetyRelease(env, {
      deviceId,
      deviceName: device.name,
      actorId: user.id,
      actorType: "admin",
      reason: "technician_toggle_off",
      types: [type],
    });
    return json({
      commandId,
      status: "pending",
      message: type === "privacy-screen" ? "Privacy screen is turning off." : "Local keyboard and mouse are being restored.",
    }, { status: 202 });
  }
  if (type === "input" && ["move", "wheel"].includes(payload.action)) {
    await dbRun(
      env,
      "UPDATE commands SET status = 'expired', completed_at = ? WHERE device_id = ? AND type = 'input' AND status = 'pending' AND json_extract(payload_json, '$.action') = ?",
      Date.now(),
      deviceId,
      payload.action,
    );
  }
  if (type === "privacy-screen" || type === "local-input") {
    await dbRun(
      env,
      "UPDATE commands SET status = 'expired', completed_at = ? WHERE device_id = ? AND type = ? AND status = 'pending'",
      Date.now(),
      deviceId,
      type,
    );
  }
  const id = randomToken("cmd", 10);
  const createdAt = Date.now();
  await dbRun(
    env,
    "INSERT INTO commands (id, device_id, actor_user_id, type, payload_json, status, created_at, attempts) VALUES (?, ?, ?, ?, ?, 'pending', ?, 0)",
    id,
    deviceId,
    user.id,
    type,
    JSON.stringify(payload),
    createdAt,
  );
  if (type === "stream-config") {
    await dbRun(env, "UPDATE devices SET selected_monitor_id = ?, stream_quality = ?, stream_width = ? WHERE id = ?", payload.monitorId, payload.quality, payload.maxWidth, deviceId);
  }
  await writeAudit(env, {
    actorType: "admin",
    actorId: user.id,
    action: `command.${type}.queued`,
    targetType: "device",
    targetId: deviceId,
    detail: { deviceName: device.name, ...commandAuditDetail(type, payload) },
  });
  await notifySignalHub(env, deviceId, { type: "command.available", commandId: id, createdAt });
  const privacyControl = type === "privacy-screen" || type === "local-input";
  const consent = type === "clipboard-set";
  return json({ commandId: id, status: "pending", message: privacyControl ? "Preauthorized privacy control queued for the remote computer." : consent ? "Consent request queued for the remote computer." : "Command queued for the agent." }, { status: 202 });
}

const APPROVED_OPERATIONS = {
  "inventory-refresh": { label: "Refresh inventory", timeoutSeconds: 30 },
  "process-list": { label: "Process manager snapshot", timeoutSeconds: 30 },
  "service-list": { label: "Windows service snapshot", timeoutSeconds: 30 },
  "installed-apps": { label: "Installed applications", timeoutSeconds: 60 },
  "event-log-summary": { label: "Event Viewer summary", timeoutSeconds: 45 },
  "windows-update-scan": { label: "Windows Update status", timeoutSeconds: 90 },
  "device-manager-warnings": { label: "Device Manager warnings", timeoutSeconds: 45 },
  "network-diagnostics": { label: "Network adapters", timeoutSeconds: 45 },
  "disk-health": { label: "Disk health", timeoutSeconds: 45 },
  "flush-dns": { label: "Flush DNS cache", timeoutSeconds: 30 },
  "repair-relaydesk": { label: "Repair RelayDesk services", timeoutSeconds: 120 },
};

async function deviceOperations(request, env, user, deviceId) {
  if(request.method!=="GET")await saas(env).requireFeature(user.workspaceId,"operations");
  const device = await ownedDevice(env, user, deviceId, false, request.method === "GET" ? "view" : "control");
  if (request.method === "GET") {
    await dbRun(env, "UPDATE operation_jobs SET status = 'expired', completed_at = ? WHERE device_id = ? AND status IN ('pending','running') AND expires_at < ?", Date.now(), deviceId, Date.now());
    const reportId = cleanText(new URL(request.url).searchParams.get("report"), 100);
    const jobs = await dbAll(env, "SELECT j.*, (SELECT COALESCE(NULLIF(t.name,''),t.email) FROM technicians t WHERE t.user_id = j.actor_user_id LIMIT 1) AS actor_label FROM operation_jobs j WHERE device_id = ? AND (? = '' OR j.id = ?) ORDER BY created_at DESC LIMIT 30", deviceId, reportId, reportId);
    return json({ approvedOperations: Object.entries(APPROVED_OPERATIONS).map(([id, value]) => ({ id, ...value, supported: supportsOperation(device, id), reason: supportsOperation(device, id) ? "" : "Requires a supported agent with a connected installed service for privileged repairs." })), jobs: jobs.map((job) => ({ id: job.id, deviceId: device.id, deviceName: device.name, actor: job.actor_label || job.actor_user_id, operationType: job.operation_type, status: job.status, result: safeParse(job.result_json, null), createdAt: Number(job.created_at), startedAt: job.started_at ? Number(job.started_at) : null, completedAt: job.completed_at ? Number(job.completed_at) : null })) });
  }
  requireRole(requireReauth(user), ["administrator"]);
  if (!device.last_seen_at || Date.now() - Number(device.last_seen_at) >= AGENT_ONLINE_MS) throw new HttpError(409, "This computer is offline. Background operations require an online relay agent.");
  const body = await parseBody(request);
  const operationType = cleanText(body.operationType, 80);
  const operation = APPROVED_OPERATIONS[operationType];
  if (!operation) throw new HttpError(400, "Choose an approved RelayDesk operation.");
  if (!supportsOperation(device, operationType)) throw new HttpError(409, "This operation is unavailable on the installed agent. Upgrade to 2.6.9; privileged repairs require a connected installed service.");
  await saas(env).requireAccess(user.workspaceId);
  const operationId = randomToken("op", 12);
  const commandId = randomToken("cmd", 10);
  const now = Date.now();
  await database(env).batch([
    database(env).prepare("INSERT INTO operation_jobs (id, device_id, actor_user_id, operation_type, status, request_json, created_at, expires_at) VALUES (?, ?, ?, ?, 'pending', '{}', ?, ?)").bind(operationId, deviceId, user.id, operationType, now, now + 10 * 60_000),
    database(env).prepare("INSERT INTO commands (id, device_id, actor_user_id, type, payload_json, status, created_at, attempts) VALUES (?, ?, ?, 'operation-run', ?, 'pending', ?, 0)").bind(commandId, deviceId, user.id, JSON.stringify({ operationId, operationType, timeoutSeconds: operation.timeoutSeconds }), now),
  ]);
  await writeAudit(env, { actorType: "admin", actorId: user.id, action: "operation.queued", targetType: "device", targetId: deviceId, detail: { operationId, operationType, label: operation.label } });
  await notifySignalHub(env, deviceId, { type: "command.available", commandId, createdAt: now });
  return json({ operationId, commandId, status: "pending", message: `${operation.label} queued by ${user.name || user.email || "administrator"}.` }, { status: 202 });
}

async function fleetAutomations(request, env, user) {
  if(request.method!=="GET")await saas(env).requireFeature(user.workspaceId,"automation");
  requireRole(user, ["administrator"]);requireReauth(user);
  if (request.method === "GET") {
    await dbRun(env, "UPDATE automation_job_results SET status = COALESCE((SELECT status FROM operation_jobs WHERE operation_jobs.id = automation_job_results.operation_job_id), status), result_json = COALESCE((SELECT result_json FROM operation_jobs WHERE operation_jobs.id = automation_job_results.operation_job_id), result_json), updated_at = ? WHERE operation_job_id IS NOT NULL", Date.now());
    const jobs = await dbAll(env, "SELECT * FROM automation_jobs WHERE workspace_id=? ORDER BY created_at DESC LIMIT 40",user.workspaceId);
    const results = jobs.length ? await dbAll(env, "SELECT * FROM automation_job_results WHERE job_id IN (SELECT id FROM automation_jobs WHERE workspace_id=? ORDER BY created_at DESC LIMIT 40) ORDER BY updated_at DESC",user.workspaceId) : [];
    return json({ approvedOperations: Object.entries(APPROVED_OPERATIONS).map(([id, value]) => ({ id, ...value })), jobs: jobs.map((job) => ({ id: job.id, name: job.name, operationType: job.operation_type, deviceIds: safeParse(job.device_ids_json, []), status: job.status, maintenanceWindow: job.maintenance_window, retryLimit: Number(job.retry_limit), createdAt: Number(job.created_at), results: results.filter((row) => row.job_id === job.id).map((row) => ({ deviceId: row.device_id, status: row.status, attempts: Number(row.attempts), result: safeParse(row.result_json, null), updatedAt: Number(row.updated_at) })) })) });
  }
  const body = await parseBody(request);
  const operationType = cleanText(body.operationType, 80);
  const operation = APPROVED_OPERATIONS[operationType];
  if (!operation) throw new HttpError(400, "Choose an approved fleet operation.");
  const deviceIds = [...new Set(Array.isArray(body.deviceIds) ? body.deviceIds.map((id) => cleanText(id, 80)).filter(Boolean) : [])].slice(0, 200);
  if (!deviceIds.length) throw new HttpError(400, "Select at least one computer.");
  for (const id of deviceIds) {
    const selected = await ownedDevice(env, user, id, false, "control");
    if (!supportsOperation(selected, operationType)) throw new HttpError(409, `The selected operation is unsupported on ${selected.name}.`);
  }
  await saas(env).requireAccess(user.workspaceId);
  const jobId = randomToken("auto", 12); const now = Date.now(); const name = cleanText(body.name || operation.label, 120);
  await dbRun(env, "INSERT INTO automation_jobs (id, name, operation_type, device_ids_json, status, maintenance_window, retry_limit, created_by, created_at, started_at, workspace_id) VALUES (?, ?, ?, ?, 'running', ?, ?, ?, ?, ?, ?)", jobId, name, operationType, JSON.stringify(deviceIds), cleanText(body.maintenanceWindow, 100) || null, Math.round(clamp(body.retryLimit, 0, 5, 2)), user.id, now, now, user.workspaceId);
  let queued = 0;
  for (const deviceId of deviceIds) {
    const device = await ownedDevice(env, user, deviceId, false, "control");
    if (!supportsOperation(device, operationType)) throw new HttpError(409, `The selected operation is unsupported on ${device.name}.`);
    if (!device.last_seen_at || now - Number(device.last_seen_at) >= AGENT_ONLINE_MS) {
      await dbRun(env, "INSERT INTO automation_job_results (job_id, device_id, status, attempts, result_json, updated_at) VALUES (?, ?, 'offline', 0, ?, ?)", jobId, deviceId, JSON.stringify({ message: "Device was offline when the job started." }), now);
      continue;
    }
    await saas(env).requireAccess(user.workspaceId);
  const operationId = randomToken("op", 12); const commandId = randomToken("cmd", 10);
    await database(env).batch([
      database(env).prepare("INSERT INTO operation_jobs (id, device_id, actor_user_id, operation_type, status, request_json, created_at, expires_at) VALUES (?, ?, ?, ?, 'pending', ?, ?, ?)").bind(operationId, deviceId, user.id, operationType, JSON.stringify({ automationJobId: jobId }), now, now + 10 * 60_000),
      database(env).prepare("INSERT INTO automation_job_results (job_id, device_id, operation_job_id, status, attempts, updated_at) VALUES (?, ?, ?, 'pending', 1, ?)").bind(jobId, deviceId, operationId, now),
      database(env).prepare("INSERT INTO commands (id, device_id, actor_user_id, type, payload_json, status, created_at, attempts) VALUES (?, ?, ?, 'operation-run', ?, 'pending', ?, 0)").bind(commandId, deviceId, user.id, JSON.stringify({ operationId, operationType, timeoutSeconds: operation.timeoutSeconds, automationJobId: jobId }), now),
    ]);
    await notifySignalHub(env, deviceId, { type: "command.available", commandId, createdAt: now }); queued += 1;
  }
  await writeAudit(env, { actorType: "admin", actorId: user.id, action: "automation.started", targetType: "automation_job", targetId: jobId, detail: { name, operationType, deviceCount: deviceIds.length, queued } });
  return json({ id: jobId, status: "running", queued, offline: deviceIds.length - queued, message: `${operation.label} queued on ${queued} computer${queued === 1 ? "" : "s"}.` }, { status: 202 });
}

function normalizeMacAddress(value) {
  const compact = String(value || "").toUpperCase().replace(/[^0-9A-F]/g, "");
  return compact.length === 12 ? compact.match(/.{2}/g).join(":") : "";
}

async function saveWakeSettings(request, env, user, deviceId) {
  requireRole(requireReauth(user), ["administrator"]);
  const device = await ownedDevice(env, user, deviceId);
  const body = await parseBody(request);
  const macAddress = normalizeMacAddress(body.macAddress);
  const broadcastAddress = cleanText(body.broadcastAddress || "255.255.255.255", 80);
  if (!macAddress || !/^(?:\d{1,3}\.){3}\d{1,3}$/.test(broadcastAddress) || broadcastAddress.split(".").some((part) => Number(part) > 255)) throw new HttpError(400, "Enter a valid MAC address and IPv4 broadcast address.");
  await dbRun(env, "UPDATE devices SET wol_mac = ?, wol_broadcast = ? WHERE id = ?", macAddress, broadcastAddress, deviceId);
  await writeAudit(env, { actorType: "admin", actorId: user.id, action: "wake.settings_updated", targetType: "device", targetId: deviceId, detail: { deviceName: device.name, broadcastAddress } });
  return json({ ok: true, macAddress, broadcastAddress });
}

async function wakeHistory(env, user, deviceId) {
  await ownedDevice(env, user, deviceId);
  await dbRun(env, "UPDATE wake_attempts SET status = 'timed_out', completed_at = ? WHERE target_device_id = ? AND status IN ('pending','sent') AND created_at < ?", Date.now(), deviceId, Date.now() - 180_000);
  const rows = await dbAll(env, "SELECT w.*, d.name AS relay_name FROM wake_attempts w LEFT JOIN devices d ON d.id = w.relay_device_id WHERE target_device_id = ? ORDER BY created_at DESC LIMIT 20", deviceId);
  return json({ attempts: rows.map(row => ({ id: row.id, status: row.status, relayName: row.relay_name, createdAt: row.created_at, result: safeParse(row.result_json, null) })) });
}

async function wakeDevice(env, user, deviceId) {
  await saas(env).requireFeature(user.workspaceId,"wakeOnLan");
  await saas(env).requireAccess(user.workspaceId);
  requireRole(user, ["administrator", "technician"]);
  const target = await ownedDevice(env, user, deviceId, false, "control");
  if (!target.wol_mac) throw new HttpError(409, "Save this device's MAC address before using Wake-on-LAN.");
  if (target.last_seen_at && Date.now() - Number(target.last_seen_at) < AGENT_ONLINE_MS) return json({ ok: true, status: "already_online", message: `${target.name} is already online.` });
  const candidates = await dbAll(env, "SELECT * FROM devices WHERE owner_user_id = ? AND id != ? AND revoked_at IS NULL AND last_seen_at > ? ORDER BY last_seen_at DESC", target.owner_user_id, deviceId, Date.now() - AGENT_ONLINE_MS);
  if (!candidates.length) throw new HttpError(409, "No online RelayDesk computer is available to relay the wake packet on this network.");
  let relay;
  for (const candidate of candidates) {
    if (!supportsCommand(candidate, "wake-on-lan") || !matchingWakeAdapter(candidate, target.wol_broadcast)) continue;
    try { await ownedDevice(env, user, candidate.id, false, "control"); relay = candidate; break; }
    catch (error) { if (![403, 404].includes(error.status)) throw error; }
  }
  if (!relay) throw new HttpError(409, "No capable online relay reports an adapter on this broadcast network. Configure the subnet broadcast address and keep a 2.6.0+ RelayDesk computer on that network online.");
  await ownedDevice(env, user, relay.id, false, "control");
  const attemptId = randomToken("wake", 12);
  const commandId = randomToken("cmd", 10);
  const now = Date.now();
  const payload = { attemptId, macAddress: target.wol_mac, broadcastAddress: target.wol_broadcast || "255.255.255.255", retries: 3 };
  await database(env).batch([
    database(env).prepare("INSERT INTO wake_attempts (id, target_device_id, relay_device_id, actor_user_id, mac_address, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)").bind(attemptId, deviceId, relay.id, user.id, target.wol_mac, now),
    database(env).prepare("INSERT INTO commands (id, device_id, actor_user_id, type, payload_json, status, created_at, attempts) VALUES (?, ?, ?, 'wake-on-lan', ?, 'pending', ?, 0)").bind(commandId, relay.id, user.id, JSON.stringify(payload), now),
  ]);
  await writeAudit(env, { actorType: "admin", actorId: user.id, action: "wake.queued", targetType: "device", targetId: deviceId, detail: { attemptId, relayDeviceId: relay.id, relayDeviceName: relay.name } });
  await notifySignalHub(env, relay.id, { type: "command.available", commandId, createdAt: now });
  return json({ attemptId, status: "pending", relayDevice: { id: relay.id, name: relay.name }, message: `Wake packet queued through ${relay.name}. RelayDesk will reconnect automatically when ${target.name} returns.` }, { status: 202 });
}

async function recordingPolicy(request, env, user) {
  const current = (await dbFirst(env, "SELECT * FROM recording_policies WHERE id = ?", user.workspaceId)) || { enabled: 0, retention_days: 7, require_reason: 1, allow_download: 0, max_duration_minutes: 30 };
  if (request.method === "GET") return json({ enabled: Boolean(current.enabled), retentionDays: Number(current.retention_days), requireReason: Boolean(current.require_reason), allowDownload: Boolean(current.allow_download), maxDurationMinutes: Number(current.max_duration_minutes) });
  requireRole(requireReauth(user), ["administrator"]);
  const body = await parseBody(request);
  const enabled = Boolean(body.enabled);
  const retentionDays = Math.round(clamp(body.retentionDays, 1, 365, 7));
  const maxDurationMinutes = Math.round(clamp(body.maxDurationMinutes, 1, 120, 30));
  await dbRun(env, "UPDATE recording_policies SET enabled = ?, retention_days = ?, require_reason = ?, allow_download = ?, max_duration_minutes = ?, updated_by = ?, updated_at = ? WHERE id = ?", enabled ? 1 : 0, retentionDays, body.requireReason === false ? 0 : 1, body.allowDownload ? 1 : 0, maxDurationMinutes, user.id, Date.now(), user.workspaceId);
  await writeAudit(env, { actorType: "admin", actorId: user.id, action: "recording.policy_updated", targetType: "recording_policy", targetId: "global", detail: { enabled, retentionDays, maxDurationMinutes, allowDownload: Boolean(body.allowDownload) } });
  return json({ ok: true });
}

async function cleanupExpiredRecordings(env) { return cleanupExpiredPayloads(env, 'recordings'); }

async function recordings(request, env, user) {
  if(request.method!=="GET")await saas(env).requireFeature(user.workspaceId,"recording");
  await cleanupExpiredRecordings(env);
  if (request.method === "GET") {
    const conditions = ["d.revoked_at IS NULL", "d.workspace_id = ?", "r.status != 'deleted'"], values = [user.workspaceId];
    if (user.nativeDeviceId) { conditions.push("r.device_id = ?"); values.push(user.nativeDeviceId); }
    if (user.role !== "administrator" && !user.supportAccess) {
      conditions.push("(EXISTS (SELECT 1 FROM device_permissions dp WHERE dp.device_id = r.device_id AND dp.technician_id = ? AND dp.can_view = 1) OR EXISTS (SELECT 1 FROM group_permissions gp JOIN device_group_members gm ON gm.group_id = gp.group_id WHERE gm.device_id = r.device_id AND gp.technician_id = ? AND gp.can_view = 1))");
      values.push(user.technicianId, user.technicianId);
    }
    const visible = await dbAll(env, `SELECT r.*, d.name AS device_name FROM session_recordings r JOIN devices d ON d.id = r.device_id WHERE ${conditions.join(" AND ")} ORDER BY r.started_at DESC LIMIT 100`, ...values);
    return json({ recordings: visible.map((row) => ({ id: row.id, deviceId: row.device_id, deviceName: row.device_name, actorUserId: row.actor_user_id, reason: row.reason, status: row.status, sizeBytes: Number(row.size_bytes), startedAt: Number(row.started_at), completedAt: row.completed_at ? Number(row.completed_at) : null, expiresAt: Number(row.expires_at), errorMessage: row.error_message })) });
  }
  const body = await parseBody(request);
  const deviceId = cleanText(body.deviceId, 80);
  const device = await ownedDevice(env, user, deviceId, false, "control");
  const policy = await dbFirst(env, "SELECT * FROM recording_policies WHERE id = ?", user.workspaceId);
  if (!policy?.enabled) throw new HttpError(409, "Session recording is disabled. An administrator must first enable retention and consent policy.");
  const reason = cleanText(body.reason, 300);
  if (policy.require_reason && !reason) throw new HttpError(400, "Enter a reason before recording this session.");
  await saas(env).requireAccess(user.workspaceId);
  const id = randomToken("recording", 14);
  const now = Date.now();
  const expiresAt = now + Number(policy.retention_days) * 24 * 60 * 60_000;
  await dbRun(env, "INSERT INTO session_recordings (id, device_id, actor_user_id, reason, status, started_at, expires_at) VALUES (?, ?, ?, ?, 'recording', ?, ?)", id, deviceId, user.id, reason, now, expiresAt);
  await writeAudit(env, { actorType: "admin", actorId: user.id, action: "recording.started", targetType: "device", targetId: deviceId, detail: { recordingId: id, deviceName: device.name, reason, expiresAt } });
  return json({ recordingId: id, maxDurationMinutes: Number(policy.max_duration_minutes), expiresAt }, { status: 201 });
}

async function deleteRecording(env, user, recordingId) {
  requireReauth(user);
  if (!user.supportAccess?.can_delete_recordings) requireRole(user, ["administrator"]);
  if (user.nativeLaunchId) throw new HttpError(403, "Use the browser recordings workspace.");
  const row = await dbFirst(env, `SELECT r.device_id, r.status FROM session_recordings r
    JOIN devices d ON d.id = r.device_id WHERE r.id = ? AND d.workspace_id = ?`, recordingId, user.workspaceId);
  if (!row) throw new HttpError(404, "Recording not found.");
  if (!["completed", "deleted"].includes(row.status)) throw new HttpError(409, "Only saved recordings can be deleted.");
  const now = Date.now();
  const db = database(env);
  // Commit the audit record and access revocation together. Keep the object key until storage confirms deletion.
  await db.batch([
    db.prepare(`INSERT INTO audit_events (id, actor_type, actor_id, action, target_type, target_id, detail_json, created_at, workspace_id)
      SELECT ?, 'admin', ?, 'recording.deleted', 'device', device_id, ?, ?, ?
      FROM session_recordings WHERE id = ? AND status = 'completed'`)
      .bind(randomToken("evt", 10), user.id, JSON.stringify({ recordingId }), now, user.workspaceId, recordingId),
    db.prepare("UPDATE session_recordings SET status = 'deleted', expires_at = ? WHERE id = ? AND status = 'completed'")
      .bind(now, recordingId),
  ]);
  await cleanupExpiredPayloads(env, "recordings", recordingId);
  const pending = await dbFirst(env, "SELECT object_key FROM session_recordings WHERE id = ? AND status = 'deleted'", recordingId);
  return json({ ok: true, storageDeletionPending: Boolean(pending?.object_key) }, { status: pending?.object_key ? 202 : 200 });
}

async function recordingUploadState(request, env, user, recordingId) {
  const row = await dbFirst(env, "SELECT * FROM session_recordings WHERE id = ?", recordingId);
  if (!row || row.status === "deleted") throw new HttpError(404, "Recording not found.");
  await ownedDevice(env, user, row.device_id);
  requireRole(user, ["administrator", "technician"]);
  if (row.actor_user_id !== user.id && user.role !== "administrator") throw new HttpError(403, "Only the recording technician or an administrator can update this recording.");
  if (row.expires_at <= Date.now()) throw new HttpError(410, "This recording has expired.");
  const body = await parseBody(request, 2048);
  if (!["uploading", "failed"].includes(body.status)) throw new HttpError(400, "Unsupported recording state.");
  const errors = { network: "Upload interrupted. Retry from the original viewer or save its local copy.", capture: "Browser recording failed before upload.", empty: "No video was captured.", too_large: "Recording exceeded the 75 MB upload limit.", denied: "Upload was rejected. Check access and retention policy." };
  const message = body.status === "failed" ? errors[body.errorCode] || errors.network : null;
  // A late browser failure must never overwrite a successfully stored object.
  await dbRun(env, "UPDATE session_recordings SET status = ?, error_message = ? WHERE id = ? AND status IN ('recording', 'uploading', 'failed')", body.status, message, recordingId);
  return json({ ok: true });
}

async function recordingContent(request, env, user, recordingId) {
  await saas(env).requireFeature(user.workspaceId,request.method==="GET" ? "recordingDownload" : "recording");
  const row = await dbFirst(env, "SELECT * FROM session_recordings WHERE id = ?", recordingId);
  if (!row || row.status === "deleted") throw new HttpError(404, "Recording not found.");
  await ownedDevice(env, user, row.device_id, false, "view");
  if (row.status === "expired" || row.expires_at <= Date.now()) throw new HttpError(410, "This recording has expired.");
  const policy = await dbFirst(env, "SELECT * FROM recording_policies WHERE id = ?", user.workspaceId);
  if (request.method === "GET") {
    if (!policy?.allow_download || user.role !== "administrator" && !user.supportAccess?.can_record) throw new HttpError(403, "Recording downloads are disabled by policy.");
    const playback = new URL(request.url).searchParams.get("playback") === "1";
    const range = request.headers.get("range");
    let offset = 0, length = Number(row.size_bytes), partial = false;
    if (range) {
      const match = range.match(/^bytes=(\d*)-(\d*)$/);
      if (!match || !length || !match[1] && !match[2]) return new Response(null, { status: 416, headers: securityHeaders({ "content-range": `bytes */${length}` }) });
      const end = match[1] ? match[2] ? Math.min(Number(match[2]), length - 1) : length - 1 : length - 1;
      offset = match[1] ? Number(match[1]) : Math.max(0, length - Number(match[2]));
      if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(end) || offset >= length || end < offset) return new Response(null, { status: 416, headers: securityHeaders({ "content-range": `bytes */${length}` }) });
      length = end - offset + 1; partial = true;
    }
    const object = row.object_key ? await bucket(env).get(row.object_key, partial ? { range: { offset, length } } : undefined) : null;
    if (!object) throw new HttpError(404, "Recording content is not available.");
    if (!partial || offset === 0) await writeAudit(env, { actorType: "admin", actorId: user.id, action: playback ? "recording.played" : "recording.downloaded", targetType: "device", targetId: row.device_id, detail: { recordingId } });
    const extension = row.mime_type?.startsWith("video/mp4") ? "mp4" : "webm";
    return new Response(object.body, { status: partial ? 206 : 200, headers: securityHeaders({ "content-type": row.mime_type || "video/webm", "content-disposition": `${playback ? "inline" : "attachment"}; filename="RelayDesk-${recordingId}.${extension}"`, "accept-ranges": "bytes", "content-length": String(length || object.size), ...(partial ? { "content-range": `bytes ${offset}-${offset + length - 1}/${row.size_bytes}` } : {}) }) });
  }
  if (row.actor_user_id !== user.id && user.role !== "administrator") throw new HttpError(403, "Only the recording technician or an administrator can complete this recording.");
  requireRole(user, ["administrator", "technician"]);
  if (row.status === "completed") return json({ ok: true, sizeBytes: Number(row.size_bytes), alreadySaved: true });
  if (!["recording", "uploading", "failed"].includes(row.status)) throw new HttpError(409, "This recording cannot accept an upload.");
  const announced = Number(request.headers.get("content-length") || 0);
  if (announced > MAX_RECORDING_BYTES) throw new HttpError(413, "Recording exceeds the 75 MB session limit.");
  const bytes = await readBoundedBody(request, MAX_RECORDING_BYTES, () => new HttpError(413, "Recording exceeds the 75 MB session limit."));
  if (!bytes.byteLength || bytes.byteLength > MAX_RECORDING_BYTES) throw new HttpError(413, "Recording is empty or exceeds the 75 MB session limit.");
  const mimeType = cleanText(request.headers.get("content-type") || "video/webm", 100);
  if (!/^video\/(?:webm|mp4)(?:;|$)/i.test(mimeType)) throw new HttpError(415, "RelayDesk browser recordings must use WebM or MP4 format.");
  const objectKey = `recordings/${row.device_id}/${recordingId}-${randomToken("upload", 10)}.${mimeType.toLowerCase().startsWith("video/mp4") ? "mp4" : "webm"}`;
  await bucket(env).put(objectKey, bytes, { httpMetadata: { contentType: mimeType, cacheControl: "private, no-store" }, customMetadata: { recordingId, deviceId: row.device_id, actorUserId: row.actor_user_id } });
  const completedAt = Date.now();
  const completed = await dbWriteFirst(env, `UPDATE session_recordings SET status = 'completed', error_message = NULL,
    object_key = ?, mime_type = ?, size_bytes = ?, completed_at = ?
    WHERE id = ? AND status IN ('recording', 'uploading', 'failed') AND expires_at > ? RETURNING id`,
    objectKey, mimeType, bytes.byteLength, completedAt, recordingId, completedAt);
  if (!completed) {
    await bucket(env).delete(objectKey);
    const current = await dbFirst(env, "SELECT status, size_bytes FROM session_recordings WHERE id = ?", recordingId);
    if (current?.status === "completed") return json({ ok: true, sizeBytes: Number(current.size_bytes), alreadySaved: true });
    throw new HttpError(409, "This recording can no longer accept an upload.");
  }
  await writeAudit(env, { actorType: "admin", actorId: user.id, action: "recording.completed", targetType: "device", targetId: row.device_id, detail: { recordingId, sizeBytes: bytes.byteLength } });
  return json({ ok: true, sizeBytes: bytes.byteLength });
}

async function deviceUninstall(request, env, user, deviceId) {
  if(request.method!=="GET")await saas(env).requireFeature(user.workspaceId,"operations");
  requireRole(user, ["administrator"]);
  const device = await ownedDevice(env, user, deviceId, true);
  await dbRun(env, "UPDATE commands SET status = 'expired', completed_at = ? WHERE device_id = ? AND type = 'agent-uninstall' AND status IN ('pending','delivered') AND created_at < ?", Date.now(), deviceId, Date.now() - 7 * 86400000);
  const existing = await dbFirst(env, "SELECT id, status, result_json, created_at FROM commands WHERE device_id = ? AND type = 'agent-uninstall' ORDER BY created_at DESC LIMIT 1", deviceId);
  if (request.method === "GET") return json({ status: existing?.status || "not_requested", result: safeParse(existing?.result_json, {}), commandId: existing?.id });
  requireReauth(user);
  const body = await parseBody(request);
  if (body.confirmName !== device.name) throw new HttpError(400, "Type the exact device name to confirm uninstall.");
  if (device.revoked_at) throw new HttpError(409, "Restore this device first so its agent can receive the uninstall request.");
  if (!capabilitiesFor(device).commands?.includes("agent-uninstall")) throw new HttpError(409, "Install the new native agent with remote-uninstall support first.");
  if (existing && ["pending", "delivered", "running"].includes(existing.status)) return json({ ok: true, commandId: existing.id, message: "Uninstall is already queued or running." });
  const id = randomToken("cmd", 10), receiptToken = randomToken("remove", 32);
  await dbRun(env, "INSERT INTO commands (id, device_id, actor_user_id, type, payload_json, status, created_at, attempts) VALUES (?, ?, ?, 'agent-uninstall', ?, 'pending', ?, 0)", id, deviceId, user.id, JSON.stringify({ receiptToken }), Date.now());
  await writeAudit(env, { actorType: "admin", actorId: user.id, action: "device.uninstall_requested", targetType: "device", targetId: deviceId });
  return json({ ok: true, commandId: id, message: "Uninstall queued for up to seven days. An offline device must reconnect. Removal is confirmed only after Windows reports success." });
}
async function uninstallResult(request, env, ctx) {
  const body = await parseBody(request);
  const command = await dbFirst(env, "SELECT * FROM commands WHERE id = ? AND type = 'agent-uninstall'", cleanText(body.commandId, 80));
  const payload = safeParse(command?.payload_json, {});
  if (!command || !payload.receiptToken || command.created_at < Date.now() - 8 * 86400000 || await hashToken(String(body.token || "")) !== await hashToken(payload.receiptToken)) throw new HttpError(403, "Invalid removal receipt.");
  if (command.status === "completed") return json({ ok: true });
  if (["cancelled", "expired"].includes(command.status)) throw new HttpError(409, "Removal request is no longer active.");
  const success = body.success === true, message = cleanText(body.message, 500);
  const statements = [database(env).prepare("UPDATE commands SET status = ?, result_json = ?, completed_at = ? WHERE id = ?").bind(success ? "completed" : "failed", JSON.stringify({ message }), Date.now(), command.id)];
  if (success) {
    statements.push(database(env).prepare("UPDATE devices SET revoked_at = ?, status = 'revoked', secret_hash = ?, pending_secret_hash = NULL WHERE id = ?").bind(Date.now(), await hashToken(randomToken("removed",32)), command.device_id));
    statements.push(database(env).prepare("UPDATE commands SET status = 'cancelled', completed_at = ? WHERE device_id = ? AND status IN ('pending','delivered')").bind(Date.now(), command.device_id));
  }
  await database(env).batch(statements);
  if (success) {
    try { const realtime = await ensureRealtimeRow(env, command.device_id); await deactivateRealtime(env, command.device_id, realtime.generation, ctx); } catch { /* credentials are already revoked; expired leases cannot reconnect */ }
  }
  await writeAudit(env, { actorType: "agent", actorId: command.device_id, action: success ? "device.uninstall_confirmed" : "device.uninstall_failed", targetType: "device", targetId: command.device_id, detail: { commandId: command.id, message } });
  return json({ ok: true });
}

async function revokeDevice(request, env, user, deviceId, ctx) {
  requireRole(requireReauth(user), ["administrator"]);
  const device = await ownedDevice(env, user, deviceId);
  const body = await parseBody(request);
  if (String(body.confirmName || "") !== device.name) throw new HttpError(400, `Type ${device.name} exactly to disable this device.`);
  const timestamp = Date.now();
  await dbRun(env, "UPDATE devices SET revoked_at = ?, status = 'revoked' WHERE id = ?", timestamp, deviceId);
  const realtime = await ensureRealtimeRow(env, deviceId);
  await deactivateRealtime(env, deviceId, realtime.generation, ctx);
  await dbRun(env, "UPDATE commands SET status = 'cancelled', completed_at = ? WHERE device_id = ? AND status IN ('pending','delivered')", timestamp, deviceId);
  await bucket(env).delete(`devices/${deviceId}/latest.jpg`).catch(() => {});
  await writeAudit(env, { actorType: "admin", actorId: user.id, action: "device.disabled", targetType: "device", targetId: deviceId, detail: { name: device.name, recoverable: true } });
  return json({ ok: true, message: `${device.name} is disabled. It can be restored from Disabled devices.` });
}

async function restoreDevice(env, user, deviceId) {
  requireRole(requireReauth(user), ["administrator"]);
  const device = await ownedDevice(env, user, deviceId, true);
  const removed = await dbFirst(env, "SELECT id FROM commands WHERE device_id = ? AND type = 'agent-uninstall' AND status = 'completed' LIMIT 1", deviceId);
  if (removed) throw new HttpError(409, "This agent was uninstalled. Enroll it again using a fresh installation code.");
  if (!device.revoked_at) throw new HttpError(409, "This device is already active.");
  await dbRun(env, "UPDATE devices SET revoked_at = NULL, status = 'offline' WHERE id = ?", deviceId);
  await writeAudit(env, { actorType: "admin", actorId: user.id, action: "device.restored", targetType: "device", targetId: deviceId, detail: { name: device.name } });
  return json({ ok: true, message: `${device.name} was restored. Its existing agent credential remains valid.` });
}

async function rotateAgentSecret(request, env, user, deviceId) {
  await saas(env).requireFeature(user.workspaceId,"operations");
  requireRole(requireReauth(user), ["administrator"]);
  const device = await ownedDevice(env, user, deviceId);
  if (!supportsCommand(device, "rotate-secret")) throw new HttpError(409, "Secret rotation is not supported by this installed native agent.");
  if (versionIsOlder(device.agent_version, "1.6.0")) throw new HttpError(409, "This computer must finish its RelayDesk background update before its agent secret can be rotated.");
  if (!device.last_seen_at || Date.now() - Number(device.last_seen_at) >= AGENT_ONLINE_MS) throw new HttpError(409, "The controller is offline. Bring it online before rotating its credential.");
  const secret = randomToken("secret", 24);
  const id = randomToken("cmd", 10);
  await dbRun(env, "UPDATE devices SET pending_secret_hash = ? WHERE id = ?", await hashToken(secret), deviceId);
  await dbRun(env, "DELETE FROM commands WHERE device_id = ? AND type = 'rotate-secret' AND status IN ('pending','delivered')", deviceId);
  await dbRun(env, "INSERT INTO commands (id, device_id, actor_user_id, type, payload_json, status, created_at, attempts) VALUES (?, ?, ?, 'rotate-secret', ?, 'pending', ?, 0)", id, deviceId, user.id, JSON.stringify({ secret }), Date.now());
  await writeAudit(env, { actorType: "admin", actorId: user.id, action: "device.secret_rotation.queued", targetType: "device", targetId: deviceId, detail: { name: device.name } });
  await securityEvent(env, user, request, "agent_secret.rotation_queued", { deviceId });
  return json({ ok: true, commandId: id, message: "A new agent secret was queued. The controller will switch credentials without restarting." }, { status: 202 });
}

function safeFilename(value, fallback = "RelayDesk-file") {
  const leaf = String(value || "").split(/[\\/]/).pop().replace(/[<>:"|?*\u0000-\u001f]/g, "-").replace(/[. ]+$/g, "").slice(0, 180);
  return leaf || fallback;
}

function summarizeTransfer(row) {
  return { id: row.id, deviceId: row.device_id, direction: row.direction, filename: row.filename, sizeBytes: Number(row.size_bytes || 0), status: row.status, error: row.error_message || null, sourcePath: row.remote_path || null, destinationPath: row.status === "completed" ? cleanText(safeParse(row.transfer_result_json, {}).data?.savedPath || safeParse(row.transfer_result_json, {}).data?.destination, 1000) || null : null, createdAt: Number(row.created_at), updatedAt: Number(row.updated_at), expiresAt: Number(row.expires_at), downloadable: row.direction === "from_device" && row.status === "ready" };
}

async function cleanupExpiredTransfers(env) { return cleanupExpiredPayloads(env, 'transfers'); }

async function queueFileTransferCommand(env, user, deviceId, type, payload) {
  const id = randomToken("cmd", 10);
  await dbRun(env, "INSERT INTO commands (id, device_id, actor_user_id, type, payload_json, status, created_at, attempts) VALUES (?, ?, ?, ?, ?, 'pending', ?, 0)", id, deviceId, user.id, type, JSON.stringify(payload), Date.now());
  await notifySignalHub(env, deviceId, { type: "command.available", commandId: id, createdAt: Date.now() });
  return id;
}

async function uploadFileToDevice(request, env, user, deviceId) {
  await saas(env).requireFeature(user.workspaceId,"fileTransfer");
  await saas(env).requireAccess(user.workspaceId);
  const device = await ownedDevice(env, user, deviceId, false, "control");
  if (deviceAccessPolicy(device).fileMode === "disabled") throw new HttpError(403, "File transfer is disabled by device policy.");
  if (!supportsCommand(device, "file-download")) throw new HttpError(409, "File transfer is not supported by this installed native agent.");
  if (!device.last_seen_at || Date.now() - Number(device.last_seen_at) >= AGENT_ONLINE_MS) throw new HttpError(409, "The device is offline. Bring it online before transferring a file.");
  if (versionIsOlder(device.agent_version, "1.7.0")) throw new HttpError(409, "The device must finish its RelayDesk 1.7 background update before file transfer is available.");
  const announced = Number(request.headers.get("content-length") || 0);
  if (announced > MAX_FILE_BYTES) throw new HttpError(413, "RelayDesk file transfers are limited to 50 MB.");
  const rawFilename = transferFilenameHeader(request.headers);
  if (rawFilename === null) throw new HttpError(400, "Invalid UTF-8 filename header.");
  const filename = safeFilename(rawFilename);
  const bytes = await readBoundedBody(request, MAX_FILE_BYTES, () => new HttpError(413, "RelayDesk file transfers are limited to 50 MB."));
  if (!bytes.byteLength) throw new HttpError(400, "Choose a non-empty file to transfer.");
  if (bytes.byteLength > MAX_FILE_BYTES) throw new HttpError(413, "RelayDesk file transfers are limited to 50 MB.");
  const transferId = randomToken("transfer", 12); const objectKey = `transfers/${transferId}/payload`; const now = Date.now();
  await bucket(env).put(objectKey, bytes, { httpMetadata: { contentType: "application/octet-stream", cacheControl: "no-store" }, customMetadata: { filename, deviceId } });
  await dbRun(env, "INSERT INTO file_transfers (id, device_id, actor_user_id, direction, filename, object_key, size_bytes, status, created_at, updated_at, expires_at) VALUES (?, ?, ?, 'to_device', ?, ?, ?, 'queued', ?, ?, ?)", transferId, deviceId, user.id, filename, objectKey, bytes.byteLength, now, now, now + FILE_TRANSFER_TTL_MS);
  const commandId = await queueFileTransferCommand(env, user, deviceId, "file-download", { transferId, filename, sizeBytes: bytes.byteLength, sha256: await sha256Bytes(bytes) });
  await writeAudit(env, { actorType: "admin", actorId: user.id, action: "file.to_device.queued", targetType: "device", targetId: deviceId, detail: { filename, sizeBytes: bytes.byteLength, transferId } });
  return json({ transfer: summarizeTransfer(await dbFirst(env, "SELECT * FROM file_transfers WHERE id = ?", transferId)), commandId, message: `${filename} is queued for secure delivery to ${device.name}.` }, { status: 202 });
}

async function requestFileFromDevice(request, env, user, deviceId) {
  await saas(env).requireFeature(user.workspaceId,"fileTransfer");
  await saas(env).requireAccess(user.workspaceId);
  const device = await ownedDevice(env, user, deviceId, false, "control");
  if (deviceAccessPolicy(device).fileMode === "disabled") throw new HttpError(403, "File transfer is disabled by device policy.");
  if (!supportsCommand(device, "file-upload")) throw new HttpError(409, "File transfer is not supported by this installed native agent.");
  if (!device.last_seen_at || Date.now() - Number(device.last_seen_at) >= AGENT_ONLINE_MS) throw new HttpError(409, "The device is offline. Bring it online before requesting a file.");
  if (versionIsOlder(device.agent_version, "1.7.0")) throw new HttpError(409, "The device must finish its RelayDesk 1.7 background update before file transfer is available.");
  const body = await parseBody(request); let remotePath = String(body.remotePath || "").trim();
  if (remotePath.startsWith('"') && remotePath.endsWith('"')) remotePath = remotePath.slice(1, -1).trim();
  remotePath = remotePath.replace(/\//g, "\\");
  if (remotePath.length > 500 || /[\u0000-\u001f]/.test(remotePath) || !/^[A-Za-z]:\\[^:]+$/.test(remotePath)) throw new HttpError(400, "Choose an absolute local drive file path, such as C:\\Users\\Name\\Documents\\report.pdf. Network shares and alternate data streams are not supported.");
  const filename = safeFilename(remotePath); const transferId = randomToken("transfer", 12); const now = Date.now();
  await dbRun(env, "INSERT INTO file_transfers (id, device_id, actor_user_id, direction, filename, remote_path, size_bytes, status, created_at, updated_at, expires_at) VALUES (?, ?, ?, 'from_device', ?, ?, 0, 'awaiting_approval', ?, ?, ?)", transferId, deviceId, user.id, filename, remotePath, now, now, now + FILE_TRANSFER_TTL_MS);
  const commandId = await queueFileTransferCommand(env, user, deviceId, "file-upload", { transferId, remotePath, filename, maxBytes: MAX_FILE_BYTES, localApprovalRequired: true });
  await writeAudit(env, { actorType: "admin", actorId: user.id, action: "file.from_device.requested", targetType: "device", targetId: deviceId, detail: { filename, transferId, localApprovalRequired: true } });
  return json({ transfer: summarizeTransfer(await dbFirst(env, "SELECT * FROM file_transfers WHERE id = ?", transferId)), commandId, message: deviceAccessPolicy(device).fileMode === "unattended" ? "File requested under the unattended device policy; the agent verifies installation authorization." : "The remote computer will ask for approval before uploading this file." }, { status: 202 });
}

async function listDeviceTransfers(env, user, deviceId) {
  await ownedDevice(env, user, deviceId);
  await cleanupExpiredTransfers(env);
  const rows = await dbAll(env, "SELECT t.*, (SELECT c.result_json FROM commands c WHERE c.device_id = t.device_id AND c.type = 'file-download' AND json_extract(c.payload_json, '$.transferId') = t.id ORDER BY c.created_at DESC LIMIT 1) AS transfer_result_json FROM file_transfers t WHERE t.device_id = ? ORDER BY t.created_at DESC LIMIT 30", deviceId);
  return json({ transfers: rows.map(summarizeTransfer), maxFileBytes: MAX_FILE_BYTES });
}

async function downloadTransferredFile(env, user, transferId) {
  await saas(env).requireFeature(user.workspaceId,"fileTransfer");
  const transfer = await dbFirst(env, "SELECT * FROM file_transfers WHERE id = ? AND direction = 'from_device' AND status = 'ready' AND expires_at > ?", transferId, Date.now());
  if (!transfer) throw new HttpError(404, "This transferred file is unavailable or expired.");
  await ownedDevice(env, user, transfer.device_id);
  if (user.role !== "administrator" && transfer.actor_user_id !== user.id) throw new HttpError(403, "Only the requesting technician can download this file.");
  const object = await bucket(env).get(transfer.object_key);
  if (!object) throw new HttpError(404, "The transferred file is no longer stored.");
  const filename = safeFilename(transfer.filename);
  await writeAudit(env, { actorType: "admin", actorId: user.id, action: "file.downloaded", targetType: "device", targetId: transfer.device_id, detail: { filename, transferId } });
  return new Response(object.body, { headers: securityHeaders({ "content-type": "application/octet-stream", "content-disposition": transferDisposition(filename), "content-length": String(object.size || transfer.size_bytes), "x-content-type-options": "nosniff" }) });
}

async function agentFileDownload(request, env, agentId, url) {
  await authenticateAgent(request, env, agentId); const transferId = cleanText(url.searchParams.get("transferId"), 100);
  const transfer = await dbFirst(env, "SELECT * FROM file_transfers WHERE id = ? AND device_id = ? AND direction = 'to_device' AND status IN ('queued','transferring') AND expires_at > ?", transferId, agentId, Date.now());
  if (!transfer) throw new HttpError(404, "This file transfer is unavailable or expired.");
  const object = await bucket(env).get(transfer.object_key); if (!object) throw new HttpError(404, "The transfer payload is unavailable.");
  await dbRun(env, "UPDATE file_transfers SET status = 'transferring', updated_at = ? WHERE id = ?", Date.now(), transferId);
  return new Response(object.body, { headers: securityHeaders({ "content-type": "application/octet-stream", "content-length": String(object.size || transfer.size_bytes), "x-relaydesk-filename": asciiTransferFilename(transfer.filename), "x-relaydesk-filename-utf8": encodedTransferFilename(transfer.filename) }) });
}

async function agentFileUpload(request, env, agentId) {
  await authenticateAgent(request, env, agentId); const transferId = cleanText(request.headers.get("x-relaydesk-transfer-id"), 100);
  const transfer = await dbFirst(env, "SELECT * FROM file_transfers WHERE id = ? AND device_id = ? AND direction = 'from_device' AND status IN ('awaiting_approval','transferring') AND expires_at > ?", transferId, agentId, Date.now());
  if (!transfer) throw new HttpError(404, "This file transfer is unavailable or expired.");
  const announced = Number(request.headers.get("content-length") || 0); if (announced > MAX_FILE_BYTES) throw new HttpError(413, "RelayDesk file transfers are limited to 50 MB.");
  const bytes = await readBoundedBody(request, MAX_FILE_BYTES, () => new HttpError(413, "The uploaded file exceeds 50 MB.")); if (!bytes.byteLength || bytes.byteLength > MAX_FILE_BYTES) throw new HttpError(413, "The uploaded file is empty or exceeds 50 MB.");
  const objectKey = `transfers/${transferId}/payload`; await bucket(env).put(objectKey, bytes, { httpMetadata: { contentType: "application/octet-stream", cacheControl: "no-store" }, customMetadata: { filename: transfer.filename, deviceId: agentId } });
  await dbRun(env, "UPDATE file_transfers SET object_key = ?, size_bytes = ?, status = 'ready', error_message = NULL, updated_at = ? WHERE id = ?", objectKey, bytes.byteLength, Date.now(), transferId);
  return json({ ok: true, sizeBytes: bytes.byteLength });
}

async function refreshPreview(request, env, user, deviceId) {
  await saas(env).requireFeature(user.workspaceId,"remoteView");
  await saas(env).requireAccess(user.workspaceId);
  const device = await ownedDevice(env, user, deviceId);
  const row = await ensureRealtimeRow(env, deviceId);
  if (row.local_paused) throw new HttpError(409, "Remote access is paused on this computer.");
  if (Date.now() - Number(device.last_seen_at || 0) >= AGENT_ONLINE_MS) throw new HttpError(409, "The computer is offline. Reconnect it before refreshing the preview.");
  // Reuse a pending request rather than enqueueing one for every repeated click.
  const pending = await dbFirst(env, "SELECT id FROM commands WHERE device_id = ? AND type = 'screenshot-request' AND status IN ('pending','delivered') AND created_at > ? ORDER BY created_at DESC LIMIT 1", deviceId, Date.now() - 15000);
  if (pending) return json({ commandId: pending.id, previousFrameAt: Number(device.last_frame_at || 0) });
  const command = new Request(request.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({type: "screenshot-request", payload: {}}) });
  const response = await queueCommand(command, env, user, deviceId);
  const result = await response.json();
  return json({ ...result, previousFrameAt: Number(device.last_frame_at || 0) }, {status: response.status});
}

async function getFrame(request, env, user, deviceId) {
  await saas(env).requireFeature(user.workspaceId,"remoteView");
  await ownedDevice(env, user, deviceId);
  const object = await bucket(env).get(`devices/${deviceId}/latest.jpg`);
  if (!object) throw new HttpError(404, "No screen frame is available yet.");
  const rawEtag = object.httpEtag || object.etag || "";
  const etag = rawEtag && !String(rawEtag).startsWith('"') ? `"${rawEtag}"` : String(rawEtag);
  const headers = securityHeaders({
    "content-type": object.httpMetadata?.contentType || "image/jpeg",
    "x-relaydesk-captured-at": object.customMetadata?.capturedAt || "",
    "x-relaydesk-received-at": object.customMetadata?.receivedAt || "",
    ...(etag ? { etag } : {}),
  });
  if (etag && request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  if (object.size) headers["content-length"] = String(object.size);
  return new Response(object.body, { headers });
}

async function authenticateAgent(request, env, expectedId) {
  const authorization = request.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer ")) throw new HttpError(401, "Agent authentication required.");
  const secret = authorization.slice(7).trim();
  if (!secret) throw new HttpError(401, "Agent authentication required.");
  const row = await dbFirst(env, "SELECT * FROM devices WHERE id = ? AND revoked_at IS NULL", expectedId);
  const suppliedHash = await hashToken(secret);
  if (!row || (row.secret_hash !== suppliedHash && row.pending_secret_hash !== suppliedHash)) throw new HttpError(401, "Agent credentials are invalid or revoked.");
  env._workspaceId = row.workspace_id;
  row.pendingSecretAuthenticated = Boolean(row.pending_secret_hash && row.pending_secret_hash === suppliedHash);
  return row;
}

async function agentRealtimeState(request, env, agentId, ctx) {
  const device = await authenticateAgent(request, env, agentId);
  await pruneRealtimeViewers(env, agentId);
  let row = await ensureRealtimeRow(env, agentId);
  const body = request.method === "POST" ? await parseBody(request) : {};
  const paused = typeof body.paused === "boolean" ? body.paused : Boolean(row.local_paused);
  const runtimeState = cleanText(body.runtime?.state, 40);
  const runtimeDetail = cleanText(body.runtime?.detail, 500);
  const runtimeError = ["error", "recovering"].includes(runtimeState) ? runtimeDetail || `Auto HD reported ${runtimeState}.` : null;
  await dbRun(env, "UPDATE realtime_streams SET agent_seen_at = ?, local_paused = ?, last_error = ? WHERE device_id = ?", Date.now(), paused ? 1 : 0, runtimeError, agentId);
  if (row.desired_active && (paused || Number(row.lease_until) <= Date.now())) {
    const stopped = await deactivateRealtime(env, agentId, row.generation, ctx);
    if (stopped) {
      await queueSafetyRelease(env, {
        deviceId: agentId,
        deviceName: device.name,
        actorId: "system",
        actorType: "system",
        reason: paused ? "local_support_paused" : "viewer_lease_expired",
      });
    }
  } else {
    await scheduleRealtimeCleanup(env, agentId, ctx);
  }
  row = await ensureRealtimeRow(env, agentId);
  const viewers = await dbFirst(env, "SELECT COUNT(*) AS n FROM realtime_viewer_leases WHERE device_id = ? AND generation = ? AND expires_at > ?", agentId, row.generation, Date.now());
  const idle = realtimeActive(row) && Number(viewers.n) === 0 && warmIdleMs(env, device) > 0;
  const ice = await turnIceConfiguration(env).catch((error) => {
    console.warn("TURN credentials unavailable for agent state", { agentId, error: error?.message });
    return { iceServers: [{ urls: ["stun:stun.cloudflare.com:3478"] }], configured: false, expiresAt: null };
  });
  return json({
    configured: realtimeConfig(env).configured,
    turnConfigured: ice.configured,
    iceServers: ice.iceServers,
    iceExpiresAt: ice.expiresAt,
    desiredActive: realtimeActive(row),
    idle,
    leaseUntil: Number(row.lease_until),
    generation: Number(row.generation),
    targetFps: Number(row.target_fps),
    maxWidth: Number(row.max_width),
    monitorId: row.monitor_id,
    monitorRevision: Number(row.updated_at || 0),
    monitor: row.monitor_id === "all" ? { id: "all", name: "All monitors", combined: true } : safeParse(device.monitors_json, []).find((monitor) => monitor.id === row.monitor_id) || null,
  });
}

async function agentRealtimePublish(request, env, agentId, ctx) {
  const device = await authenticateAgent(request, env, agentId);
  const body = await parseBody(request);
  const row = await ensureRealtimeRow(env, agentId);
  if (!realtimeActive(row) || Number(body.generation) !== Number(row.generation)) throw new HttpError(409, "This realtime stream request is no longer active.");
  const description = body.sessionDescription;
  const mid = cleanText(body.mid, 32);
  if (description?.type !== "offer" || !description?.sdp || !mid) throw new HttpError(400, "A valid realtime publication offer is required.");
  const session = await sfuRequest(env, "/sessions/new");
  if (!session.sessionId) throw new HttpError(502, "Cloudflare Realtime did not create a publisher session.");
  await dbRun(env, "INSERT INTO realtime_tracks (session_id, device_id, owner_user_id, generation, role, mid, updated_at) VALUES (?, ?, ?, ?, 'publisher', ?, ?)", session.sessionId, agentId, device.owner_user_id, row.generation, mid, Date.now());
  let publication;
  try {
    publication = await sfuRequest(env, `/sessions/${encodeURIComponent(session.sessionId)}/tracks/new`, {
    body: {
      sessionDescription: { type: "offer", sdp: String(description.sdp).slice(0, 60_000) },
      tracks: [{ location: "local", mid, trackName: "screen" }],
    },
    });
    if (publication.sessionDescription?.type !== "answer") throw new HttpError(502, "Cloudflare returned an incomplete video answer.");
    const changed = await dbRun(env,
      "UPDATE realtime_streams SET publisher_session_id = ?, publisher_mid = ?, publisher_connected_at = NULL, monitor_ready_revision = NULL, last_error = NULL, updated_at = ? WHERE device_id = ? AND generation = ? AND desired_active = 1 AND local_paused = 0 AND lease_until > ? AND publisher_session_id IS ? AND EXISTS (SELECT 1 FROM devices WHERE id = ? AND revoked_at IS NULL)",
      session.sessionId, mid, Date.now(), agentId, row.generation, Date.now(), row.publisher_session_id, agentId);
    if (!changed.meta?.changes) throw new HttpError(409, "This realtime stream request was replaced.");
    if (row.publisher_session_id) {
      await dbRun(env, "UPDATE realtime_tracks SET close_pending = 1 WHERE session_id = ?", row.publisher_session_id);
      await scheduleRealtimeCleanup(env, agentId, ctx);
    }
    return json({ sessionDescription: publication.sessionDescription, sessionId: session.sessionId });
  } catch (error) {
    await dbRun(env, "UPDATE realtime_tracks SET close_pending = 1 WHERE session_id = ?", session.sessionId);
    await dbRun(env, "UPDATE realtime_streams SET last_error = ? WHERE device_id = ? AND generation = ?", "Video publication failed. Reconnect or check SFU credentials.", agentId, row.generation);
    await scheduleRealtimeCleanup(env, agentId, ctx);
    throw error;
  }
}

async function agentRealtimeStatus(request, env, agentId) {
  await authenticateAgent(request, env, agentId);
  const body = await parseBody(request);
  const telemetry = body.telemetry && typeof body.telemetry === "object" ? body.telemetry : {};
  const now = Date.now();
  const previous = await dbFirst(env, "SELECT generation, publisher_connected_at, publisher_session_id, quality_profile, monitor_id, updated_at FROM realtime_streams WHERE device_id = ?", agentId);
  const result = await dbRun(env, "UPDATE realtime_streams SET publisher_connected_at = ?, last_error = ?, actual_fps = ?, actual_width = ?, actual_height = ?, actual_bitrate_kbps = ?, quality_profile = ?, transport_path = ?, telemetry_at = ? WHERE device_id = ? AND generation = ? AND publisher_session_id = ? AND desired_active = 1 AND lease_until > ? AND local_paused = 0", body.connected ? now : null, body.connected ? null : "Publisher disconnected; reconnecting.", Math.round(clamp(telemetry.framesPerSecond, 0, 120, 0)), Math.round(clamp(telemetry.width, 0, 7680, 0)), Math.round(clamp(telemetry.height, 0, 4320, 0)), Math.round(clamp(telemetry.bitrateKbps, 0, 100_000, 0)), cleanText(telemetry.qualityProfile, 40) || null, cleanText(telemetry.transportPath, 80) || null, now, agentId, Number(body.generation), cleanText(body.sessionId, 200), now);
  if (!result.meta?.changes) throw new HttpError(409, "This publication is no longer active.");
  // A capture acknowledgement is advisory and scoped to the exact publication
  // and selection revision. Older agents omit it; stale callbacks never confirm
  // a later A -> B -> A selection with the same monitor id.
  if (body.connected && body.monitorReady === true && previous?.publisher_session_id === body.sessionId && Number(previous.generation) === Number(body.generation) && previous.monitor_id === body.monitorId && Number(previous.updated_at) === Number(body.monitorRevision))
  {
    // Commit readiness for the exact publication before notifying subscribers.
    // Polling viewers can recover it after a transient signal failure.
    const confirmed = await dbRun(env, "UPDATE realtime_streams SET monitor_ready_revision = updated_at WHERE device_id = ? AND generation = ? AND publisher_session_id = ? AND monitor_id = ? AND updated_at = ? AND publisher_connected_at IS NOT NULL",
      agentId, Number(body.generation), body.sessionId, body.monitorId, Number(body.monitorRevision));
    if (confirmed.meta?.changes) await notifySignalHub(env, agentId, {
      type: "monitor.capture_ready", generation: Number(body.generation), monitorId: body.monitorId, monitorRevision: Number(body.monitorRevision),
    });
  }
  const wasReady = Boolean(previous?.publisher_connected_at && previous.quality_profile !== "standby");
  const isReady = Boolean(body.connected && telemetry.qualityProfile !== "standby");
  if (wasReady !== isReady)
    await notifySignalHub(env, agentId, { type: "publisher.changed", generation: Number(body.generation), ready: isReady });
  if (previous && !!previous.publisher_connected_at !== !!body.connected) {
    try { await appendConnectionEvent(env, { deviceId: agentId, viewerId: cleanText(body.sessionId, 100) || "publisher", source: "agent", generation: Number(body.generation), code: body.connected ? "publisher_connected" : "publisher_disconnected", detail: { fps: telemetry.framesPerSecond, width: telemetry.width, height: telemetry.height, bitrateKbps: telemetry.bitrateKbps, path: telemetry.transportPath } }); }
    catch { /* Diagnostic storage must never interrupt the working publisher. */ }
  }
  return json({ ok: true });
}

function normalizeMonitors(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 16).map((monitor, index) => ({
    id: cleanText(monitor?.id || `display-${index}`, 64),
    name: cleanText(monitor?.name || `Display ${index + 1}`, 80),
    primary: Boolean(monitor?.primary),
    combined: Boolean(monitor?.combined),
    x: Math.round(clamp(monitor?.x, -100_000, 100_000, 0)),
    y: Math.round(clamp(monitor?.y, -100_000, 100_000, 0)),
    width: Math.round(clamp(monitor?.width, 0, 16_384, 0)),
    height: Math.round(clamp(monitor?.height, 0, 16_384, 0)),
    scale: clamp(monitor?.scale, 0.5, 4, 1),
  }));
}

function normalizeDiagnostics(value) {
  const source = value && typeof value === "object" ? value : {};
  const status = (entry, fallback) => ({
    state: cleanText(entry?.state || fallback, 40),
    detail: cleanText(entry?.detail, 500),
    updatedAt: cleanText(entry?.updatedAt, 40),
    pid: Number.isInteger(Number(entry?.pid)) ? Number(entry.pid) : null,
  });
  const log = (text) => String(text || "").replace(/[^\x09\x0A\x0D\x20-\x7E]/g, "?").slice(-12_000);
  return {
    capabilities: source.capabilities && Array.isArray(source.capabilities.commands) ? {
      reported: true,
      commands: source.capabilities.commands.slice(0, 40).map(x => cleanText(x, 60)),
      operations: Array.isArray(source.capabilities.operations) ? source.capabilities.operations.slice(0, 30).map(x => cleanText(x, 60)) : [],
      elevated: source.capabilities.elevated === true,
      serviceReady: source.capabilities.serviceReady === true,
      privilegedReady: source.capabilities.privilegedReady === true,
      desktopState: cleanText(source.capabilities.desktopState, 60),
      networkAdapters: Array.isArray(source.capabilities.networkAdapters) ? source.capabilities.networkAdapters.slice(0, 16).map(a => ({ name: cleanText(a.name, 100), address: cleanText(a.address, 40), mask: cleanText(a.mask, 40), broadcast: cleanText(a.broadcast, 40), macAddress: normalizeMacAddress(a.macAddress) })) : [],
    } : null,
    generatedAt: cleanText(source.generatedAt, 40),
    controller: status(source.controller, "unknown"),
    autoHd: status(source.autoHd, "unknown"),
    update: source.update && typeof source.update === "object" ? {
      state: cleanText(source.update.state || source.update.status, 40),
      message: cleanText(source.update.message || source.update.detail || source.update.error, 500),
      attemptId: cleanText(source.update.attemptId, 120),
      status: cleanText(source.update.status || source.update.state, 40), version: cleanText(source.update.version, 40), updatedAt: cleanText(source.update.updatedAt, 40), error: cleanText(source.update.error, 500),
    } : null,
    recentControllerLog: log(source.recentControllerLog),
    recentSetupLog: log(source.recentSetupLog),
  };
}

function normalizeInventory(value) {
  const source = value && typeof value === "object" ? value : {};
  const disk = Array.isArray(source.disks) ? source.disks.slice(0, 16).map((item) => ({ name: cleanText(item?.name, 80), filesystem: cleanText(item?.filesystem, 40), sizeBytes: Math.round(clamp(item?.sizeBytes, 0, Number.MAX_SAFE_INTEGER, 0)), freeBytes: Math.round(clamp(item?.freeBytes, 0, Number.MAX_SAFE_INTEGER, 0)) })) : [];
  return { cpu: cleanText(source.cpu, 200), cpuUtilizationPercent: typeof source.cpuUtilizationPercent === "number" && Number.isFinite(source.cpuUtilizationPercent) && source.cpuUtilizationPercent >= 0 && source.cpuUtilizationPercent <= 100 ? Math.round(source.cpuUtilizationPercent * 10) / 10 : null, cpuCores: Math.round(clamp(source.cpuCores, 0, 512, 0)), memoryTotalBytes: Math.round(clamp(source.memoryTotalBytes, 0, Number.MAX_SAFE_INTEGER, 0)), memoryFreeBytes: Math.round(clamp(source.memoryFreeBytes, 0, Number.MAX_SAFE_INTEGER, 0)), osName: cleanText(source.osName, 160), osVersion: cleanText(source.osVersion, 120), architecture: cleanText(source.architecture, 40), uptimeSeconds: Math.round(clamp(source.uptimeSeconds, 0, Number.MAX_SAFE_INTEGER, 0)), localIps: Array.isArray(source.localIps) ? source.localIps.slice(0, 16).map((item) => cleanText(item, 80)).filter(Boolean) : [], disks: disk, collectedAt: cleanText(source.collectedAt, 40) };
}

function normalizeHealth(value) {
  const source = value && typeof value === "object" ? value : {};
  const entries = (items) => Array.isArray(items) ? items.slice(0, 30).map((item) => ({ name: cleanText(item?.name, 120), state: cleanText(item?.state, 40), detail: cleanText(item?.detail, 300) })) : [];
  return { overall: ["healthy", "warning", "critical"].includes(source.overall) ? source.overall : "unknown", services: entries(source.services), processes: entries(source.processes), collectedAt: cleanText(source.collectedAt, 40), windowsUpdate: source.windowsUpdate && typeof source.windowsUpdate === "object" ? {
    rebootRequired: typeof source.windowsUpdate.rebootRequired === "boolean" ? source.windowsUpdate.rebootRequired : null,
    lastSuccessfulInstall: cleanText(source.windowsUpdate.lastSuccessfulInstall, 64),
    collectedAt: cleanText(source.windowsUpdate.collectedAt, 40),
  } : null };
}

async function agentHeartbeat(request, env, agentId) {
  const device = await authenticateAgent(request, env, agentId);
  const body = await parseBody(request);
  const monitors = normalizeMonitors(body.monitors);
  const selected = monitors.some((monitor) => monitor.id === device.selected_monitor_id)
    ? device.selected_monitor_id
    : monitors.find((monitor) => monitor.primary)?.id || monitors[0]?.id || "display-0";
  const now = Date.now();
  await dbRun(env, "UPDATE wake_attempts SET status = 'online', completed_at = ? WHERE target_device_id = ? AND status IN ('pending','sent') AND created_at > ?", now, agentId, now - 180_000);
  const diagnostics = normalizeDiagnostics(body.diagnostics);
  const inventory = normalizeInventory(body.inventory);
  const health = normalizeHealth(body.health);
  const media = await ensureRealtimeRow(env, agentId);
  const combinedSupported = Number(String(body.agentVersion || device.agent_version).split(".")[0]) < 2;
  if (!monitors.some((monitor) => monitor.id === media.monitor_id) && !(media.monitor_id === "all" && combinedSupported && monitors.length > 1)) {
    await dbRun(env, "UPDATE realtime_streams SET monitor_id = ?, updated_at = ? WHERE device_id = ? AND monitor_id = ?", selected, now, agentId, media.monitor_id);
  }
  await dbRun(
    env,
    "UPDATE devices SET status = 'online', platform = ?, hostname = ?, agent_version = ?, monitors_json = ?, selected_monitor_id = ?, diagnostics_json = ?, inventory_json = ?, health_json = ?, last_inventory_at = ?, last_seen_at = ? WHERE id = ? AND revoked_at IS NULL",
    cleanText(body.platform, 100),
    cleanText(body.hostname, 100),
    cleanText(body.agentVersion, 40),
    JSON.stringify(monitors),
    selected,
    JSON.stringify(diagnostics),
    JSON.stringify(inventory),
    JSON.stringify(health),
    now,
    now,
    agentId,
  );
  if (device.last_seen_at && now - Number(device.last_seen_at) >= AGENT_ONLINE_MS) {
    try { await appendConnectionEvent(env, {deviceId: agentId, viewerId: "agent-contact", source: "agent", code: "contact_resumed", detail: {lastContactAt: Number(device.last_seen_at)}}); }
    catch { console.warn("Agent availability history unavailable"); }
  }
  const activeAttempt = await dbFirst(env, "SELECT id, target_version FROM agent_update_attempts WHERE device_id = ? AND status IN ('offered','downloading','installing') ORDER BY offered_at DESC LIMIT 1", agentId);
  // Service health may report rollback after the new version's first heartbeat.
  const failedAttempt = diagnostics.update?.attemptId && ["failed", "rolled_back"].includes(diagnostics.update.state)
    ? await dbFirst(env, "SELECT id, target_version FROM agent_update_attempts WHERE id = ? AND device_id = ? AND status IN ('offered','downloading','installing','completed')", diagnostics.update.attemptId, agentId) : null;
  const reportedFailure = failedAttempt && (!activeAttempt || failedAttempt.id === activeAttempt.id);
  if (reportedFailure) {
    await dbRun(env, "UPDATE agent_update_attempts SET status = ?, message = ?, completed_at = ? WHERE id = ?", diagnostics.update.state, diagnostics.update.message, now, failedAttempt.id);
    await pauseRolloutAfterFailures(env, failedAttempt.target_version);
  } else if (activeAttempt && compareVersions(body.agentVersion, activeAttempt.target_version) >= 0) {
    await dbRun(env, "UPDATE agent_update_attempts SET status = 'completed', message = 'Updated agent version confirmed by heartbeat.', completed_at = ? WHERE id = ?", now, activeAttempt.id);
  }
  if (device.pendingSecretAuthenticated) {
    await dbRun(env, "UPDATE devices SET secret_hash = pending_secret_hash, pending_secret_hash = NULL WHERE id = ? AND pending_secret_hash IS NOT NULL", agentId);
    await dbRun(env, "UPDATE commands SET payload_json = '{}' WHERE device_id = ? AND type = 'rotate-secret'", agentId);
  }
  return json({ ok: true, serverTime: now, selectedMonitorId: selected, accessPolicy: deviceAccessPolicy(device) });
}

async function agentUpdateManifest(request, env, agentId, url) {
  await authenticateAgent(request, env, agentId);
  const currentVersion = cleanText(url.searchParams.get("currentVersion"), 40);
  const available = versionIsOlder(currentVersion, CURRENT_AGENT_VERSION);
  if (!available) return json({ available: false, currentVersion, latestVersion: CURRENT_AGENT_VERSION });
  const script = buildRealtimeRepairInstaller();
  return json({ available: true, currentVersion, version: CURRENT_AGENT_VERSION, sha256: await sha256Hex(script) });
}

async function agentUpdateDownload(request, env, agentId, url) {
  await authenticateAgent(request, env, agentId);
  const version = cleanText(url.searchParams.get("version"), 40);
  if (version !== CURRENT_AGENT_VERSION) throw new HttpError(409, "This update has been replaced by a newer RelayDesk release.");
  return download(buildRealtimeRepairInstaller(), `RelayDesk-Update-${CURRENT_AGENT_VERSION}.ps1`);
}

// Queue-time approval can become stale while an agent is offline or retrying.
async function queuedCommandAuthorized(env, command, payload, deviceId) {
  const actor = await dbFirst(env, "SELECT * FROM technicians WHERE user_id = ? AND workspace_id = ?", command.actor_user_id, env._workspaceId);
  if (!actor || actor.status !== "active") return false;
  const principal = {id: actor.user_id, technicianId: actor.id, workspaceId: actor.workspace_id, role: actor.role};
  try {
    const device = await ownedDevice(env, principal, deviceId, false, ["screenshot-request", "stream-config"].includes(command.type) ? "view" : "control");
    if (["agent-uninstall", "rotate-secret", "operation-run"].includes(command.type)) requireRole(principal, ["administrator"]);
    if (command.type === "wake-on-lan") {
      const wake = await dbFirst(env, "SELECT target_device_id FROM wake_attempts WHERE id = ? AND relay_device_id = ? AND actor_user_id = ?", payload.attemptId, deviceId, actor.user_id);
      if (!wake) return false;
      await ownedDevice(env, principal, wake.target_device_id, false, "control");
    }
    if (command.type.startsWith("file-") && deviceAccessPolicy(device).fileMode === "disabled") return false;
    if (command.type === "clipboard-set" && deviceAccessPolicy(device).clipboardMode === "disabled") return false;
    if (["input", "privacy-screen", "local-input", "clipboard-set", "secure-attention"].includes(command.type)) {
      const lease = await currentControlLease(env, deviceId);
      if (!lease || lease.technician_id !== actor.id) return false;
    }
    return true;
  } catch (error) {
    if (error instanceof HttpError && [403, 404, 409].includes(error.status)) return false;
    throw error;
  }
}

async function agentCommands(request, env, agentId) {
  await authenticateAgent(request, env, agentId);
  const now = Date.now();
  const retryBefore = now - 30_000;
  await dbRun(env,"UPDATE commands SET status='expired',completed_at=? WHERE device_id=? AND type='input' AND status IN ('pending','delivered') AND created_at<?",now,agentId,now-1000);
  await dbRun(
    env,
    "UPDATE commands SET status = 'expired', completed_at = ? WHERE device_id = ? AND status IN ('pending', 'delivered') AND type != 'agent-uninstall' AND created_at < ?",
    now,
    agentId,
    now - 5 * 60_000,
  );
  await dbRun(env, "UPDATE commands SET status = 'expired', completed_at = ? WHERE device_id = ? AND type = 'agent-uninstall' AND status IN ('pending','delivered') AND created_at < ?", now, agentId, now - 7 * 86400000);
  let rows = await dbAll(
    env,
    "SELECT id, type, actor_user_id, payload_json, created_at, attempts FROM commands WHERE device_id = ? AND attempts < 5 AND (status = 'pending' OR (status = 'delivered' AND delivered_at < ?)) ORDER BY created_at LIMIT 10",
    agentId,
    retryBefore,
  );
  const license=await saas(env).license(env._workspaceId), active=saas(env).entitled(license), features=planFeatures(license.features_json);
  const allowed=[];
  for (const row of rows) {
    const payload = safeParse(row.payload_json, {}), feature = commandFeature(row.type, payload);
    const release = (["privacy-screen", "local-input"].includes(row.type) && payload.enabled === false) || (row.type === "stream-config" && payload.active === false);
    let permitted = release || (active && features[feature] && (!["input", "privacy-screen", "local-input", "clipboard-set", "secure-attention"].includes(row.type) || (features.remoteControl && features.remoteView)));
    if (permitted && !release) permitted = await queuedCommandAuthorized(env, row, payload, agentId);
    if (permitted) allowed.push(row);
    else {
      await dbRun(env, "UPDATE commands SET status='expired',completed_at=? WHERE id=?", now, row.id);
      if (row.type === "operation-run" && payload.operationId) await dbRun(env, "UPDATE operation_jobs SET status='expired',completed_at=? WHERE id=? AND device_id=? AND status='pending'", now, payload.operationId, agentId);
    }
  }
  rows=allowed;
  for (const row of rows) if (row.type === "operation-run") {
    const id = safeParse(row.payload_json, {}).operationId;
    if (id) await dbRun(env, "UPDATE operation_jobs SET status = 'running', started_at = COALESCE(started_at, ?) WHERE id = ? AND device_id = ? AND status = 'pending'", now, id, agentId);
  }
  if (rows.length) {
    const statements = rows.map((row) => database(env).prepare("UPDATE commands SET status = 'delivered', delivered_at = ?, attempts = attempts + 1 WHERE id = ? AND device_id = ?").bind(Date.now(), row.id, agentId));
    await database(env).batch(statements);
  }
  await dbRun(env, "UPDATE devices SET status = 'online', last_seen_at = ? WHERE id = ? AND revoked_at IS NULL", Date.now(), agentId);
  return json({ commands: rows.map((row) => ({ id: row.id, type: row.type, payload: safeParse(row.payload_json, {}), createdAt: Number(row.created_at) })) });
}

async function agentResult(request, env, agentId) {
  await authenticateAgent(request, env, agentId);
  const body = await parseBody(request);
  const commandId = cleanText(body.commandId, 80);
  const command = await dbFirst(env, "SELECT id, type, actor_user_id, payload_json FROM commands WHERE id = ? AND device_id = ?", commandId, agentId);
  if (!command) throw new HttpError(404, "Command not found.");
  const status = ["completed", "approved", "denied", "failed"].includes(body.status) ? body.status : "completed";
  const result = {
    message: cleanText(body.message, 500),
    data: body.data && typeof body.data === "object" ? body.data : undefined,
  };
  if (command.type === "agent-uninstall") {
    await dbRun(env, "UPDATE commands SET status = ?, result_json = ? WHERE id = ? AND status IN ('pending','delivered')", status === "failed" ? "failed" : "running", JSON.stringify(result), commandId);
    return json({ ok: true });
  }
  await dbRun(env, "UPDATE commands SET status = ?, result_json = ?, completed_at = ? WHERE id = ? AND device_id = ?", status, JSON.stringify(result).slice(0, 8000), Date.now(), commandId, agentId);
  if (command.type === "file-download" || command.type === "file-upload") {
    const transferId = cleanText(safeParse(command.payload_json, {}).transferId, 100);
    if (transferId) {
      if (["failed", "denied"].includes(status)) await dbRun(env, "UPDATE file_transfers SET status = ?, error_message = ?, updated_at = ? WHERE id = ? AND device_id = ?", status, result.message || "Transfer failed.", Date.now(), transferId, agentId);
      else if (command.type === "file-download") {
        const transfer = await dbFirst(env, "SELECT object_key FROM file_transfers WHERE id = ? AND device_id = ?", transferId, agentId);
        await dbRun(env, "UPDATE file_transfers SET status = 'completed', error_message = NULL, updated_at = ? WHERE id = ? AND device_id = ?", Date.now(), transferId, agentId);
        if (transfer?.object_key) await bucket(env).delete(transfer.object_key).catch(() => {});
      }
    }
  }
  if (command.type === "operation-run") {
    const operationId = cleanText(safeParse(command.payload_json, {}).operationId, 100);
    if (operationId) await dbRun(env, "UPDATE operation_jobs SET status = ?, result_json = ?, started_at = COALESCE(started_at, created_at), completed_at = ? WHERE id = ? AND device_id = ?", ["failed", "denied"].includes(status) ? status : "completed", JSON.stringify(result).slice(0, 20_000), Date.now(), operationId, agentId);
  }
  if (command.type === "wake-on-lan") {
    const attemptId = cleanText(safeParse(command.payload_json, {}).attemptId, 100);
    if (attemptId) await dbRun(env, "UPDATE wake_attempts SET status = ?, result_json = ?, completed_at = ? WHERE id = ? AND relay_device_id = ? AND status != 'online'", ["failed", "denied"].includes(status) ? status : "sent", JSON.stringify(result).slice(0, 8000), Date.now(), attemptId, agentId);
  }
  await writeAudit(env, {
    actorType: "agent",
    actorId: agentId,
    action: `command.${command.type}.${status}`,
    targetType: "device",
    targetId: agentId,
    detail: { message: result.message },
  });
  return json({ ok: true });
}

async function agentFrame(request, env, agentId, url) {
  await authenticateAgent(request, env, agentId);
  const announced = Number(request.headers.get("content-length") || 0);
  if (announced > MAX_FRAME_BYTES) throw new HttpError(413, "Screen frame exceeds the 4 MB limit.");
  const bytes = await readBoundedBody(request, MAX_FRAME_BYTES, () => new HttpError(413, "Screen frame exceeds the 4 MB limit."));
  if (!bytes.byteLength || bytes.byteLength > MAX_FRAME_BYTES) throw new HttpError(413, "Screen frame is empty or too large.");
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.startsWith("image/jpeg")) throw new HttpError(415, "Screen frames must be JPEG images.");
  const capturedAt = cleanText(request.headers.get("x-captured-at") || Date.now(), 40);
  const monitorId = cleanText(url.searchParams.get("monitorId") || "display-0", 64);
  await bucket(env).put(`devices/${agentId}/latest.jpg`, bytes, {
    httpMetadata: { contentType: "image/jpeg", cacheControl: "no-store" },
    customMetadata: { capturedAt, monitorId, receivedAt: String(Date.now()) },
  });
  await dbRun(env, "UPDATE devices SET status = 'online', last_seen_at = ?, last_frame_at = ?, selected_monitor_id = ? WHERE id = ? AND revoked_at IS NULL", Date.now(), Date.now(), monitorId, agentId);
  return new Response(null, { status: 204, headers: securityHeaders() });
}

async function createSupportSession(request, env, user) {
  await saas(env).requireAccess(user.workspaceId);
  const sessionId = randomToken("session", 10);
  const token = randomToken("admin", 20);
  const hash = await hashToken(token);
  const createdAt = Date.now();
  const expiresAt = createdAt + SESSION_TTL_MS;
  let code;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const nonce = crypto.getRandomValues(new Uint32Array(1))[0];
    const candidate = String(100000 + nonce % 900000);
    const inserted = await dbRun(env,
      `INSERT INTO support_sessions (id, code, admin_user_id, admin_token_hash, status, consent_json, created_at, expires_at, workspace_id)
       SELECT ?, ?, ?, ?, 'waiting', '{}', ?, ?, ? WHERE NOT EXISTS
       (SELECT 1 FROM support_sessions WHERE code = ? AND status != 'ended' AND expires_at > ?)`,
      sessionId, candidate, user.id, hash, createdAt, expiresAt, user.workspaceId, candidate, createdAt);
    if(inserted.meta?.changes){code=candidate;break}
  }
  if (!code) throw new HttpError(503, "Unable to allocate a support code. Please try again.");
  await writeAudit(env, { actorType: "admin", actorId: user.id, action: "session.created", targetType: "session", targetId: sessionId, detail: { expiresAt } });
  const origin = isAdminHost(request)?"https://"+appHost:new URL(request.url).origin;
  return json({ sessionId, code, token, expiresAt, customerUrl: `${origin}/join?code=${code}` }, { status: 201 });
}

function checkJoinRate(request) {
  const key = request.headers.get("cf-connecting-ip") || "unknown";
  const now = Date.now();
  const current = joinAttempts.get(key) || { count: 0, resetAt: now + 60_000 };
  if (now > current.resetAt) {
    current.count = 0;
    current.resetAt = now + 60_000;
  }
  current.count += 1;
  joinAttempts.set(key, current);
  if (current.count > 12) throw new HttpError(429, "Too many join attempts. Wait one minute and try again.");
  if (joinAttempts.size > 5000) {
    for (const [entry, value] of joinAttempts) if (value.resetAt < now) joinAttempts.delete(entry);
  }
}

async function joinSupportSession(request, env) {
  checkJoinRate(request);
  const body = await parseBody(request);
  const code = String(body.code || "").replace(/\D/g, "").slice(0, 6);
  const name = cleanText(body.name, 80);
  if (code.length !== 6 || !name) throw new HttpError(400, "A six-digit code and your name are required.");
  if (!body.consent?.screenShare) throw new HttpError(400, "Screen-sharing consent is required.");
  const session = await dbFirst(env, "SELECT * FROM support_sessions WHERE code = ? AND status != 'ended' AND expires_at > ?", code, Date.now());
  if (!session) throw new HttpError(404, "This support code is invalid or has expired.");
  await saas(env).requireAccess(session.workspace_id);
  if (session.customer_token_hash) throw new HttpError(409, "A customer has already joined this support session.");
  const token = randomToken("customer", 20);
  const tokenHash = await hashToken(token);
  const connectedAt = Date.now();
  const consent = { screenShare: true, chat: Boolean(body.consent?.chat), grantedAt: connectedAt };
  const result = await dbRun(
    env,
    "UPDATE support_sessions SET customer_token_hash = ?, customer_name = ?, consent_json = ?, status = 'joined', connected_at = ? WHERE id = ? AND customer_token_hash IS NULL AND status != 'ended' AND expires_at > ?",
    tokenHash,
    name,
    JSON.stringify(consent),
    connectedAt,
    session.id,
    connectedAt,
  );
  if (!result.success || Number(result.meta?.changes || 0) !== 1) throw new HttpError(409, "This support session was joined by someone else.");
  await writeAudit(env, { actorType: "customer", actorId: session.id, action: "session.consent_granted", targetType: "session", targetId: session.id, detail: consent });
  return json({ sessionId: session.id, token, expiresAt: Number(session.expires_at) });
}

async function validateSignalPeer(request, env, body) {
  const sessionId = cleanText(body.sessionId, 80);
  const role = body.role;
  const token = String(body.token || "");
  if (!sessionId || !["admin", "customer"].includes(role) || !token) throw new HttpError(400, "Invalid signaling credentials.");
  const session = await dbFirst(env, "SELECT * FROM support_sessions WHERE id = ? AND status != 'ended' AND expires_at > ?", sessionId, Date.now());
  if (!session) throw new HttpError(404, "Support session is unavailable, ended, or expired.");
  if (role === "admin") {
    const user = await requireAdmin(request, env);
    if (user.nativeLaunchId || session.workspace_id !== user.workspaceId || session.admin_user_id !== user.id || session.admin_token_hash !== (await hashToken(token))) throw new HttpError(403, "Session administrator credentials are invalid.");
  } else if (!session.customer_token_hash || session.customer_token_hash !== (await hashToken(token))) {
    throw new HttpError(403, "Customer session credentials are invalid.");
  }
  await saas(env).requireAccess(session.workspace_id);
  return { session, sessionId, role };
}

function validateSignalMessage(value) {
  if (!value || typeof value !== "object") throw new HttpError(400, "A signaling message is required.");
  if (!["peer-ready", "offer", "answer", "candidate", "chat"].includes(value.type)) throw new HttpError(400, "Unsupported signaling message.");
  if (value.type === "chat") {
    const text = typeof value.text === "string" ? value.text.trim() : "";
    if (!text || text.length > 1000) throw new HttpError(400, "Enter a message of up to 1,000 characters.");
    return JSON.stringify({type:"chat",text});
  }
  const serialized = JSON.stringify(value);
  if (encoder.encode(serialized).byteLength > 56 * 1024) throw new HttpError(413, "Signaling message is too large.");
  return serialized;
}

async function sendSignal(request, env) {
  const body = await parseBody(request);
  const { session, sessionId, role } = await validateSignalPeer(request, env, body);
  if (body.message?.type === "chat" && !safeParse(session.consent_json,{}).chat)
    throw new HttpError(409,"Chat is available after the customer joins.");
  const payload = validateSignalMessage(body.message);
  const recipientRole = role === "admin" ? "customer" : "admin";
  const createdAt = Date.now();
  await dbRun(
    env,
    "INSERT INTO signal_messages (session_id, sender_role, recipient_role, payload_json, created_at) VALUES (?, ?, ?, ?, ?)",
    sessionId,
    role,
    recipientRole,
    payload,
    createdAt,
  );
  if (body.message.type === "peer-ready" && session.status === "joined") {
    await dbRun(env, "UPDATE support_sessions SET status = 'connected' WHERE id = ? AND status = 'joined'", sessionId);
  }
  if (Math.random() < 0.03) {
    await dbRun(env, "DELETE FROM signal_messages WHERE created_at < ?", createdAt - 2 * 60 * 60 * 1000);
  }
  return json({ ok: true, queuedAt: createdAt }, { status: 202 });
}

async function sessionIceConfiguration(request, env) {
  const body = await parseBody(request);
  await validateSignalPeer(request, env, body);
  return json(await turnIceConfiguration(env));
}

async function pollSignals(request, env) {
  const body = await parseBody(request);
  const { sessionId, role } = await validateSignalPeer(request, env, body);
  const after = Math.round(clamp(body.after, 0, Number.MAX_SAFE_INTEGER, 0));
  const rows = await dbAll(
    env,
    "SELECT id, sender_role, payload_json, created_at FROM signal_messages WHERE session_id = ? AND recipient_role = ? AND id > ? ORDER BY id LIMIT 100",
    sessionId,
    role,
    after,
  );
  return json({
    messages: rows.map((row) => ({
      id: Number(row.id),
      senderRole: row.sender_role,
      message: safeParse(row.payload_json, {}),
      createdAt: Number(row.created_at),
    })),
    cursor: rows.length ? Number(rows[rows.length - 1].id) : after,
  });
}

async function endAdminSession(env, user, sessionId) {
  const session = await dbFirst(env, "SELECT * FROM support_sessions WHERE id = ? AND admin_user_id = ?", sessionId, user.id);
  if (!session) throw new HttpError(404, "Support session not found.");
  const endedAt = Date.now();
  await dbRun(env, "UPDATE support_sessions SET status = 'ended', ended_at = ? WHERE id = ?", endedAt, sessionId);
  await writeAudit(env, { actorType: "admin", actorId: user.id, action: "session.ended", targetType: "session", targetId: sessionId });
  return json({ ok: true });
}

async function endCustomerSession(request, env) {
  const body = await parseBody(request);
  const sessionId = cleanText(body.sessionId, 80);
  const token = String(body.token || "");
  const session = await dbFirst(env, "SELECT * FROM support_sessions WHERE id = ?", sessionId);
  if (!session || !session.customer_token_hash || session.customer_token_hash !== (await hashToken(token))) throw new HttpError(403, "Session credentials are invalid.");
  await dbRun(env, "UPDATE support_sessions SET status = 'ended', ended_at = ? WHERE id = ?", Date.now(), sessionId);
  await writeAudit(env, { actorType: "customer", actorId: sessionId, action: "session.left", targetType: "session", targetId: sessionId });
  return json({ ok: true });
}

function historyService(env){return eventHistory({all:(sql,...args)=>dbAll(env,sql,...args),json,download,fail:(status,message)=>new HttpError(status,message)})}
async function auditLog(env,user,url){return historyService(env).audit(user,url)}
async function auditCsv(env,user,url){return historyService(env).csv(user,url)}

function routeDevice(pathname) {
  const match = pathname.match(/^\/api\/admin\/devices\/([^/]+)(?:\/(commands|frame|revoke|restore|uninstall|update-ring|diagnostics|repair|rotate-secret|native-launch|operations|wake-settings|wake|preview|viewer-bootstrap|access-policy))?$/);
  return match ? { id: decodeURIComponent(match[1]), action: match[2] || null } : null;
}

function routeRecordingContent(pathname) {
  const match = pathname.match(/^\/api\/admin\/recordings\/([^/]+)\/content$/);
  return match ? decodeURIComponent(match[1]) : null;
}

function routeDeviceFile(pathname) {
  const match = pathname.match(/^\/api\/admin\/devices\/([^/]+)\/files\/(upload|request|transfers)$/);
  return match ? { id: decodeURIComponent(match[1]), action: match[2] } : null;
}

function routeTransferDownload(pathname) {
  const match = pathname.match(/^\/api\/admin\/transfers\/([^/]+)\/download$/);
  return match ? decodeURIComponent(match[1]) : null;
}

function routeRealtimeDevice(pathname) {
  const match = pathname.match(/^\/api\/admin\/devices\/([^/]+)\/realtime\/(start|state|subscribe|answer|stop|keepalive|close|switch|signal)$/);
  return match ? { id: decodeURIComponent(match[1]), action: match[2] } : null;
}

function routeDeviceControl(pathname) {
  const match = pathname.match(/^\/api\/admin\/devices\/([^/]+)\/control\/(state|acquire|keepalive|release)$/);
  return match ? { id: decodeURIComponent(match[1]), action: match[2] } : null;
}

function routeCommandStatus(pathname) {
  const match = pathname.match(/^\/api\/admin\/commands\/([^/]+)$/);
  return match ? decodeURIComponent(match[1]) : null;
}

async function adminCommandStatus(env, user, commandId) {
  const row = await dbFirst(env, "SELECT c.*, d.owner_user_id FROM commands c JOIN devices d ON d.id = c.device_id WHERE c.id = ?", commandId);
  if (!row) throw new HttpError(404, "Command not found.");
  await ownedDevice(env, user, row.device_id);
  return json({ id: row.id, deviceId: row.device_id, type: row.type, status: row.status, result: safeParse(row.result_json, {}), createdAt: Number(row.created_at), deliveredAt: row.delivered_at ? Number(row.delivered_at) : null, completedAt: row.completed_at ? Number(row.completed_at) : null });
}

function routeAdminSession(pathname) {
  const match = pathname.match(/^\/api\/admin\/sessions\/([^/]+)\/end$/);
  return match ? decodeURIComponent(match[1]) : null;
}

const DUMMY_PASSWORD_HASH = '$2b$12$HL8wOKy8BExB3QjsEs5kx.MpbT9y6uS2g8zwatwR31H3IfoRo7iym';
const clearLoginCookie = 'rd_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0';
function passwordPrincipal(tech) {
  return { id: tech.user_id, technicianId: tech.id, email: tech.email, name: tech.name, role: tech.role, totpEnabled: Boolean(tech.totp_enabled), technician: tech, workspaceId: tech.workspace_id, platformAdmin: Boolean(tech.platform_admin) };
}
async function localPasswordSession(request, env) {
  const token = cookieValue(request, 'rd_session'); if (!token) return null;
  // One fresh indexed lookup retains revocation, account and network policy checks.
  const row = await dbFirst(env, `SELECT t.*,
    s.id AS auth_session_id, s.created_at AS auth_created_at,
    s.last_seen_at AS auth_last_seen_at, s.expires_at AS auth_expires_at,
    s.reauth_until AS auth_reauth_until,
    COALESCE(p.session_timeout_minutes,30) AS auth_timeout,
    COALESCE(p.sensitive_reauth_minutes,5) AS auth_reauth_minutes,
    COALESCE(p.ip_allowlist,'') AS auth_ip_allowlist
    FROM security_sessions s JOIN technicians t ON t.user_id=s.user_id AND t.status='active'
    LEFT JOIN security_settings p ON p.id=t.workspace_id
    WHERE s.token_hash=? AND s.auth_method='password' AND s.revoked_at IS NULL AND s.expires_at>?`, await hashToken(token), Date.now());
  if (!row?.password_hash || Number(row.password_updated_at) > Number(row.auth_created_at)) return null;
  const {auth_session_id,auth_created_at,auth_last_seen_at,auth_expires_at,auth_reauth_until,auth_timeout,auth_reauth_minutes,auth_ip_allowlist,...tech}=row;
  const session={id:auth_session_id,user_id:tech.user_id,created_at:auth_created_at,last_seen_at:auth_last_seen_at,expires_at:auth_expires_at,reauth_until:auth_reauth_until};
  const settings={session_timeout_minutes:auth_timeout,sensitive_reauth_minutes:auth_reauth_minutes,ip_allowlist:auth_ip_allowlist};
  if (!ipAllowed(requestIp(request), settings.ip_allowlist)) throw new HttpError(403, 'This network is not allowed by your administrator.');
  return { ...passwordPrincipal(tech), securitySessionId: session.id, reauthUntil: Number(session.reauth_until || 0), localPassword: true, session, securitySettings: settings };
}
async function passwordAttempt(request, env, email, purpose) {
  const now = Date.now(), ip = await hashToken(requestIp(request));
  // Atomic reservation before expensive password hashing. Durable across Worker isolates.
  const result = await dbRun(env, "INSERT INTO security_events (id,email,event_type,ip_hash,detail_json,created_at) SELECT ?,?,'password.attempt',?,'{}',? WHERE (SELECT COUNT(*) FROM security_events WHERE event_type = 'password.attempt' AND created_at > ? AND ip_hash = ?) < 25 AND (SELECT COUNT(*) FROM security_events WHERE event_type = 'password.attempt' AND created_at > ? AND email = ?) < 10", randomToken('attempt',12), email, ip, now, now-600_000, ip, now-600_000, email);
  if (!result.meta?.changes) throw new HttpError(429,'Too many attempts. Try again in ten minutes.');
}
async function confirmPasswordTotp(env,tech,code){return mfa(env).verifyFactor(tech,code);}
async function passwordLogin(request,env){return mfa(env).login(request);}

async function cleanupPasswordViewers(env, userId, ctx) {
  const devices=await dbAll(env,'SELECT DISTINCT device_id FROM realtime_viewer_leases WHERE owner_user_id = ?',userId);
  for (const row of devices) {
    await pruneRealtimeViewers(env,row.device_id);
    const stream=await ensureRealtimeRow(env,row.device_id);
    if(stream.desired_active&&!realtimeActive(stream))await deactivateRealtime(env,row.device_id,stream.generation,ctx);
    else await scheduleRealtimeCleanup(env,row.device_id,ctx);
  }
}
async function changeOwnPassword(request, env, user, ctx) {
  if(user.nativeDeviceId)throw new HttpError(403,'Use the admin dashboard to manage your account.');
  const body=await parseBody(request); await passwordAttempt(request,env,user.email,'change');
  if(!validPassword(body.password))throw new HttpError(400,'Use at least 15 characters and no more than 72 UTF-8 bytes.');
  const tech=await dbFirst(env,'SELECT * FROM technicians WHERE id = ?',user.technicianId);
  if(!tech||tech.status!=='active')throw new HttpError(403,'Account is unavailable.');
  if(tech.password_hash && (typeof body.currentPassword!=='string'||encoder.encode(body.currentPassword).length>72||!await verifyPassword(body.currentPassword,tech.password_hash)))throw new HttpError(403,'Current password is incorrect.');
  if(!await confirmPasswordTotp(env,tech,body.code))throw new HttpError(403,'Enter a valid, unused authenticator or recovery code.');
  const hash=await hashPassword(body.password), now=Date.now();
  const changed=await dbRun(env,"UPDATE technicians SET password_hash = ?, password_updated_at = ? WHERE id = ? AND status = 'active' AND COALESCE(password_hash,'') = ?",hash,now,tech.id,tech.password_hash||'');
  if(!changed.meta?.changes)throw new HttpError(409,'Account changed. Please try again.');
  await database(env).batch([
    database(env).prepare('UPDATE security_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').bind(now,user.id),
    database(env).prepare('UPDATE native_launch_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').bind(now,user.id),
    database(env).prepare("UPDATE password_tokens SET used_by = 'password-changed' WHERE technician_id = ? AND used_by IS NULL").bind(tech.id),
  ]);
  await cleanupPasswordViewers(env,user.id,ctx);
  await securityEvent(env,user,request,'password.changed');await accountMail(env).notify('password-changed',user.email,ctx);
  return json({ok:true,message:'Password saved. Sign in with your email and new password.'},{headers:{'set-cookie':clearLoginCookie}});
}
async function createPasswordLink(request,env,user) {
  if(user.nativeDeviceId)throw new HttpError(403,'Use the admin dashboard to manage accounts.');
  requireRole(user,['administrator']); const body=await parseBody(request);
  await passwordAttempt(request,env,user.email,'reset-link');
  const actor=await dbFirst(env,'SELECT * FROM technicians WHERE id = ?',user.technicianId);
  if(!actor?.password_hash)throw new HttpError(409,'Set up your own password before creating account links.');
  if(typeof body.currentPassword!=='string'||encoder.encode(body.currentPassword).length>72||!await verifyPassword(body.currentPassword,actor.password_hash)||!await confirmPasswordTotp(env,actor,body.code))throw new HttpError(403,'Confirm your current password and authenticator code.');
  const target=await dbFirst(env,"SELECT * FROM technicians WHERE id = ? AND status = 'active' AND workspace_id = ?",cleanText(body.technicianId,80),user.workspaceId);
  if(!target)throw new HttpError(404,'Active technician not found.');
  const token=bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32))),now=Date.now();
  await database(env).batch([
    database(env).prepare("UPDATE password_tokens SET used_by = 'replaced' WHERE technician_id = ? AND used_by IS NULL").bind(target.id),
    database(env).prepare('INSERT INTO password_tokens (token_hash,technician_id,expires_at,created_at) VALUES (?,?,?,?)').bind(await hashToken(token),target.id,now+900_000,now),
  ]);
  await securityEvent(env,user,request,'password.link_created',{technicianId:target.id});
  return json({url:(isAdminHost(request)&&!isOwner(target)?'https://'+appHost:new URL('/password/reset',request.url).origin)+'/password/reset#token='+token,expiresAt:now+900_000});
}
async function redeemPasswordLink(request,env,ctx) {
  const body=await parseBody(request);await passwordAttempt(request,env,'reset:'+await hashToken(String(body.token||'').slice(0,100)),'reset');
  if(!validPassword(body.password))throw new HttpError(400,'Use at least 15 characters and no more than 72 UTF-8 bytes.');
  const tokenHash=await hashToken(String(body.token||''));
  const row=await dbFirst(env,'SELECT p.technician_id,t.* FROM password_tokens p JOIN technicians t ON t.id = p.technician_id WHERE p.token_hash = ? AND p.used_by IS NULL AND p.expires_at > ? AND t.status = \'active\'',tokenHash,Date.now());
  if(!row)throw new HttpError(400,'This setup link is invalid, expired or already used.');
  if(!await confirmPasswordTotp(env,row,body.code))throw new HttpError(403,'Enter a valid, unused authenticator or recovery code.');
  const hash=await hashPassword(body.password), now=Date.now(), operation=randomToken('reset',12), userId=row.user_id||randomToken('local',16);
  const result=await database(env).batch([
    database(env).prepare("UPDATE password_tokens SET used_by = ? WHERE token_hash = ? AND used_by IS NULL AND expires_at > ? AND EXISTS (SELECT 1 FROM technicians WHERE id = password_tokens.technician_id AND status = 'active')").bind(operation,tokenHash,now),
    database(env).prepare('UPDATE technicians SET password_hash = ?, password_updated_at = ?, user_id = COALESCE(user_id,?) WHERE id = ? AND EXISTS (SELECT 1 FROM password_tokens WHERE token_hash = ? AND used_by = ?)').bind(hash,now,userId,row.technician_id,tokenHash,operation),
    database(env).prepare('UPDATE security_sessions SET revoked_at = ? WHERE user_id = ? AND EXISTS (SELECT 1 FROM password_tokens WHERE token_hash = ? AND used_by = ?)').bind(now,userId,tokenHash,operation),
    database(env).prepare('UPDATE native_launch_sessions SET revoked_at = ? WHERE user_id = ? AND EXISTS (SELECT 1 FROM password_tokens WHERE token_hash = ? AND used_by = ?)').bind(now,userId,tokenHash,operation),
    database(env).prepare("UPDATE password_tokens SET used_by = 'password-changed' WHERE technician_id = ? AND used_by IS NULL AND EXISTS (SELECT 1 FROM password_tokens p WHERE p.token_hash = ? AND p.used_by = ?)").bind(row.technician_id,tokenHash,operation),
  ]);
  if(!result[0].meta?.changes||!result[1].meta?.changes)throw new HttpError(400,'This setup link is invalid, expired or already used.');
  await cleanupPasswordViewers(env,userId,ctx);
  await securityEvent(env,{id:userId,email:row.email},request,'password.reset');await accountMail(env).notify('password-changed',row.email,ctx);
  return json({ok:true,message:'Password saved. Sign in with your email and new password.'},{headers:{'set-cookie':clearLoginCookie}});
}
async function bootstrapAdministrator(request, env) {
  if (env.AUTH_MODE === 'sites' || !/^[a-f0-9]{64}$/i.test(env.BOOTSTRAP_TOKEN || '')) throw new HttpError(404,'Setup is not enabled.');
  if (await dbFirst(env,'SELECT id FROM technicians LIMIT 1')) throw new HttpError(409,'Setup is closed because an account already exists.');
  await passwordAttempt(request,env,'initial-administrator','bootstrap');
  const body=await parseBody(request,4096);
  const candidate=await hashToken(String(body.token || ''));
  const expected=await hashToken(env.BOOTSTRAP_TOKEN);
  let difference=0;for(let i=0;i<expected.length;i++)difference|=candidate.charCodeAt(i)^expected.charCodeAt(i);
  if(difference)throw new HttpError(403,'Setup token is incorrect.');
  const email=cleanText(body.email,200).trim().toLowerCase();
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new HttpError(400,'Enter a valid email address.');
  if(!validPassword(body.password))throw new HttpError(400,'Use at least 15 characters and no more than 72 UTF-8 bytes.');
  const passwordHash=await hashPassword(body.password),now=Date.now();
  const id=randomToken('tech',16),userId=randomToken('local',16);
  // The existence check is repeated inside this single atomic write to prevent two initial admins.
  const result=await dbRun(env,"INSERT INTO technicians (id,user_id,email,name,role,status,password_hash,password_updated_at,created_at,platform_admin) SELECT ?,?,?,?,'administrator','active',?,?,?,1 WHERE NOT EXISTS (SELECT 1 FROM technicians)",id,userId,email,email,passwordHash,now,now);
  if(!result.meta?.changes)throw new HttpError(409,'Setup has already been completed.');
  await securityEvent(env,{id:userId,email},request,'administrator.bootstrapped');
  return json({ok:true});
}

async function passwordLogout(request,env,ctx) {
  const token=cookieValue(request,'rd_session');
  const session=token?await dbFirst(env,'SELECT * FROM security_sessions WHERE token_hash = ?',await hashToken(token)):null;
  if(session){await dbRun(env,'UPDATE security_sessions SET revoked_at = ? WHERE id = ?',Date.now(),session.id);await cleanupPasswordViewers(env,session.user_id,ctx);}
  return json({ok:true},{headers:{'set-cookie':clearLoginCookie}});
}

const productionDomain = hostname => ["support.printnexas.com","nexasremote.com","www.nexasremote.com","app.nexasremote.com","help.nexasremote.com",adminHost].includes(hostname);
const marketingHost = "nexasremote.com";
function brandedDomainRedirect(request, url, env) {
  const {hostname, pathname} = url;
  const navigation = ["GET","HEAD"].includes(request.method);
  const marketing = productPaths.includes(pathname) || ["/robots.txt","/sitemap.xml"].includes(pathname);
  const ownerRedirect = ownerPageRedirect(hostname,pathname,env);
  if(ownerRedirect && navigation && !request.headers.get("upgrade")) {const target=new URL(ownerRedirect);target.search=url.search;return new Response(null,{status:302,headers:securityHeaders({location:target.href,"cache-control":"no-store"})});}
  if(hostname===adminHost&&!adminPathAllowed(pathname)) return new Response("Not found.",{status:404,headers:securityHeaders({"cache-control":"no-store","x-robots-tag":"noindex, nofollow"})});
  if(ownerHostRestricted(hostname,env)&&pathname.startsWith("/api/owner/")) return new Response("Use the owner portal.",{status:404,headers:securityHeaders({"cache-control":"no-store"})});
  let destination = null, path = pathname;
  if (hostname === "www.nexasremote.com") destination = marketingHost;
  if (hostname === "help.nexasremote.com") { destination = marketingHost; path = "/help"; }
  if (hostname === marketingHost && !marketing && pathname !== "/api/public/enquiries" && !["/relaydesk-icon.svg","/relaydesk.webmanifest"].includes(pathname)) destination = appHost;
  if (hostname === appHost && marketing) { destination = pathname === "/" ? appHost : marketingHost; path = pathname === "/" ? "/admin" : pathname; }
  if (!destination) return null;
  if (!navigation || request.headers.get("upgrade")) return new Response("Use the correct Nexas Remote endpoint.", {status: 404, headers: securityHeaders({"cache-control":"no-store"})});
  // A fixed destination host prevents an untrusted path from becoming an open redirect.
  const target = new URL("https://" + destination);
  target.pathname = path;
  target.search = url.search;
  return new Response(null,{status:302,headers:securityHeaders({location:target.href,"cache-control":"no-store"})});
}
async function router(request, env, ctx) {
  const url = new URL(request.url);
  const { pathname } = url;
  const domainRedirect = brandedDomainRedirect(request, url, env);
  if(domainRedirect)return domainRedirect;
  if(pathname==='/api/webhooks/resend'&&request.method==='POST')return emailDelivery(env,{HttpError,json}).webhook(request);
  if (request.headers.get("x-relaydesk-view-only") === "1" && request.method !== "GET" && /^\/api\/admin\/devices\/[^/]+\/(commands|operations|repair|uninstall|revoke|restore|rotate-secret|native-launch|wake|wake-settings|files)(?:\/|$)/.test(pathname)) {
    const body = /\/commands$/.test(pathname) ? await parseBody(request.clone(),4096) : {};
    const safeRelease = ["privacy-screen","local-input"].includes(body.type) && body.payload?.enabled === false;
    if(!safeRelease)throw new HttpError(403, "This viewer is view only. Acquire control before changing the remote computer.");
  }
  if ((pathname.startsWith("/api/admin/") || pathname.startsWith("/api/owner/") || pathname === "/api/security/session" || pathname.startsWith("/api/auth/")) && request.method !== "GET") {
    const origin = request.headers.get("origin");
    if ((origin && origin !== url.origin) || request.headers.get("sec-fetch-site") === "cross-site") throw new HttpError(403, "Cross-origin administration requests are not allowed.");
  }

  if (pathname === "/relaydesk.webmanifest") return new Response(JSON.stringify(relayDeskManifest), { headers: securityHeaders({ "content-type": "application/manifest+json; charset=utf-8", "cache-control": "public, max-age=3600" }) });
  if (pathname === "/relaydesk-icon.svg") return new Response(relayDeskIcon, { headers: securityHeaders({ "content-type": "image/svg+xml; charset=utf-8", "cache-control": "public, max-age=86400" }) });
  if (pathname === "/relaydesk-sw.js") return new Response(relayDeskServiceWorker, { headers: securityHeaders({ "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache", "service-worker-allowed": "/" }) });
  if (productPaths.includes(pathname) && ["GET", "HEAD"].includes(request.method)) {
    const plans = pathname === "/" || pathname === "/pricing" || pathname.startsWith("/compare") || pathname.startsWith("/solutions/") ? await publicProductPlans(env) : [];
    const response = html(productPage(pathname, plans, url.origin, await publicTrialOffer(env),enquiryPublicAddress(env)));
    return request.method === "HEAD" ? new Response(null, { status: response.status, headers: response.headers }) : response;
  }
  if (pathname === "/sitemap.xml" && request.method === "GET") return new Response(productSitemap(url.origin), { headers: securityHeaders({ "content-type": "application/xml; charset=utf-8" }) });
  if (isAdminHost(request)&&pathname==="/robots.txt"&&request.method==="GET")return new Response("User-agent: *\nDisallow: /\n",{headers:securityHeaders({"content-type":"text/plain; charset=utf-8","cache-control":"no-store"})});
  if (pathname === "/robots.txt" && request.method === "GET") return new Response("User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /console\nDisallow: /api/\nDisallow: /install\nDisallow: /join\nDisallow: /support\nDisallow: /login\nDisallow: /setup\nDisallow: /signup\nDisallow: /invite\nDisallow: /company/setup\nDisallow: /password/\nDisallow: /account/\nSitemap: " + url.origin + "/sitemap.xml\n", { headers: securityHeaders({ "content-type": "text/plain; charset=utf-8" }) });
  if (pathname === "/join" || pathname === "/support") return html(joinPage());
  if (pathname === "/install") return html(installPage(url.searchParams.get("code")));
  if (pathname === "/setup" && request.method === "GET") {
    if (env.AUTH_MODE === "sites" || !env.BOOTSTRAP_TOKEN) throw new HttpError(404,"Setup is not enabled.");
    if (await dbFirst(env,"SELECT id FROM technicians LIMIT 1")) throw new HttpError(409,"An account already exists. Use the login page or your administrator recovery process.");
    return html(bootstrapPage());
  }
  if (pathname === "/api/auth/bootstrap" && request.method === "POST") return bootstrapAdministrator(request,env);
  if(pathname==="/api/auth/me"&&request.method==="GET"){
    const user=await requireAdmin(request,env);if(user.nativeLaunchId)throw new HttpError(403,"Use browser sign-in.");
    const service=saas(env),license=await service.license(user.workspaceId);
    return json({role:user.role,platformAdmin:user.platformAdmin,name:user.name||user.email,workspace:{id:user.workspaceId,name:license.workspace_name},nextRoute:consoleLanding(user),entitlements:{active:service.entitled(license),features:planFeatures(license.features_json)}});
  }
  // Only this isolated surface can load the payment SDK. It has no login fields
  // or dashboard content. All checkout data goes through the admin API below.
  if(pathname==="/billing/checkout" && request.method==="GET"){
    const nonce=crypto.randomUUID();
    return new Response(checkoutPage(nonce),{headers:securityHeaders({
      "content-type":"text/html; charset=utf-8",
      "content-security-policy":`default-src 'none'; script-src 'nonce-${nonce}' https://checkout.razorpay.com; style-src 'unsafe-inline'; img-src 'self' data: https://*.razorpay.com https://*.razorpay.in; connect-src 'self' https://*.razorpay.com https://*.razorpay.in; frame-src https://*.razorpay.com https://*.razorpay.in; form-action 'self' https://*.razorpay.com; frame-ancestors 'none'; base-uri 'none'; object-src 'none'`
    })});
  }
  if (pathname === "/api/billing/razorpay/webhook" && request.method === "POST")
    return onlineBilling(env,{HttpError,json,origin:url.origin}).webhook(request);
  if ((pathname === "/api/admin/billing/razorpay" && ["GET","POST"].includes(request.method)) ||
      (["/api/admin/billing/razorpay/invoices","/api/admin/billing/razorpay/checkout"].includes(pathname) && request.method === "GET") ||
      (["/api/admin/billing/razorpay/cancel","/api/admin/billing/razorpay/refresh","/api/admin/billing/razorpay/confirm","/api/admin/billing/razorpay/change"].includes(pathname) && request.method === "POST")) {
    const user = await requireAdmin(request,env);
    if (user.nativeLaunchId) throw new HttpError(403,"Use browser sign-in.");
    requireRole(user,["administrator"]);
    if(user.supportAccess||url.searchParams.has("supportCompany")) throw new HttpError(403,"Use your own workspace.");
    const billing = onlineBilling(env,{HttpError,json,origin:url.origin,license:id=>saas(env).license(id)});
    if(pathname.endsWith("/checkout"))return billing.checkout(user);
    if(pathname.endsWith("/invoices"))return billing.invoices(user,Number(url.searchParams.get("page")||0));
    if(pathname.endsWith("/refresh"))return billing.refreshPayment(user);
    if (request.method === "GET") return billing.status(user);
    const body = await parseBody(request,4096);
    if(pathname.endsWith("/confirm"))return billing.confirm(user,body);
    if(pathname.endsWith("/change"))return billing.selectPlan(user,body);
    return pathname.endsWith("/cancel") ? billing.cancel(user,body.id,undefined,body.review) : billing.start(user,body);
  }
  if (pathname === "/api/billing/test/webhook" && request.method === "POST")
    return testBilling(env,{HttpError,json}).webhook(request);
  if (pathname === "/api/admin/billing/test" && ["GET","POST"].includes(request.method)) {
    const user = await requireAdmin(request,env);
    if(user.nativeLaunchId)throw new HttpError(403,"Use browser sign-in.");
    requireRole(user,["administrator"]);
    const billing = testBilling(env,{HttpError,json,license:id=>saas(env).license(id)});
    return request.method === "POST" ? billing.start(user) : billing.status(user);
  }
  if(pathname==='/api/public/enquiries'&&request.method==='POST')return enquiries(env).submit(request,ctx);
  if(pathname==='/api/owner/enquiries'&&request.method==='GET')return enquiries(env).listing(await requireAdmin(request,env),url);
  const enquiryRoute=pathname.match(/^\/api\/owner\/enquiries\/([a-zA-Z0-9_-]{1,120})$/);
  if(enquiryRoute&&request.method==='PATCH'){if(request.headers.get('origin')&&request.headers.get('origin')!==url.origin||request.headers.get('sec-fetch-site')==='cross-site')throw new HttpError(403,'Cross-origin request denied.');return enquiries(env).update(await requireAdmin(request,env),request,enquiryRoute[1]);}
  if(pathname.startsWith("/api/owner/")&&request.method==="GET"){
    const user=await requireAdmin(request,env);requirePlatform(user);
    const service=ownerConsole(env,{HttpError,json,invitationSummary:id=>teamInvite(env).summary(id),invitationListing:(id,url)=>teamInvite(env).listing(id,url),saas:saas(env),readFirst:(sql,...values)=>dbFirst(env,sql,...values),readAll:(sql,...values)=>dbAll(env,sql,...values)});
    if(pathname==="/api/owner/overview")return service.overview(user);
    if(pathname==="/api/owner/companies")return service.companies(user,url);
    const match=pathname.match(/^\/api\/owner\/companies\/([^/]+)$/);
    if(match) {
      const id=decodeURIComponent(match[1]);
      const response=await service.details(user,id,url);
      const detail=await response.json();
      const grant=await dbFirst(env, `SELECT can_control AS canControl, can_record AS canRecord, can_delete_recordings AS canDeleteRecordings, expires_at AS expiresAt
        FROM platform_support_grants WHERE workspace_id=? AND owner_technician_id=? AND expires_at>?`, id,user.technicianId,Date.now());
      if (detail.tab === "devices") {
        const now = Date.now();
        detail.items = detail.items.map(device => ({
          ...device,
          online: !device.revokedAt && Boolean(device.lastSeenAt && now - device.lastSeenAt < AGENT_ONLINE_MS),
        }));
      }
      return json({...detail,remoteAccessGranted:Boolean(grant),supportGrant:grant||null});
    }
    throw new HttpError(404,"Endpoint not found.");
  }
  if (pathname === "/app/quick-support" && request.method === "GET") {
    try {
      const user = await requireAdmin(request,env);
      if (user.nativeLaunchId) throw new HttpError(403,"Use browser sign-in.");
      requireRole(user,["administrator","technician"]);
      await saas(env).requireAccess(user.workspaceId);
      return html(quickSupportPage());
    } catch (error) {
      if (error.status === 401) return html(passwordPage("login",{...accountMail(env).options(),ownerPortal:isAdminHost(request),signupAvailable:!isAdminHost(request)&&accountMail(env).options().signupAvailable}),401);
      if (error.status === 403) return html(forbiddenPage(),403);
      throw error;
    }
  }
  if(pathname.startsWith("/owner/")||pathname.startsWith("/app/")){
    const view=consoleView(pathname);if(!view)throw new HttpError(404,"Page not found.");
    try{
      const user=await requireAdmin(request,env);if(user.nativeLaunchId)throw new HttpError(403,"Use browser sign-in.");
      if(pathname.startsWith("/owner/"))requirePlatform(user);
      else if(['company-overview','company-settings','security','billing','automation','audit'].includes(view))requireRole(user,['administrator']);
      return adminUiAsset("/admin");
    }catch(error){
      if(error.status===401)return html(passwordPage("login",{...accountMail(env).options(),ownerPortal:isAdminHost(request),signupAvailable:!isAdminHost(request)&&accountMail(env).options().signupAvailable}),401);
      if(error.status===403&&/Administrator MFA is required/.test(error.message))return redirect('/account/mfa');
      if(error.status===403)return html(forbiddenPage(),403);
      throw error;
    }
  }
  if (pathname === "/api/auth/options" && request.method === "GET") return json({...accountMail(env).options(),...(isAdminHost(request)?{signupAvailable:false}:{})});
  if (pathname==='/signup/pilot' || pathname.startsWith('/api/auth/pilot/')) {
    if (env.RAZORPAY_MODE!=='test') throw new HttpError(404,'Private pilot is closed.');
    if (!razorpayMode(env,url.origin)) throw new HttpError(503,'Pilot payment configuration is incomplete.');
    const pilot=pilotSettings(env);
    if(pathname==='/signup/pilot' && request.method==='GET'){
      if(!await pilotAvailable(pilot)) return html('<h1>Payment check pending</h1><p>Unable to confirm the private plan with Razorpay. No payment has been started.</p>',503);
      if(env.RAZORPAY_PILOT_ENABLED!=='true')return html('<h1>Private plan verified</h1><p>Razorpay confirmed INR 1 per month. Checkout is paused pending webhook setup.</p>');
      return html(trialPage(true));
    }
    if(env.RAZORPAY_PILOT_ENABLED!=='true'||request.method!=='POST')throw new HttpError(403,'Pilot checkout is closed.');
    const mail=accountMail(pilot);
    if(pathname==='/api/auth/pilot/signup')return mail.signup(request,ctx);
    if(pathname==='/api/auth/pilot/verify-code')return mail.verifyCode(request);
    if(pathname==='/api/auth/pilot/verify-email')return mail.verify(request,ctx);
    throw new HttpError(404,'Not found');
  }
  if (pathname === "/api/auth/verify-code" && request.method === "POST") return accountMail(env).verifyCode(request);
  if (pathname === "/signup" && request.method === "GET") {const offer=await publicTrialOffer(env);return html(accountEntryPage('signup',{...accountMail(env).options(),signupAvailable:Boolean(offer),trialOffer:offer,selectedPlan:url.searchParams.get('plan')}));}
  if (pathname === "/signup/verify" && request.method === "GET") return html(passwordPage('verify'));
  if (pathname === "/password/forgot" && request.method === "GET") return html(accountEntryPage('forgot',accountMail(env).options()));
  if(pathname==='/company/setup'&&request.method==='GET')return html(invitationPage(true));
  if(pathname==='/api/auth/company-setup/preview'&&request.method==='POST')return customerSetup(env).preview(request);
  if(pathname==='/api/auth/company-setup/accept'&&request.method==='POST')return customerSetup(env).accept(request,ctx);
  const setupInvitationRoute=pathname.match(/^\/api\/admin\/saas\/workspaces\/([^/]+)\/setup-invitation(?:\/(send|resend|revoke|correct))?$/);
  if(setupInvitationRoute){const user=await requireAdmin(request,env),id=decodeURIComponent(setupInvitationRoute[1]);if(request.method==='GET'&&!setupInvitationRoute[2])return customerSetup(env).status(user,id);if(request.method==='POST'&&setupInvitationRoute[2])return customerSetup(env).change(request,user,id,setupInvitationRoute[2],ctx);throw new HttpError(405,'Method not allowed.');}
  if(pathname==='/invite'&&request.method==='GET')return html(invitationPage());
  if(pathname==='/api/auth/invitations/preview'&&request.method==='POST')return teamInvite(env).preview(request);
  if(pathname==='/api/auth/invitations/accept'&&request.method==='POST')return teamInvite(env).accept(request);
  if(pathname==='/api/admin/team-invitations'){
    const user=await requireAdmin(request,env),service=teamInvite(env);
    if(request.method==='GET')return service.list(user,url);
    if(request.method==='POST')return service.create(request,user,ctx);
  }
  const invitationAction=pathname.match(/^\/api\/admin\/team-invitations\/([^/]+)\/(resend|revoke|correct)$/);
  if(invitationAction&&request.method==='POST')return teamInvite(env).change(request,await requireAdmin(request,env),decodeURIComponent(invitationAction[1]),invitationAction[2],ctx);
  if (pathname === "/api/auth/signup" && request.method === "POST") return accountMail(env).signup(request,ctx);
  if (pathname === "/api/auth/verify-email" && request.method === "POST") return accountMail(env).verify(request,ctx);
  if (pathname === "/api/auth/forgot-password" && request.method === "POST") return accountMail(env).forgot(request,ctx);
  if (pathname === "/api/admin/saas/email-status" && request.method === "GET") {const user=await requireAdmin(request,env);if(!user.platformAdmin||user.nativeLaunchId)throw new HttpError(403,'Only the platform administrator can review email delivery.');return json(await accountMail(env).status());}
  if (pathname === "/login") return html(passwordPage("login",{...accountMail(env).options(),ownerPortal:isAdminHost(request),signupAvailable:!isAdminHost(request)&&accountMail(env).options().signupAvailable}));
  if (pathname === "/password/reset") return html(passwordPage("reset"));
  if (pathname === "/account/password") {
    const local=await localPasswordSession(request,env);
    if(local&&!browserHostAllowed(request,local,env))return html(forbiddenPage(),403);
    if(!local&&env.AUTH_MODE!=="sites")return redirect("/login");
    if(!local){const access=await identityAccess(request,env);if(!access.allowed){if(access.user)throw new HttpError(403,"This account is not authorized. Ask your administrator for a setup link.");return redirect("/signin-with-chatgpt?return_to=%2Faccount%2Fpassword");}if(access.user.technician?.password_hash)return redirect("/login");}
    return html(passwordPage("account"));
  }
  if(pathname==='/api/auth/mfa/verify'&&request.method==='POST')return mfa(env,ctx).finish(request);
  if(pathname==='/account/mfa'){const user=await requireAdmin(request,env);if(user.nativeLaunchId)throw new HttpError(403,'Use the browser account page.');return html(mfaAccountPage());}
  if(pathname==='/api/admin/security/mfa'&&request.method==='GET')return mfa(env).status(await requireAdmin(request,env),request);
  if(pathname==='/api/admin/security/mfa/codes'&&request.method==='POST')return mfa(env,ctx).regenerate(request,await requireAdmin(request,env));
  if (pathname === "/api/auth/login" && request.method === "POST") return passwordLogin(request,env);
  if (pathname === "/api/auth/reset" && request.method === "POST") return redeemPasswordLink(request,env,ctx);
  if (pathname === "/api/auth/logout" && request.method === "POST") return passwordLogout(request,env,ctx);
  if (pathname === "/api/admin/security/password" && request.method === "POST") return changeOwnPassword(request,env,await requireAdmin(request,env),ctx);
  if (pathname === "/api/admin/security/password-link" && request.method === "POST") return createPasswordLink(request,env,await requireAdmin(request,env));
  if (pathname === "/api/admin/security/password" && request.method === "GET") { const user=await requireAdmin(request,env);return json({email:user.email,configured:!!user.technician?.password_hash,role:user.role}); }
  if (pathname === "/console" || pathname === "/console/") return redirect(`/admin${url.search}`);
  if (pathname.startsWith("/console-assets/")) {
    // Cloudflare normally serves matching public assets before invoking us.
    // Keep the binding fallback scoped to GET/HEAD and never serve the HTML shell here.
    if (["GET","HEAD"].includes(request.method) && pathname.startsWith("/console-assets/assets/") && env.ASSETS) return env.ASSETS.fetch(request);
    throw new HttpError(404,"Console asset not found.");
  }
  if (pathname === "/admin") {
    const local=await localPasswordSession(request,env);
    if(local){const ownerDestination=ownerLoginDestination(request,local,env);if(ownerDestination)return redirect(ownerDestination);if(!browserHostAllowed(request,local,env))return html(forbiddenPage(),403);if((ownerMfaRequired(request,local)||env.ADMIN_MFA_REQUIRED==='true'&&(local.platformAdmin||local.role==='administrator'))&&!local.totpEnabled)return redirect('/account/mfa');return adminUiAsset("/admin");}
    const access=await identityAccess(request,env);
    if(access.allowed&&!access.user.technician?.password_hash&&browserHostAllowed(request,access.user,env))return adminUiAsset("/admin");
    return html(passwordPage("login",{...accountMail(env).options(),ownerPortal:isAdminHost(request),signupAvailable:!isAdminHost(request)&&accountMail(env).options().signupAvailable}),401);
  }

  if (pathname === "/api/security/session" && request.method === "POST") return createSecuritySession(request, env);
  if (pathname === "/api/native/session/close" && request.method === "POST") {
    const user = await requireAdmin(request, env);
    if (!user.nativeLaunchId) throw new HttpError(403, "A native viewer session is required.");
    const leases = await dbAll(env, "SELECT id, generation FROM realtime_viewer_leases WHERE security_session_id = ? AND device_id = ?", user.securitySessionId, user.nativeDeviceId);
    for (const lease of leases) await stopRealtime(new Request(request.url, {method:"POST", body:JSON.stringify({viewerId:lease.id})}), env, user, user.nativeDeviceId, ctx);
    await dbRun(env, "UPDATE native_launch_sessions SET revoked_at = ? WHERE id = ?", Date.now(), user.nativeLaunchId);
    return json({ok:true});
  }
  if (pathname === "/api/native/launch/redeem" && request.method === "POST") return redeemNativeLaunch(request, env);

  if (pathname.startsWith("/downloads/")) {
    await requireAdmin(request, env);
    if (pathname === "/downloads/relaydesk-agent.mjs") return download(agentScript, "relaydesk-agent.mjs", "text/javascript; charset=utf-8");
    if (pathname === "/downloads/relaydesk-agent.js") return download(agentScript, "relaydesk-agent.js", "text/javascript; charset=utf-8");
    if (pathname === "/downloads/install-relaydesk.ps1") return download(installScript, "install-relaydesk.ps1");
    if (pathname === "/downloads/repair-relaydesk-realtime.ps1") return download(buildRealtimeRepairInstaller(), "Repair-RelayDesk-Realtime.ps1");
    if (pathname === "/downloads/README.md") return download(agentReadme, "README.md", "text/markdown; charset=utf-8");
    if (pathname === "/downloads/config.example.json") return download(configExample, "config.example.json", "application/json; charset=utf-8");
    if (pathname === "/downloads/realtime-main.cjs") return download(realtimeMain, "main.cjs", "text/javascript; charset=utf-8");
    if (pathname === "/downloads/realtime-preload.cjs") return download(realtimePreload, "preload.cjs", "text/javascript; charset=utf-8");
    if (pathname === "/downloads/realtime-renderer.html") return download(realtimeRenderer, "renderer.html", "text/html; charset=utf-8");
  }

  if(pathname==='/api/admin/onboarding'&&request.method==='GET'){
    const user=await requireAdmin(request,env);requireRole(user,['administrator']);if(user.nativeLaunchId)throw new HttpError(403,'Use browser sign-in.');
    return json(await workspaceOnboarding(env,user.workspaceId));
  }
  if (pathname === "/api/admin/subscription" && request.method === "GET") return saas(env).summary(await requireAdmin(request, env));
  if (pathname === "/api/admin/saas/workspaces" && ["GET", "POST"].includes(request.method)) {
    const user = await requireAdmin(request, env), service = saas(env, request, user);if(request.method!=="GET"){requirePlatform(user);requireReauth(user);}
    return request.method === "GET" ? service.companies(user) : service.createCompany(request, user,ctx);
  }
  const subscriptionRoute = pathname.match(/^\/api\/admin\/saas\/subscriptions\/([^/]+)$/);
  if (subscriptionRoute && request.method === "PATCH") { const user=await requireAdmin(request,env); requirePlatform(user);requireReauth(user);return saas(env,request,user).updateSubscription(request,user,decodeURIComponent(subscriptionRoute[1])); }
  const reminderRoute=pathname.match(/^\/api\/admin\/saas\/workspaces\/([^/]+)\/subscription-reminders$/);
  if(reminderRoute&&['GET','PUT'].includes(request.method)){const user=await requireAdmin(request,env);requirePlatform(user);const id=decodeURIComponent(reminderRoute[1]);if(request.method==='PUT'){requireReauth(user);return subscriptionMail(env).save(request,user,id);}return subscriptionMail(env).listing(user,id);}
  const planRoute = pathname.match(/^\/api\/admin\/saas\/plans\/([^/]+)$/);
  if (planRoute && request.method === "PUT") { const user=await requireAdmin(request,env); requirePlatform(user);requireReauth(user);return saas(env,request,user).savePlan(request,user,decodeURIComponent(planRoute[1])); }
  const companySetupRoute = pathname.match(/^\/api\/admin\/saas\/workspaces\/([^/]+)\/setup-link$/);
  if(companySetupRoute && request.method === "POST") { const user=await requireAdmin(request,env); requirePlatform(user);requireReauth(user);return saas(env,request,user).setupLink(request,user,decodeURIComponent(companySetupRoute[1])); }

  if (pathname === "/theme.js" && request.method === "GET") return new Response(themeScript,{headers:securityHeaders({"content-type":"text/javascript; charset=utf-8"})});
  if (pathname === "/api/admin/release-readiness" && request.method === "GET") {const user=await requireAdmin(request,env);requirePlatform(user);const release=await activeInstaller(env),bootstrap=await activeInstaller(env,"bootstrap");return json({expectedAgentVersion:CURRENT_NATIVE_AGENT_VERSION,publishedVersion:release?.version||null,...releaseQualification(release),installerPublicationMode:installerPublicationMode(env),bootstrapReady:!!(release&&bootstrap?.fullSha256===release.sha256),realtimeConfigured:realtimeConfig(env).configured,durableSignaling:!!env.SIGNAL_HUB,onlinePayments:false,billingMode:'manual',retentionSchedule:'hourly'});}
  if (pathname === "/api/admin/fleet-analytics" && request.method === "GET") return fleetAnalytics(env, await requireAdmin(request, env), url);
  if (pathname === "/api/admin/overview" && request.method === "GET") return adminOverview(env, await requireAdmin(request, env), url.searchParams);
  if (pathname === "/api/admin/connection-events" && request.method === "GET") return connectionEvents(env, await requireAdmin(request, env), url);
  const connectionEventRoute = pathname.match(/^\/api\/admin\/devices\/([^/]+)\/connection-events$/);
  if (connectionEventRoute && request.method === "POST") return reportConnectionEvent(request, env, await requireAdmin(request, env), decodeURIComponent(connectionEventRoute[1]));
  if (pathname === "/api/admin/agents" && request.method === "POST") { const user = await requireAdmin(request, env); requireRole(user, ["administrator"]);requireReauth(user); return createEnrollment(request, env, user); }
  if (pathname === "/api/admin/installer-package") {
    const user = await requireAdmin(request, env);
    if(request.method !== "GET"){requirePlatform(user);requireReauth(user);}
    return installerAdmin(request, env, user, { HttpError, json, audit: (action, detail) => securityEvent(env, user, request, action, detail), publishRelease: release => registerNativeRelease(env, release) });
  }
  if (pathname === "/api/admin/install-invites" && request.method === "POST") { const user = await requireAdmin(request, env); requireRole(user, ["administrator"]);requireReauth(user); return createInstallInvite(request, env, user); }
  if (pathname === "/api/admin/sessions" && request.method === "POST") { const user = await requireAdmin(request, env); requireRole(user, ["administrator", "technician"]); return createSupportSession(request, env, user); }
  if (pathname === "/api/admin/security/events" && request.method === "GET") return historyService(env).security(await requireAdmin(request,env),url);
  if (pathname === "/api/admin/audit" && request.method === "GET") return auditLog(env, await requireAdmin(request, env), url);
  if (pathname === "/api/admin/audit.csv" && request.method === "GET") return auditCsv(env, await requireAdmin(request, env), url);
  if (pathname === "/api/admin/realtime/ice" && request.method === "GET") return adminIceConfiguration(env, await requireAdmin(request, env));
  if (pathname === "/api/admin/platform-support" && ["GET", "PUT", "DELETE"].includes(request.method))
    return platformSupportGrant(request, env, await requireAdmin(request, env), ctx);
  if (pathname === "/api/admin/recording-policy" && ["GET", "POST"].includes(request.method)) return recordingPolicy(request, env, await requireAdmin(request, env));
  if (pathname === "/api/admin/recordings" && ["GET", "POST"].includes(request.method)) return recordings(request, env, await requireAdmin(request, env));
  if (pathname === "/api/admin/automations" && ["GET", "POST"].includes(request.method)) return fleetAutomations(request, env, await requireAdmin(request, env));
  const recordingDeleteRoute = pathname.match(/^\/api\/admin\/recordings\/([^/]+)$/);
  if (recordingDeleteRoute && request.method === "DELETE") return deleteRecording(env, await requireAdmin(request, env), decodeURIComponent(recordingDeleteRoute[1]));
  const recordingContentId = routeRecordingContent(pathname);
  const recordingStateRoute = pathname.match(/^\/api\/admin\/recordings\/([^/]+)\/state$/);
  if (recordingStateRoute && request.method === "POST") return recordingUploadState(request, env, await requireAdmin(request, env), decodeURIComponent(recordingStateRoute[1]));
  if (recordingContentId && ["GET", "PUT"].includes(request.method)) return recordingContent(request, env, await requireAdmin(request, env), recordingContentId);
  if (pathname === "/api/admin/security" && request.method === "GET") { const user = await requireAdmin(request, env); return securityOverview(request, env, user); }
  if (pathname === "/api/admin/security/totp/setup" && request.method === "POST") return setupTotp(request,env,await requireAdmin(request,env));
  if (pathname === "/api/admin/security/totp/confirm" && request.method === "POST") { const user = await requireAdmin(request, env); return confirmTotp(request, env, user,ctx); }
  if (pathname === "/api/admin/security/reauth" && request.method === "POST") { const user = await requireAdmin(request, env); return reauthenticate(request, env, user); }
  if (pathname === "/api/admin/security/technicians" && request.method === "POST") { const user = await requireAdmin(request, env); return saveTechnician(request, env, user); }
  if (pathname === "/api/admin/security/settings" && request.method === "POST") { const user = await requireAdmin(request, env); return saveSecuritySettings(request, env, user); }
  if (pathname === "/api/admin/security/groups" && request.method === "POST") { const user = await requireAdmin(request, env); return saveDeviceGroup(request, env, user); }
  if (pathname === "/api/admin/security/permissions" && request.method === "POST") { const user = await requireAdmin(request, env); return savePermissions(request, env, user); }
  const technicianRoute = pathname.match(/^\/api\/admin\/security\/technicians\/([^/]+)$/);
  if (technicianRoute && request.method === "PATCH") { const user = await requireAdmin(request, env); return updateTechnician(request, env, user, decodeURIComponent(technicianRoute[1])); }
  const securitySessionRoute = pathname.match(/^\/api\/admin\/security\/sessions\/([^/]+)\/revoke$/);
  if (securitySessionRoute && request.method === "POST") { const user = await requireAdmin(request, env); return revokeSecuritySession(request, env, user, decodeURIComponent(securitySessionRoute[1]), ctx); }

  const fileRoute = routeDeviceFile(pathname);
  if (fileRoute) {
    const user = await requireAdmin(request, env);
    if (fileRoute.action === "upload" && request.method === "POST") return uploadFileToDevice(request, env, user, fileRoute.id);
    if (fileRoute.action === "request" && request.method === "POST") return requestFileFromDevice(request, env, user, fileRoute.id);
    if (fileRoute.action === "transfers" && request.method === "GET") return listDeviceTransfers(env, user, fileRoute.id);
  }
  const transferDownloadId = routeTransferDownload(pathname);
  if (transferDownloadId && request.method === "GET") return downloadTransferredFile(env, await requireAdmin(request, env), transferDownloadId);

  const commandStatusId = routeCommandStatus(pathname);
  if (commandStatusId && request.method === "GET") return adminCommandStatus(env, await requireAdmin(request, env), commandStatusId);

  const controlRoute = routeDeviceControl(pathname);
  if (controlRoute && ["GET", "POST"].includes(request.method)) return controlLease(request, env, await requireAdmin(request, env), controlRoute.id, controlRoute.action);

  const inputDevice=pathname.match(/^\/api\/admin\/devices\/([^/]+)\/input-socket$/);
  if(inputDevice&&request.method==='GET'){
    const user=await requireAdmin(request,env);if(user.nativeViewOnly||user.role==='viewer'||request.headers.get('x-relaydesk-view-only')==='1')throw new HttpError(403,'Acquire browser control before using live input.');
    const identity={role:'input-viewer',deviceId:decodeURIComponent(inputDevice[1]),workspaceId:user.workspaceId,technicianId:user.technicianId,sessionId:user.securitySessionId,userId:user.id,ip:requestIp(request),nativeLaunchId:user.nativeLaunchId,supportAccess: Boolean(user.supportAccess)};
    await ownedDevice(env,user,identity.deviceId,false,'control');await liveInputAuthority(env,identity);
    return openLiveInput(request,env,identity);
  }
  const deviceRoute = routeDevice(pathname);
  if (deviceRoute) {
    const user = await requireAdmin(request, env);
    if (deviceRoute.action === "access-policy" && ["GET", "POST"].includes(request.method)) return accessPolicy(request, env, user, deviceRoute.id);
    if (deviceRoute.action === "viewer-bootstrap" && request.method === "GET") return viewerBootstrap(env, user, deviceRoute.id);
    if (deviceRoute.action === "preview" && request.method === "POST") return refreshPreview(request, env, user, deviceRoute.id);
    if (deviceRoute.action === "commands" && request.method === "POST") return queueCommand(request, env, user, deviceRoute.id);
    if (deviceRoute.action === "frame" && request.method === "GET") return getFrame(request, env, user, deviceRoute.id);
    if (deviceRoute.action === "diagnostics" && request.method === "GET") return deviceDiagnostics(env, user, deviceRoute.id);
    if (deviceRoute.action === "repair" && request.method === "POST") return queueRepair(env, user, deviceRoute.id);
    if (deviceRoute.action === "uninstall" && ["GET", "POST"].includes(request.method)) return deviceUninstall(request, env, user, deviceRoute.id);
    if (deviceRoute.action === "update-ring" && request.method === "POST") return adminDeviceUpdateRing(request, env, user, deviceRoute.id);
    if (deviceRoute.action === "revoke" && request.method === "POST") return revokeDevice(request, env, user, deviceRoute.id, ctx);
    if (deviceRoute.action === "restore" && request.method === "POST") return restoreDevice(env, user, deviceRoute.id);
    if (deviceRoute.action === "rotate-secret" && request.method === "POST") return rotateAgentSecret(request, env, user, deviceRoute.id);
    if (deviceRoute.action === "native-launch" && request.method === "POST") return createNativeLaunch(request, env, user, deviceRoute.id);
    if (deviceRoute.action === "operations" && ["GET", "POST"].includes(request.method)) return deviceOperations(request, env, user, deviceRoute.id);
    if (deviceRoute.action === "wake-settings" && request.method === "POST") return saveWakeSettings(request, env, user, deviceRoute.id);
    if (deviceRoute.action === "wake" && request.method === "GET") return wakeHistory(env, user, deviceRoute.id);
    if (deviceRoute.action === "wake" && request.method === "POST") return wakeDevice(env, user, deviceRoute.id);
  }

  const realtimeDeviceRoute = routeRealtimeDevice(pathname);
  if (realtimeDeviceRoute) {
    const user = await requireAdmin(request, env);
    if (realtimeDeviceRoute.action === "signal" && request.method === "GET") {
      await ownedDevice(env, user, realtimeDeviceRoute.id);
      return openLiveSignal(request, env, realtimeDeviceRoute.id, "viewer");
    }
    if (realtimeDeviceRoute.action === "start" && request.method === "POST") return startRealtime(request, env, user, realtimeDeviceRoute.id, ctx);
    if (realtimeDeviceRoute.action === "state" && request.method === "GET") return adminRealtimeState(env, user, realtimeDeviceRoute.id, url.searchParams.get("startup") === "1");
    if (realtimeDeviceRoute.action === "subscribe" && request.method === "POST") return subscribeRealtime(request, env, user, realtimeDeviceRoute.id, ctx);
    if (realtimeDeviceRoute.action === "answer" && request.method === "POST") return answerRealtime(request, env, user, realtimeDeviceRoute.id);
    if (realtimeDeviceRoute.action === "stop" && request.method === "POST") return stopRealtime(request, env, user, realtimeDeviceRoute.id, ctx);
    if (realtimeDeviceRoute.action === "keepalive" && request.method === "POST") return keepRealtimeAlive(request, env, user, realtimeDeviceRoute.id);
    if (realtimeDeviceRoute.action === "close" && request.method === "POST") return closeRealtimeViewer(request, env, user, realtimeDeviceRoute.id, ctx);
    if (realtimeDeviceRoute.action === "switch" && request.method === "POST") return switchRealtimeMonitor(request, env, user, realtimeDeviceRoute.id);
  }

  const adminSessionId = routeAdminSession(pathname);
  if (adminSessionId && request.method === "POST") return endAdminSession(env, await requireAdmin(request, env), adminSessionId);

  if (pathname === "/api/join" && request.method === "POST") return joinSupportSession(request, env);
  if (pathname === "/api/install/redeem" && request.method === "POST") return redeemInstallInvite(request, env);
  if (pathname === "/api/install/native/uninstall-result" && request.method === "POST") return uninstallResult(request, env, ctx);
  if (pathname === "/api/install/native/bootstrap" && request.method === "POST") return bootstrapManifest(request, env);
  if (pathname === "/api/install/native/progress" && request.method === "POST") return installationProgress(request, env);
  if (pathname === "/api/admin/install-progress" && request.method === "GET") return installationProgress(request, env, await requireAdmin(request, env));
  if (pathname === "/api/admin/update-rollout" && ["GET", "POST"].includes(request.method)) return adminUpdateRollout(request, env, await requireAdmin(request, env));
  if (pathname === "/api/install/native/download" && ["GET", "POST"].includes(request.method)) return nativeInstallerRequest(request, env, ctx);
  if (pathname === "/api/install/native/redeem" && request.method === "POST") return redeemNativeInstallInvite(request, env);
  if (pathname === "/api/session/end" && request.method === "POST") return endCustomerSession(request, env);
  if (pathname === "/api/signal/send" && request.method === "POST") return sendSignal(request, env);
  if (pathname === "/api/signal/poll" && request.method === "POST") return pollSignals(request, env);
  if (pathname === "/api/signal/ice" && request.method === "POST") return sessionIceConfiguration(request, env);
  if (pathname === "/ws") throw new HttpError(410, "This signaling endpoint has been replaced. Refresh both session pages.");

  const agentId = cleanText(url.searchParams.get("agentId"), 80);
  if (pathname === "/api/agent/service/authorize" && request.method === "POST") return authorizeServiceCommand(request, env, agentId);
  if (pathname === "/api/agent/service/status" && request.method === "POST") return serviceStatus(request, env, agentId);
  if (pathname === "/api/agent/heartbeat" && request.method === "POST") return agentHeartbeat(request, env, agentId);
  if (pathname === "/api/agent/update-manifest" && request.method === "GET") return agentUpdateManifest(request, env, agentId, url);
  if (pathname === "/api/agent/update" && request.method === "GET") return agentUpdateDownload(request, env, agentId, url);
  if (pathname === "/api/agent/native-update/download" && request.method === "GET") return nativeUpdateDownload(request, env, url);
  if (pathname === "/api/agent/native-update" && request.method === "GET") return agentNativeUpdate(request, env, agentId, url);
  if (pathname === "/api/agent/native-update/state" && request.method === "POST") return agentUpdateState(request, env, agentId);
  if (pathname === "/api/agent/commands" && request.method === "GET") return agentCommands(request, env, agentId);
  if (pathname === "/api/agent/results" && request.method === "POST") return agentResult(request, env, agentId);
  if (pathname === "/api/agent/frame" && request.method === "POST") return agentFrame(request, env, agentId, url);
  if (pathname === "/api/agent/files/download" && request.method === "GET") return agentFileDownload(request, env, agentId, url);
  if (pathname === "/api/agent/files/upload" && request.method === "POST") return agentFileUpload(request, env, agentId);
  if (pathname === "/api/agent/realtime/state" && ["GET", "POST"].includes(request.method)) return agentRealtimeState(request, env, agentId, ctx);
  if(pathname==='/api/agent/input'&&request.method==='GET'){
    const device=await authenticateAgent(request,env,agentId);
    return openLiveInput(request,env,{role:'input-agent',deviceId:agentId,workspaceId:device.workspace_id,secretHash:device.secret_hash,agentVersion:String(request.headers.get("x-relaydesk-agent-version")||device.agent_version).slice(0,32)});
  }
  if (pathname === "/api/agent/signal" && request.method === "GET") {
    await authenticateAgent(request, env, agentId);
    return openLiveSignal(request, env, agentId, "agent");
  }
  if (pathname === "/api/agent/realtime/publish" && request.method === "POST") return agentRealtimePublish(request, env, agentId, ctx);
  if (pathname === "/api/agent/realtime/status" && request.method === "POST") return agentRealtimeStatus(request, env, agentId);

  if (pathname.startsWith("/api/") || pathname === "/ws") throw new HttpError(404, "Endpoint not found.");
  return html(notFoundPage(), 404);
}

export default {
  async scheduled(event, env, ctx) {
    if(razorpayMode(env,env.PUBLIC_APP_URL))ctx.waitUntil(onlineBilling(env,{HttpError,json,origin:env.PUBLIC_APP_URL}).reconcile().catch(()=>console.warn('Razorpay reconciliation needs review')));
    ctx.waitUntil((async()=>{try{await subscriptionMail(env).queueDue();}catch{console.warn('Subscription reminder scheduling failed');}try{await accountMail(env).drain();}catch{console.warn('Account email retry failed');}if(event.cron==='*/5 * * * *')return;try{await accountMail(env).cleanup();await mfa(env).cleanup();await enquiries(env).cleanup();}catch{console.warn('Account email cleanup failed');}await cleanupExpiredRecordings(env);await cleanupExpiredTransfers(env);await dbRun(env,"DELETE FROM connection_events WHERE id IN (SELECT id FROM connection_events WHERE created_at < ? ORDER BY created_at LIMIT 1000)",Date.now()-7*86400000);await dbRun(env,"DELETE FROM signal_messages WHERE id IN (SELECT id FROM signal_messages WHERE created_at < ? ORDER BY created_at LIMIT 500)",Date.now()-2*60*60*1000);await dbRun(env,"DELETE FROM password_tokens WHERE expires_at < ?",Date.now()-86400000);await dbRun(env,"DELETE FROM security_events WHERE event_type='password.attempt' AND created_at < ?",Date.now()-86400000);const expired=await dbAll(env,"SELECT workspace_id FROM workspace_subscriptions WHERE expires_at<=? OR status!='active'",Date.now());for(const row of expired)await reconcileWorkspaceAccess(env,row.workspace_id);})());
  },
  async fetch(request, env, ctx) {
    const timed = /\/(realtime\/(start|state|subscribe|answer|ice|keepalive)|viewer-bootstrap)$/.test(new URL(request.url).pathname);
    const localEnv = Object.assign(Object.create(env || null), { _timings: timed ? {} : null, _startupLicenseReads: timed ? new Map() : null, _ownedDeviceReads: timed ? new Map() : null, _ownedDeviceRows: timed ? new Map() : null, _dbProfile:timed?{roundTrips:0,statements:0,maxMs:0}:null });
    const started = performance.now();
    try {
      const response = await router(request, localEnv, ctx);
      if(isAdminHost(request)&&response.headers.get("content-type")?.includes("text/html"))response.headers.set("x-robots-tag","noindex, nofollow");
      if (timed) {
        addTiming(localEnv, "worker_total", performance.now() - started);
        response.headers.set("server-timing", timingHeader(localEnv));
      }
      return response;
    } catch (error) {
      const limits = { SAAS_LAST_ADMIN: [409,"Keep at least one active company administrator."], "UNIQUE constraint failed: technicians.email": [409,"This email already has a RelayDesk account."], SAAS_PLAN_BELOW_USAGE: [409,"This plan is below current company usage. Disable extra resources before reducing its limits."], SAAS_DEVICE_LIMIT: [409,"The company device limit has been reached. Upgrade its plan or disable an unused device."], SAAS_TECHNICIAN_LIMIT: [409,"The company account limit has been reached. Upgrade its plan or disable an unused account."], SAAS_SUBSCRIPTION_INACTIVE: [402,"The company subscription is inactive or expired. Ask the platform administrator to renew it."], SAAS_WORKSPACE_NOT_FOUND: [403,"Company workspace is unavailable."], SAAS_WORKSPACE_IMMUTABLE: [409,"Devices and accounts cannot be moved between companies."] };
      const limit = Object.entries(limits).find(([code]) => String(error?.message || "").includes(code))?.[1];
      const status = limit ? limit[0] : error instanceof HttpError ? error.status : 500;
      if (status >= 500) console.error("RelayDesk request failed", error);
      const response = json({ error: limit ? limit[1] : status === 500 ? "RelayDesk could not complete this request." : error.message, ...(error.sfu ? { sfu: error.sfu } : {}) }, { status });
      if (timed) {
        addTiming(localEnv, "worker_total", performance.now() - started);
        response.headers.set("server-timing", timingHeader(localEnv));
      }
      return response;
    }
  },
};
