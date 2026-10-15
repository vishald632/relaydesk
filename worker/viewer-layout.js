export const viewerLayoutStyle=String.raw`
body.viewer-window.viewer-layout-ready .viewer-head{min-height:3.1rem;margin:0;border:0;border-bottom:1px solid var(--line);border-radius:0;padding:.5rem .9rem;display:flex;align-items:center;gap:.6rem;box-shadow:none}
body.viewer-window.viewer-layout-ready .viewer-head>div:first-child{min-width:0;flex:1}
body.viewer-window.viewer-layout-ready .viewer-head h2{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
body.viewer-window.viewer-layout-ready .viewer-head-actions{flex-wrap:nowrap;gap:.4rem}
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
@media(max-width:480px){body.viewer-window.viewer-layout-ready .viewer-head{padding:.4rem .5rem;flex-wrap:wrap}body.viewer-window.viewer-layout-ready .viewer-head h2{font-size:.88rem}body.viewer-window.viewer-layout-ready .viewer-head #controlState{max-width:8.5rem;overflow:hidden;text-overflow:ellipsis}body.viewer-window.viewer-layout-ready .viewer-toolbar .button{padding:.4rem .55rem;font-size:.73rem}body.viewer-window.viewer-layout-ready .mobile-setting-grid{grid-template-columns:1fr}}
html[data-theme="light"] body.viewer-layout-ready .viewer-head,html[data-theme="light"] body.viewer-layout-ready .viewer-toolbar,html[data-theme="light"] body.viewer-layout-ready .viewer-tools-drawer,html[data-theme="light"] body.viewer-layout-ready .mobile-keyboard-drawer,html[data-theme="light"] body.viewer-layout-ready.details-open .panel-stack,html[data-theme="light"] body.viewer-layout-ready .popup-details-head{background:var(--panel);color:var(--text);border-color:var(--line)}
html[data-theme="light"] body.viewer-layout-ready .viewer-toolbar .button{background:var(--panel2);color:var(--text);border-color:var(--line)}
html[data-theme="light"] body.viewer-layout-ready .viewer-toolbar .button.danger{color:var(--danger)}
html[data-theme="light"] body.viewer-layout-ready .toolbar-drawer-head,html[data-theme="light"] body.viewer-layout-ready .mobile-drawer-head{background:var(--panel);color:var(--text)}
html[data-theme="light"] body.viewer-layout-ready .viewer-empty strong{color:#f1f5f9}html[data-theme="light"] body.viewer-layout-ready .viewer-empty p{color:#cbd5e1}
html[data-theme="light"] body.viewer-window.viewer-layout-ready .viewer-toolbar #mobileInputMode.primary{background:#5b21b6;color:#fff;border-color:#5b21b6}
body.viewer-layout-ready .viewer-tool-tabs .button[aria-selected="true"]{border-color:var(--accent);color:var(--accent)}
`;
export const viewerLayoutScript=String.raw`
  function loadViewerToolPanel(){
    if(!popupMode||$("viewerToolsDrawer").hidden)return;
    var panel=$("viewerToolsDrawer").querySelector('[role="tabpanel"]:not([hidden])');
    if(panel&&panel.dataset.panel==="Operations")refreshOperations();
    if(panel&&panel.dataset.panel==="Files")loadTransfers();
  }
  function installCleanViewerLayout(){
    var toolbar=$("viewerToolbar");if(!popupMode||toolbar.dataset.layoutReady)return;toolbar.dataset.layoutReady="1";
    document.body.classList.add("viewer-layout-ready");
    document.body.classList.toggle("viewer-touch",(navigator.maxTouchPoints||0)>0||window.matchMedia("(any-pointer:coarse)").matches);
    var display=document.querySelector('[data-panel="Display"]'),input=document.querySelector('[data-panel="Input"]'),settings=$("mobileViewSettingsDrawer");
    display.appendChild(settings.querySelector(".mobile-setting-grid"));
    settings.querySelectorAll(".gesture-help").forEach(function(item){input.appendChild(item)});
    var operations=document.querySelector('[data-panel="Operations"]'),files=document.querySelector('[data-panel="Files"]'),privacy=document.querySelector('[data-panel="Privacy"]');
    function cardFor(id){return $(id).closest("section.card")}
    files.appendChild(cardFor("transferFile"));
    ["inventoryOs","operationHealth"].forEach(function(id){operations.appendChild(cardFor(id))});
    var advanced=document.createElement("details"),summary=document.createElement("summary");summary.textContent="Power and device management";advanced.appendChild(summary);
    ["restartDevice","rotateSecret"].forEach(function(id){advanced.appendChild(cardFor(id))});operations.appendChild(advanced);
    var obsolete=cardFor("rotateSecret").querySelector('a[href="/downloads/repair-relaydesk-realtime.ps1"]');if(obsolete)obsolete.hidden=true;
    var privacyCard=cardFor("privacyButton"),privacyNote=privacyCard.querySelector(".privacy-note");if(privacyNote)privacy.appendChild(privacyNote);privacyCard.hidden=true;
    cardFor("typeText").hidden=true;
    display.prepend($("applyQuality"));display.prepend($("monitorSelect").closest("label"));$("toolbarMonitorSelect").closest("label").hidden=true;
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
