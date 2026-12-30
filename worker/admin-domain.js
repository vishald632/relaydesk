// Canonical browser surfaces. Hostnames are fixed; no user-controlled redirect targets.
export const appHost = 'app.nexasremote.com';
export const adminHost = 'admin.nexasremote.com';
export const adminOrigin = 'https://' + adminHost;
export const isOwner = user => Boolean(user?.platformAdmin ?? user?.platform_admin) && user?.role === 'administrator';
export const isAdminHost = request => new URL(request.url).hostname === adminHost;
export const isAppHost = request => new URL(request.url).hostname === appHost;
// Production always separates platform owner access, including any future hostname aliases.
// Preview fixtures retain their previous single-origin workflow.
export const ownerHostRestricted = (host, env) => host !== adminHost && (host === appHost || host === 'support.printnexas.com' || env?.PUBLIC_APP_URL === 'https://' + appHost);

// Return false only for a browser principal on the wrong canonical host.
// Native viewer tokens retain their existing scoped authorization on other hosts.
export function browserHostAllowed(request, user, env) {
  if (isAdminHost(request)) return isOwner(user) && !user.nativeLaunchId;
  if (ownerHostRestricted(new URL(request.url).hostname, env)) return !isOwner(user) || Boolean(user.nativeLaunchId);
  return true;
}
export function ownerLoginDestination(request, tech, env) {
  return ownerHostRestricted(new URL(request.url).hostname, env) && isOwner(tech) ? adminOrigin + '/login' : null;
}
export function ownerMfaRequired(request, user) {
  return isAdminHost(request) && isOwner(user) && !user.nativeLaunchId;
}
export function ownerPageRedirect(host, path, env) {
  if (ownerHostRestricted(host, env) && (path === '/owner' || path.startsWith('/owner/'))) return adminOrigin + (path === '/owner' ? '/owner/overview' : path);
  if (host === adminHost && (path === '/' || path === '/owner' || path === '/owner/')) return adminOrigin + '/owner/overview';
  return null;
}
const adminAuth = new Set(['/api/auth/options','/api/auth/me','/api/auth/login','/api/auth/mfa/verify','/api/auth/logout','/api/auth/forgot-password','/api/auth/reset']);
export function adminPathAllowed(path) {
  return ['/admin','/console','/console/','/login','/password/forgot','/password/reset','/account/password','/account/mfa','/api/security/session','/theme.js','/relaydesk-icon.svg','/relaydesk.webmanifest','/relaydesk-sw.js','/robots.txt'].includes(path) ||
    adminAuth.has(path) || ['/owner/','/api/owner/','/api/admin/','/console-assets/','/downloads/'].some(prefix=>path.startsWith(prefix));
}
