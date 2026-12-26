export const themeScript = `(()=>{
const key='relaydesk-theme-v1',media=matchMedia('(prefers-color-scheme: dark)');
let choice='system';try{choice=localStorage.getItem(key)||'system'}catch{}
function apply(value){choice=['light','dark','system'].includes(value)?value:'system';const theme=choice==='system'?(media.matches?'dark':'light'):choice;document.documentElement.dataset.theme=theme;document.documentElement.dataset.themeChoice=choice;document.documentElement.style.colorScheme=theme;document.querySelectorAll('[data-theme-picker]').forEach(el=>el.value=choice);const meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.content=theme==='light'?'#f5f7fc':'#0b0d14';}
apply(choice);media.addEventListener('change',()=>apply(choice));
addEventListener('storage',event=>{if(event.key===key)apply(event.newValue||'system')});
addEventListener('relaydesk:theme',event=>{apply(event.detail);try{localStorage.setItem(key,choice)}catch{}});
document.addEventListener('change',event=>{if(event.target.matches('[data-theme-picker]'))dispatchEvent(new CustomEvent('relaydesk:theme',{detail:event.target.value}))});
document.addEventListener('DOMContentLoaded',()=>apply(choice));
})();`;
export const themePicker = '<label class="theme-picker">Theme <select aria-label="Theme" data-theme-picker><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>';
export const themeStyle = `
.theme-picker{display:inline-flex;align-items:center;gap:.5rem;font-size:.8rem;color:var(--muted,#a1a9be)}
.theme-picker select{min-height:38px;border:1px solid var(--line,#2b3143);border-radius:8px;background:var(--panel,#121620);color:var(--text,#edf0fb);padding:.4rem .6rem}
html[data-theme="light"]{--bg:#f5f7fc;--panel:#fff;--panel2:#edf1f8;--panel3:#e2e8f2;--line:#ccd5e4;--text:#182338;--muted:#506079;--accent:#6350ca;--accent2:#246baf;--warn:#875700;--danger:#b52a40;--shadow:0 18px 50px #18233818;color-scheme:light;color:var(--text);background:var(--bg)}
html[data-theme="light"] body,html[data-theme="light"] .main,html[data-theme="light"] main,html[data-theme="light"] .admin{background:var(--bg);color:var(--text)}
html[data-theme="light"] .sidebar,html[data-theme="light"] .topbar,html[data-theme="light"] .card,html[data-theme="light"] .dialog,html[data-theme="light"] .plan-card,html[data-theme="light"] .drawer,html[data-theme="light"] .device-drawer,html[data-theme="light"] .toolbar,html[data-theme="light"] section,html[data-theme="light"] .panel,html[data-theme="light"] .viewer-toolbar{background:var(--panel);color:var(--text);border-color:var(--line)}
html[data-theme="light"] input,html[data-theme="light"] textarea,html[data-theme="light"] select,html[data-theme="light"] .button,html[data-theme="light"] .secondary,html[data-theme="light"] .icon-button{background:var(--panel2);color:var(--text);border-color:var(--line)}
html[data-theme="light"] .button.primary,html[data-theme="light"] button.primary{background:var(--accent);color:#fff}
html[data-theme="light"] p,html[data-theme="light"] small,html[data-theme="light"] .muted,html[data-theme="light"] label{color:var(--muted)}
html[data-theme="light"] h1,html[data-theme="light"] h2,html[data-theme="light"] h3,html[data-theme="light"] strong,html[data-theme="light"] td,html[data-theme="light"] .brand{color:var(--text)}
html[data-theme="light"] a,html[data-theme="light"] .eyebrow,html[data-theme="light"] .nav-button{color:var(--accent)}
html[data-theme="light"] .nav-button.active{background:var(--panel3)}
html[data-theme="light"] .toast,html[data-theme="light"] .pre,html[data-theme="light"] .notice,html[data-theme="light"] .empty-state{background:var(--panel2);color:var(--text);border-color:var(--line)}
html[data-theme="light"] .inline-error,html[data-theme="light"] .message{color:var(--danger)}
html[data-theme="light"] .join-head,html[data-theme="light"] .install-head{background:var(--panel);color:var(--text);border-color:var(--line)}
html[data-theme="light"] .consent,html[data-theme="light"] .consent-box,html[data-theme="light"] .command{background:var(--panel2);color:var(--text);border-color:var(--line)}
html[data-theme="light"] .field-help,html[data-theme="light"] .secure-label{color:var(--muted)}
html[data-theme="light"] .pill.good{background:#ddf4e8;color:#17633c}html[data-theme="light"] .pill.warn{background:#fff0ce;color:#765000}
html[data-theme="light"] .state-badge.good{background:#ddf4e8;color:#17633c;border-color:#a7d7bf}
html[data-theme="light"] .state-badge.warning{background:#fff0ce;color:#765000;border-color:#dcc38b}
html[data-theme="light"] .state-badge.danger{background:#fde3e7;color:#a32239;border-color:#e4a5b0}
html[data-theme="light"] .state-badge.neutral{background:var(--panel2);color:var(--muted);border-color:var(--line)}
html[data-theme="light"] .identity-state strong{color:var(--text)}html[data-theme="light"] .identity-state span,html[data-theme="light"] .sidebar-label,html[data-theme="light"] .dashboard-version{color:var(--muted)}
html[data-theme="light"] .fleet-table th{background:var(--panel2);color:var(--muted)}
html[data-theme="light"] .viewer-safety-banner{background:#fff0ce;color:#573b00;border-color:#b58b34}
[data-plan-disabled]{opacity:.55;cursor:not-allowed}
:focus-visible{outline:3px solid var(--accent,#a99aff);outline-offset:3px}
.viewer-safety-banner{display:flex;align-items:center;justify-content:space-between;gap:.8rem;padding:.75rem 1rem;background:#382b10;color:#fff1cf;border:1px solid #947337;flex-wrap:wrap}
.viewer-safety-banner p{margin:0;color:inherit!important}.viewer-safety-banner small{color:inherit!important}
.feature-switches{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:.7rem;margin:1rem 0}
.feature-switches label{display:flex;gap:.65rem;align-items:center}.feature-switches input{width:18px;min-height:18px;height:18px;accent-color:var(--accent)}
@media(max-width:650px){.top-actions{flex-wrap:wrap}.theme-picker{font-size:.7rem}.theme-picker select{max-width:95px}}
`;
