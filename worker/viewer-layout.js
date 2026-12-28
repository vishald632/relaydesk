export const viewerLayoutStyle=String.raw`
/* A single, local CSS/SVG illustration. No media, fonts or connection timers. */
#viewerEmpty:has(>.rd-journey){position:absolute;inset:0;max-width:none;margin:0;padding:0;z-index:3;overflow:hidden;pointer-events:none;align-self:stretch;justify-self:stretch;container-type:size}
#viewer:has(#viewerEmpty:not([hidden])>.rd-journey) #viewerMode{display:none}
#viewer:has(#viewerEmpty:not([hidden])>.rd-journey) #screenScroll{overflow:hidden;scroll-behavior:auto}
#viewer:has(#viewerEmpty:not([hidden])>.rd-journey) #screenCanvas{width:100%!important;height:100%!important;transform:none!important}
.rd-journey{position:absolute;inset:0;isolation:isolate;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:clamp(22px,6cqh,54px);padding-bottom:clamp(28px,6cqh,66px);background:radial-gradient(ellipse at 50% 105%,#194886 0%,#0d2350 36%,transparent 73%),linear-gradient(135deg,#060d22,#0a1030 54%,#08172e);color:#f5fbff}
.rd-sky{position:absolute;inset:0;z-index:-2;opacity:.61;background-image:radial-gradient(circle at 24px 35px,#a8daff 0.75px,transparent 1.15px),radial-gradient(circle at 76px 82px,#64c5ff 0.65px,transparent 1.15px),radial-gradient(circle at 44px 87px,#ddeeff 0.75px,transparent 1.2px);background-size:149px 107px,197px 152px,239px 184px;mask-image:linear-gradient(#000,transparent 91%)}
.rd-scene{position:relative;width:min(920px,94%,158cqh);display:grid;gap:0}
.rd-art{width:100%;height:auto;display:block;overflow:visible}
.rd-packet{filter:drop-shadow(0 0 6px #38ffdb);animation:rd-send 3.7s linear infinite;stroke-dashoffset:8}
.rd-ping{transform-box:fill-box;transform-origin:center;animation:rd-pulse 3.7s ease-out infinite;opacity:0}
.rd-company{animation-delay:1.76s}.rd-user{animation-delay:3.35s}
.rd-stars{animation:rd-stars 2.5s ease-in-out alternate infinite}
.rd-float{animation:rd-float 5s ease-in-out infinite;transform-origin:144px 127px}
.rd-windows{animation:rd-stars 3.7s ease-in-out alternate infinite}
.rd-waypoints{display:grid;grid-template-columns:repeat(3,1fr);color:#d0e3ff;font-size:clamp(.72rem,1.35vw,.94rem);font-weight:540;letter-spacing:.025em;line-height:1.3}
.rd-waypoints span{animation:rd-stop 3.7s ease-in-out infinite}
.rd-waypoints span:nth-child(2){animation-delay:1.5s}
.rd-waypoints span:nth-child(3){animation-delay:2.95s}
.rd-title{color:#f4f9ff;font-size:clamp(1.15rem,2.35vw,1.85rem);font-weight:620;letter-spacing:-.028em;line-height:1.2;max-width:92%;display:flex;align-items:baseline;justify-content:center}
.rd-title>span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.rd-title i{flex:none;display:flex;gap:.16em;margin:0 .1em 0 .18em}
.rd-title i b{display:block;width:.15em;height:.15em;border-radius:50%;background:#74f9da;animation:rd-bounce 1.45s ease-in-out infinite}
.rd-title i b:nth-child(2){animation-delay:.17s}.rd-title i b:nth-child(3){animation-delay:.34s}
.rd-horizon{position:absolute;z-index:-1;pointer-events:none;top:83%;left:50%;transform:translateX(-50%);width:164%;height:86%;border-radius:50%;background:radial-gradient(ellipse at 50% -15%,#3275bc,#0a234d 31%,#060c20 56%);box-shadow:0 -1px 0 #a4ecff,0 -4px 22px #489dfcc9,0 -10px 90px #2f73ff8f,inset 0 6px 20px #52bcffa6;overflow:hidden}
.rd-horizon:after{content:"";position:absolute;inset:0;opacity:.34;background:repeating-radial-gradient(ellipse at 50% 50%,transparent 0 8%,#7ab8ff4d 8.1% 8.25%,transparent 8.35% 11%),repeating-conic-gradient(from 0deg at 50% -18%,transparent 0 7deg,#68cefa80 7.08deg 7.2deg,transparent 7.3deg 13deg);mask-image:linear-gradient(#000,transparent 34%)}
@keyframes rd-send{to{stroke-dashoffset:-108}}
@keyframes rd-pulse{0%{transform:scale(.55);opacity:.98}28%,100%{transform:scale(2);opacity:0}}
@keyframes rd-stars{from{opacity:.4}to{opacity:1}}
@keyframes rd-float{0%,100%{transform:translateY(-5px) rotate(-3deg)}50%{transform:translateY(5px) rotate(3deg)}}
@keyframes rd-stop{0%,26%,100%{color:#c6d9ff}10%{color:#77ffe2;text-shadow:0 0 14px #6fffe98a}}
@keyframes rd-bounce{0%,48%,100%{transform:translateY(0);opacity:.62}22%{transform:translateY(-.24em);opacity:1}}
@container (max-height:420px){.rd-scene{width:min(84%,132cqh)}.rd-journey{gap:14px;padding-bottom:46px}.rd-title{font-size:1.05rem}.rd-waypoints{font-size:.75rem}.rd-horizon{top:85%}}
@container (max-height:220px){.rd-scene{width:min(68%,105cqh)}.rd-waypoints{display:none}.rd-journey{gap:4px;padding-bottom:42px}.rd-title{font-size:.9rem}}
@container (max-width:410px){.rd-waypoints{font-size:.7rem;letter-spacing:0}.rd-journey{gap:1.8rem}.rd-title{font-size:1.05rem}}
@media(prefers-reduced-motion:reduce){.rd-journey *{animation:none!important}.rd-packet{stroke-dashoffset:-43}}
#toolPanelInput .attention-panel{flex:1 1 100%;display:grid;min-width:0;gap:.7rem;border:1px solid var(--line);border-radius:.8rem;background:var(--panel2);padding:.85rem;overflow-wrap:anywhere;font-size:.875rem;color:var(--text)}
#toolPanelInput .attention-actions{display:flex;flex-wrap:wrap;align-items:center;gap:.6rem}
#toolPanelInput .attention-panel p{margin:.25rem 0 0;font-size:.84rem;line-height:1.5;color:var(--muted)}
#toolPanelInput .attention-panel summary{cursor:pointer;font-weight:650;padding:.2rem 0}
#toolPanelInput #secureAttention:not(:disabled){border-color:var(--accent);color:var(--accent);background:var(--panel)}
#toolPanelInput #secureAttention:disabled{color:var(--muted);opacity:1;border-color:var(--line);background:var(--panel)}
#toolPanelInput .attention-panel [hidden]{display:none!important}
body.viewer-window.viewer-layout-ready .viewer.stats-hidden .monitor-strip,body.viewer-window.viewer-layout-ready .viewer.stats-compact .monitor-strip{display:flex}
body.viewer-window.viewer-layout-ready .monitor-strip{gap:.35rem;padding:.3rem}
body.viewer-window.viewer-layout-ready .monitor-tile{min-width:0;max-width:13rem;flex:0 0 auto;grid-template-columns:1.8rem minmax(0,1fr);min-height:2.75rem;padding:.35rem .5rem}
body.viewer-window.viewer-layout-ready .monitor-tile>span:last-child{min-width:0}
body.viewer-window.viewer-layout-ready .monitor-thumb{width:1.8rem;min-width:0;max-width:100%;height:auto;aspect-ratio:16/10;object-fit:cover}
body.viewer-window.viewer-layout-ready .monitor-tile strong{overflow:hidden;text-overflow:ellipsis}
body.viewer-window.viewer-layout-ready .monitor-tile:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
body.viewer-window.viewer-layout-ready .monitor-strip[aria-busy="true"] .monitor-tile.active{border-style:dashed}
body.viewer-window.viewer-layout-ready #monitorSwitchStatus{margin:0;font-size:.78rem;line-height:1.5}
body.viewer-window.viewer-layout-ready .monitor-switch-message{grid-column:1/-1;grid-row:3;display:flex;align-items:center;flex-wrap:wrap;gap:.5rem}
body.viewer-window.viewer-layout-ready .monitor-switch-message[hidden]{display:none}
html[data-theme="light"] body.viewer-window.viewer-layout-ready .monitor-strip,html[data-theme="light"] body.viewer-window.viewer-layout-ready .monitor-tile{background:var(--panel);color:var(--text);border-color:var(--line)}
html[data-theme="light"] body.viewer-window.viewer-layout-ready .monitor-tile.active{border-color:var(--accent);background:var(--panel2)}
body.viewer-window.viewer-layout-ready .viewer-head{min-height:3.1rem;margin:0;border:0;border-bottom:1px solid var(--line);border-radius:0;padding:.5rem .9rem;display:flex;align-items:center;gap:.6rem;box-shadow:none}
body.viewer-window.viewer-layout-ready .viewer-head>div:first-child{min-width:0;flex:1}
body.viewer-window.viewer-layout-ready .viewer-head h2{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
body.viewer-window.viewer-layout-ready .viewer-head-actions{flex-wrap:nowrap;gap:.4rem}
body.viewer-window.viewer-layout-ready .viewer-head{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,auto) auto}
body.viewer-window.viewer-layout-ready .viewer-head>div:first-child{grid-column:1;grid-row:1}
body.viewer-window.viewer-layout-ready .viewer-head-actions{grid-column:3;grid-row:1;justify-self:end}
body.viewer-window.viewer-layout-ready .viewer-head #monitorStrip{position:static;grid-column:2;grid-row:1;justify-self:center;left:auto;right:auto;top:auto;bottom:auto;transform:none;width:max-content;min-width:0;max-width:min(44vw,32rem);margin:0;padding:0;border:0;border-radius:0;background:transparent;box-shadow:none;backdrop-filter:none;overflow-x:auto;opacity:1}
@media(max-width:900px){body.viewer-window.viewer-layout-ready .viewer-head{grid-template-columns:minmax(0,1fr) auto}body.viewer-window.viewer-layout-ready .viewer-head-actions{grid-column:2}body.viewer-window.viewer-layout-ready .viewer-head #monitorStrip{grid-column:1/-1;grid-row:2;max-width:100%;width:auto;justify-self:stretch;justify-content:flex-start;padding-top:.25rem}}

body.viewer-window.viewer-layout-ready .viewer-head #headerFullscreen{display:inline-flex;min-height:2.4rem;font-size:.76rem}
body.viewer-window.viewer-layout-ready .viewer-head #controlState{background:var(--panel2);color:var(--text);font-size:.72rem;white-space:nowrap}
body.viewer-window.viewer-layout-ready .viewer-toolbar{display:flex;flex-wrap:wrap;justify-content:center;width:max-content;max-width:calc(100% - 1rem);left:50%;right:auto;transform:translateX(-50%);gap:.3rem;padding:.35rem;border-radius:.75rem;bottom:max(.5rem,env(safe-area-inset-bottom))}
body.viewer-window.viewer-layout-ready .viewer-toolbar .button{width:auto;min-height:2.6rem;padding:.45rem .7rem;font-size:.77rem;flex:none}
body.viewer-window.viewer-layout-ready [hidden]{display:none!important}
body.viewer-window.viewer-layout-ready #togglePopupDetails{display:inline-flex!important}
body.viewer-window.viewer-layout-ready .viewer-toolbar:not(.compact) #mobileToolbarExpand{display:none!important}
body.viewer-window.viewer-layout-ready .viewer-toolbar.compact{left:auto;right:.5rem;transform:none}
body.viewer-window.viewer-layout-ready .viewer-toolbar.compact>:not(#mobileToolbarExpand){display:none!important}
body.viewer-window.viewer-layout-ready .viewer-toolbar.compact #mobileToolbarExpand{display:inline-flex!important}
body.viewer-window.viewer-layout-ready #mobileToolbarCollapse{display:inline-flex;min-width:2.6rem;font-size:1.2rem}
body.viewer-window.viewer-layout-ready:not(.viewer-touch) #mobileInputMode,body.viewer-window.viewer-layout-ready:not(.viewer-touch) #mobileKeyboard{display:none!important}
body.viewer-window.viewer-layout-ready.viewer-touch #mobileInputMode,body.viewer-window.viewer-layout-ready.viewer-touch #mobileKeyboard{display:inline-flex}
body.viewer-window.viewer-layout-ready .touch-actions{display:none!important}
body.viewer-window.viewer-layout-ready .viewer-tools-drawer,body.viewer-window.viewer-layout-ready .mobile-keyboard-drawer{bottom:calc(var(--mobile-toolbar-height,3.3rem) + 1rem);max-height:calc(var(--viewer-height,100dvh) - var(--mobile-toolbar-height,3.3rem) - 5rem)}
body.viewer-window.viewer-layout-ready .viewer-connection-meta{display:grid;gap:.65rem;padding:.8rem;border:1px solid var(--line);border-radius:.7rem;background:var(--panel)}
body.viewer-window.viewer-layout-ready .viewer-connection-meta #deviceMeta{display:block!important;font-size:.8rem;overflow-wrap:anywhere}
body.viewer-window.viewer-layout-ready .viewer-connection-meta #deviceStatus{display:inline-flex;width:max-content;max-width:100%}
body.viewer-window.viewer-layout-ready .viewer-connection-meta p{margin:0;color:var(--muted);font-size:.78rem;line-height:1.5}
body.viewer-window.viewer-layout-ready .viewer-tool-tabs{display:flex;gap:.35rem;overflow:auto;padding-bottom:.4rem}
body.viewer-window.viewer-layout-ready .viewer-tool-panel .mobile-setting-grid{margin-top:.8rem}
body.viewer-window.viewer-layout-ready .viewer-tool-panel .button{margin:.2rem}
body.viewer-window.viewer-layout-ready .viewer-tool-panel{display:flex;flex-wrap:wrap;align-items:flex-start;align-content:flex-start;gap:.65rem;min-width:0}
body.viewer-window.viewer-layout-ready .viewer-tool-panel>label,body.viewer-window.viewer-layout-ready .viewer-tool-panel>p,body.viewer-window.viewer-layout-ready .viewer-tool-panel>section,body.viewer-window.viewer-layout-ready .viewer-tool-panel>details,body.viewer-window.viewer-layout-ready .viewer-tool-panel>pre{flex:1 1 100%;min-width:0;width:100%}
body.viewer-window.viewer-layout-ready .viewer-tool-panel .button{align-self:flex-start;flex:none;width:auto;height:auto;min-height:2.5rem;margin:0;padding:.5rem .75rem}
body.viewer-window.viewer-layout-ready [data-panel="Display"]{display:flex;flex-direction:column;align-items:stretch}
body.viewer-window.viewer-layout-ready [data-panel="Display"]>label{flex:none}
body.viewer-window.viewer-layout-ready .viewer-display-actions,body.viewer-window.viewer-layout-ready .viewer-zoom-controls{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem;min-width:0}
body.viewer-window.viewer-layout-ready .viewer-zoom-controls{flex-wrap:nowrap}
body.viewer-window.viewer-layout-ready .viewer-display-actions .zoom-level{display:inline-flex;align-items:center;justify-content:center;min-width:2.5rem;min-height:2.5rem;color:var(--text)}
body.viewer-window.viewer-layout-ready [data-panel="Display"]>.mobile-setting-grid{width:100%;margin:0;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start}
body.viewer-window.viewer-layout-ready .mobile-setting-grid>label{min-width:0}
body.viewer-window.viewer-layout-ready .mobile-setting-grid select,body.viewer-window.viewer-layout-ready .mobile-setting-grid input{width:100%;max-width:100%;min-width:0}
body.viewer-window.viewer-layout-ready .viewer-touch-options{border:1px solid var(--line);border-radius:.65rem;padding:.7rem}
body.viewer-window.viewer-layout-ready .viewer-touch-options summary{cursor:pointer;font-weight:650}
body.viewer-window.viewer-layout-ready .viewer-touch-options .mobile-setting-grid{margin-top:.8rem;grid-template-columns:repeat(2,minmax(0,1fr))}
body.viewer-window.viewer-layout-ready.viewer-touch .viewer-tool-panel .button{min-height:2.75rem}
@media(max-width:480px){body.viewer-window.viewer-layout-ready [data-panel="Display"]>.mobile-setting-grid,body.viewer-window.viewer-layout-ready .viewer-touch-options .mobile-setting-grid{grid-template-columns:minmax(0,1fr)}body.viewer-window.viewer-layout-ready .viewer-display-actions{gap:.4rem}}

@media(max-width:480px){body.viewer-window.viewer-layout-ready .viewer-head{padding:.4rem .5rem;flex-wrap:wrap}body.viewer-window.viewer-layout-ready .viewer-head h2{font-size:.88rem}body.viewer-window.viewer-layout-ready .viewer-head #controlState{max-width:8.5rem;overflow:hidden;text-overflow:ellipsis}body.viewer-window.viewer-layout-ready .viewer-toolbar .button{padding:.4rem .55rem;font-size:.73rem}body.viewer-window.viewer-layout-ready .mobile-setting-grid{grid-template-columns:1fr}}
html[data-theme="light"] body.viewer-layout-ready .viewer-head,html[data-theme="light"] body.viewer-layout-ready .viewer-toolbar,html[data-theme="light"] body.viewer-layout-ready .viewer-tools-drawer,html[data-theme="light"] body.viewer-layout-ready .mobile-keyboard-drawer,html[data-theme="light"] body.viewer-layout-ready.details-open .panel-stack,html[data-theme="light"] body.viewer-layout-ready .popup-details-head{background:var(--panel);color:var(--text);border-color:var(--line)}
html[data-theme="light"] body.viewer-layout-ready .viewer-toolbar .button{background:var(--panel2);color:var(--text);border-color:var(--line)}
html[data-theme="light"] body.viewer-layout-ready .viewer-toolbar .button.danger{color:var(--danger)}
html[data-theme="light"] body.viewer-layout-ready .toolbar-drawer-head,html[data-theme="light"] body.viewer-layout-ready .mobile-drawer-head{background:var(--panel);color:var(--text)}
html[data-theme="light"] body.viewer-layout-ready .viewer-empty strong{color:#f1f5f9}html[data-theme="light"] body.viewer-layout-ready .viewer-empty p{color:#cbd5e1}
html[data-theme="light"] body.viewer-window.viewer-layout-ready .viewer-toolbar #mobileInputMode.primary{background:#5b21b6;color:#fff;border-color:#5b21b6}
body.viewer-layout-ready .viewer-tool-tabs .button[aria-selected="true"]{border-color:var(--accent);color:var(--accent)}
html[data-theme="light"] body.viewer-window.viewer-layout-ready .viewer-tool-tabs .button[aria-selected="true"]{background:#ede9fe;color:#4c1d95;border-color:#8b5cf6}

body.viewer-window.viewer-layout-ready.mobile-viewer .screen-scroll{padding:3rem .25rem calc(var(--mobile-toolbar-height,3.3rem) + 1rem + env(safe-area-inset-bottom));touch-action:none;overscroll-behavior:none}
body.viewer-window.viewer-layout-ready.mobile-viewer .screen-canvas{align-content:center;justify-content:center;touch-action:none}
body.viewer-window.viewer-layout-ready.mobile-viewer .mobile-type-input{font-size:16px;min-height:44px}
body.viewer-window.viewer-layout-ready.mobile-viewer .viewer-toolbar .button{min-height:44px;touch-action:manipulation}
body.viewer-window.viewer-layout-ready.mobile-viewer .mobile-keyboard-drawer{max-height:calc(var(--viewer-height,100dvh) - var(--mobile-toolbar-height,3.3rem) - 4.5rem)}
@media(orientation:landscape) and (max-height:600px){body.viewer-window.viewer-layout-ready.mobile-viewer .screen-scroll{padding-top:.35rem}body.viewer-window.viewer-layout-ready.mobile-viewer .monitor-strip{max-width:55%;opacity:.9}}

body.viewer-window.viewer-layout-ready.mobile-viewer .mobile-keyboard-drawer.typing-active{position:fixed;z-index:45;top:calc(var(--viewer-top,0px) + max(.5rem,env(safe-area-inset-top)));bottom:auto;max-height:calc(var(--viewer-height,100dvh) - 1rem - env(safe-area-inset-top))}
body.viewer-window.viewer-layout-ready.mobile-viewer .mobile-keyboard-drawer.typing-active .mobile-key-grid{display:flex;overflow-x:auto;gap:.4rem;padding-bottom:.25rem;overscroll-behavior:contain}
body.viewer-window.viewer-layout-ready.mobile-viewer .mobile-keyboard-drawer.typing-active .mobile-key-grid .button{flex:0 0 auto;min-width:44px;min-height:44px}
body.viewer-window.viewer-layout-ready.mobile-viewer .mobile-keyboard-drawer.typing-active .gesture-help{display:none}
`;
export const viewerLayoutScript=String.raw`
  function loadViewerToolPanel(){
    if(!popupMode||$("viewerToolsDrawer").hidden)return;
    var panel=$("viewerToolsDrawer").querySelector('[role="tabpanel"]:not([hidden])');
    if(panel&&panel.dataset.panel==="Input")syncSecureAttention();
    if(panel&&panel.dataset.panel==="Operations")refreshOperations();
    if(panel&&panel.dataset.panel==="Files")loadTransfers();
  }
  function installCleanViewerLayout(){
    var toolbar=$("viewerToolbar");if(!popupMode||toolbar.dataset.layoutReady)return;toolbar.dataset.layoutReady="1";
    document.body.classList.add("viewer-layout-ready");
    // Keep screen controls in the header's normal layout, outside the remote input surface.
    var monitorStrip=$("monitorStrip"),header=document.querySelector(".viewer-head"),headerActions=header.querySelector(".viewer-head-actions");
    if(monitorStrip)header.insertBefore(monitorStrip,headerActions);
    var monitorMessage=document.createElement("div");
    monitorMessage.id="monitorSwitchMessage";
    monitorMessage.className="monitor-switch-message";
    monitorMessage.hidden=true;
    monitorMessage.append($("monitorSwitchStatus"),$("confirmMonitor"));
    header.appendChild(monitorMessage);
    if(window.ResizeObserver)new ResizeObserver(function(){syncMobileViewport();applyViewerScale()}).observe(header);
    document.body.classList.toggle("viewer-touch",(navigator.maxTouchPoints||0)>0||window.matchMedia("(any-pointer:coarse)").matches);
    var display=document.querySelector('[data-panel="Display"]'),input=document.querySelector('[data-panel="Input"]'),settings=$("mobileViewSettingsDrawer");
    display.appendChild(settings.querySelector(".mobile-setting-grid"));
    settings.querySelectorAll(".gesture-help").forEach(function(item){input.appendChild(item)});
    var operations=document.querySelector('[data-panel="Operations"]'),files=document.querySelector('[data-panel="Files"]'),privacy=document.querySelector('[data-panel="Privacy"]');
    function cardFor(id){return $(id).closest("section.card")}
    operations.prepend($("capabilityNotice"));
    files.appendChild(cardFor("transferFile"));
    ["inventoryOs","operationHealth"].forEach(function(id){operations.appendChild(cardFor(id))});
    var advanced=document.createElement("details"),summary=document.createElement("summary");summary.textContent="Power and device management";advanced.appendChild(summary);
    ["restartDevice","rotateSecret"].forEach(function(id){advanced.appendChild(cardFor(id))});operations.appendChild(advanced);
    var obsolete=cardFor("rotateSecret").querySelector('a[href="/downloads/repair-relaydesk-realtime.ps1"]');if(obsolete)obsolete.hidden=true;
    var privacyCard=cardFor("privacyButton"),privacyNote=privacyCard.querySelector(".privacy-note");if(privacyNote)privacy.appendChild(privacyNote);privacyCard.hidden=true;
    cardFor("typeText").hidden=true;
    $("applyQuality").hidden=true;display.prepend($("monitorSelect").closest("label"));$("toolbarMonitorSelect").closest("label").hidden=true;
    var actions=document.createElement("div");actions.className="viewer-display-actions";actions.setAttribute("role","group");actions.setAttribute("aria-label","Display actions");
    ["saveFrame"].forEach(function(id){actions.appendChild($(id))});
    var zoom=document.createElement("div");zoom.className="viewer-zoom-controls";zoom.setAttribute("role","group");zoom.setAttribute("aria-label","Zoom");
    ["zoomOut","zoomLevel","zoomIn","actualSize"].forEach(function(id){zoom.appendChild($(id))});actions.appendChild(zoom);
    $("monitorSelect").closest("label").after(actions);
    $("toggleViewerStats").hidden=true;
    var touchOptions=document.createElement("details"),touchSummary=document.createElement("summary");touchOptions.className="viewer-touch-options";touchSummary.textContent="Touch input options";touchOptions.appendChild(touchSummary);
    var touchGrid=document.createElement("div");touchGrid.className="mobile-setting-grid";touchOptions.appendChild(touchGrid);
    ["mobileCursor","mobileOrientation","pointerSensitivity","scrollSensitivity"].forEach(function(id){touchGrid.appendChild($(id).closest("label"))});
    touchOptions.hidden=!document.body.classList.contains("viewer-touch");input.appendChild(touchOptions);
    $("toolbarFullscreen").hidden=true;$("viewerDisplaySettingsLink").remove();$("mobileViewSettings").hidden=true;
    $("mobileKeyboard").textContent="Keyboard";$("mobileTypeInput").placeholder="Type text for the remote computer";
    var keyboard=document.createElement("button");keyboard.type="button";keyboard.className="button";keyboard.textContent="Open remote keyboard";keyboard.onclick=function(){$("mobileKeyboard").click()};input.prepend(keyboard);
    var touch=document.querySelector(".touch-actions");if(touch)Array.from(touch.children).forEach(function(item){input.appendChild(item)});
    var collapse=$("mobileToolbarCollapse");collapse.classList.remove("mobile-viewer-controls");collapse.textContent="⌄";collapse.title="Collapse session controls";collapse.setAttribute("aria-label","Collapse session controls");
    $("mobileToolbarExpand").textContent="Controls";
    toolbar.appendChild(collapse);
    var meta=document.createElement("section");meta.className="viewer-connection-meta";meta.setAttribute("aria-label","Remote computer details");
    var heading=document.createElement("strong");heading.textContent="Remote computer";meta.appendChild(heading);
    ["deviceMeta","deviceStatus","closeViewerWindow","openNativeFallback"].forEach(function(id){var node=$(id);if(node){node.classList.remove("desktop-optional");meta.appendChild(node)}});
    var note=document.createElement("p");note.textContent="Disconnect stops this viewer. Leaving the viewer also ends this session. Other viewers keep their own sessions.";meta.appendChild(note);
    document.querySelector(".popup-details-head").after(meta);
    $("closeViewerWindow").title="Leave this viewer and return to devices";
    var title=document.querySelector(".popup-details-head h3");if(title)title.textContent="Connection";
    $("togglePopupDetails").textContent="Connection";$("togglePopupDetails").setAttribute("aria-controls","popupDetailsPanel");
    toolbar.setAttribute("aria-label","Remote session controls");
    // Repeated initialization and fleet refreshes must not create another toolbar or control set.
    syncMobileViewport();
  }
`;
