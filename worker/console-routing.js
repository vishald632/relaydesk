// Shared routing description; authorization remains enforced by Worker endpoints.
export const consolePaths = Object.freeze({
  settings:'/owner/settings','owner-overview':'/owner/overview',enquiries:'/owner/enquiries',customers:'/owner/customers',plans:'/owner/plans',subscriptions:'/owner/subscriptions',email:'/owner/email',operations:'/owner/operations',
  'company-settings':'/app/settings','company-overview':'/app/overview',devices:'/app/devices',recordings:'/app/recordings',diagnostics:'/app/diagnostics',automation:'/app/automation',security:'/app/security',audit:'/app/activity',billing:'/app/billing',
});
export function consoleLanding(user){return user.platformAdmin&&user.role==='administrator'?'/owner/overview':user.role==='administrator'?'/app/overview':'/app/devices';}
export function consoleView(pathname){if(/^\/owner\/customers\/[^/]+$/.test(pathname))return 'customers';return Object.keys(consolePaths).find(key=>consolePaths[key]===pathname)||null;}
export const consoleRoutingScript=String.raw`
  var consolePaths=${JSON.stringify(consolePaths)};
  function consoleViewForPath(path){if(/^\/owner\/customers\/[^/]+$/.test(path))return "customers";return Object.keys(consolePaths).find(function(key){return consolePaths[key]===path})||null}
  function consoleViewAllowed(view){var principal=state.consolePrincipal;if(!principal)return false;if(consolePaths[view]&&consolePaths[view].startsWith("/owner/"))return principal.platformAdmin&&principal.role==="administrator";return !["company-overview","company-settings","billing","security","automation","audit"].includes(view)||principal.role==="administrator"}
  function routeConsoleView(view,fromHistory){
    if(popupMode||!state.consolePrincipal)return false;
    if(!consoleViewAllowed(view))state.consoleCanonical=true;
    if(!state.consoleCanonical&&!consolePaths[view]?.startsWith("/owner/")&&!["company-overview","company-settings"].includes(view))return false;
    var requested=view,valid=!!consolePaths[view]&&consoleViewAllowed(view);if(!valid)view=state.consolePrincipal.role==="administrator"?"company-overview":"devices";
    state.consoleCanonical=true;state.currentView=view;state.consoleMode=consolePaths[view].startsWith("/owner/")?"owner":"company";
    var url=new URL(location.href);url.pathname=consolePaths[view];url.searchParams.delete("view");url.searchParams.delete("legacy");url.searchParams.delete("action");
    if(!(view==="customers"&&fromHistory))url.searchParams.delete("company");
    if(view==="customers"&&fromHistory&&/^\/owner\/customers\/[^/]+$/.test(location.pathname))url.pathname=location.pathname;
    if(!fromHistory||!valid){if(url.href!==location.href)history[valid?"pushState":"replaceState"]({view:view},"",url)}
    Object.keys(consolePaths).forEach(function(name){var element=$(name+"View");if(element)element.hidden=name!==view});
    if(view==="security")loadSecurity();if(view==="audit")loadAudit();if(view==="automation")loadAutomations();publishDashboard();window.dispatchEvent(new CustomEvent("relaydesk:console-route"));return true;
  }
  async function loadConsoleIdentity(){
    var initialized=!!state.consoleRoutingResolved;state.consolePrincipal=await api("/api/auth/me");state.consoleRoutingResolved=true;if(state.security&&state.security.current){state.security.current.role=state.consolePrincipal.role;state.security.current.platformAdmin=state.consolePrincipal.platformAdmin;}
    var url=new URL(location.href),view=consoleViewForPath(url.pathname);if(!initialized)state.consoleCanonical=!!view||(!url.searchParams.has("view")&&url.pathname==="/admin"&&!url.searchParams.has("viewer"));else if(view)state.consoleCanonical=true;
    state.consoleMode=state.consoleCanonical?(url.pathname.startsWith("/owner/")||url.pathname==="/admin"&&state.consolePrincipal.platformAdmin?"owner":"company"):"legacy";
    if(state.consoleCanonical){var target=view||consoleViewForPath(state.consolePrincipal.nextRoute);if(url.pathname==="/admin"){url.pathname=consolePaths[target];history.replaceState({view:target},"",url)}if(!initialized||state.currentView!==target||!consoleViewAllowed(target))setView(target,true);else publishDashboard()}else if(!consoleViewAllowed(state.currentView))setView(state.currentView,true);else publishDashboard()
  }
`;
